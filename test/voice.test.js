import test from 'node:test';
import assert from 'node:assert/strict';
import { forwardVoiceUpdate } from '../src/utils/voice.js';

/** Like lavalink-client: remembers the voice details it last sent to Lavalink. */
function fakeLavalink() {
  const player = { voice: {} };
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
