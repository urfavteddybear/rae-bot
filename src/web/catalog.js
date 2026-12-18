/**
 * Metadata lookups for the dashboard. Search and album/artist pages go through Lavalink, on the platform of
 * DEFAULT_SEARCH_ENGINE: YouTube and YouTube Music give songs (each with the other's as "more"), Spotify,
 * Apple Music and Deezer give songs, albums and artists through LavaSrc and LavaSearch. Lyrics come from
 * lrclib.net.
 */
import { firstArtist, norm } from '../utils/trackKey.js';
import { lrclibBase } from '../utils/lrclib.js';

const UA = 'RaeMusicBot/1.0 (https://github.com/urfavteddybear/rae)';

const cache = new Map();

async function cached(key, ttlMs, load) {
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) return hit.value;
  const value = await load();
  cache.set(key, { value, exp: Date.now() + ttlMs });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return value;
}

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`${new URL(url).host} responded ${res.status}`);
  return res.json();
}

/** Where album and artist pages live, per search engine. YouTube has none. */
const PAGE_BASE = { spsearch: 'https://open.spotify.com', amsearch: 'https://music.apple.com', dzsearch: 'https://www.deezer.com' };

/** DEFAULT_SEARCH_ENGINE, or Deezer like /play when it is unset or not one the dashboard knows. */
const engine = () => {
  const e = process.env.DEFAULT_SEARCH_ENGINE;
  return e === 'ytsearch' || e === 'ytmsearch' || PAGE_BASE[e] ? e : 'dzsearch';
};

function nodeOf(lavalink) {
  const node = [...lavalink.nodeManager.nodes.values()].find((n) => n.connected && n.sessionId);
  if (!node) throw new Error('No Lavalink node is connected');
  return node;
}

const idOf = (url) => url?.split('/').pop() ?? null;

/**
 * Tracks shown on the dashboard, by link. Adding one queues this exact track: loading its link again can
 * give poorer details (a YouTube Music song comes back as "Artist - Topic" without artwork).
 */
const shown = new Map();

/** A track the dashboard showed recently, or undefined. */
export const shownTrack = (url) => shown.get(url);

const mapTrack = (t) => {
  shown.delete(t.info.uri);
  shown.set(t.info.uri, t);
  if (shown.size > 1000) shown.delete(shown.keys().next().value);
  return toSong(t);
};

const toSong = (t) => ({
  id: t.info.identifier,
  title: t.info.title,
  author: t.info.author ?? 'Unknown',
  album: t.pluginInfo?.albumName ?? null,
  duration: t.info.duration ?? 0,
  artwork: t.info.artworkUrl ?? null,
  url: t.info.uri,
});

const mapAlbum = ({ info, pluginInfo: p }) => ({ id: idOf(p.url), title: info.name, author: p.author ?? null, artwork: p.artworkUrl ?? null, url: p.url });

const mapArtist = ({ pluginInfo: p }) => ({ id: idOf(p.url), name: p.author, picture: p.artworkUrl ?? null, url: p.url });

/**
 * A playable link for a song known only by title and artist (for example one that was played from
 * another source and is now in someone's history): the search result with the same title and artist,
 * or the first result.
 */
export function findSong(lavalink, title, author) {
  return cached(`song:${engine()}:${norm(title)}|${norm(firstArtist(author))}`, 6 * 60 * 60_000, async () => {
    const plainTitle = title.replace(/\s*[(\[].*?[)\]]/g, '').trim() || title;
    const res = await nodeOf(lavalink).search({ query: `${firstArtist(author)} ${plainTitle}`, source: engine() });
    const wantTitle = norm(title);
    const wantArtist = norm(firstArtist(author));
    const hit = res.tracks.find((t) => {
      const name = norm(t.info.author);
      return norm(t.info.title) === wantTitle && (name.includes(wantArtist) || wantArtist.includes(name));
    }) ?? res.tracks[0];
    return hit?.info.uri ?? null;
  });
}

export function search(lavalink, q) {
  return cached(`search:${engine()}:${q.toLowerCase()}`, 5 * 60_000, async () => {
    const node = nodeOf(lavalink);
    // Songs come from the same search as /play. LavaSearch adds albums and artists: Apple Music's gives
    // only a few songs.
    const songs = node.search({ query: q, source: engine() });
    if (!PAGE_BASE[engine()]) {
      // YouTube and YouTube Music go together: each one's results come with the other's as "more".
      const other = engine() === 'ytmsearch' ? 'ytsearch' : 'ytmsearch';
      const [res, more] = await Promise.all([songs, node.search({ query: q, source: other }).catch(() => ({ tracks: [] }))]);
      return { tracks: res.tracks.map(mapTrack), albums: [], artists: [], more: { source: other, tracks: more.tracks.map(mapTrack) } };
    }
    const [res, pages] = await Promise.all([
      songs,
      // Without the LavaSearch plugin, or when it fails, songs only.
      node.lavaSearch({ query: q, source: engine(), types: ['album', 'artist'] }).catch(() => ({ albums: [], artists: [] })),
    ]);
    return { tracks: res.tracks.map(mapTrack), albums: pages.albums.map(mapAlbum), artists: pages.artists.map(mapArtist) };
  });
}

/** An album or artist page on the search engine's platform, loaded by its link. */
async function loadCollection(lavalink, kind, id) {
  const url = `${PAGE_BASE[engine()]}/${kind}/${id}`;
  const res = await nodeOf(lavalink).search({ query: url });
  if (!res.playlist) throw new Error(`Could not load ${url}`);
  return { url, ...res.playlist, tracks: res.tracks.map(mapTrack) };
}

export function album(lavalink, id) {
  return cached(`album:${engine()}:${id}`, 30 * 60_000, async () => {
    const a = await loadCollection(lavalink, 'album', id);
    return { id, title: a.name, author: a.author, artwork: a.thumbnail, url: a.url, year: null, duration: a.duration, tracks: a.tracks };
  });
}

export function artist(lavalink, id) {
  return cached(`artist:${engine()}:${id}`, 30 * 60_000, async () => {
    const a = await loadCollection(lavalink, 'artist', id);
    return { id, name: a.author, picture: a.thumbnail, fans: null, url: a.url, tracks: a.tracks };
  });
}

/** "[01:23.45] text" lines → [{ time(ms), text }] sorted by time. */
function parseLrc(lrc) {
  const lines = [];
  for (const raw of lrc.split('\n')) {
    const m = raw.match(/^((?:\[\d+:\d+(?:\.\d+)?\])+)\s*(.*)$/);
    if (!m) continue;
    for (const stamp of m[1].matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)) {
      lines.push({ time: Math.round((Number(stamp[1]) * 60 + Number(stamp[2])) * 1000), text: m[2] });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

export function lyrics(title, artistName, durationMs) {
  const key = `lyrics:${title}|${artistName}|${Math.round(durationMs / 1000)}`;
  return cached(key, 60 * 60_000, async () => {
    const clean = title.replace(/\s*[(\[].*?(feat|with|remaster|live).*?[)\]]/gi, '').trim() || title;
    const firstArtist = (artistName ?? '').split(/,|&/)[0].trim();

    const get = new URL(`${lrclibBase()}/get`);
    get.searchParams.set('track_name', clean);
    get.searchParams.set('artist_name', firstArtist);
    if (durationMs) get.searchParams.set('duration', String(Math.round(durationMs / 1000)));

    let hit = null;
    try {
      hit = await getJson(get.toString());
    } catch { /* fall through to fuzzy search */ }

    if (!hit?.syncedLyrics && !hit?.plainLyrics) {
      try {
        const results = await getJson(`${lrclibBase()}/search?q=${encodeURIComponent(`${clean} ${firstArtist}`)}`);
        hit = results.find((r) => r.syncedLyrics) ?? results.find((r) => r.plainLyrics) ?? null;
      } catch { /* no lyrics */ }
    }

    if (!hit) return { synced: null, plain: null };
    return {
      synced: hit.syncedLyrics ? parseLrc(hit.syncedLyrics) : null,
      plain: hit.plainLyrics ?? null,
    };
  });
}

const IMAGE_HOSTS = ['dzcdn.net', 'deezer.com', 'scdn.co', 'ytimg.com', 'googleusercontent.com', 'sndcdn.com', 'mzstatic.com', 'discordapp.com', 'discordapp.net'];

/** Raster formats only: an SVG served from our origin could run script if opened directly. */
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_REQUESTS = 8;
let imageRequests = 0;

/** Read a response body, giving up as soon as it exceeds `limit` bytes. */
async function readCapped(res, limit) {
  const declared = Number(res.headers.get('content-length'));
  if (declared > limit) return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Fetch an allow-listed image so the dashboard can read its pixels for colour extraction. */
export async function proxyImage(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { return null; }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
  if (!IMAGE_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))) return null;
  if (imageRequests >= MAX_IMAGE_REQUESTS) return null;

  imageRequests += 1;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000), redirect: 'error' });
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!res.ok || !IMAGE_TYPES.has(type)) return null;
    const buf = await readCapped(res, MAX_IMAGE_BYTES);
    return buf ? { type, buf } : null;
  } finally {
    imageRequests -= 1;
  }
}
