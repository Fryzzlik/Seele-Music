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
async function searchAlbums(query) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const params = new URLSearchParams({ q: query, client_id: await clientId(), limit: '15' });
      const data = await (await get(`https://api-v2.soundcloud.com/search/playlists?${params}`)).json();
      return (data.collection || []).map(p => ({
        id: `sc:${p.id}`, sid: String(p.id), source: 'soundcloud', kind: p.is_album ? 'album' : 'playlist',
        title: p.title, artist: p.user?.username || 'SoundCloud', count: p.track_count || 0,
        art: p.artwork_url || p.tracks?.[0]?.artwork_url || p.user?.avatar_url || null, url: p.permalink_url,
      }));
    } catch (e) { if (attempt === 0 && [401, 403].includes(e.status)) { client = null; continue; } throw e; }
  }
}
async function albumTracks(id) {
  if (!/^\d+$/.test(String(id))) throw Object.assign(new Error('Invalid playlist'), { code: 'unsupported' });
  const key = await clientId();
  const data = await (await get(`https://api-v2.soundcloud.com/playlists/${id}?client_id=${key}`)).json();
  const original = data.tracks || [];
  const tracks = new Map(original.filter(t => t.title).map(t => [t.id, t]));
  const missing = original.filter(t => !t.title).map(t => t.id);
  for (let i = 0; i < missing.length; i += 50) {
    const params = new URLSearchParams({ ids: missing.slice(i, i + 50).join(','), client_id: key });
    const batch = await (await get(`https://api-v2.soundcloud.com/tracks?${params}`)).json();
    for (const t of batch) tracks.set(t.id, t);
  }
  return original.map(t => tracks.get(t.id)).filter(Boolean).map(t => ({
    id: `sc:${t.id}`, sid: String(t.id), source: 'soundcloud', title: t.title,
    artist: t.user?.username || 'SoundCloud', duration: (t.full_duration || t.duration || 0) / 1000,
    art: t.artwork_url || t.user?.avatar_url || null, url: t.permalink_url,
  }));
}
// The stream of one public track, the way SoundCloud's own web player gets it: two small requests
// instead of a yt-dlp run. Prefers AAC over HLS (the original encoding), then MP3. Previews (30-second
// snippets) and anything unusual are refused here, so the caller falls back to yt-dlp.
async function streamInfo(id) {
  const numeric = /^\d+$/.test(String(id));
  if (!numeric && !/^https:\/\/soundcloud\.com\/[\w.-]+\/[\w.-]+$/.test(String(id))) {
    throw Object.assign(new Error('Invalid track'), { code: 'unsupported' });
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const key = await clientId();
      const endpoint = numeric
        ? `https://api-v2.soundcloud.com/tracks/${id}?client_id=${key}`
        : 'https://api-v2.soundcloud.com/resolve?' + new URLSearchParams({url:id,client_id:key});
      const track = await (await get(endpoint)).json();
      // Liner's isPreviewOnly: a SNIP policy, only snipped streams, or audio shorter than the song
      const tc = track.media?.transcodings || [];
      if (track.policy === 'SNIP' || (tc.length && tc.every((t) => t.snipped)) || (track.duration && track.full_duration && track.duration < track.full_duration - 5000)) {
        throw Object.assign(new Error('preview only'), { code: 'preview', fullDuration: (track.full_duration || 0) / 1000 });
      }
      if (track.kind !== 'track' || track.policy === 'BLOCK' || track.streamable === false || track.sharing === 'private') {
        throw Object.assign(new Error('not streamable'), { code: 'restricted' });
      }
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

// A track in the app's shape, with what ranking needs (who published it, how often it is played).
function toTrack(t) {
  const art = t.artwork_url || t.user?.avatar_url || null;
  return {
    id: `sc:${t.id}`, sid: String(t.id), source: 'soundcloud', title: t.title,
    artist: t.publisher_metadata?.artist || t.user?.username || 'SoundCloud', duration: (t.full_duration || t.duration || 0) / 1000,
    art: art ? art.replace('-large.', '-t300x300.') : null, artLarge: art ? art.replace('-large.', '-t500x500.') : null,
    url: t.permalink_url,
    raw: { title: t.title || '', channel: t.user?.username || '', verified: Boolean(t.user?.verified), views: t.playback_count || 0, artist: t.publisher_metadata?.artist || '', track: '' },
  };
}

// SoundCloud's own "related tracks" for one track (what its player queues next).
async function related(id, limit = 30) {
  if (!/^\d+$/.test(String(id))) throw Object.assign(new Error('Invalid track'), { code: 'unsupported' });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const params = new URLSearchParams({ client_id: await clientId(), limit: String(limit) });
      const data = await (await get(`https://api-v2.soundcloud.com/tracks/${id}/related?${params}`)).json();
      return (data.collection || []).filter((t) => t.kind === 'track' && t.policy !== 'BLOCK' && t.policy !== 'SNIP' && t.streamable !== false).map(toTrack);
    } catch (e) { if (attempt === 0 && [401, 403].includes(e.status)) { client = null; continue; } throw e; }
  }
  return [];
}

// The raw search answer (policy, durations, transcodings): music-search.js decides what is playable.
async function searchRaw(query, limit = 20) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const params = new URLSearchParams({ q: query, client_id: await clientId(), limit: String(limit) });
      const data = await (await get(`https://api-v2.soundcloud.com/search/tracks?${params}`)).json();
      return (data.collection || []).filter((t) => t.kind === "track");
    } catch (e) { if (attempt === 0 && [401, 403].includes(e.status)) { client = null; continue; } throw e; }
  }
  return [];
}

module.exports = { searchAlbums, albumTracks, streamInfo, related, searchRaw, toTrack };
