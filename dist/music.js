import catalog from './catalog.js';

export const platforms = {
  all: 'Везде', youtube: 'YouTube Music', soundcloud: 'SoundCloud', spotify: 'Spotify', apple: 'iTunes'
};
const instances = [
  {kind:'piped',url:'https://pipedapi.kavin.rocks'},
  {kind:'piped',url:'https://pipedapi.adminforge.de'},
  {kind:'piped',url:'https://pipedapi.leptons.xyz'},
  {kind:'invidious',url:'https://inv.nadeko.net'},
  {kind:'invidious',url:'https://invidious.nerdvpn.de'},
  {kind:'invidious',url:'https://yewtu.be'}
];
const cooldowns = new Map();
const cache = new Map();
const clip = value => String(value ?? '').trim().slice(0,220);
const videoId = /^[\w-]{11}$/;
export const normalize = value => clip(value).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const trackKey = track => {
  const title = normalize(track?.title);
  const artist = normalize(track?.artist);
  return title ? title + '|' + artist : track?.id || '';
};
export const sameTrack = (a, b) => a && b && (a.id === b.id || trackKey(a) === trackKey(b));
export const trackQuery = track => [track.artist, track.title].filter(Boolean).join(' - ');
export const urlValue = value => {
  try { const url = new URL(value); return url.protocol === 'https:' ? url : null; } catch { return null; }
};
export function readLink(value,{playlist=false}={}) {
  // Spotify иногда копирует треки как «spotify:track:ID» — превращаем в обычную ссылку.
  const raw = clip(value).replace(/^spotify:(track|playlist|album|artist):([0-9a-zA-Z]{10,35})$/,'https://open.spotify.com/$1/$2');
  const url = urlValue(raw.replace(/^(?=(?:www\.|music\.|m\.)?(?:youtube\.com|youtu\.be|soundcloud\.com|on\.soundcloud\.com|open\.spotify\.com)\/)/i,'https://'));
  if (!url) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  if (['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','youtu.be'].includes(url.hostname)) {
    const id = url.hostname === 'youtu.be' ? parts[0] : url.searchParams.get('v') || (['shorts','embed','live'].includes(parts[0]) ? parts[1] : '');
    const list = url.searchParams.get('list');
    if ((url.pathname === '/playlist' || playlist) && /^[\w-]{10,100}$/.test(list || '')) {
      return {platform:'youtube',url:'https://www.youtube.com/playlist?list=' + list,type:'playlist'};
    }
    if (videoId.test(id || '')) return {platform:'youtube',url:'https://www.youtube.com/watch?v=' + id,video:id,type:'track'};
    if(url.hostname!=='youtu.be' && (parts[0]?.startsWith('@') || ['channel','user','c'].includes(parts[0]) && parts[1])) {
      const path=parts.slice(0,parts[0].startsWith('@')?1:2).join('/');
      return {platform:'youtube',url:'https://www.youtube.com/'+path,type:'artist'};
    }
  }
  if (['soundcloud.com','www.soundcloud.com','m.soundcloud.com','on.soundcloud.com','snd.sc'].includes(url.hostname) && parts.length) {
    const short = ['on.soundcloud.com','snd.sc'].includes(url.hostname);
    url.hash = '';
    if (!url.searchParams.has('secret_token')) url.search = '';
    return {platform:'soundcloud',url:url.href,type:short ? 'short' : parts.length === 1 || ['tracks','likes'].includes(parts[1]) ? 'profile' : parts[1] === 'sets' ? 'playlist' : 'track'};
  }
  if (playlist && ['spotify.link','spoti.fi'].includes(url.hostname) && parts.length) return {platform:'spotify',url:url.href,type:'short'};
  if (url.hostname === 'open.spotify.com') {
    const path=parts.filter(p=>!/^intl-[a-z-]+$/i.test(p) && p!=='embed');
    const [type,id]=path[0]==='user' && path[2]==='playlist' ? path.slice(2) : path;
    if (['track','playlist','artist','user','album'].includes(type) && /^[0-9a-zA-Z]{10,35}$/.test(id || '')) {
      return {platform:'spotify',url:'https://open.spotify.com/' + type + '/' + id,spotifyId:id,type};
    }
  }
  return null;
}
function words(text) { return normalize(text).split(' ').filter(x => x.length > 1); }
function coverage(query, candidate) {
  const expected = new Set(words(query));
  const actual = new Set(words(candidate));
  return expected.size ? [...expected].filter(word => actual.has(word)).length / expected.size : 0;
}
export function rank(query, tracks) {
  return [...tracks].sort((a,b) => coverage(query,trackQuery(b)) - coverage(query,trackQuery(a)));
}
export function bestMatch(track, list) {
  const score = other => {
    const song = coverage(track.title,other.title);
    const artist = track.artist ? coverage(track.artist,trackQuery(other)) : 1;
    const length = track.duration && other.duration ? Math.abs(other.duration-track.duration) : 0;
    const variants = /\b(remix|reaction|slowed|sped up|karaoke|cover|live|hours?)\b/i;
    const penalty = variants.test(other.title) && !variants.test(track.title) ? .34 : 0;
    return song*.65 + artist*.35 - penalty - (length > 65 ? .25 : 0);
  };
  const sorted = list.map(item => ({item,score:score(item)})).sort((a,b) => b.score-a.score);
  return sorted[0]?.score >= .67 ? sorted[0].item : null;
}
export async function json(url, signal, timeout = 7000) {
  const limited = AbortSignal.timeout(timeout);
  const response = await fetch(url,{signal:signal ? AbortSignal.any([signal,limited]) : limited});
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}
function appleTrack(t) {
  return {
    id:'apple:' + t.trackId, title:t.trackName, artist:t.artistName, album:t.collectionName, genre:t.primaryGenreName,
    duration:t.trackTimeMillis / 1000, cover:t.artworkUrl100?.replace('100x100','600x600'),
    platform:'apple', preview:t.previewUrl, apple:t.trackViewUrl
  };
}
export async function appleSearch(query, signal, country='') {
  const key = country+'|'+normalize(query);
  if (cache.has(key)) return cache.get(key);
  const params = new URLSearchParams({term:query,media:'music',entity:'song',limit:'42'});
  if(country)params.set('country',country);
  const endpoint='https://itunes.apple.com/search?';
  let payload=await json(endpoint+params,signal).catch(error=>{
    if(!country || signal?.aborted)throw error;
    return {results:[]};
  });
  if(!payload.results?.length && (country || /[а-яё]/i.test(query)) && !signal?.aborted) {
    if(country)params.delete('country');else params.set('country','RU');
    payload=await json(endpoint+params,signal).catch(()=>payload);
  }
  const tracks = [...new Map((payload.results || []).filter(t => t.trackId && t.trackName).map(t => {
    const item = appleTrack(t);
    const seed = catalog.find(c => sameTrack(c,item));
    const enriched = seed ? {...item,...seed} : item;
    return [trackKey(enriched),enriched];
  })).values()];
  const sorted = rank(query,tracks);
  if (cache.size >= 70) cache.delete(cache.keys().next().value);
  cache.set(key,sorted);
  return sorted;
}
export async function providerSearch(platform, query, signal) {
  const args = new URLSearchParams({platform,q:query});
  const result = await json('./api/search?' + args,signal,11000);
  return result.tracks || [];
}
function normalizeVideo(item, kind) {
  const id = kind === 'piped' ? new URL(item.url || '/', 'https://www.youtube.com').searchParams.get('v') : item.videoId;
  if (!videoId.test(id || '') || !item.title || item.isShort || item.duration === -1 || item.liveNow) return null;
  return {id:'youtube:' + id,title:item.title,artist:item.uploaderName || item.uploader || item.author,
    duration:item.duration || item.lengthSeconds || 0,cover:'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg',platform:'youtube',video:id,
    url:'https://www.youtube.com/watch?v=' + id};
}
function liveInstances(kind) {
  return instances.filter(instance => (!kind || kind === instance.kind) && !(cooldowns.get(instance.url) > Date.now()));
}
async function anyInstance(get, signal, preferred, concurrent=false) {
  const active = liveInstances();
  if (!active.length) return [];
  const timeout = 3300;
  const grouped = concurrent ? [[...new Set([preferred,...active].filter(Boolean))]] :
    preferred ? [[preferred],active.filter(x => x !== preferred)] : [active.slice(0,3),active.slice(3)];
  for (const group of grouped) {
    if (!group.length) continue;
    const batch=new AbortController();
    const batchSignal=signal?AbortSignal.any([signal,batch.signal]):batch.signal;
    try {
      return await Promise.any(group.map(async instance => {
        try {
          const data = await get(instance,batchSignal,timeout);
          if (!data.length) throw new Error('Empty');
          return data;
        } catch (err) {
          if (!batchSignal.aborted && err.message !== 'Empty') cooldowns.set(instance.url,Date.now()+150000);
          throw err;
        }
      }));
    } catch { if (signal?.aborted) return []; }
    finally {batch.abort();}
  }
  return [];
}
export async function youtubeSearch(query,signal) {
  const raw = query.trim();
  if (!raw) return [];
  const direct = anyInstance(async (instance,activeSignal,timeout) => {
    const args = new URLSearchParams({q:raw});
    args.set(instance.kind === 'piped' ? 'filter' : 'type',instance.kind === 'piped' ? 'music_songs' : 'video');
    const payload = await json(instance.url + (instance.kind === 'piped' ? '/search?' : '/api/v1/search?') + args,activeSignal,timeout);
    return (Array.isArray(payload) ? payload : payload.items || []).map(item => normalizeVideo(item,instance.kind)).filter(Boolean).slice(0,20).map(track => ({...track,instance}));
  },signal);
  const fallback = providerSearch('youtube',raw,signal).catch(() => []);
  return Promise.any([direct,fallback].map(p => p.then(items => items.length ? items : Promise.reject(new Error('Empty'))))).catch(() => []);
}
export async function soundCloudStream(link,signal,hls=false) {
  if(!/^https:\/\/soundcloud\.com\//.test(link||''))return [];
  const args=new URLSearchParams({url:link});
  if(hls)args.set('hls','1');
  const result=await json('./api/soundcloud/stream?'+args,signal,9000).catch(()=>({}));
  return Object.assign((result.streams||[]).map(item=>item.url).filter(url=>urlValue(url)),{snipped:!!result.snipped});
}
export async function directAudio(id,signal,preferred) {
  if (!videoId.test(id || '')) return [];
  return anyInstance(async (instance,activeSignal,timeout) => {
    const isPiped = instance.kind === 'piped';
    const endpoint = isPiped ? '/streams/' + id : '/api/v1/videos/' + id + '?local=true';
    const data = await json(instance.url + endpoint,activeSignal,timeout);
    const formats = isPiped ? data.audioStreams || [] : (data.adaptiveFormats || []).filter(x => x.type?.startsWith('audio/'));
    return formats.filter(x => urlValue(x.url) && !x.isDrc && !x.isDubbed)
      .sort((a,b) => Number(b.bitrate) - Number(a.bitrate))
      .map(x => x.url).slice(0,3);
  },signal,preferred,true);
}
export async function metadata(link, signal) {
  const encoded = encodeURIComponent(link.url);
  const endpoints = ['https://noembed.com/embed?url=' + encoded];
  if (link.platform === 'spotify') endpoints.push('https://open.spotify.com/oembed?url=' + encoded);
  if (link.platform === 'soundcloud') endpoints.push('https://soundcloud.com/oembed?format=json&url=' + encoded);
  let data = {};
  try { data = await Promise.any(endpoints.map(async url => {
    const result = await json(url,signal,5000);
    if (!result.title || result.error) throw new Error('Metadata unavailable');
    return result;
  })); } catch {}
  const title = clip(data.title);
  const author = clip(data.author_name);
  const suffix = ' by ' + author;
  return {...link,id:link.platform + ':' + (link.video || link.spotifyId || link.url),
    title:(link.platform === 'soundcloud' && author && title.toLowerCase().endsWith(suffix.toLowerCase()) ? title.slice(0,-suffix.length) : title) || (link.platform === 'soundcloud' ? new URL(link.url).pathname.split('/').filter(Boolean).at(-1).replace(/-/g,' ') : platforms[link.platform]),
    artist:author,cover:urlValue(data.thumbnail_url)?.href || (link.video ? 'https://i.ytimg.com/vi/' + link.video + '/hqdefault.jpg' : '')};
}
export async function collectionDetails(link,signal) {
  const args = new URLSearchParams({platform:link.platform,url:link.url});
  return json('./api/collection?' + args,signal,32000);
}
export async function collectionTracks(link,signal) {
  return (await collectionDetails(link,signal)).tracks || [];
}

