import { log } from '../../utils/logger.js';
import { rejoinVoice } from '../../utils/voice.js';

/** Wait a moment first: when the bot was kicked, voiceStateUpdate destroys the player meanwhile. */
const REJOIN_DELAY_MS = 2_000;

export default {
  name: 'playerSocketClosed',
  emitter: 'player',
  execute(player, payload, client) {
    const { code, reason, byRemote } = payload ?? {};
    // Lavalink closing its own old connection (it got new voice details) is not a drop.
    if (!byRemote && code === 1000) return;

    log.warn(`Voice connection closed in guild ${player.guildId}: ${[code, reason, byRemote ? '(by Discord)' : ''].filter(Boolean).join(' ')}`);
    player.set('voiceClosed', { code, reason, at: Date.now() });

    if (!byRemote) return; // playerUpdate steps in if it stays down
    setTimeout(() => {
      if (client.lavalink.getPlayer(player.guildId) !== player) return;
      rejoinVoice(player, `closed with ${code}`);
    }, REJOIN_DELAY_MS);
  },
};
