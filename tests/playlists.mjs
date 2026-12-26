// Личные плейлисты в аккаунте: сохранение, чужая правка, удаление, обложка, чужой человек и объединение правок.
import assert from 'node:assert/strict';
import {previewDatabase} from '../preview.mjs';
import handler from '../dist/server/index.js';
import {mergePlaylist} from '../dist/playlist-sync.js';
const env={DB:previewDatabase(),VOLNA_TRUST_OAI_HEADERS:'1',VOLNA_OWNER_ID:'owner-test'};
const origin='https://ongaku.test';
const raw=(path,{method='GET',body,from=origin}={})=>handler.fetch(new Request(origin+path,{method,body,
  headers:{Origin:from,'Content-Type':'application/json','oai-authenticated-user-id':'owner-test'}}),env);
const me=(await (await raw('/api/account/likes')).json()).account.id;
const call=(path,options)=>raw('/api/account/playlists'+path+'?account='+encodeURIComponent(me),options);
const track=name=>({id:'youtube:'+name,title:name,artist:'a',platform:'youtube'});
const put=(id,base,name,tracks,more)=>call('/'+id,{method:'PUT',body:JSON.stringify({base,name,tracks,...more})});
const index=async()=>(await (await call('')).json()).playlists;
const id=crypto.randomUUID();

assert.equal((await handler.fetch(new Request(origin+'/api/account/playlists?account='+me),{...env,VOLNA_TRUST_OAI_HEADERS:''})).status,401);
assert.equal((await raw('/api/account/playlists?account=someone')).status,409);
assert.deepEqual(await index(),[]);
assert.equal((await (await put(id,0,'Ночь',[track('a')])).json()).revision,1);
assert.equal((await put(id,0,'Чужое',[])).status,409,'старая версия не затирает новую');
assert.equal((await (await put(id,1,'Ночь 2',[track('a'),track('b')])).json()).revision,2);
const saved=await (await call('/'+id)).json();
assert.equal(saved.name,'Ночь 2');assert.deepEqual(saved.tracks.map(item=>item.title),['a','b']);
assert.equal((await put(id,2,'',[])).status,400);
assert.equal((await call('/'+id,{method:'DELETE',from:'https://evil.test'})).status,403);
// Длинный плейлист помещается целиком.
const long=Array.from({length:4000},(_,i)=>({...track('Трек номер '+i),cover:'https://i.ytimg.com/vi/'+crypto.randomUUID()+'/hq.jpg',url:'https://music.youtube.com/watch?v='+crypto.randomUUID()}));
assert.equal((await put('long',0,'Длинный',long)).status,200);
assert.equal((await (await call('/long')).json()).tracks.length,4000);
// Обложка: картинка из нескольких частей, замена и удаление.
const gif=new Uint8Array(1300000).map((_,i)=>i%251);gif.set([71,73,70,56,57,97]);
const cover=(await (await call('/'+id+'/cover',{method:'PUT',body:gif})).json()).cover;
assert.ok(cover>0);
assert.equal((await index()).find(item=>item.id===id).cover,cover);
assert.deepEqual(new Uint8Array(await (await call('/'+id+'/cover')).arrayBuffer()),gif);
assert.equal((await call('/'+id+'/cover',{method:'PUT',body:new Uint8Array(20)})).status,400);
// Чужой аккаунт своего списка не видит.
await env.DB.prepare('UPDATE seele_account_playlists SET account_id=? WHERE id=?').bind('other','long').run();
assert.equal((await call('/long')).status,404);
assert.deepEqual((await index()).map(item=>item.id),[id]);
assert.equal((await call('/'+id,{method:'DELETE'})).status,200);
assert.deepEqual(await index(),[{id,revision:3,deleted:true,cover:0}]);
assert.equal((await call('/'+id+'/cover')).status,404);
assert.equal(env.DB.prepare('SELECT count(*) AS total FROM seele_account_playlist_covers').bind().first().total,0);
assert.equal((await (await put(id,3,'Вернулся',[track('a')])).json()).revision,4);

const list=(name,tracks,more)=>({name,tracks:[...tracks].map(track),...more});
const names=value=>value.name+':'+value.tracks.map(item=>item.title).join('');
assert.equal(names(mergePlaylist(list('N','abc'),list('N','abcd'),list('N','xabc'))),'N:xabcd','добавили с двух сторон');
assert.equal(names(mergePlaylist(list('N','abc'),list('N','ac'),list('M','abcz'))),'M:acz','убрали здесь, добавили там');
assert.equal(names(mergePlaylist(list('N','abc'),list('N','cba'),list('N','abc'))),'N:cba','порядок');
assert.equal(names(mergePlaylist(null,list('L','ab'),list('R','bc'))),'R:bca','без истории ничего не теряется');
assert.equal(mergePlaylist(list('N',''),list('N','',{publicId:'p',published:true}),list('N','')).published,true);
console.log('playlists ok');
process.exit();
