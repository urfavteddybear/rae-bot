import { rejoinVoice } from '../../utils/voice.js';

/**
 * Safety net for a voice drop that came without a close event. Lavalink reports every few seconds
 * whether it still holds the voice connection; two "not connected" reports in a row (so a player
 * that is still connecting for the first time is left alone) mean the voice is gone.
 */
export default {
  name: 'playerUpdate',
  emitter: 'player',
  execute(_old, player) {
    if (player.connected) {
      player.set('voiceDownReports', 0);
      return;
    }
    const reports = (player.get('voiceDownReports') ?? 0) + 1;
    player.set('voiceDownReports', reports);
    if (reports >= 2) rejoinVoice(player, 'Lavalink reports no voice connection');
  },
};
