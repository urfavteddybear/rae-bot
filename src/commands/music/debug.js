import { SlashCommandBuilder } from 'discord.js';
import { box, divider, message, msToTime, replyError, small, trackLink } from '../../utils/ui.js';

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

    // Ask Lavalink itself: what the bot remembers goes stale while nothing is playing.
    await interaction.deferReply();
    const live = await player.node.fetchPlayer(interaction.guildId).then((p) => (p?.state ? p : null), () => null);

    const me = interaction.guild.members.me.voice;
    const status = !live ? 'Unknown (Lavalink has no player for this server or did not answer)'
      : !live.track ? 'Idle' : live.paused ? 'Paused' : 'Playing';
    const loop = { track: 'Track', queue: 'Queue' }[player.repeatMode] ?? 'Off';
    const closed = player.get('voiceClosed');
    const refreshes = player.get('voiceRefreshes') ?? 0;
    const frames = player.node?.stats?.frameStats;

    const playerLines = [
      `**Status:** ${status}`,
      `**Voice channel:** <#${botVoice.id}>`,
      `**Volume:** ${live?.volume ?? player.volume}%`,
      `**Track:** ${player.queue.current ? trackLink(player.queue.current.info) : 'Nothing is playing.'}`,
      `**Position:** ${live?.track ? msToTime(live.state.position) : 'N/A'}`,
      `**Up next:** ${player.queue.tracks.length} · **History:** ${player.queue.previous.length}`,
      `**Loop:** ${loop} · **Autoplay:** ${player.get('autoplay') ? 'On' : 'Off'}`,
    ];

    // Lavalink's own view of its connection to Discord. One that died silently still counts as connected.
    const voiceLines = [
      `**Lavalink voice:** ${!live ? 'Unknown' : live.state.connected ? 'Connected' : 'Not connected'}`,
      `**Voice ping:** ${live?.state.ping > 0 ? `${live.state.ping}ms` : 'N/A'}`,
      `**Endpoint:** ${live?.voice.endpoint.toLowerCase() || 'N/A'}`,
      `**Region setting:** ${botVoice.rtcRegion ?? 'Auto'}`,
      `**Last drop:** ${closed ? `${closed.code}${closed.reason ? ` ${closed.reason}` : ''} · ${ago(closed.at)}` : 'None'}`,
      `**Refreshes:** ${refreshes}${refreshes ? ` · ${ago(player.get('voiceRefreshedAt'))}` : ''} · **Rejoin attempts:** ${player.get('voiceRejoins') ?? 0}`,
      `**Listeners:** ${botVoice.members.filter((m) => !m.user.bot).size}`,
      `**Server muted:** ${me.serverMute ? 'Yes' : 'No'} · **Suppressed:** ${me.suppress ? 'Yes' : 'No'}`,
    ];

    const nodeLines = [
      `**Node:** ${player.node?.id ?? 'N/A'} · ${player.node?.connected ? 'Connected' : 'Disconnected'}`,
      frames
        ? `**Frames:** ${frames.sent} sent · ${frames.nulled} nulled · ${frames.deficit} deficit (whole node, last minute)`
        : '**Frames:** N/A',
    ];

    await interaction.editReply(message(box(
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
