import { SlashCommandBuilder } from 'discord.js';
import { box, divider, message, replyError, small, trackLink } from '../../utils/ui.js';

/** 42s ago / 5m ago / 3h ago */
function ago(at) {
  const s = Math.round((Date.now() - at) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m ago`;
}

export default {
  data: new SlashCommandBuilder()
    .setName('debug')
    .setDescription('Show player and voice connection debug information'),

  async execute(interaction, client) {
    const botVoice = interaction.guild?.members?.me?.voice?.channel;
    const player = client.lavalink.getPlayer(interaction.guildId);

    if (!botVoice || !player) {
      return replyError(interaction, 'I must be connected to a voice channel to show debug info.');
    }
    if (interaction.member?.voice?.channelId !== botVoice.id) {
      return replyError(interaction, `Join <#${botVoice.id}> to see debug info.`);
    }

    const me = interaction.guild.members.me.voice;
    const status = player.paused ? 'Paused' : player.playing ? 'Playing' : 'Idle';
    const loop = { track: 'Track', queue: 'Queue' }[player.repeatMode] ?? 'Off';
    const closed = player.get('voiceClosed');
    const frames = player.node?.stats?.frameStats;

    const playerLines = [
      `**Status:** ${status}`,
      `**Voice channel:** <#${botVoice.id}>`,
      `**Volume:** ${player.volume}%`,
      `**Track:** ${player.queue.current ? trackLink(player.queue.current.info) : 'Nothing is playing.'}`,
      `**Up next:** ${player.queue.tracks.length} · **History:** ${player.queue.previous.length}`,
      `**Loop:** ${loop} · **Autoplay:** ${player.get('autoplay') ? 'On' : 'Off'}`,
    ];

    // What Lavalink last reported about its own connection to Discord's voice server.
    const voiceLines = [
      `**Lavalink voice:** ${player.connected ? 'Connected' : 'Not connected'}`,
      `**Voice ping:** ${player.ping?.ws > 0 ? `${player.ping.ws}ms` : 'N/A'}`,
      `**Endpoint:** ${player.voice?.endpoint || 'N/A'}`,
      `**Region setting:** ${botVoice.rtcRegion ?? 'Auto'}`,
      `**Last position update:** ${player.lastPositionChange ? ago(player.lastPositionChange) : 'N/A'}`,
      `**Last drop:** ${closed ? `${closed.code}${closed.reason ? ` ${closed.reason}` : ''} · ${ago(closed.at)}` : 'None'}`,
      `**Rejoins:** ${player.get('voiceRejoins') ?? 0}`,
      `**Listeners:** ${botVoice.members.filter((m) => !m.user.bot).size}`,
      `**Server muted:** ${me.serverMute ? 'Yes' : 'No'} · **Suppressed:** ${me.suppress ? 'Yes' : 'No'}`,
    ];

    const nodeLines = [
      `**Node:** ${player.node?.id ?? 'N/A'} · ${player.node?.connected ? 'Connected' : 'Disconnected'}`,
      frames
        ? `**Frames:** ${frames.sent} sent · ${frames.nulled} nulled · ${frames.deficit} deficit (whole node, last minute)`
        : '**Frames:** N/A',
    ];

    await interaction.reply(message(box(
      '**Player**',
      small(playerLines.join('\n')),
      divider(),
      '**Voice**',
      small(voiceLines.join('\n')),
      divider(),
      '**Backend**',
      small(nodeLines.join('\n')),
      small('Share this summary when asking for player help.'),
    )));
  },
};
