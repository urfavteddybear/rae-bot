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
