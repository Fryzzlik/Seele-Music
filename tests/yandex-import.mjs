// Перенос из Яндекс Музыки: чтение списков, очистка песен, чужие адреса, ошибки.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {readLibrary,cleanTrack,yandexHost}=createRequire(import.meta.url)('../desktop/yandex-import.cjs');
const song=(id,more={})=>({id:String(id),title:'Песня '+id,artists:[{name:'А'},{name:'Б'}],albums:[{title:'Альбом'}],durationMs:200400,
  coverUri:'avatars.yandex.net/get-music-content/1/abc.a.1-1/%%',...more});
assert.deepEqual(cleanTrack(song(7,{version:'Live'})),{id:'yandex:7',title:'Песня 7 (Live)',artist:'А, Б',platform:'yandex',album:'Альбом',duration:200,
  cover:'https://avatars.yandex.net/get-music-content/1/abc.a.1-1/200x200',url:'https://music.yandex.ru/track/7'});
assert.equal(cleanTrack({id:'1'}),null);
assert.equal(cleanTrack({id:'"><b>',title:'x'}),null);
assert.equal(cleanTrack(song(1,{coverUri:'evil.example/%%'})).cover,undefined);
assert.equal(cleanTrack(song('a1b2-c3')).url,undefined);
for(const url of ['https://passport.yandex.ru/auth','https://ya.ru/','https://music.yandex.com/'])assert.ok(yandexHost(url),url);
for(const url of ['http://yandex.ru/','https://yandex.ru.evil.com/','https://notyandex.ru/','https://a@yandex.ru/','file:///c:/x'])assert.ok(!yandexHost(url),url);
const calls=[], likes=Array.from({length:250},(_,i)=>({id:String(i+1),albumId:'5'}));
const answer=async(path,form)=>{
  calls.push(path);
  if(path==='users/42/likes/tracks')return {library:{tracks:likes}};
  if(path==='users/42/playlists/list')return [{kind:3,title:'Мне нравится',trackCount:250},{kind:1000,title:'Дорога',trackCount:3},{kind:1001,title:'Пустой',trackCount:0},{kind:1002,title:'Сломан',trackCount:1}];
  if(path.startsWith('users/42/playlists/1000'))return {tracks:[{id:900,track:song(900)},{id:2},{id:901}]};
  if(path.startsWith('users/42/playlists/1002'))throw Object.assign(new Error(),{code:'answer'});
  if(path==='tracks')return form['track-ids'].split(',').filter(id=>id!=='901').map(id=>song(id));
  throw new Error(path);
};
let last;
const {lists,failed}=await readLibrary(answer,'42',(done,total)=>{last=[done,total];});
assert.deepEqual(lists.map(list=>[list.name,list.likes,list.tracks.length,list.skipped]),[['',true,250,0],['Дорога',false,2,1]]);
assert.equal(failed,1);assert.deepEqual(last,[252,252]);
assert.deepEqual(lists[0].tracks.slice(0,3).map(track=>track.id),['yandex:1','yandex:2','yandex:3']);
assert.equal(calls.filter(path=>path==='tracks').length,3);
await assert.rejects(readLibrary(async()=>{throw Object.assign(new Error(),{code:'region'});},'42'),{code:'region'});
console.log('yandex import ok');
