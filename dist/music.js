export const platforms = {
  all: 'Везде', youtube: 'YouTube Music', soundcloud: 'SoundCloud', spotify: 'Spotify', seele: 'Seele'
};
const instances = [
  {kind:'piped',url:'https://pipedapi.kavin.rocks'},
  {kind:'piped',url:'https://pipedapi.adminforge.de'},
  {kind:'piped',url:'https://pipedapi.leptons.xyz'},
  {kind:'invidious',url:'https://inv.nadeko.net'},
  {kind:'invidious',url:'https://invidious.nerdvpn.de'},
  {kind:'invidious',url:'https://yewtu.be'}
];
const searchCooldowns = new Map();
const audioCooldowns = new Map();
const clip = value => String(value ?? '').trim().slice(0,220);
const videoId = /^[\w-]{11}$/;
export const normalize = value => clip(value).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const trackKey = track => {
  if(track?.platform==='seele' && track.id?.startsWith('seele:'))return track.id;
  const title = normalize(track?.title);
  const artist = normalize(track?.artist);
  return title ? title + '|' + artist : track?.id || '';
};
export const sameTrack = (a, b) => a && b && (a.id === b.id || trackKey(a) === trackKey(b));
export const trackQuery = track => [track.artist, track.title].filter(Boolean).join(' - ');
export function creditedSoundtrack(track) {
  if(track.platform!=='youtube' && !videoId.test(track.video||''))return '';
  const credit=String(track.title||'').match(/(?:^|[|;])\s*(?:song(?:\s+name)?|music|track|песня|трек)\s*[:：]\s*([^|#\n]+)/iu);
  const title=credit?.[1].normalize('NFKC').trim().replace(/\s*[-–—]\s*$/u,'')||'';
  const distinctive=normalize(title).replace(/\b(?:super|ultra|slowed|sped|up|reverb|remix|version|extended)\b/g,'').trim();
  return distinctive.split(/\s+/).length>=2?title:'';
}
export function alternateAudioTrack(track) {
  if(!videoId.test(track.video||''))return track;
  const title=track.title.replace(/\s*[[(](?:official(?: music)? (?:video|audio)|music video|lyrics?(?: video)?|visualizer)[\])]\s*$/i,'').trim();
  const parts=title.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  const artist=track.artist?.replace(/\s*[-–—]\s*Topic\s*$/i,'').trim()||'';
  const version=/^(?:(?:super|ultra|extra|slightly)\s+)?(?:slowed|sped up|nightcore|instrumental|radio edit|extended|remaster(?:ed)?|live|acoustic|remix)\b/i;
  if(parts && version.test(parts[2]))return {...track,artist,title};
  return parts?{...track,artist:parts[1],title:parts[2]}:{...track,artist,title};
}
export function sameRecording(track,candidate) {
  const a=alternateAudioTrack(track), b=alternateAudioTrack(candidate);
  const title=normalize(a.title);
  if(!title || title!==normalize(b.title))return false;
  if(a.duration>0 && b.duration>0 && Math.abs(a.duration-b.duration)>18)return false;
  const artists=credit=>String(credit||'').replace(/\s*[-–—]\s*Topic\s*$/i,'')
    .split(/\s+(?:feat\.?|ft\.?|with|and|&|x)\s+|\s*[,;&]\s*/i).map(normalize).filter(Boolean);
  if(normalize(a.artist) && normalize(a.artist)===normalize(b.artist))return true;
  const credited=new Set(artists(a.artist));
  return artists(b.artist).some(artist=>credited.has(artist));
}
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
function retiredMusicUrl(value) {
  const host = typeof value === 'string' && value.includes('.') ? urlValue(value)?.hostname : '';
  return /(?:^|\.)(?:apple\.com|mzstatic\.com)$/.test(host || '');
}
export function supportedTrack(track) {
  if (!track) return null;
  if(track.platform==='seele')return track.playPlatform && track.playPlatform!=='seele'?{...track,playPlatform:'seele'}:track;
  const retiredSource = track.platform === 'apple' || track.id?.startsWith('apple:') || retiredMusicUrl(track.url);
  const retiredCover = retiredMusicUrl(track.cover);
  const retiredPreview = retiredMusicUrl(track.preview);
  if (!retiredSource && !retiredCover && !retiredPreview && !track.apple && track.playPlatform !== 'apple') return track;
  const clean = {...track};
  delete clean.apple;
  if (retiredCover) delete clean.cover;
  if (retiredPreview) delete clean.preview;
  if (clean.playPlatform === 'apple') delete clean.playPlatform;
  if (!retiredSource) return clean;
  const backupVideo = videoId.test(track.video || '') ? 'https://www.youtube.com/watch?v=' + track.video : '';
  const link = [track.url,track.soundcloud,track.spotify,backupVideo].map(value=>readLink(value))
    .find(item=>item?.type==='track' || item?.type==='short');
  if (!link) return null;
  return {...clean,...link};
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
async function anyInstance(get, signal, preferred, concurrent=false, excludeInstance) {
  const cooldowns=concurrent?audioCooldowns:searchCooldowns;
  const active=instances.filter(instance=>instance.url!==excludeInstance && !(cooldowns.get(instance.url)>Date.now()));
  if (!active.length) return [];
  preferred=active.find(instance=>instance.url===preferred?.url);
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
  const streams=(result.streams||[]).filter(item=>urlValue(item?.url))
    .map(item=>({url:item.url,hls:item.hls===true}));
  return Object.assign(streams,{snipped:!!result.snipped,widget:result.widget===true});
}
export async function directAudio(id,signal,preferred,{preferMp4=false,requireMp4=false,excludeInstance}={}) {
  if (!videoId.test(id || '')) return [];
  return anyInstance(async (instance,activeSignal,timeout) => {
    const isPiped = instance.kind === 'piped';
    const endpoint = isPiped ? '/streams/' + id : '/api/v1/videos/' + id + '?local=true';
    const data = await json(instance.url + endpoint,activeSignal,timeout);
    const formats = isPiped ? data.audioStreams || [] : (data.adaptiveFormats || []).filter(x => x.type?.startsWith('audio/'));
    const mp4 = format => /audio\/(?:mp4|aac)|\bm4a\b/i.test(format.mimeType || format.type || format.format || '');
    const urls=formats.filter(x => urlValue(x.url) && !x.isDrc && !x.isDubbed && (!requireMp4 || mp4(x)))
      .sort((a,b) => (preferMp4 ? Number(mp4(b))-Number(mp4(a)) : 0) || Number(b.bitrate) - Number(a.bitrate))
      .map(x => x.url);
    return Object.assign([...new Set(urls)].slice(0,3),{instanceUrl:instance.url});
  },signal,preferred,true,excludeInstance);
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

