import {normalize} from './music.js?v=13';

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

