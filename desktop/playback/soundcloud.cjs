'use strict';
let client = null, pending = null;
async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { code: 'network', status: response.status });
  return response;
}
async function clientId() {
  if (client) return client;
  if (pending) return pending;
  pending = (async () => {
    const page = await (await get('https://soundcloud.com')).text();
    const scripts = [...page.matchAll(/src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"\s]+\.js)"/g)].map(m => m[1]).reverse().slice(0, 10);
    for (const url of scripts) {
      const script = await (await get(url)).text();
      const match = /client_id\s*:\s*"([a-zA-Z0-9]{32})"/.exec(script);
      if (match) return (client = match[1]);
    }
    throw Object.assign(new Error('SoundCloud client unavailable'), { code: 'network' });
  })().finally(() => { pending = null; });
  return pending;
}
// The stream of one public track, the way SoundCloud's own web player gets it: two small requests
// instead of a yt-dlp run. Prefers AAC over HLS (the original encoding), then MP3. Previews (30-second
// snippets) and anything unusual are refused here, so the caller falls back to yt-dlp.
async function streamInfo(page) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const key = await clientId();
      const track = await (await get(`https://api-v2.soundcloud.com/resolve?${new URLSearchParams({url:page,client_id:key})}`)).json();
      // Liner's isPreviewOnly: a SNIP policy, only snipped streams, or audio shorter than the song
      const tc = track.media?.transcodings || [];
      if (track.policy === 'SNIP' || (tc.length && tc.every((t) => t.snipped)) || (track.duration && track.full_duration && track.duration < track.full_duration - 5000)) {
        throw Object.assign(new Error('preview only'), { code: 'preview', fullDuration: (track.full_duration || 0) / 1000 });
      }
      if (track.kind !== 'track' || track.policy === 'BLOCK' || track.streamable === false || track.sharing === 'private') throw Object.assign(new Error('not streamable'), { code: 'restricted' });
      const list = (track.media?.transcodings || []).filter((t) => !t.snipped && t.url);
      const pick = (fn) => list.find(fn);
      const chosen = pick((t) => t.format?.protocol === 'hls' && /aac_160k/.test(t.preset || ''))
        || pick((t) => t.format?.protocol === 'hls' && /mp4|aac/.test(t.format?.mime_type || ''))
        || pick((t) => t.format?.protocol === 'progressive' && /mpeg/.test(t.format?.mime_type || ''))
        || pick((t) => t.format?.protocol === 'hls' && /mpeg/.test(t.format?.mime_type || ''));
      if (!chosen) throw Object.assign(new Error('no usable stream'), { code: 'unavailable' });
      const params = new URLSearchParams({ client_id: key });
      if (track.track_authorization) params.set('track_authorization', track.track_authorization);
      const res = await (await get(`${chosen.url}?${params}`)).json();
      if (!res.url) throw Object.assign(new Error('no stream url'), { code: 'unavailable' });
      const mime = chosen.format.mime_type || '';
      const hls = chosen.format.protocol === 'hls';
      return {
        url: res.url, headers: {}, protocol: hls ? 'm3u8_native' : 'https',
        ext: /mpeg/.test(mime) ? 'mp3' : 'm4a', acodec: /mpeg/.test(mime) ? 'mp3' : 'mp4a.40.2',
        size: 0, duration: (track.full_duration || track.duration || 0) / 1000, format: chosen.preset || 'sc', availableAt: 0, json: null,
      };
    } catch (e) {
      if (attempt === 0 && [401, 403].includes(e.status)) { client = null; continue; }
      throw e;
    }
  }
  throw Object.assign(new Error('SoundCloud refused'), { code: 'network' });
}

module.exports = {streamInfo};
