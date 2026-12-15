import test from 'node:test';
import assert from 'node:assert/strict';
import { forwardVoiceUpdate } from '../src/utils/voice.js';
import playerUpdate from '../src/events/lavalink/playerUpdate.js';
import playerSocketClosed from '../src/events/lavalink/playerSocketClosed.js';

function fakePlayer() {
  const data = new Map();
  return { guildId: '1', voice: {}, connects: 0, get: (k) => data.get(k), set: (k, v) => data.set(k, v), async connect() { this.connects += 1; } };
}

/** Like lavalink-client: remembers the voice details it last sent to Lavalink. */
function fakeLavalink() {
  const player = fakePlayer();
  const sent = [];
  return {
    sent,
    getPlayer: () => player,
    sendRawData: ({ d }) => { player.voice = { token: d.token, endpoint: d.endpoint }; sent.push(d.endpoint); },
  };
}
const update = (endpoint, token = 't') => ({ t: 'VOICE_SERVER_UPDATE', d: { guild_id: '1', token, endpoint } });

test('repeated voice details always reach Lavalink as different text', () => {
  const lavalink = fakeLavalink();
  for (let i = 0; i < 4; i++) forwardVoiceUpdate(lavalink, update('a.discord.media:443'));
  assert.deepEqual(lavalink.sent, ['a.discord.media:443', 'A.DISCORD.MEDIA:443', 'a.discord.media:443', 'A.DISCORD.MEDIA:443']);
  assert.equal(lavalink.getPlayer().get('voiceRefreshes'), 2);
});

test('new voice details pass through unchanged, a missing endpoint is skipped', () => {
  const lavalink = fakeLavalink();
  forwardVoiceUpdate(lavalink, update('a.discord.media:443'));
  forwardVoiceUpdate(lavalink, update(null));
  forwardVoiceUpdate(lavalink, update('a.discord.media:443', 'new'));
  forwardVoiceUpdate(lavalink, update('b.discord.media:443', 'new'));
  assert.deepEqual(lavalink.sent, ['a.discord.media:443', 'a.discord.media:443', 'b.discord.media:443']);
});

test('voice state events pass through', () => {
  const seen = [];
  const event = { t: 'VOICE_STATE_UPDATE', d: { guild_id: '1' } };
  forwardVoiceUpdate({ sendRawData: (d) => seen.push(d) }, event);
  assert.deepEqual(seen, [event]);
});

test('only a voice connection that stays down counts as lost', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const player = fakePlayer();
  const report = (connected, afterMs) => { t.mock.timers.tick(afterMs); player.connected = connected; playerUpdate.execute(null, player); };

  // Joining: several "not connected" reports within a second
  report(false, 0); report(false, 100); report(false, 900); report(true, 100);
  assert.equal(player.connects, 0);

  report(false, 60_000); report(false, 5_000);
  assert.equal(player.connects, 0);
  report(false, 5_000);
  assert.equal(player.connects, 1);
});

test('Lavalink replacing its own connection is not shown as a drop', () => {
  const player = fakePlayer();
  playerSocketClosed.execute(player, { code: 1000, reason: '', byRemote: false }, {});
  assert.equal(player.get('voiceClosed'), undefined);
  playerSocketClosed.execute(player, { code: 1006, reason: '', byRemote: false }, {});
  assert.equal(player.get('voiceClosed').code, 1006);
});
