'use strict';
// YouTube's own player API (InnerTube), the way Riff asks it — for a fast start only.
//
// Checked on real videos (2026-11): the IOS client answers in ~0.1 s with plain audio URLs (no signature
// to decipher), but without a proof-of-origin token those URLs serve only the first 512 KiB; any range
// past that, and a request for the whole file, gets 403. ANDROID_MUSIC and ANDROID_VR ask to sign in.
// So this is never the way a track is played in full: it gives the first ~30 s of the exact format
// yt-dlp will deliver (same itag, same bytes), and the stream proxy splices the two (see stream.js).
const UA_WEB = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const IOS = {
  ua: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
  client: { clientName: 'IOS', clientVersion: '20.10.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iOS', osVersion: '18.3.2.22D60', hl: 'en', gl: 'US' },
};
const PREFIX = 512 * 1024;   // what such a URL actually serves

let visitor = null;
let visitorAt = 0;
async function visitorData(signal) {
  if (visitor && Date.now() - visitorAt < 30 * 60 * 1000) return visitor;
  try {
    const t = await (await fetch('https://www.youtube.com/sw.js_data', { headers: { 'User-Agent': UA_WEB }, signal })).text();
    const m = t.match(/["']([Cgt][a-zA-Z0-9_%-]{10,60})["']/);
    if (m) { visitor = m[1]; visitorAt = Date.now(); }
  } catch {}
  return visitor;
}

// -> { url, headers, itag, size, ext, acodec, duration, prefix } or throws
async function audioPrefix(videoId, signal) {
  if (!/^[\w-]{11}$/.test(videoId || '')) throw new Error('bad id');
  const v = await visitorData(signal);
  const body = JSON.stringify({ videoId, context: { client: { ...IOS.client, ...(v ? { visitorData: v } : {}) } } });
  const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    method: 'POST', body, signal,
    headers: { 'Content-Type': 'application/json', 'User-Agent': IOS.ua, 'X-Goog-Api-Format-Version': '2', ...(v ? { 'X-Goog-Visitor-Id': v } : {}) },
  });
  if (!res.ok) throw new Error(`player HTTP ${res.status}`);
  const d = await res.json();
  if (d.playabilityStatus?.status !== 'OK') throw new Error(`playability ${d.playabilityStatus?.status}`);
  if (d.videoDetails?.isLive || d.playabilityStatus?.desktopLegacyAgeGateReason) throw new Error('restricted');
  const audio = (d.streamingData?.adaptiveFormats || []).filter((f) => {
    try {
      const url = new URL(f.url);
      return url.protocol === 'https:' && url.hostname.endsWith('.googlevideo.com') && /^audio\//.test(f.mimeType || '') &&
        Number(f.contentLength) > 0 && !f.drmFamilies?.length;
    } catch { return false; }
  });
  // the same choice as the yt-dlp format string in stream.js: Opus first, then AAC
  const opus = audio.filter((f) => /opus/.test(f.mimeType)).sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
  const aac = audio.filter((f) => /mp4a/.test(f.mimeType)).sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
  const f = opus[0] || aac[0];
  if (!f) throw new Error('no plain audio url');
  return {
    url: f.url, headers: { 'User-Agent': IOS.ua }, itag: f.itag, size: Number(f.contentLength),
    ext: /webm/.test(f.mimeType) ? 'webm' : 'm4a', acodec: /opus/.test(f.mimeType) ? 'opus' : 'mp4a',
    duration: Number(d.videoDetails?.lengthSeconds) || 0, prefix: PREFIX,
  };
}

module.exports = { audioPrefix, PREFIX };

// ---------- fast search, for matching (import, another publication of a song) ----------
// YouTube's own search (InnerTube, WEB client, videos only): ~0.4 s instead of ~4 s through yt-dlp.
// The interactive search keeps yt-dlp; this one feeds only the matcher, which checks every candidate.
const { splitTitle } = require('./youtube.cjs');
const secs = (s) => String(s || '').split(':').reduce((a, b) => a * 60 + Number(b), 0) || 0;
async function searchVideos(query, signal) {
  const body = JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: '2.20251110.00.00', hl: 'en', gl: 'US' } }, query: String(query).slice(0, 200), params: 'EgIQAQ%3D%3D' });
  const res = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', { method: 'POST', body, signal, headers: { 'Content-Type': 'application/json', 'User-Agent': UA_WEB } });
  if (!res.ok) throw new Error(`search HTTP ${res.status}`);
  const d = await res.json();
  const items = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object' || items.length >= 20) return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.videoRenderer) { items.push(n.videoRenderer); return; }
    for (const k of Object.keys(n)) walk(n[k]);
  };
  walk(d);
  return items.filter((v) => v.videoId && v.lengthText).map((v) => {
    const title = (v.title?.runs || []).map((r) => r.text).join('');
    const channel = (v.ownerText?.runs || []).map((r) => r.text).join('');
    const names = splitTitle(title, channel);
    // «Song – ARTIST» posted by the artist's own channel: the name is after the dash, not before
    const reverse = /^(.+?)\s[-–—]\s(.+)$/.exec(title);
    const ch = channel.replace(/\s-\sTopic$/i, '').replace(/VEVO$/i, '').trim().toLowerCase();
    if (reverse && ch && reverse[2].toLowerCase().replace(/[,/&].*$/, '').trim() === ch) { names.artist = channel.replace(/\s-\sTopic$/i, '').trim(); names.title = reverse[1].trim(); }
    return {
      id: `yt:${v.videoId}`, sid: v.videoId, source: 'youtube', ...names, duration: secs(v.lengthText.simpleText),
      art: `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`, url: `https://www.youtube.com/watch?v=${v.videoId}`,
      raw: { title, channel, verified: JSON.stringify(v.ownerBadges || []).includes('VERIFIED'), views: Number(String(v.viewCountText?.simpleText || '').replace(/\D/g, '')) || 0, artist: '', track: '' },
    };
  });
}

module.exports.searchVideos = searchVideos;
