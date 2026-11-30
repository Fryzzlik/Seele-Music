import {appleSearch, json, normalize} from './music.js?v=11';

export const blankCatalog = () => ({tracks:[],artists:[],playlists:[],albums:[]});
export const entityLabels={artists:'Исполнители',playlists:'Плейлисты',albums:'Альбомы'};
const memo = new Map();
const artistEntity={artists:'musicArtist',albums:'album'};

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
const platformWeight={soundcloud:.18,youtube:.15,apple:.12,spotify:.19};
function ranked(query,list,kind) {
  const order=new Map();
  return list.map(item=>{
    const offset=order.get(item.platform)||0;
    order.set(item.platform,offset+1);
    const authority=kind==='artists' ? (item.verified?2.4:0)+(item.platform==='apple'?1.6:0)+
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
      const extras=new Map();
      const durations=new Map();
      // Keep the playable link from the best result and fill gaps with catalog metadata.
      pairs.forEach(({item})=>{const fingerprint=worksKey(item);if(fingerprint&&item.platform==='apple')extras.set(fingerprint,item);});
      for(const {item} of pairs) {
        const fingerprint=worksKey(item);
        const previous=durations.get(fingerprint)||[];
        if(seen.has(item.id)||(fingerprint&&previous.some(value=>!value||!item.duration||Math.abs(value-item.duration)<=6)))continue;
        seen.add(item.id);
        if(fingerprint)durations.set(fingerprint,[...previous,item.duration]);
        const candidate=extras.get(fingerprint);
        const matching=candidate && (!item.duration||!candidate.duration||Math.abs(candidate.duration-item.duration)<=6) ? candidate : null;
        const track=matching&&matching!==item ? {...matching,...item,cover:item.cover||matching.cover,
          preview:item.preview||matching.preview,apple:item.apple||matching.apple} : item;
        all.tracks.push(track);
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
function store(key,value) {
  if(memo.size>=95)memo.delete(memo.keys().next().value);
  memo.set(key,{value,until:Date.now()+150000});
  return value;
}
function appleFor(entity,type) {
  if(type==='artists' && entity.artistId && entity.artistName)return {
    id:'apple:artist:'+entity.artistId,catalogId:entity.artistId,title:entity.artistName,platform:'apple',type:'artist',url:entity.artistLinkUrl
  };
  if(type==='albums' && entity.collectionId && entity.collectionName)return {
    id:'apple:album:'+entity.collectionId,catalogId:entity.collectionId,title:entity.collectionName,artist:entity.artistName,count:entity.trackCount,
    cover:entity.artworkUrl100?.replace('100x100','600x600'),url:entity.collectionViewUrl,platform:'apple',type:'album'
  };
  return null;
}
const has = list=>!!list?.length;
function filled(value){return Object.values(value).some(has);}
async function appleEntities(query,type,signal) {
  const url='https://itunes.apple.com/search?'+new URLSearchParams({term:query,media:'music',entity:artistEntity[type],limit:'35'});
  const {results=[]}=await json(url,signal,6700);
  return results.map(result=>appleFor(result,type)).filter(Boolean);
}
function softQuery(query){return query.replace(/\s+[-–—]\s+/g,' ').replace(/[«»“”"]/g,'').replace(/\s+/g,' ').trim();}
export async function searchCatalog(source,type,query,signal) {
  const key=[source,type,query.toLocaleLowerCase('ru')].join('|');
  const previous=memo.get(key);
  if(previous?.until>Date.now())return previous.value;
  let found=blankCatalog();
  if(source==='apple') {
    if(type==='tracks'||type==='all') {
      const relaxed=softQuery(query);
      const initial=await appleSearch(relaxed,signal);
      found.tracks=initial;
      if(!initial.length && relaxed!==query && !signal.aborted)found.tracks=await appleSearch(query,signal);
    } else if(artistEntity[type])found[type]=await appleEntities(query,type,signal);
  } else {
    const term=source==='spotify'?query:softQuery(query)||query;
    const path='./api/search?'+new URLSearchParams({platform:source,type,q:term});
    const payload=await json(path,signal,source==='spotify'?26000:11500);
    found=Object.fromEntries(Object.keys(found).map(key=>[key,Array.isArray(payload[key])?payload[key]:[]]));
  }
  return filled(found)?store(key,found):found;
}
export function searchPlan(source,type) {
  if(source==='all') {
    if(type==='artists')return ['apple','spotify','soundcloud','youtube'];
    if(type==='playlists')return ['spotify','soundcloud','youtube'];
    if(type==='albums')return ['apple','spotify','soundcloud'];
    return ['apple','spotify','soundcloud','youtube'];
  }
  return [source];
}
export function searchQuery(query) {
  return String(query||'').normalize('NFKC').replace(/\s+/g,' ').trim().slice(0,160);
}

