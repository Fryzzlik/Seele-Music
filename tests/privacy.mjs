// Подписчики, конфиденциальность, блокировка и скрытая аватарка.
import assert from 'node:assert/strict';
import {previewDatabase} from '../preview.mjs';
import handler,{ChatHub} from '../dist/server/index.js';
import {registrationMailFixture} from './registration-mail-fixture.js';
const env={DB:previewDatabase(),VOLNA_TRUST_OAI_HEADERS:'1',VOLNA_OWNER_ID:'owner-test'};
const origin='https://ongaku.test';
const raw=(headers,path,body)=>handler.fetch(new Request(origin+path,body?{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(body)}:{headers}),env);
const owner=(path,body)=>raw({'oai-authenticated-user-id':'owner-test'},path,body);
const mail=registrationMailFixture(env);
async function member(handle) {
  const response=await mail.register((path,body)=>raw({},path,body),{email:handle+'@example.test',password:'privacy-example-123',handle});
  assert.equal(response.status,200);
  const headers={Cookie:response.headers.get('Set-Cookie').split(';')[0]};
  return (path,body)=>raw(headers,path,body);
}
const anna=await member('anna_test'), boris=await member('boris_test'), vera=await member('vera_test');
const json=async promise=>(await promise).json();
const idOf=handle=>env.DB.prepare('SELECT account_id FROM volna_listener_profiles WHERE handle=?').bind(handle).first().account_id;
const jpeg=btoa(String.fromCharCode(0xff,0xd8,0xff,0xe0,1,2,3,4,5,6,0xff,0xd9));
const me=await json(anna('/api/profile'));
const avatar=(await json(anna('/api/profile',{accountId:me.accountId,nickname:'Анна',avatar:jpeg}))).avatar;

// Подписчики: видны всем, пока человек не закрыл список
for(const person of [boris,vera])assert.equal((await person('/api/people/anna_test',{following:true})).status,200);
const handles=async promise=>(await json(promise)).people.map(person=>person.handle).sort();
assert.deepEqual(await handles(anna('/api/people/me/followers')),['boris_test','vera_test']);
assert.deepEqual(await handles(boris('/api/people/anna_test/followers')),['boris_test','vera_test']);
assert.deepEqual(await json(anna('/api/privacy')),{followers:'all',searchable:true,leaderboard:true,blocked:[],avatarHidden:[],badges:[]});
assert.deepEqual(await json(anna('/api/privacy',{followers:'me'})),{followers:'me',searchable:true,leaderboard:true});
assert.equal((await boris('/api/people/anna_test/followers')).status,403);
assert.equal((await owner('/api/people/anna_test/followers')).status,403,'даже владельцу сайта');
assert.equal((await json(boris('/api/people/anna_test'))).followersVisible,false);
assert.deepEqual(await handles(anna('/api/people/me/followers')),['boris_test','vera_test']);
assert.equal((await json(boris('/api/people/anna_test'))).followerCount,2);
assert.equal((await anna('/api/privacy',{followers:'nobody'})).status,400);
assert.equal((await anna('/api/privacy',{})).status,400);

// Чужие лайки видит только владелец сайта
assert.equal((await boris('/api/people/anna_test/likes')).status,403);
assert.equal((await anna('/api/people/anna_test/likes')).status,403);
assert.deepEqual(await json(owner('/api/people/anna_test/likes')),{tracks:[],total:0,next:0});

// Поиск можно закрыть, вторая настройка при этом не сбивается
assert.deepEqual(await json(anna('/api/privacy',{searchable:false})),{followers:'me',searchable:false,leaderboard:true});
assert.deepEqual(await handles(boris('/api/people?q=anna_test')),[]);
assert.deepEqual(await handles(anna('/api/people?q=anna_test')),['anna_test'],'себя видно');
await vera('/api/privacy',{searchable:false});
await anna('/api/privacy',{followers:'all',searchable:true});
assert.deepEqual(await handles(boris('/api/people?q=anna_test')),['anna_test']);
assert.deepEqual(await handles(boris('/api/people/anna_test/followers')),['boris_test'],'скрывшихся чужие не видят');
assert.deepEqual(await handles(anna('/api/people/me/followers')),['boris_test','vera_test'],'владелец списка видит всех');
await vera('/api/privacy',{searchable:true});

// Аватарка скрыта только от одного человека
assert.equal((await boris(avatar)).status,200);
assert.equal((await json(anna('/api/people/boris_test',{avatarHidden:true}))).avatarHidden,true);
assert.equal((await boris(avatar)).status,404);
assert.equal((await vera(avatar)).status,200);
assert.equal((await anna(avatar)).status,200);
assert.deepEqual((await json(anna('/api/privacy'))).avatarHidden.map(person=>person.handle),['boris_test']);
await anna('/api/people/boris_test',{avatarHidden:false});
assert.equal((await boris(avatar)).status,200);

// Блокировка
await anna('/api/people/boris_test',{following:true});
const blocked=await json(anna('/api/people/boris_test',{blocked:true}));
assert.deepEqual([blocked.blocked,blocked.following],[true,false]);
assert.deepEqual(await handles(anna('/api/people/me/followers')),['vera_test'],'подписка снята');
assert.equal((await boris('/api/people/anna_test')).status,404);
assert.equal((await boris('/api/people/anna_test/followers')).status,404);
assert.equal((await boris('/api/people/anna_test',{following:true})).status,403);
assert.equal((await anna('/api/people/boris_test',{following:true})).status,403);
assert.equal((await boris(avatar)).status,404);
assert.deepEqual(await handles(boris('/api/people?q=anna_test')),[]);
assert.equal((await json(anna('/api/people/boris_test'))).blocked,true,'я его профиль вижу и могу разблокировать');
assert.deepEqual((await json(anna('/api/privacy'))).blocked.map(person=>person.handle),['boris_test']);
assert.equal((await anna('/api/people/anna_test',{blocked:true})).status,400);
assert.ok(!JSON.stringify(await json(anna('/api/privacy'))).includes(idOf('boris_test')),'внутренний номер не отдаём');
console.log('privacy ok');

// Таблица лидеров: скрытого не видит никто, места остальных сдвигаются
{
  for(const [handle,ms] of [['anna_test',9000],['vera_test',5000]]) {
    env.DB.prepare('UPDATE volna_listener_profiles SET listening_ms=? WHERE account_id=?').bind(ms,idOf(handle)).run();
    env.DB.prepare('INSERT INTO volna_listening_weeks(account_id,week,listening_ms) VALUES (?,?,?)').bind(idOf(handle),Math.floor((Math.floor(Date.now()/86400000)+3)/7),ms).run();
  }
  const board=async(person,path='')=>(await json(person('/api/leaderboard'+path))).leaders.map(row=>[row.position,row.key]);
  assert.deepEqual(await board(vera),[[1,'anna_test'],[2,'vera_test']]);
  assert.equal((await json(anna('/api/privacy',{leaderboard:false}))).leaderboard,false);
  assert.equal((await anna('/api/privacy',{leaderboard:'no'})).status,400);
  for(const period of ['','?period=week'])for(const person of [anna,vera])assert.deepEqual(await board(person,period),[[1,'vera_test']]);
  assert.deepEqual([(await json(anna('/api/leaderboard'))).hidden,(await json(vera('/api/leaderboard'))).hidden],[true,false]);
  const mine=await json(anna('/api/profile')), hers=await json(vera('/api/profile'));
  assert.deepEqual([mine.rank,mine.ranked,mine.rankHidden,mine.listeningMs],[null,1,true,9000]);
  assert.deepEqual([hers.rank,hers.ranked],[1,1]);
  assert.equal((await json(vera('/api/people/anna_test'))).rank,null);
  await anna('/api/privacy',{leaderboard:true});
  assert.deepEqual(await board(vera),[[1,'anna_test'],[2,'vera_test']]);
  console.log('privacy leaderboard ok');
}

// Чат использует тот же чёрный список; старые блокировки из чата переезжают в общий
{
  const kept=new Map([['blocked:'+idOf('vera_test'),{[idOf('boris_test')]:5}]]), live=new Set();
  const storage={get:async key=>structuredClone(kept.get(key)),put:async(key,value)=>{kept.set(key,structuredClone(value));},
    delete:async keys=>{for(const key of [].concat(keys))kept.delete(key);},list:async()=>new Map()};
  const hub=new ChatHub({acceptWebSocket:s=>live.add(s),getWebSockets:()=>[...live],storage},env);
  const join=async handle=>{
    let attachment=null;
    const socket={readyState:1,inbox:[],send(text){this.inbox.push(JSON.parse(text));},close(){},serializeAttachment(v){attachment=v;},deserializeAttachment:()=>attachment,
      last(type){return this.inbox.filter(message=>message.type===type).at(-1);}};
    await hub.accept(socket,{id:idOf(handle),name:handle,key:handle});
    return socket;
  };
  const a=await join('anna_test'), b=await join('boris_test'), v=await join('vera_test');
  const say=(socket,message)=>hub.webSocketMessage(socket,JSON.stringify(message));
  const box={type:'dm',device:'device-0001',pub:'A'.repeat(88),boxes:{'device-0002':{iv:'A'.repeat(16),ct:'A'.repeat(40)}}};
  await say(b,{...box,to:idOf('anna_test')});
  assert.equal(b.last('error').error,'blocked');
  await say(b,{...box,to:idOf('vera_test')});
  assert.equal(b.inbox.filter(message=>message.error==='blocked').length,2,'старая блокировка из чата действует');
  assert.equal(kept.has('blocked:'+idOf('vera_test')),false);
  assert.deepEqual((await json(vera('/api/privacy'))).blocked.map(person=>person.handle),['boris_test']);
  await say(v,{type:'block',id:idOf('boris_test'),blocked:false});
  assert.deepEqual(v.last('threads').blocked,[]);
  assert.deepEqual((await json(vera('/api/privacy'))).blocked,[]);
  await say(a,{type:'threads'});
  assert.deepEqual(a.last('threads').blocked,[idOf('boris_test')]);
  await anna('/api/people/boris_test',{blocked:false});
  await say(b,{...box,to:idOf('anna_test')});
  assert.equal(a.last('dm').message.from,idOf('boris_test'),'после разблокировки сообщения доходят');
  assert.equal((await boris('/api/people/anna_test')).status,200);
  console.log('privacy chat ok');
}

// Смена аватарки: старая ссылка показывает новую картинку, чат и комната обновляются сразу
{
  const {RoomHub}=await import('../dist/server/index.js');
  const second=btoa(String.fromCharCode(0xff,0xd8,0xff,0xe0,9,9,9,9,9,9,0xff,0xd9));
  const world=(Hub,initial=[])=>{
    const kept=new Map(initial), live=new Set();
    const storage={get:async key=>structuredClone(kept.get(key)),put:async(key,value)=>{kept.set(key,structuredClone(value));},
      delete:async keys=>{for(const key of [].concat(keys))kept.delete(key);},list:async()=>new Map()};
    const hub=new Hub({acceptWebSocket:s=>live.add(s),getWebSockets:()=>[...live],storage},env);
    const join=async(handle,face)=>{
      let attachment=null;
      const socket={readyState:1,inbox:[],send(text){this.inbox.push(JSON.parse(text));},close(){},serializeAttachment(v){attachment=v;},deserializeAttachment:()=>attachment,
        last(type){return this.inbox.filter(message=>message.type===type).at(-1);}};
      assert.equal(await hub.accept(socket,{id:idOf(handle),name:handle,key:handle,avatar:face||null}),null);
      return socket;
    };
    return {hub,join,kept,say:(socket,message)=>hub.webSocketMessage(socket,JSON.stringify(message))};
  };
  // В чате лежит сообщение с уже мёртвой ссылкой — как у тех, кто менял аватарку до исправления
  const dead='/api/profile/avatar/00000000-0000-4000-8000-000000000000';
  const chat=world(ChatHub,[['global',[{id:'m1',from:idOf('anna_test'),name:'Анна',avatar:dead,text:'привет',at:1}]],
    ['threads:'+idOf('vera_test'),{[idOf('anna_test')]:{name:'Анна',avatar:dead,at:1,unread:0}}]]);
  const a=await chat.join('anna_test',avatar), v=await chat.join('vera_test');
  assert.equal(v.last('hello').messages[0].avatar,avatar,'мёртвая ссылка заменена на текущую');
  await chat.say(v,{type:'threads'});
  assert.equal(v.last('threads').threads[idOf('anna_test')].avatar,avatar);
  const room=world(RoomHub);
  const created=await room.hub.fetch(new Request('https://room/create',{method:'POST',body:JSON.stringify({code:'abcdefgh',member:{id:idOf('anna_test'),name:'Анна',avatar},name:'Тест'})}));
  assert.equal(created.status,200);
  const ra=await room.join('anna_test',avatar), rv=await room.join('vera_test');
  await room.say(ra,{type:'chat',text:'привет'});

  const next=(await json(anna('/api/profile',{accountId:me.accountId,nickname:'Анна',avatar:second}))).avatar;
  assert.notEqual(next,avatar);
  const bytes=async(person,path)=>{const response=await person(path);return response.status===200?[...new Uint8Array(await response.arrayBuffer())][4]:response.status;};
  assert.equal(await bytes(vera,avatar),9,'старая ссылка ведёт на новую аватарку');
  assert.equal(await bytes(vera,next),9);
  await chat.say(a,{type:'profile'});
  assert.equal(v.last('person').person.avatar,next);
  await chat.say(a,{type:'say',text:'новая'});
  assert.equal(v.last('message').message.avatar,next);
  await room.say(ra,{type:'profile'});
  assert.equal(rv.last('room').room.people.find(person=>person.id===idOf('anna_test')).avatar,next);
  assert.equal(rv.last('chat').messages.find(message=>message.text==='привет').avatar,next);
  // Значок друга виден в чате, в списке переписок и в комнате
  env.DB.prepare('INSERT INTO seele_friends (account_id) VALUES (?)').bind(idOf('anna_test')).run();
  await chat.say(a,{type:'profile'});
  assert.deepEqual(v.last('person').person.marks,['friend']);
  await chat.say(a,{type:'say',text:'со значком'});
  assert.deepEqual(v.last('message').message.marks,['friend']);
  await chat.say(v,{type:'threads'});
  assert.deepEqual(v.last('threads').threads[idOf('anna_test')].marks,['friend']);
  await new Promise(done=>setTimeout(done,3100));
  await room.say(ra,{type:'profile'});
  assert.deepEqual(rv.last('room').room.people.find(person=>person.id===idOf('anna_test')).marks,['friend']);
  assert.deepEqual(rv.last('chat').messages.find(message=>message.text==='привет').marks,['friend']);
  // У кого значка нет, тот не может ни включить его, ни выключить, ни выдать себе
  const plain=['popularCreator','manualCreatorBadge','seeleFounder','seeleFriend','premium'];
  assert.deepEqual((await json(vera('/api/privacy'))).badges,[]);
  for(const badge of ['premium','wave','founder','friend','review'])for(const shown of [true,false])
    assert.equal((await vera('/api/privacy',{badge,shown})).status,403,badge+' '+shown);
  assert.equal((await vera('/api/admin/creator-badge',{person:null,granted:true})).status,403);
  assert.equal((await vera('/api/admin/creator-badge',{person:null,granted:true,badge:'friend'})).status,403);
  const {accountId:veraId}=await json(vera('/api/profile'));
  assert.equal((await vera('/api/premium/grant',{person:'vera_test',days:30,accountId:veraId})).status,403);
  assert.equal((await vera('/api/listening',{accountId:veraId,review:'open',offset:0})).status,403);
  const bare=await json(anna('/api/people/vera_test'));
  assert.deepEqual([...plain.map(key=>bare[key]),bare.reviewBadge],[false,false,false,false,false,0]);
  assert.equal(env.DB.prepare("SELECT count(*) AS n FROM seele_privacy WHERE account_id=? AND hidden_badges<>''").bind(idOf('vera_test')).all().results[0].n,0);
  // Есть один значок — остальные всё равно недоступны
  assert.equal((await anna('/api/privacy',{badge:'premium',shown:true})).status,403);
  // Скрытый значок не виден ни в профиле, ни в чате; владельческие права и остальное не меняются
  assert.deepEqual((await json(anna('/api/privacy'))).badges,[{kind:'friend',shown:true}]);
  assert.equal((await anna('/api/privacy',{badge:'crown',shown:false})).status,400);
  assert.equal((await json(vera('/api/people/anna_test'))).seeleFriend,true);
  assert.equal((await json(vera('/api/people/anna_test'))).granted,undefined);
  const before=(await json(anna('/api/privacy'))).searchable;
  assert.deepEqual((await json(anna('/api/privacy',{badge:'friend',shown:false}))).badges,[{kind:'friend',shown:false}]);
  assert.equal((await json(anna('/api/privacy'))).searchable,before);
  assert.equal((await json(vera('/api/people/anna_test'))).seeleFriend,false);
  assert.equal((await json(anna('/api/profile'))).seeleFriend,false);
  await chat.say(a,{type:'profile'});
  assert.deepEqual(v.last('person').person.marks,[]);
  await anna('/api/privacy',{searchable:true});
  assert.deepEqual((await json(anna('/api/privacy',{badge:'friend',shown:true}))).badges,[{kind:'friend',shown:true}]);
  assert.equal((await json(vera('/api/people/anna_test'))).seeleFriend,true);
  // Premium-значок после возврата снова виден: ответ всегда говорит, скрыт он или нет
  assert.equal((await json(anna('/api/profile'))).premiumHidden,false);
  // Порядок значков: только свои и каждый один раз
  {
    env.DB.prepare('INSERT OR IGNORE INTO seele_friends (account_id) VALUES (?)').bind(idOf('anna_test')).run();
    env.DB.prepare('INSERT OR IGNORE INTO seele_review_badges (account_id,year) VALUES (?,2026)').bind(idOf('anna_test')).run();
    const own=(await json(anna('/api/privacy'))).badges.map(item=>item.kind), order=[...own].reverse();
    assert.ok(own.length>1);
    for(const bad of [own.slice(1),[...own,'premium'],own.map(()=>own[0]),'premium',['x',...own.slice(1)]])assert.equal((await anna('/api/privacy',{badgeOrder:bad})).status,400);
    assert.deepEqual((await json(anna('/api/privacy',{badgeOrder:order}))).badges.map(item=>item.kind),order);
    assert.deepEqual((await json(vera('/api/people/anna_test'))).badgeOrder,order);
    await anna('/api/privacy',{badge:order[0],shown:false});await anna('/api/privacy',{badge:order[0],shown:true});
    assert.deepEqual((await json(anna('/api/profile'))).badgeOrder,order);
    await anna('/api/privacy',{badgeOrder:own});
    env.DB.prepare('DELETE FROM seele_review_badges').bind().run();
  }
  // Чужие итоги года: видны, только если досмотрены, не выключены, значок не скрыт и нет блокировки
  const review=async()=>(await vera('/api/people/anna_test/review?year=2027')).status, set=sql=>env.DB.prepare('UPDATE seele_review_badges SET '+sql+' WHERE account_id=?').bind(idOf('anna_test')).run();
  assert.equal(await review(),404);
  env.DB.prepare('INSERT INTO seele_review_badges (account_id,year) VALUES (?,2027)').bind(idOf('anna_test')).run();
  assert.equal(await review(),404);
  set('finished=1');assert.equal(await review(),200);
  const others=await json(vera('/api/people/anna_test/review?year=2027'));
  assert.equal(others.owner,'Анна');assert.equal(others.link,undefined);assert.ok(!JSON.stringify(others).includes(idOf('anna_test')));
  assert.equal((await json(vera('/api/people/anna_test'))).reviewOpen,true);
  set('shown=0');assert.equal(await review(),404);set('shown=1');
  await anna('/api/privacy',{badge:'review',shown:false});assert.equal(await review(),404);
  await anna('/api/privacy',{badge:'review',shown:true});assert.equal(await review(),200);
  await anna('/api/people/vera_test',{blocked:true});assert.equal(await review(),404);
  await anna('/api/people/vera_test',{blocked:false});assert.equal(await review(),200);
  // Старая ссылка не обходит скрытие, а после удаления аватарки ничего не показывает
  await anna('/api/people/vera_test',{avatarHidden:true});
  assert.deepEqual([await bytes(vera,avatar),await bytes(vera,next)],[404,404]);
  await anna('/api/people/vera_test',{avatarHidden:false});
  await anna('/api/profile',{accountId:me.accountId,nickname:'Анна',avatar:null});
  assert.equal(await bytes(vera,avatar),404);
  console.log('avatar change ok');
}
