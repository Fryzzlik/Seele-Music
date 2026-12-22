// Порядок лайков: перенос трека, лайк с другого устройства, одинаковое время, чужой аккаунт.
import assert from 'node:assert/strict';
import {previewDatabase} from '../preview.mjs';
import handler from '../dist/server/index.js';
import {moveTrack} from '../dist/track-order.js';
const env={DB:previewDatabase(),VOLNA_TRUST_OAI_HEADERS:'1',VOLNA_OWNER_ID:'owner-test'};
const origin='https://ongaku.test';
const call=body=>handler.fetch(new Request(origin+'/api/account/likes',{method:body?'POST':'GET',
  headers:{Origin:origin,'Content-Type':'application/json','oai-authenticated-user-id':'owner-test'},body:body&&JSON.stringify(body)}),env);
const track=name=>({id:'youtube:'+name,title:name,artist:'a',platform:'youtube'});
const key=name=>name+'|a';
const first=await (await call()).json(), accountId=first.account.id;
const titles=async()=>(await (await call()).json()).likes.map(item=>item.title).filter(name=>/^t\w+$/.test(name)).join(' ');
const post=async body=>{const response=await call({accountId,...body});assert.equal(response.status,200,await response.clone().text());};
const like=name=>post({changes:[{id:crypto.randomUUID(),key:key(name),track:track(name)}]});

await post({seed:['t1','t2','t3','t4','t5'].map(track)});
assert.equal(await titles(),'t1 t2 t3 t4 t5');
await post({order:['t2','t3','t1','t4','t5'].map(key)});
assert.equal(await titles(),'t2 t3 t1 t4 t5');
await like('tnew');
assert.equal(await titles(),'tnew t2 t3 t1 t4 t5','новый лайк сверху');
await post({order:['t5','t2','t3','t1','t4'].map(key)});
assert.equal(await titles(),'tnew t5 t2 t3 t1 t4','лайк с другого устройства не сдвинулся');
await post({order:['tnone|a',7,null,key('t4'),key('t5')]});
assert.equal(await titles(),'tnew t4 t2 t3 t1 t5','неизвестные ключи пропускаются');
await post({changes:[{id:crypto.randomUUID(),key:key('t2'),track:null}]});
await post({order:['t2','t1','t3'].map(key)});
assert.equal(await titles(),'tnew t4 t1 t3 t5','удалённый не возвращается');
await env.DB.batch([env.DB.prepare('UPDATE volna_account_likes SET liked_at=1000 WHERE account_id=?').bind(accountId)]);
await post({order:['t5','t4','t3','t1','tnew'].map(key)});
assert.equal(await titles(),'t5 t4 t3 t1 tnew','одинаковое время лайков');
assert.equal((await call({accountId:'someone',order:[key('t1')]})).status,409);

const many=Array.from({length:3000},(_,i)=>'tm'+i);
for(let i=0;i<many.length;i+=60)await post({seed:many.slice(i,i+60).map(track),offset:i});
const reversed=[...many].reverse(), started=performance.now();
await post({order:reversed.map(key)});
assert.ok(performance.now()-started<1500);
assert.equal((await titles()).split(' ').filter(name=>name.startsWith('tm')).join(),reversed.join());

const own=item=>item, full=[...'abcdefg'];
let shown=[...'aceg'];
assert.equal(moveTrack(shown,full,0,2,own).join(''),'bcdeafg');assert.equal(shown.join(''),'ceag');
shown=[...'aceg'];
assert.equal(moveTrack(shown,full,3,0,own).join(''),'gabcdef');
assert.equal(moveTrack([...'abcdefg'],full,2,3,own).join(''),'abdcefg');
assert.equal(moveTrack(['x','a'],full,0,1,own),null);
console.log('likes order ok');
