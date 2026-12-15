import { rejoinVoice } from '../../utils/voice.js';

/** Joining takes a second or two, and Lavalink reports "not connected" several times meanwhile. */
const DOWN_AFTER_MS = 10_000;

/**
 * Safety net for a voice drop that came without a close event: Lavalink keeps reporting that it has no
 * voice connection.
 */
export default {
  name: 'playerUpdate',
  emitter: 'player',
  execute(_old, player) {
    if (player.connected) {
      player.set('voiceDownSince', null);
      return;
    }
    const since = player.get('voiceDownSince') ?? Date.now();
    player.set('voiceDownSince', since);
    if (Date.now() - since >= DOWN_AFTER_MS) rejoinVoice(player, 'Lavalink reports no voice connection');
  },
};
