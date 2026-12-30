import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../dist/server/index.js';
import {previewDatabase} from '../preview.mjs';
import {playerPath,playerReturn,playerRoute,profileAddress} from '../dist/routes.js';
// Адреса профилей: новые /user/ник и прежние /ник, /@ник.
for(const path of ['/user/Maker','/user/@maker','/maker','/@maker','/user/maker/'])assert.deepEqual(playerRoute(path),{name:'user',id:'maker'});
assert.equal(playerPath('user','Maker'),'/user/maker');
assert.deepEqual(playerRoute(playerPath('user','~0123456789abcdef')),{name:'user',id:'~0123456789abcdef'});
assert.deepEqual(playerRoute('/user/library'),{name:'user',id:'library'});
assert.deepEqual(playerRoute('/library'),{name:'library'});
assert.equal(playerRoute('/user/a/b'),null);
assert.equal(playerReturn('/user/maker'),'/user/maker');
assert.equal(profileAddress('https://seele-music.cc/user/@Maker'),'maker');
assert.equal(profileAddress('https://www.youtube.com/user/maker'),'');

import {registrationMailFixture} from './registration-mail-fixture.js';

test('one account publishes audio and a playlist that another account can find and play',async()=>{
  const origin='https://seele.test';
  const env={DB:previewDatabase(),VOLNA_TRUST_OAI_HEADERS:'1',VOLNA_OWNER_ID:'owner'};
  const request=(path,options={})=>worker.fetch(new Request(origin+path,options),env);
  const owner={'oai-authenticated-user-id':'owner'};
  const json=(method,headers,body)=>({method,headers:{...headers,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const registration=await registrationMailFixture(env).register((path,body)=>request(path,json('POST',{},body)),
    {email:'listener@example.test',password:'listener-secret-123',handle:'listener'});
  assert.equal(registration.status,200);
  const listener={Cookie:registration.headers.get('Set-Cookie').split(';')[0]};
  const audio=new Uint8Array(512*1024+15);
  audio.set([73,68,51,4]);
  audio.set([9,10,11,12,13],512*1024-2);
  const metadata={title:'Пример записи',artist:'Тестовый артист',size:audio.length,permission:true,duration:245};
  const response=await request('/api/community/tracks',json('POST',owner,metadata));
  assert.equal(response.status,201);
  const {id,chunkSize}=await response.json();
  const path='/api/community/tracks/'+id;
  const jpeg=Uint8Array.of(255,216,255,1,255,217);
  const putCover=(headers,body=jpeg)=>request(path+'/cover',{method:'PUT',headers:{...headers,Origin:origin},body});
  assert.equal((await putCover(listener)).status,403);
  assert.equal((await putCover(owner,Uint8Array.of(1,2,3))).status,400);
  assert.equal((await putCover(owner)).status,200);
  assert.equal((await request(path+'/cover',{headers:listener})).status,404);
  assert.equal((await request(path,{headers:listener})).status,404);
  assert.equal((await request(path+'/publish',json('POST',owner,{}))).status,409);
  assert.equal((await request(path+'/0',{method:'PUT',headers:{...listener,Origin:origin},body:audio.slice(0,chunkSize)})).status,403);
  for(let offset=0;offset<audio.length;offset+=chunkSize) {
    const part=await request(path+'/'+offset/chunkSize,{method:'PUT',headers:{...owner,Origin:origin},body:audio.slice(offset,offset+chunkSize)});
    assert.equal(part.status,200);
  }
  const published=await request(path+'/publish',json('POST',owner,{}));
  assert.equal(published.status,200);
  const {track}=await published.json();
  assert.equal(track.url,playerPath('published-track',id));
  assert.deepEqual(playerRoute(track.url),{name:'published-track',id});
  const result=await request('/api/community/search?q='+encodeURIComponent('ПРИМЕР артист'),{headers:listener});
  const hits=(await result.json()).tracks;
  assert.equal(hits[0].id,track.id);
  assert.equal(hits[0].own,false);
  assert.equal(hits[0].duration,245);
  const creatorFlag=async()=> (await (await request('/api/profile',{headers:owner})).json()).popularCreator;
  const slot=Math.floor(Date.now()/1800000);
  const play=(person,when,network=null)=>env.DB.prepare('INSERT INTO seele_creator_plays (track,listener,slot,author,network) VALUES (?,?,?,?,?)')
    .bind(id,person,when,'owner',network).run();
  // Прошлый месяц, сам автор, повторы одного человека и третий аккаунт из одной сети значок не дают.
  for(let i=0;i<60;i++)play('previous-'+i,0);
  for(let i=1;i<=60;i++)play('fan',slot+i);
  play('owner',slot);
  for(let i=0;i<10;i++)play('spare-'+i,slot,'home');
  for(let i=0;i<46;i++)play('listener-'+i,slot,'network-'+i);
  assert.equal(await creatorFlag(),false);
  const listen=(headers,stage)=>request(path+'/listen',json('POST',headers,stage?{stage}:{}));
  const total=()=>env.DB.prepare('SELECT count(*) AS total FROM seele_creator_plays WHERE slot=?').bind(slot).first().total;
  const before=total();
  assert.equal((await listen(owner,'start')).status,204);
  assert.equal((await listen(owner,'finish')).status,204);
  assert.equal((await listen(listener)).status,204);
  assert.equal((await listen(listener,'finish')).status,409);
  assert.equal((await listen(listener,'start')).status,204);
  assert.equal((await listen(listener,'finish')).status,409);
  const wait=seconds=>env.DB.prepare('UPDATE seele_listen_starts SET started=?').bind(Date.now()-seconds*1000).run();
  wait(38);
  assert.equal((await listen(listener,'finish')).status,409);
  assert.equal(total(),before);
  assert.equal(await creatorFlag(),false);
  wait(40);
  assert.equal((await listen(listener,'finish')).status,204);
  assert.equal((await listen(listener,'finish')).status,409);
  assert.equal(total(),before+1);
  assert.equal(await creatorFlag(),true);
  const grant=(headers,person,granted)=>request('/api/admin/creator-badge',json('POST',headers,{person,granted}));
  assert.equal((await grant(listener,null,true)).status,403);
  assert.equal((await grant(owner,'@missing',true)).status,404);
  assert.deepEqual(await (await grant(owner,null,true)).json(),{popularCreator:true,manualCreatorBadge:true});
  assert.deepEqual(await (await grant(owner,null,false)).json(),{popularCreator:true,manualCreatorBadge:false});
  assert.deepEqual(await (await grant(owner,'@listener',true)).json(),{popularCreator:true,manualCreatorBadge:true});
  const publicProfile=await request('/api/people/listener',{headers:owner});
  assert.equal((await publicProfile.json()).manualCreatorBadge,true);
  assert.deepEqual(await (await grant(owner,'listener',false)).json(),{popularCreator:false,manualCreatorBadge:false});
  const befriend=(headers,granted)=>request('/api/admin/creator-badge',json('POST',headers,{person:'@listener',granted,badge:'friend'}));
  const isFriend=async()=>(await (await request('/api/people/listener',{headers:owner})).json()).seeleFriend;
  assert.equal((await befriend(listener,true)).status,403);
  assert.deepEqual(await (await befriend(owner,true)).json(),{seeleFriend:true});
  assert.equal(await isFriend(),true);
  assert.equal((await (await request('/api/people?q=@listener',{headers:owner})).json()).people[0].seeleFriend,true);
  assert.deepEqual(await (await befriend(owner,false)).json(),{seeleFriend:false});
  assert.equal(await isFriend(),false);
  assert.equal(hits[0].cover,path+'/cover?v=1');
  const cover=await request(hits[0].cover,{headers:listener});
  assert.equal(cover.headers.get('Content-Type'),'image/jpeg');
  assert.deepEqual(new Uint8Array(await cover.arrayBuffer()),jpeg);
  const openCover=await request(hits[0].cover);
  assert.equal(openCover.status,200);
  assert.deepEqual(new Uint8Array(await openCover.arrayBuffer()),jpeg);
  assert.equal((await request(path)).status,401);
  const replacement=await putCover(owner,Uint8Array.of(255,216,255,2,255,217));
  assert.equal((await replacement.json()).track.cover,path+'/cover?v=2');
  assert.equal((await request(path+'/audio')).status,401);
  // Кто выложил: видно всем, кроме тех, от кого человек спрятался.
  const author=async headers=>(await (await request(path,{headers})).json()).author;
  const authorKey=(await author(listener)).key;
  assert.equal((await request('/api/people/'+encodeURIComponent(authorKey),{headers:listener})).status,200);
  const listener0=env.DB.prepare("SELECT account_id AS id FROM volna_listener_profiles WHERE handle='listener'").bind().first().id;
  await env.DB.prepare('INSERT INTO seele_blocks(blocker,blocked,created) VALUES (?,?,1)').bind('owner',listener0).run();
  assert.equal(await author(listener),undefined);
  await env.DB.prepare('DELETE FROM seele_blocks').bind().run();
  await env.DB.prepare("INSERT INTO seele_privacy(account_id,searchable) VALUES ('owner',0)").bind().run();
  assert.equal(await author(listener),undefined);
  assert.equal((await author(owner)).key,authorKey);
  await env.DB.prepare("DELETE FROM seele_privacy WHERE account_id='owner'").bind().run();
  const stream=await request(path+'/audio',{headers:listener});
  assert.equal(stream.headers.get('Content-Type'),'audio/mpeg');
  assert.deepEqual(new Uint8Array(await stream.arrayBuffer()),audio);
  const partial=await request(path+'/audio',{headers:{...listener,Range:'bytes='+ (chunkSize-2)+'-'+(chunkSize+2)}});
  assert.equal(partial.status,206);
  assert.deepEqual([...new Uint8Array(await partial.arrayBuffer())],[9,10,11,12,13]);
  const listId=crypto.randomUUID();
  const list='/api/community/playlists/'+listId;
  assert.equal((await request(list,json('PUT',owner,{title:'Ночной сеанс',tracks:[track]}))).status,200);
  assert.equal((await request(list,json('PUT',listener,{title:'Чужой',tracks:[]}))).status,403);
  const playlists=await request('/api/community/search?type=playlists&q='+encodeURIComponent('ночной'),{headers:listener});
  const foundList=(await playlists.json()).playlists[0];
  assert.equal(foundList.url,playerPath('published-playlist',listId));
  assert.equal(foundList.author.key,authorKey);
  assert.equal((await (await request(list,{headers:listener})).json()).playlist.author.key,authorKey);
  const everywhere=await (await request('/api/search?type=playlists&sources=soundcloud,seele&q='+encodeURIComponent('ночной'),{headers:listener})).json();
  assert.equal(everywhere.results.seele.playlists[0].author.key,authorKey);
  assert.equal((await (await request(list,{headers:listener})).json()).tracks[0].id,track.id);
  // Обложка плейлиста: ставит и убирает только автор, видят все, обновление публикации её не стирает.
  const coverPut=(headers,body)=>request(list+'/cover',{method:'PUT',headers:{...headers,Origin:origin},body});
  const picture=Uint8Array.of(255,216,255,7,255,217);
  assert.equal((await coverPut(listener,picture)).status,403);
  assert.equal((await coverPut(owner,Uint8Array.of(1,2,3,4,5,6,7))).status,400);
  assert.equal((await request(list+'/cover',{headers:listener})).status,404);
  const listCover=(await (await coverPut(owner,picture)).json()).playlist.cover;
  assert.match(listCover,/^\/api\/community\/playlists\/[a-f0-9-]{36}\/cover\?v=\d+$/);
  assert.deepEqual(new Uint8Array(await (await request(listCover,{headers:listener})).arrayBuffer()),picture);
  assert.equal((await request(listCover)).status,401);
  assert.equal((await (await request(list,json('PUT',owner,{title:'Ночной сеанс',tracks:[track]}))).json()).playlist.cover,listCover);
  assert.equal((await (await request('/api/community/discovery',{headers:listener})).json()).playlists[0].cover,listCover);
  // Гифка больше одной части доходит целиком; всё, что тяжелее 10 МБ, не принимаем.
  const gif=new Uint8Array(1300000).map((_,index)=>index%251);
  gif.set([71,73,70,56,57,97]);
  const gifCover=(await (await coverPut(owner,gif)).json()).playlist.cover;
  assert.notEqual(gifCover,listCover);
  const animated=await request(gifCover,{headers:listener});
  assert.equal(animated.headers.get('Content-Type'),'image/gif');
  assert.deepEqual(new Uint8Array(await animated.arrayBuffer()),gif);
  assert.equal(env.DB.prepare('SELECT count(*) AS total FROM seele_playlist_covers WHERE playlist=?').bind(listId).first().total,3);
  const heavy=new Uint8Array(10*1024*1024+1);
  heavy.set([71,73,70,56,57,97]);
  assert.equal((await coverPut(owner,heavy)).status,400);
  const other=crypto.randomUUID();
  env.DB.prepare('INSERT INTO seele_public_playlists (id,owner,title,terms,tracks,count,updated,cover_size) VALUES (?,?,?,?,?,?,?,?)').bind(other,'owner','Полный','','[]',0,1,59*1024*1024+500000).run();
  assert.equal((await coverPut(owner,gif)).status,409);
  env.DB.prepare('DELETE FROM seele_public_playlists WHERE id=?').bind(other).run();
  assert.equal((await request(list+'/cover',{method:'DELETE',headers:{...listener,Origin:origin}})).status,403);
  assert.equal((await (await request(list+'/cover',{method:'DELETE',headers:{...owner,Origin:origin}})).json()).playlist.cover,undefined);
  assert.equal((await request(list+'/cover',{headers:listener})).status,404);
  const newerId=crypto.randomUUID();
  const hiddenId=crypto.randomUUID();
  env.DB.prepare('INSERT INTO seele_uploads (id,owner,title,artist,terms,size,created,published) VALUES (?,?,?,?,?,?,?,?)')
    .bind(newerId,'owner','Новый трек','','',1,Date.now()+1000,1).run();
  env.DB.prepare('INSERT INTO seele_uploads (id,owner,title,artist,terms,size,created) VALUES (?,?,?,?,?,?,?)')
    .bind(hiddenId,'owner','Черновик','','',1,Date.now()).run();
  const newerListId=crypto.randomUUID();
  env.DB.prepare('INSERT INTO seele_public_playlists (id,owner,title,terms,tracks,count,updated) VALUES (?,?,?,?,?,?,?)')
    .bind(newerListId,'owner','Новый плейлист','','[]',0,Date.now()+1000).run();
  assert.equal((await request(list+'/view',json('POST',owner,{}))).status,204);
  assert.equal((await request(list+'/view',json('POST',listener,{}))).status,204);
  assert.equal((await request(list+'/view',json('POST',listener,{}))).status,204);
  assert.equal(env.DB.prepare('SELECT count(*) AS total FROM seele_playlist_views WHERE playlist=?').bind(listId).first().total,1);
  const discovered=await (await request('/api/community/discovery',{headers:listener})).json();
  assert.deepEqual(discovered.tracks.map(item=>item.id).sort(),[track.id,'seele:'+newerId].sort());
  assert.deepEqual(discovered.playlists.map(item=>item.url).sort(),[playerPath('published-playlist',listId),playerPath('published-playlist',newerListId)].sort());
  // Увиденное в прошлый раз уходит в конец.
  for(let i=0;i<12;i++)assert.equal((await (await request('/api/community/discovery?seen='+listId+',мусор',{headers:listener})).json()).playlists[0].id,'seele-playlist:'+newerListId);
  // Выпущенные треки видны в профиле: свои и чужому человеку, новые сверху, без черновиков.
  const {accountId}=await (await request('/api/profile',{headers:owner})).json();
  assert.equal((await request('/api/profile',json('POST',owner,{accountId,nickname:'Автор',handle:'maker'}))).status,200);
  const releases=async(profile,headers)=>(await (await request(profile,{headers})).json()).releases?.map(item=>[item.id,item.own]);
  assert.deepEqual(await releases('/api/profile',owner),[['seele:'+newerId,true],[track.id,true]]);
  assert.deepEqual(await releases('/api/people/maker',listener),[['seele:'+newerId,false],[track.id,false]]);
  assert.deepEqual(await releases('/api/people/listener',owner),[]);
  assert.equal(await releases('/api/profile?summary=1',owner),undefined);
  assert.equal((await request(path,{method:'DELETE',headers:{...listener,Origin:origin}})).status,403);
  assert.equal((await request(path,{method:'DELETE',headers:{...owner,Origin:origin}})).status,200);
  assert.equal((await request(path+'/audio',{headers:listener})).status,404);
  assert.deepEqual(await releases('/api/people/maker',listener),[['seele:'+newerId,false]]);
  assert.equal((await request(path+'/cover',{headers:listener})).status,404);
  assert.deepEqual((await (await request(list,{headers:listener})).json()).tracks,[]);
  assert.equal((await request(list,json('DELETE',owner,{}))).status,200);
  assert.equal(env.DB.prepare('SELECT count(*) AS total FROM seele_playlist_views WHERE playlist=?').bind(listId).first().total,0);
});

test('a big playlist is published whole and shared storage does not block a newcomer',async()=>{
  const origin='https://seele.test';
  const env={DB:previewDatabase(),VOLNA_TRUST_OAI_HEADERS:'1',VOLNA_OWNER_ID:'owner'};
  const owner={'oai-authenticated-user-id':'owner'};
  const send=(method,path,body)=>worker.fetch(new Request(origin+path,{method,headers:{...owner,Origin:origin,
    ...(body?{'Content-Type':'application/json'}:{})},body:body && JSON.stringify(body)}),env);
  const add=(author,size,title='Старый')=>{
    const id=crypto.randomUUID();
    env.DB.prepare('INSERT INTO seele_uploads (id,owner,title,artist,terms,size,created,published) VALUES (?,?,?,?,?,?,?,1)').bind(id,author,title,'Кто-то','',size,Date.now()).run();
    return id;
  };
  // Публичный плейлист: до 4000 треков, вместе с Deezer; неподходящая запись не мешает остальным.
  const seele=Array.from({length:130},(_,i)=>add('other',1,'Свой '+i)).map(id=>({id:'seele:'+id,title:'Свой',artist:'Кто-то',platform:'seele'}));
  const many=Array.from({length:3870},(_,i)=>({id:(i%2?'deezer:':'soundcloud:')+i,title:'Песня '+i,artist:'Артист '+i,
    platform:i%2?'deezer':'soundcloud',...(i%2?{}:{url:'https://soundcloud.com/artist-'+i+'/'+crypto.randomUUID()})}));
  const list='/api/community/playlists/'+crypto.randomUUID();
  const saved=await send('PUT',list,{title:'Все лайки',tracks:[...many,...seele]});
  assert.equal(saved.status,200);
  assert.equal((await saved.json()).playlist.count,4000);
  const opened=(await (await send('GET',list)).json()).tracks;
  assert.deepEqual(opened.map(track=>track.id),[...many,...seele].map(track=>track.id));
  assert.equal((await send('PUT',list,{title:'Все лайки',tracks:[...many,...seele,many[0]]})).status,400);
  assert.equal((await (await send('PUT',list,{title:'Все лайки',tracks:[many[0],{id:'file:1',title:'Файл',platform:'file'},many[1]]})).json()).playlist.count,2);
  // Плейлисты, опубликованные раньше, лежат обычным текстом и открываются как прежде.
  const old=crypto.randomUUID();
  env.DB.prepare('INSERT INTO seele_public_playlists (id,owner,title,terms,tracks,count,updated) VALUES (?,?,?,?,?,?,?)').bind(old,'owner','Старый','',JSON.stringify([many[0]]),1,1).run();
  assert.equal((await (await send('GET','/api/community/playlists/'+old)).json()).tracks[0].id,many[0].id);
  // Загрузка: чужие 119 МБ больше не мешают новичку, а своё и общее место различаются.
  const start=()=>send('POST','/api/community/tracks',{title:'Мой трек',artist:'Я',size:12*1024*1024,permission:true});
  add('other',119*1024*1024);
  for(let i=0;i<3;i++)assert.equal((await start()).status,201);
  assert.deepEqual(await (await start()).json(),{error:'upload_quota'});
  env.DB.prepare("DELETE FROM seele_uploads WHERE owner='owner'").bind().run();
  add('other',2*1024*1024*1024-125*1024*1024);
  assert.deepEqual(await (await start()).json(),{error:'upload_full'});
});

test('uploading needs a personal subscription and paid tracks disappear after it ends',async()=>{
  const origin='https://seele.test', day=86400000;
  const env={DB:previewDatabase(),VOLNA_TRUST_OAI_HEADERS:'1',VOLNA_OWNER_ID:'owner'};
  const registration=await registrationMailFixture(env).register((path,body)=>worker.fetch(new Request(origin+path,{method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),env),{email:'maker@example.test',password:'maker-secret-123',handle:'maker'});
  const member={Cookie:registration.headers.get('Set-Cookie').split(';')[0]}, admin={'oai-authenticated-user-id':'owner'};
  const id=env.DB.prepare("SELECT account_id AS id FROM volna_listener_profiles WHERE handle='maker'").bind().first().id;
  const start=headers=>worker.fetch(new Request(origin+'/api/community/tracks',{method:'POST',headers:{...headers,Origin:origin,'Content-Type':'application/json'},
    body:JSON.stringify({title:'Песня',artist:'Я',size:1000,permission:true})}),env);
  const uploads=async headers=>(await (await worker.fetch(new Request(origin+'/api/premium',{headers}),env)).json()).uploads;
  const premium=(until,bulk,updated)=>env.DB.prepare('INSERT INTO volna_premium (account_id,until_at,bulk_until_at,updated_at) VALUES (?,?,?,?) '+
    'ON CONFLICT(account_id) DO UPDATE SET until_at=excluded.until_at,bulk_until_at=excluded.bulk_until_at,updated_at=excluded.updated_at').bind(id,until,bulk,updated).run();
  const left=()=>env.DB.prepare('SELECT title,premium FROM seele_uploads ORDER BY title').bind().all().results.map(row=>row.title+row.premium).sort();
  const now=Date.now();
  // Опубликованный раньше трек без подписки остаётся.
  env.DB.prepare("INSERT INTO seele_uploads (id,owner,title,artist,terms,size,created,published) VALUES (?,?,'Давний','','',1,1,1)").bind(crypto.randomUUID(),id).run();
  assert.equal((await start(member)).status,403);
  assert.equal(await uploads(member),false);
  // Подаренный всем Premium загрузку не открывает.
  premium(0,now+day,now);
  assert.deepEqual(await (await start(member)).json(),{error:'premium_required'});
  assert.equal(await uploads(member),false);
  premium(now+day,0,now);
  assert.equal(await uploads(member),true);
  const {id:track}=await (await start(member)).json();
  env.DB.prepare('UPDATE seele_uploads SET published=1 WHERE id=?').bind(track).run();
  env.DB.prepare('INSERT INTO seele_upload_parts (track,part,audio) VALUES (?,0,?)').bind(track,new Uint8Array(5)).run();
  assert.equal(await uploads(admin),true);
  assert.equal((await start(admin)).status,201);
  const own=await (await worker.fetch(new Request(origin+'/api/community/tracks',{headers:member}),env)).json();
  assert.deepEqual(own.tracks.map(item=>!!item.whilePremium).sort(),[false,true]);
  const everything=['Давний0','Песня0','Песня1'];
  await worker.scheduled({},env);
  assert.deepEqual(left(),everything);
  // Срок только что вышел или подписку только что забрали: полтора дня трек ещё ждёт.
  premium(now-day,0,1);await worker.scheduled({},env);assert.deepEqual(left(),everything);
  premium(0,now+day,now);await worker.scheduled({},env);assert.deepEqual(left(),everything);
  premium(now-2*day,now+day,now-2*day);await worker.scheduled({},env);
  assert.deepEqual(left(),['Давний0','Песня0']);
  assert.equal(env.DB.prepare('SELECT count(*) AS total FROM seele_upload_parts').bind().first().total,0);
});
