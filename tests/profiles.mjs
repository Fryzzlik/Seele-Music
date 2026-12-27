// Public profiles: @nickname, bio, banner, pinned music and people search.
import assert from 'node:assert/strict';
import {previewDatabase} from '../preview.mjs';
import handler from '../dist/server/index.js';
import {registrationMailFixture} from './registration-mail-fixture.js';
const env={DB:previewDatabase(),VOLNA_TRUST_OAI_HEADERS:'1',VOLNA_OWNER_ID:'owner-test'};
const origin='https://ongaku.test';
const call=(path,body)=>handler.fetch(new Request(origin+path,body?{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,
  'oai-authenticated-user-id':'owner-test'},body:JSON.stringify(body)}:{headers:{'oai-authenticated-user-id':'owner-test'}}),env);
const jpeg=btoa(String.fromCharCode(0xff,0xd8,0xff,0xe0,1,2,3,4,5,6,0xff,0xd9));
env.DB.prepare('INSERT OR IGNORE INTO volna_profiles (account_id,created_at) VALUES (?,?)').bind('owner-test',5).run();
let me=await (await call('/api/profile')).json();
assert.equal(me.handle,'');
assert.equal(me.seeleFounder,true);
let r=await call('/api/profile',{accountId:me.accountId,nickname:'Даниил',handle:'@Danii_25',bio:'Слушаю всё',banner:jpeg,
  pinned:[{id:'sc:1',title:'DINERO',artist:'MORGENSHTERN',url:'https://soundcloud.com/x/dinero'},{id:'bad'}]});
assert.equal(r.status,200);
me=await r.json();
assert.equal(me.handle,'danii_25'); assert.equal(me.bio,'Слушаю всё'); assert.ok(me.banner.startsWith('/api/profile/banner/'));
assert.equal(me.pinned.length,1);
assert.equal((await call(me.banner)).headers.get('Content-Type'),'image/jpeg');
assert.equal((await call('/api/profile',{accountId:me.accountId,nickname:'X',handle:'ad'})).status,400);
assert.equal((await call('/api/profile',{accountId:me.accountId,nickname:'X',handle:'admin'})).status,400);
// Another member with a handle
env.DB.prepare('INSERT INTO volna_members (id,name,created_at) VALUES (?,?,?)').bind('m1','Друг',Date.now()).run();
env.DB.prepare('INSERT INTO volna_listener_profiles (account_id,nickname,handle,bio) VALUES (?,?,?,?)').bind('m1','Лёха','lexa_beats','биты').run();
env.DB.prepare('INSERT INTO volna_members (id,name,created_at,disabled_at) VALUES (?,?,?,?)').bind('m2','Бан',Date.now(),Date.now()).run();
env.DB.prepare('INSERT INTO volna_listener_profiles (account_id,nickname,handle) VALUES (?,?,?)').bind('m2','Бан','lexa_banned').run();
assert.equal((await call('/api/profile',{accountId:me.accountId,nickname:'X',handle:'lexa_beats'})).status,422);
const found=(await (await call('/api/people?q=@lexa')).json()).people;
assert.deepEqual(found.map(p=>p.handle),['lexa_beats']);
assert.deepEqual((await (await call('/api/people?q=даниил')).json()).people.map(p=>p.handle),['danii_25']);
assert.equal((await (await call('/api/people?q=%25')).json()).people.length,0);
for(const query of ['/user/lexa_beats','https://seele-music.cc/user/@lexa_beats/'])
  assert.equal((await (await call('/api/people?q='+encodeURIComponent(query))).json()).people[0]?.handle,'lexa_beats');
const friend=await (await call('/api/people/lexa_beats')).json();
assert.equal(friend.nickname,'Лёха'); assert.equal(friend.self,false);
assert.equal(friend.seeleFounder,false);
assert.ok(Math.abs(friend.joinedAt-Date.now())<60000,'дата регистрации видна в чужом профиле');
assert.ok((await (await call('/api/profile')).json()).joinedAt>0,'и в своём, даже у владельца');
env.DB.prepare('INSERT INTO seele_founders (account_id) VALUES (?)').bind('m1').run();
assert.equal((await (await call('/api/people/lexa_beats')).json()).seeleFounder,true);
env.DB.prepare('DELETE FROM seele_founders WHERE account_id=?').bind('m1').run();
assert.equal((await call('/api/people/lexa_banned')).status,404);
assert.equal((await (await call('/api/people/danii_25')).json()).self,true);
const registration=await registrationMailFixture(env).register((path,body)=>handler.fetch(new Request(origin+path,{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)
}),env),{email:'viewer@example.test',password:'viewer-example-123',handle:'badge_viewer'});
assert.equal(registration.status,200);
const ownerAsMember=await (await handler.fetch(new Request(origin+'/api/people/danii_25',{
  headers:{Cookie:registration.headers.get('Set-Cookie').split(';')[0]}
}),env)).json();
assert.equal(ownerAsMember.self,false);
assert.equal(ownerAsMember.seeleFounder,true);
const viewerCookie=registration.headers.get('Set-Cookie').split(';')[0];
const asViewer=(path,body,requestOrigin=origin)=>handler.fetch(new Request(origin+path,body?{
  method:'POST',headers:{Origin:requestOrigin,'Content-Type':'application/json',Cookie:viewerCookie},body:JSON.stringify(body)
}:{headers:{Cookie:viewerCookie}}),env);
const friendPath='/api/people/lexa_beats';
const ownerPath='/api/people/danii_25';
assert.deepEqual([friend.followerCount,friend.following],[0,false]);
assert.equal((await asViewer(friendPath,{following:true},'https://elsewhere.test')).status,400);
assert.equal((await asViewer('/api/people/badge_viewer',{following:true})).status,400);
assert.equal((await asViewer('/api/people/lexa_banned',{following:true})).status,404);
assert.equal((await handler.fetch(new Request(origin+friendPath),env)).status,401);
assert.deepEqual(await (await asViewer(friendPath,{following:true})).json(),{followerCount:1,following:true});
assert.deepEqual(await (await asViewer(friendPath,{following:true})).json(),{followerCount:1,following:true});
assert.deepEqual(await (await call(friendPath,{following:true})).json(),{followerCount:2,following:true});
assert.deepEqual(await (await asViewer(friendPath,{following:false})).json(),{followerCount:1,following:false});
assert.deepEqual(await (await asViewer(ownerPath,{following:true})).json(),{followerCount:1,following:true});
assert.equal((await (await call('/api/profile')).json()).followerCount,1);
assert.equal((await (await asViewer(friendPath)).json()).followerCount,1);
assert.equal((await call('/api/profile',{accountId:me.accountId,nickname:'X',handle:''})).status,400);
console.log('profiles ok');
// Place in the ranking
env.DB.prepare('UPDATE volna_listener_profiles SET listening_ms=? WHERE account_id=?').bind(5000,'m1').run();
env.DB.prepare('UPDATE volna_listener_profiles SET listening_ms=? WHERE account_id=?').bind(9000,'m2').run(); // disabled: not counted
me=await (await call('/api/profile')).json();
assert.equal(me.rank,null);
env.DB.prepare('UPDATE volna_listener_profiles SET listening_ms=? WHERE account_id=?').bind(3000,'owner-test').run();
me=await (await call('/api/profile')).json();
assert.deepEqual([me.rank,me.ranked],[2,2]);
const summary=await call('/api/profile?summary=1');
assert.equal(summary.headers.get('Cache-Control'),'private, no-store');
const {rank,ranked,followerCount,releases,serverTime,...fullProfile}=me;
const {serverTime:summaryTime,...shortProfile}=await summary.json();
assert.equal('joinedAt' in shortProfile,false);delete fullProfile.joinedAt;
assert.deepEqual(shortProfile,fullProfile);
assert.ok(summaryTime>=serverTime);
assert.equal((await (await call('/api/people/lexa_beats')).json()).rank,1);
console.log('ranking ok');
// Name search finds people without an @nickname; their profile opens by an opaque key
env.DB.prepare('INSERT INTO volna_members (id,name,created_at) VALUES (?,?,?)').bind('m3','Ёжик Пётр',Date.now()).run();
let people=(await (await call('/api/people?q=ежик')).json()).people;
assert.equal(people.length,1); assert.equal(people[0].nickname,'Ёжик Пётр'); assert.equal(people[0].handle,'');
assert.match(people[0].key,/^~[0-9a-f]{16}$/);
assert.ok(!JSON.stringify(people).includes('m3'));
const hedgehog=await (await call('/api/people/'+encodeURIComponent(people[0].key))).json();
assert.equal(hedgehog.nickname,'Ёжик Пётр');
assert.equal((await (await call('/api/people?q=пётр')).json()).people.length,1);
assert.deepEqual((await (await call('/api/people?q=лёха')).json()).people.map(p=>p.key),['lexa_beats']);
assert.equal((await call('/api/people/~0000000000000000')).status,404);
const board=(await (await call('/api/leaderboard')).json()).leaders;
assert.deepEqual(board.map(p=>p.key),['lexa_beats','danii_25']);
// Лайки человека видит только владелец.
{
  await env.DB.prepare('INSERT OR IGNORE INTO volna_profiles (account_id,created_at) VALUES (?,?)').bind('m1',1).run();
  const add=env.DB.prepare('INSERT INTO volna_account_likes (account_id,track_key,track_json,liked_at) VALUES (?,?,?,?)');
  for(let i=0;i<230;i++)await add.bind('m1','k'+i,JSON.stringify({id:'youtube:'+i,title:'Трек '+i,platform:'youtube'}),1000+i).run();
  await add.bind('m1','gone',null,5000).run();
  const first=await (await call('/api/people/lexa_beats/likes')).json();
  assert.equal(first.total,230);assert.equal(first.tracks.length,200);assert.equal(first.next,200);assert.equal(first.tracks[0].title,'Трек 229');
  const last=await (await call('/api/people/lexa_beats/likes?offset=200')).json();
  assert.equal(last.tracks.length,30);assert.equal(last.next,0);
  assert.equal((await call('/api/people/nobody_here/likes')).status,404);
  assert.equal((await call('/api/people/lexa_beats/likes',{accountId:me.accountId})).status,405);
  for(const who of ['stranger-test',''])for(const path of ['/api/people/lexa_beats/likes','/api/people/~0123456789abcdef/likes']) {
    const reply=await handler.fetch(new Request(origin+path,{headers:who?{'oai-authenticated-user-id':who}:{}}),env);
    assert.ok([401,403].includes(reply.status),'чужие лайки закрыты: '+reply.status);
    assert.ok(!(await reply.text()).includes('Трек'));
  }
}
console.log('people by name ok');
