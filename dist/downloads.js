import {alternateAudioTrack,bestMatch,creditedSoundtrack,directAudio,normalize,providerSearch,readLink,trackKey,trackQuery,youtubeSearch} from './music-208.js';
import {communityAudioUrl,isCommunityCover} from './community.js?v=2';
import {savedDownload,saveDownloadedCover,saveDownloadedTrack} from './local-files.js?v=8';

const maxBytes=48*1024*1024;
// The same recordings may be listed under a different artist or uploader.
const verifiedAlternates=new Map([
  ['tuman|sektor gaza',[{soundcloud:'nikita_koz/zy8lnlfg20h0',duration:221}]],
  ['юра юра|эмпи',[{soundcloud:'everlov3d/cupsize-yura-yura',duration:129}]],
  ['ты любишь танцевать|эмпи',[{soundcloud:'everlov3d/cupsize-ty-lyubish-tanczevat-3',duration:146}]],
  ['devil town|robbie',[{video:'KvaxYUfGHnk',duration:180},{video:'SBWQ2vVH43g',duration:271}]],
  ['ищет|wh1tek3d',[{soundcloud:'kn1gsw0rd/ishchet',duration:144}]],
  ['kiskis|zhanulka',[{video:'hzJOTrmb4m8',duration:171},{video:'vKnFwBsYW2U',duration:184}]],
  ['высокий градус|эмпи',[{soundcloud:'everlov3d/cupsize-vysokiy-gradus',duration:153}]],
  ['рыжая давалка|кащенко',[{video:'Vw8_pZmB9VY',duration:97}]]
].map(([label,sources])=>{
  const [title,artist]=label.split('|');
  return [trackKey({title,artist}),sources];
}));
function knownDownloadAlternates(track) {
  return (verifiedAlternates.get(trackKey(track))||[])
    .filter(({duration})=>!track.duration || track.duration<=35 || Math.abs(track.duration-duration)<=15)
    .sort((a,b)=>Math.abs(a.duration-track.duration)-Math.abs(b.duration-track.duration))
    .flatMap(item=>downloadSources({video:item.video,
      soundcloud:item.soundcloud?'https://soundcloud.com/'+item.soundcloud:undefined}));
}

export const canDownload=track=>!!track && (track.platform==='seele'?!!communityAudioUrl(track):
  track.platform!=='file' && (downloadSources(track).length>0 || !!(track.title && track.artist)));

async function findDownloadSources(track,signal) {
  const selected=alternateAudioTrack(track);
  const title=selected.platform==='spotify'?selected.title
    .replace(/\s+-\s+(?:\d{4}\s+)?(?:remastered?|remaster|album version|single version)(?:\s+\d{4})?$/i,'').trim():selected.title;
  const lookupTrack={...selected,title};
  if(signal.aborted || !lookupTrack.title || !lookupTrack.artist)return [];
  const query=trackQuery(lookupTrack);
  const lookup=AbortSignal.any([signal,AbortSignal.timeout(6000)]);
  const soundtrack=creditedSoundtrack(track);
  const [soundcloud,youtube]=await Promise.all([
    providerSearch('soundcloud',soundtrack||query,lookup).catch(()=>[]),providerSearch('youtube',query,lookup).catch(()=>[])
  ]);
  const match=items=>bestMatch(lookupTrack,items.filter(item=>!track.duration || !item.duration || Math.abs(track.duration-item.duration)<=15));
  const candidateLinks=(items,source)=>{
    const remaining=[...items], links=[];
    while(links.length<2 && remaining.length) {
      const matchTrack=match(remaining);
      if(!matchTrack)break;
      remaining.splice(remaining.indexOf(matchTrack),1);
      const link=downloadSources(source==='soundcloud'?{soundcloud:matchTrack.url}:{video:matchTrack.video})[0];
      if(link && !links.some(item=>item.url===link.url))links.push({...link,cover:matchTrack.cover});
    }
    return links;
  };
  const videoLinks=items=>candidateLinks(items.map(item=>{
    const normalized=alternateAudioTrack(item);
    // A track may be credited as "Artist - Topic" in the YouTube catalogue.
    if(normalize(normalized.artist).endsWith(' topic'))return {...normalized,artist:normalized.artist.replace(/\s*-\s*Topic$/i,'')};
    return normalized;
  }),'youtube');
  const videos=videoLinks(youtube);
  if(!videos.length && !signal.aborted) {
    const direct=await youtubeSearch(query,AbortSignal.any([signal,AbortSignal.timeout(4500)])).catch(()=>[]);
    videos.push(...videoLinks(direct));
  }
  const audio=soundtrack
    ? soundcloud.filter(item=>item.duration>35 && normalize(item.title)===normalize(soundtrack)).slice(0,3)
      .flatMap(item=>downloadSources({soundcloud:item.url}).map(source=>({...source,cover:item.cover})))
    : candidateLinks(soundcloud,'soundcloud');
  return [...audio,...videos];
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

async function fetchMedia(url,signal,{timeout,limit,types,headers}) {
  const response=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(timeout)]),referrerPolicy:'no-referrer',headers});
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

export async function fetchSoundCloudAudio(link,signal) {
  const source=readLink(link);
  if(source?.platform!=='soundcloud' || source.type!=='track')return null;
  const path='./api/soundcloud/download?'+new URLSearchParams({url:source.url});
  const audio=await fetchMedia(path,signal,{
    timeout:8000,limit:maxBytes,types:/^audio\/(?:mpeg|mp3|mp4|aac|x-m4a)$/i
  });
  return audio.blob;
}

async function downloadCover(track,source,signal) {
  const candidates=new Set([track.cover,source?.cover,source?.video && 'https://i.ytimg.com/vi/'+source.video+'/hqdefault.jpg']);
  const communityUrl=communityAudioUrl(track);
  if(communityUrl)candidates.add(communityUrl.replace(/\/audio$/,'/cover'));
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(8000)]);
  for(const candidate of candidates) {
    if(deadline.aborted)break;
    if(!candidate)continue;
    let url;
    try {url=new URL(candidate,location.href);} catch {continue;}
    if(url.origin===location.origin) {
      if(!/^\/assets\/cover-[0-4]\.jpg$/.test(url.pathname) && !(communityUrl && isCommunityCover(url.pathname+url.search)))continue;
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
      if(source.platform==='youtube' && globalThis.SeeleNative?.hasYoutubeDownload?.() &&
        await save('/__seele_native_audio__/'+source.video,source,{timeout:112000,headers:{'X-Seele-Download':'1'}}))return true;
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
      if(source.platform==='soundcloud') {
        if(await save('./api/soundcloud/download?'+new URLSearchParams({url:source.url}),source))return true;
        continue;
      }
      const formats={preferMp4:!document.createElement('audio').canPlayType('audio/webm; codecs="opus"')};
      const urls=await directAudio(source.video,signal,track.instance,formats);
      for(const url of urls)if(await save(url,source))return true;
      if(urls.instanceUrl && !signal.aborted) {
        const backups=await directAudio(source.video,signal,null,{...formats,excludeInstance:urls.instanceUrl});
        for(const url of backups)if(!urls.includes(url) && await save(url,source))return true;
      }
    }
    return false;
  }
  async function save(url,source,options) {
    let audio;
    try {audio=await fetchMedia(url,signal,{timeout:60000,...options,limit:maxBytes,types:/^audio\//i});}
    catch {signal.throwIfAborted();return false;}
    return saveDownloadedTrack(track,key,audio.blob,await downloadCover(track,source,signal),signal,
      (url.startsWith('./api/soundcloud/download?') || url.startsWith('/__seele_native_audio__/'))?audio.duration:0);
  }
  if(track.platform==='seele')return await save(communityAudioUrl(track))?'downloaded':'unavailable';
  if(await trySources(sources) || await trySources(knownDownloadAlternates(track)) || await trySources(await findDownloadSources(track,signal)))return 'downloaded';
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
    for(const [key,until] of JSON.parse(localStorage.getItem(storageKey+'.retries-v5')||'[]')) {
      if(typeof key==='string' && Number.isFinite(until) && until>Date.now())retries.set(key,until);
    }
  } catch {}
  const write=(key,value)=>{try {localStorage.setItem(key,value);} catch {}};
  const saveExcluded=()=>write(storageKey+'.excluded',JSON.stringify([...excluded]));
  const saveRetries=()=>write(storageKey+'.retries-v5',JSON.stringify([...retries].filter(([,until])=>until>Date.now()).slice(-2000)));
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
        retries.set(key,Date.now()+86400000);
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
    skip(...keys) {
      for(const key of keys)if(key)excluded.add(key);
      saveExcluded();
      if(running && keys.includes(running.key))running.controller.abort();
    },
    // После «Удалить все скачанные»: ни удалённое, ни нынешние лайки сами больше не скачиваются, только по кнопке.
    skipAll(keys) {
      for(const key of keys)if(key)excluded.add(key);
      for(const track of getLikes())if(canDownload(track))excluded.add(trackKey(track));
      saveExcluded();
      return pause();
    }
  };
}
