import {json, normalize} from './music.js?v=11';

const origin = 'https://itunes.apple.com/';
const cache = new Map();
export const searchTypes = {all:'Всё',tracks:'Треки',albums:'Альбомы',artists:'Исполнители',playlists:'Плейлисты'};
export function groupedTracks(list,key) {
  const items = new Map();
  for (const track of list) {
    const label = key === 'albums' ? track.album : track.artist;
    if (!label) continue;
    const id = normalize(label)+(key === 'albums' ? '|' + normalize(track.artist) : '');
    const item = items.get(id) || {id,title:label,detail:key === 'albums' ? track.artist || '' : '',tracks:[]};
    item.tracks.push(track);
    items.set(id,item);
  }
  return [...items.values()];
}
export function recentQuery(list,query) {
  const name=query.trim().slice(0,180);
  if(!name)return list;
  const key=name.toLocaleLowerCase('ru');
  return [name,...list.filter(item=>item.toLocaleLowerCase('ru')!==key)].slice(0,16);
}
export async function recentAlbums(artist) {
  const key=normalize(artist);
  if(cache.has(key))return cache.get(key);
  const endpoint=new URL('search',origin);
  endpoint.search=new URLSearchParams({term:artist,media:'music',entity:'album',attribute:'artistTerm',limit:'20'});
  const {results=[]}=await json(endpoint.href);
  const albums=results.filter(a=>a.collectionId && a.collectionName && normalize(a.artistName)===key)
    .slice().sort((a,b)=>Date.parse(b.releaseDate||0)-Date.parse(a.releaseDate||0))
    .map(a=>({collectionId:a.collectionId,title:a.collectionName,artist:a.artistName,cover:a.artworkUrl100?.replace('100x100','600x600'),date:a.releaseDate}));
  if(cache.size>30)cache.delete(cache.keys().next().value);
  cache.set(key,albums);
  return albums;
}
export async function albumSongs(id,signal) {
  const endpoint=new URL('lookup',origin);
  endpoint.search=new URLSearchParams({id:String(id),media:'music',entity:'song',limit:'45'});
  const {results=[]}=await json(endpoint.href,signal);
  return results.filter(t=>t.trackId&&t.trackName).map(t=>({
    id:'apple:'+t.trackId,title:t.trackName,artist:t.artistName,album:t.collectionName,genre:t.primaryGenreName,
    duration:t.trackTimeMillis/1000,cover:t.artworkUrl100?.replace('100x100','600x600'),
    platform:'apple',preview:t.previewUrl,apple:t.trackViewUrl
  }));
}

