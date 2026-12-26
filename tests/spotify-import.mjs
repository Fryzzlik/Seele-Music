// Перенос из Spotify: архив с лайками и плейлистами, таблицы CSV, битые и чужие файлы.
import assert from 'node:assert/strict';
import {deflateRawSync} from 'node:zlib';
import {csvRows,readSpotifyFiles} from '../dist/spotify-import.js';
const id=number=>String(number).padStart(22,'A');
const uri=number=>'spotify:track:'+id(number);
export function zip(files) {
  const parts=[], list=[];
  let offset=0;
  for(const [name,text,store] of files) {
    const title=Buffer.from(name), raw=Buffer.from(text), body=store?raw:deflateRawSync(raw);
    const local=Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(store?0:8,8);local.writeUInt32LE(body.length,18);local.writeUInt32LE(raw.length,22);local.writeUInt16LE(title.length,26);
    const entry=Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50,0);entry.writeUInt16LE(store?0:8,10);entry.writeUInt32LE(body.length,20);entry.writeUInt32LE(raw.length,24);entry.writeUInt16LE(title.length,28);entry.writeUInt32LE(offset,42);
    parts.push(local,title,body);list.push(entry,title);offset+=30+title.length+body.length;
  }
  const directory=Buffer.concat(list), end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...parts,directory,end]);
}
const library=JSON.stringify({tracks:Array.from({length:3000},(_,i)=>({artist:'Артист '+i,album:'Альбом',track:'Песня '+i,uri:uri(i)})),albums:[]});
const song=number=>({track:{trackName:'Песня '+number,artistName:'Артист',albumName:'А',trackUri:uri(number)},episode:null,localTrack:null,addedDate:'2024-01-01'});
const playlists=JSON.stringify({playlists:[
  {name:'Дорога',items:[song(1),song(2),song(1),{track:null,episode:null,localTrack:{uri:'spotify:local:a:b:c:1'}},{track:null,episode:{episodeName:'x'},localTrack:null}]},
  {name:'Пустой',items:[]}]});
const file=(name,content)=>new File([content],name);
const archive=file('my_spotify_data.zip',zip([['Spotify Account Data/YourLibrary.json',library],['Spotify Account Data/Playlist1.json',playlists,true],
  ['__MACOSX/._Playlist1.json','мусор'],['Spotify Account Data/Payments.json','{"card":1}']]));
let lists=await readSpotifyFiles([archive]);
assert.deepEqual(lists.map(list=>[list.name,list.likes,list.tracks.length,list.skipped]),[['',true,3000,0],['Дорога',false,2,1]]);
assert.deepEqual(lists[1].tracks[0],{id:'spotify:'+id(1),title:'Песня 1',artist:'Артист',album:'А',platform:'spotify',url:'https://open.spotify.com/track/'+id(1)});
// Распакованный архив: те же файлы по отдельности.
lists=await readSpotifyFiles([file('YourLibrary.json',library),file('Playlist1.json',playlists)]);
assert.deepEqual(lists.map(list=>list.tracks.length),[3000,2]);
// Таблицы: запятые и переносы внутри кавычек, несколько исполнителей, плейлист из имени файла.
assert.deepEqual(csvRows('a,"б, ""в""\nг"\r\n1,2'),[['a','б, "в"\nг'],['1','2']]);
const table='\uFEFF"Track URI","Track Name","Album Name","Artist Name(s)","Duration (ms)"\n"'+uri(5)+'","Раз, два","Альбом","A;B","201000"\n';
lists=await readSpotifyFiles([file('my_road.csv',table),file('Liked_Songs.csv',table)]);
assert.deepEqual(lists.map(list=>[list.name,list.likes]),[['',true],['my road',false]]);
assert.equal(lists[1].tracks[0].artist,'A, B');assert.equal(lists[1].tracks[0].duration,201);assert.equal(lists[1].tracks[0].title,'Раз, два');
// Чужие файлы не принимаем за Spotify, битый архив — ошибка.
assert.deepEqual(await readSpotifyFiles([file('list.txt','M83 - Midnight City\nODESZA - A Moment Apart')]),[]);
assert.deepEqual(await readSpotifyFiles([file('other.zip',zip([['readme.txt','привет']]))]),[]);
await assert.rejects(readSpotifyFiles([file('cut.zip',(await archive.bytes?.()??new Uint8Array(await archive.arrayBuffer())).slice(0,5000))]));
console.log('spotify import ok');
