import {json, normalize, supportedTrack} from './music.js?v=13';

export const blankCatalog = () => ({tracks:[],artists:[],playlists:[],albums:[]});
export const entityLabels={artists:'Исполнители',playlists:'Плейлисты',albums:'Альбомы'};
const memo = new Map();
const sources=['spotify','soundcloud','youtube','seele'];

const noise = /\b(?:official(?: music)? video|official audio|lyric video|lyrics|visualizer|hd|4k)\b|официальное видео|официальный клип/gi;
function comparable(t) {
  return normalize(t).replace(noise,' ').replace(/\s+/g,' ').trim();
}
function words(t) {
  return [...new Set(comparable(t).split(' ').filter(Boolean))];
}
function credits(t) {
  return comparable(t).replace(/\s+(?:topic|official|vevo)$/,'').trim();
}
function songTitle(track) {
  let title=comparable(String(track.title||'').replace(/\([^()]*\btgk\b[^()]*\)/gi,''));
  const artist=credits(track.artist);
  if(artist && title.startsWith(artist+' '))title=title.slice(artist.length+1);
  return title;
}
function worksKey(track) {
  if(track.platform==='seele')return '';
  let artist=credits(track.artist);
  let title=songTitle(track);
  if(['soundcloud','youtube'].includes(track.platform)) {
    const match=String(track.title||'').match(/^([^–—-]{1,60}?)\s+[-–—]\s+(.+)$/);
    if(match) {
      artist=credits(match[1]);
      title=songTitle({...track,title:match[2],artist});
    }
  }
  return artist&&title ? artist+'|'+title : '';
}
function rankScore(query,item) {
  const q=comparable(query);
  const title=comparable(item.title);
  const song=songTitle(item);
  const artist=credits(item.artist);
  const expanded=[title,artist,song].filter(Boolean).join(' ');
  const list=words(expanded);
  const expected=words(q);
  const matched=expected.reduce((n,word)=>n+(list.includes(word)?1:list.some(x=>word.length>=3&&x.startsWith(word))?.61:0),0);
  let result=(expected.length?matched/expected.length:0)*10;
  if(q===title||q===song)result+=14;
  else if(q===artist)result+=12;
  else if(q===artist+' '+song||q===song+' '+artist)result+=15;
  else if(title.includes(q) || artist.includes(q))result+=6;
  else if(expanded.includes(q))result+=4;
  if(/\b(?:cover|remix|sped up|karaoke|reaction|live)\b/i.test(item.title) && !/\b(?:cover|remix|sped up|karaoke|reaction|live)\b/i.test(query))result-=2.6;
  return result;
}
const platformWeight={soundcloud:.18,youtube:.15,spotify:.19};
function ranked(query,list,kind) {
  const order=new Map();
  return list.map(item=>{
    const offset=order.get(item.platform)||0;
    order.set(item.platform,offset+1);
    const authority=kind==='artists' ? (item.verified?2.4:0)+
      Math.min(1.75,Math.log10((item.followers||0)+1)*.28)+(item.platform==='soundcloud'&&item.count===0?-1:0) : 0;
    return {item,score:rankScore(query,item)+(platformWeight[item.platform]||0)+authority-offset*.07};
  }).sort((a,b)=>b.score-a.score||a.item.id.localeCompare(b.item.id));
}
export function combineSearch(results,query) {
  const all=blankCatalog();
  for(const key of Object.keys(all)) {
    const seen=new Set();
    const pairs=ranked(query,results.flatMap(item=>item[key]||[]),key);
    if(key==='tracks') {
      const durations=new Map();
      for(const {item} of pairs) {
        const fingerprint=worksKey(item);
        const previous=durations.get(fingerprint)||[];
        if(seen.has(item.id)||(fingerprint&&previous.some(value=>!value||!item.duration||Math.abs(value-item.duration)<=6)))continue;
        seen.add(item.id);
        if(fingerprint)durations.set(fingerprint,[...previous,item.duration]);
        all.tracks.push(item);
      }
    } else {
      for(const {item} of pairs) {
        const samePlaylist=key==='playlists'&&item.artist ? [item.platform,comparable(item.title),comparable(item.artist),item.count||''].join('|') : '';
        if(!item.title||seen.has(item.id)||samePlaylist&&seen.has(samePlaylist))continue;
        seen.add(item.id);
        if(samePlaylist)seen.add(samePlaylist);
        all[key].push(item);
      }
    }
  }
  return all;
}
function store(key,value,ttl=150000) {
  if(memo.size>=95)memo.delete(memo.keys().next().value);
  memo.set(key,{value,until:Date.now()+ttl});
  return value;
}
const has = list=>!!list?.length;
function filled(value){return Object.values(value).some(has);}
function softQuery(query){return query.replace(/\s+[-–—]\s+/g,' ').replace(/[«»“”"]/g,'').replace(/\s+/g,' ').trim();}
const memoKey=(source,type,query)=>[source,type,query.toLocaleLowerCase('ru')].join('|');
function searchResults(payload,source,key) {
  const found=blankCatalog();
  for(const name of Object.keys(found)) {
    if(Array.isArray(payload?.[name]))found[name]=name==='tracks'
      ? payload[name].map(supportedTrack).filter(Boolean)
      : payload[name].filter(item=>sources.includes(item.platform));
  }
  return source==='seele'?found:store(key,found,filled(found)?150000:12000);
}
export async function searchCatalog(source,type,query,signal) {
  if(!sources.includes(source))return blankCatalog();
  const key=memoKey(source,type,query);
  const previous=memo.get(key);
  if(previous?.until>Date.now())return previous.value;
  const term=source==='spotify'?query:softQuery(query)||query;
  const path=(source==='seele'?'/api/community/search?':'./api/search?')+new URLSearchParams({platform:source,type,q:term});
  const payload=await json(path,signal,source==='spotify'?26000:11500);
  return searchResults(payload,source,key);
}
export async function searchCatalogGroup(plan,type,query,signal) {
  const results=new Map();
  const pending=plan.filter(source=>{
    const cached=memo.get(memoKey(source,type,query));
    if(!cached || cached.until<=Date.now())return true;
    results.set(source,cached.value);
    return false;
  });
  if(pending.length===1) {
    const source=pending[0];
    results.set(source,await searchCatalog(source,type,query,signal).catch(()=>null));
  } else if(pending.length>1) {
    const path='/api/search?'+new URLSearchParams({sources:pending.join(','),type,q:softQuery(query)||query});
    const payload=await json(path,signal,11500).catch(()=>null);
    for(const source of pending) {
      const value=payload?.results?.[source];
      results.set(source,value?searchResults(value,source,memoKey(source,type,query)):null);
    }
  }
  return results;
}
export function searchPlan(source,type) {
  if(source==='all')return type==='albums'?sources.slice(0,2):type==='artists'?sources.slice(0,3):[...sources];
  return sources.includes(source)?[source]:[];
}
export function searchQuery(query) {
  return String(query||'').normalize('NFKC').replace(/\s+/g,' ').trim().slice(0,160);
}

