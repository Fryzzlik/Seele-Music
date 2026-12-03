import {bestMatch,directAudio,providerSearch,readLink,trackKey,trackQuery,youtubeSearch} from './music.js?v=13';
import {savedDownload,saveDownloadedCover,saveDownloadedTrack} from './local-files.js?v=4';

const maxBytes=48*1024*1024;
export const canDownload=track=>!!track && track.platform!=='file' && (downloadSources(track).length>0 || !!(track.title && track.artist));

async function findDownloadSources(track,signal) {
  if(signal.aborted || !track.title || !track.artist)return [];
  const query=trackQuery(track);
  const lookup=AbortSignal.any([signal,AbortSignal.timeout(6000)]);
  const [soundcloud,youtube]=await Promise.all([
    providerSearch('soundcloud',query,lookup).catch(()=>[]),youtubeSearch(query,lookup).catch(()=>[])
  ]);
  const match=items=>bestMatch(track,items.filter(item=>!track.duration || !item.duration || Math.abs(track.duration-item.duration)<=15));
  const sc=match(soundcloud), yt=match(youtube);
  return downloadSources({soundcloud:sc?.url,video:yt?.video}).map(link=>({...link,cover:link.platform==='soundcloud'?sc?.cover:yt?.cover}));
}

export function downloadSources(track) {
  if(!track || track.platform==='file')return [];
  const video=/^[\w-]{11}$/.test(track.video||'')?'https://www.youtube.com/watch?v='+track.video:'';
  const links=[track.soundcloud,track.url,video].map(value=>readLink(value))
    .filter(link=>link?.type==='track' && ['soundcloud','youtube'].includes(link.platform));
  const soundcloud=links.find(link=>link.platform==='soundcloud' && !new URL(link.url).search);
  if(soundcloud)soundcloud.url='https://soundcloud.com'+new URL(soundcloud.url).pathname;
  const youtube=links.find(link=>link.platform==='youtube');
  return [soundcloud,youtube].filter(Boolean);
}

async function fetchMedia(url,signal,{timeout,limit,types}) {
  const response=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(timeout)]),referrerPolicy:'no-referrer'});
  const type=(response.headers.get('Content-Type')||'').split(';')[0];
  if(response.status!==200 || !types.test(type) || !response.body || Number(response.headers.get('Content-Length'))>limit) {
    await response.body?.cancel();
    throw new Error('media_unavailable');
  }
  const reader=response.body.getReader(), chunks=[];
  let bytes=0;
  try {
    for(;;) {
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>limit) {
        await reader.cancel();
        throw new Error('media_too_large');
      }
      chunks.push(value);
    }
  } finally {reader.releaseLock();}
  if(!bytes)throw new Error('media_unavailable');
  return {blob:new Blob(chunks,{type}),duration:Number(response.headers.get('X-Seele-Audio-Duration'))||0};
}

async function downloadCover(track,source,signal) {
  const candidates=new Set([track.cover,source?.cover,source?.video && 'https://i.ytimg.com/vi/'+source.video+'/hqdefault.jpg']);
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(8000)]);
  for(const candidate of candidates) {
    if(deadline.aborted)break;
    if(!candidate)continue;
    let url;
    try {url=new URL(candidate,location.href);} catch {continue;}
    if(url.origin===location.origin) {
      if(!/^\/assets\/cover-[0-4]\.jpg$/.test(url.pathname))continue;
    } else {
      if(url.protocol!=='https:' || url.username || url.password)continue;
      url='/api/cover?'+new URLSearchParams({u:url.href});
    }
    try {return (await fetchMedia(url,deadline,{timeout:4500,limit:2*1024*1024,types:/^image\/(?:jpe?g|png|webp|gif|avif)$/i})).blob;}
    catch {signal.throwIfAborted();}
  }
  return null;
}

export async function downloadTrack(track,signal) {
  if(!canDownload(track))return 'unavailable';
  const key=trackKey(track);
  const sources=downloadSources(track);
  const saved=await savedDownload(key);
  if(saved) {
    if(!saved.hasCover && await saveDownloadedCover(key,await downloadCover(track,sources.find(source=>source.video),signal),signal))return 'covered';
    return 'saved';
  }
  const tried=new Set();
  async function trySources(sources) {
    for(const source of sources) {
      signal.throwIfAborted();
      if(tried.has(source.url))continue;
      tried.add(source.url);
      const native=globalThis.seeleDesktop?.prepareAudio;
      if(native) {
        const deadline=AbortSignal.any([signal,AbortSignal.timeout(12000)]);
        let cancel;
        try {
          const stopped=new Promise(resolve=>{cancel=()=>resolve(null);deadline.addEventListener('abort',cancel,{once:true});});
          const url=await Promise.race([native({source:source.platform,url:source.url,video:source.video,duration:track.duration}),stopped]);
          if(/^seele-audio:\/\/media\/stream\/[a-f0-9]{48}\/[a-f0-9]{40}$/.test(url||'') && await save(url,source))return true;
        } catch {signal.throwIfAborted();}
        finally {deadline.removeEventListener('abort',cancel);}
      }
      const urls=source.platform==='soundcloud'
        ? ['./api/soundcloud/download?'+new URLSearchParams({url:source.url})]
        : await directAudio(source.video,signal,track.instance);
      for(const url of urls)if(await save(url,source))return true;
    }
    return false;
  }
  async function save(url,source) {
    let audio;
    try {audio=await fetchMedia(url,signal,{timeout:60000,limit:maxBytes,types:/^audio\//i});}
    catch {signal.throwIfAborted();return false;}
    return saveDownloadedTrack(track,key,audio.blob,await downloadCover(track,source,signal),signal,
      url.startsWith('./api/soundcloud/download?')?audio.duration:0);
  }
  if(await trySources(sources) || await trySources(await findDownloadSources(track,signal)))return 'downloaded';
  signal.throwIfAborted();
  return 'unavailable';
}

export function createAutoDownloads({getLikes,storageKey,ready,onSaved}) {
  const retries=new Map();
  const checked=new Set();
  let enabled=true, excluded=new Set(), previousLikes=new Set(), running=null, timer;
  try {
    enabled=localStorage.getItem(storageKey)!=='off';
    excluded=new Set(JSON.parse(localStorage.getItem(storageKey+'.excluded')||'[]'));
    for(const [key,until] of JSON.parse(localStorage.getItem(storageKey+'.retries')||'[]')) {
      if(typeof key==='string' && Number.isFinite(until) && until>Date.now())retries.set(key,until);
    }
  } catch {}
  const write=(key,value)=>{try {localStorage.setItem(key,value);} catch {}};
  const saveExcluded=()=>write(storageKey+'.excluded',JSON.stringify([...excluded]));
  const saveRetries=()=>write(storageKey+'.retries',JSON.stringify([...retries].filter(([,until])=>until>Date.now()).slice(-2000)));
  function schedule(delay=300) {
    clearTimeout(timer);
    if(enabled && ready() && !running)timer=setTimeout(run,delay);
  }
  function sync() {
    const liked=new Set(getLikes().filter(canDownload).map(trackKey));
    const removed=[...excluded].filter(key=>previousLikes.has(key) && !liked.has(key));
    const expired=[...retries.keys()].filter(key=>previousLikes.has(key) && !liked.has(key));
    previousLikes=liked;
    for(const key of removed)excluded.delete(key);
    if(removed.length)saveExcluded();
    for(const key of checked)if(!liked.has(key))checked.delete(key);
    for(const key of expired)retries.delete(key);
    if(expired.length)saveRetries();
    if(running && !liked.has(running.key))running.controller.abort();
    schedule();
  }
  function run() {
    if(!enabled || !ready() || running)return;
    let next=Infinity;
    const track=getLikes().find(track=>{
      if(!canDownload(track))return false;
      const key=trackKey(track);
      if(excluded.has(key) || checked.has(key))return false;
      const retry=retries.get(key)||0;
      if(retry>Date.now()){next=Math.min(next,retry);return false;}
      return true;
    });
    if(!track){if(Number.isFinite(next))schedule(Math.max(1000,next-Date.now()));return;}
    const key=trackKey(track), controller=new AbortController();
    const job=downloadTrack(track,controller.signal).then(result=>{
      if(result==='unavailable') {
        retries.set(key,Date.now()+3*60*60*1000);
        saveRetries();
      } else {
        if(retries.delete(key))saveRetries();
        checked.add(key);
        if(result==='downloaded' || result==='covered')onSaved();
      }
    }).catch(()=>{if(!controller.signal.aborted)retries.set(key,Date.now()+15*60*1000);}).finally(()=>{
      running=null;
      schedule();
    });
    running={key,controller,job};
  }
  function pause() {clearTimeout(timer);running?.controller.abort();return running?.job;}
  return {
    enabled:()=>enabled,
    sync,
    pause,
    toggle() {
      enabled=!enabled;
      write(storageKey,enabled?'on':'off');
      if(!enabled)pause();
      else {retries.clear();saveRetries();sync();}
    },
    skip(key) {
      if(!key)return;
      excluded.add(key);
      saveExcluded();
      if(running?.key===key)running.controller.abort();
    }
  };
}
