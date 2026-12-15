/**
 * Keeps Lavalink's voice connection alive. Discord sometimes drops it after the bot has been in a
 * channel for a long time (a gateway reconnect with a new session, a voice server that moved or
 * crashed). Lavalink then keeps playing songs that nobody hears. Asking Discord to join the same
 * channel again gives Lavalink a fresh voice session.
 */
import { log } from './logger.js';

/** Minimum time between two rejoins of the same player, so a channel that keeps failing can't loop. */
const REJOIN_COOLDOWN_MS = 15_000;

export async function rejoinVoice(player, why) {
  if (Date.now() - (player.get('voiceRejoinAt') ?? 0) < REJOIN_COOLDOWN_MS) return;
  player.set('voiceRejoinAt', Date.now());
  player.set('voiceRejoins', (player.get('voiceRejoins') ?? 0) + 1);
  log.warn(`Voice lost in guild ${player.guildId} (${why}), joining the channel again`);
  try {
    await player.connect();
  } catch (err) {
    log.warn(`Voice rejoin failed in guild ${player.guildId}: ${err.message}`);
  }
}

/**
 * Passes Discord's voice events on to Lavalink. Discord sends the voice server details again when the
 * connection has to be made anew, often with exactly the same values. Lavalink ignores those while it
 * believes its connection is still open, even when that connection died silently, and the bot stays
 * mute. Host names ignore letter case but Lavalink's comparison doesn't, so changing the case makes it
 * reconnect while the song keeps playing and the bot stays in the channel.
 */
export function forwardVoiceUpdate(lavalink, data) {
  if (data.t === 'VOICE_SERVER_UPDATE') {
    const { guild_id: guildId, token, endpoint } = data.d;
    if (!endpoint) return; // The voice server went away; Discord sends the new one next.
    const player = lavalink.getPlayer(guildId);
    if (player?.voice?.endpoint === endpoint && player.voice.token === token) {
      player.set('voiceRefreshes', (player.get('voiceRefreshes') ?? 0) + 1);
      player.set('voiceRefreshedAt', Date.now());
      log.info(`Refreshing Lavalink's voice connection in guild ${guildId}`);
      data = { ...data, d: { ...data.d, endpoint: endpoint.toUpperCase() } };
    }
  }
  return lavalink.sendRawData(data);
}
