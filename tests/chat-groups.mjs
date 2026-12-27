// Группы: состав, запросы незнакомым, шифрование и права создателя.
import assert from 'node:assert/strict';
const {ChatHub}=await import('../dist/server/index.js');
const {createDeviceKeys,sealMessage,sealGroup,openGroup,groupSecret,openMessage}=await import('../dist/chat-crypto.js');
const kept=new Map(), sockets=new Set();
const storage={get:async key=>structuredClone(kept.get(key)),put:async(key,value)=>{assert.ok(JSON.stringify(value).length<2e6);kept.set(key,structuredClone(value));},
  delete:async keys=>{for(const key of [].concat(keys))kept.delete(key);},
  list:async({prefix='',reverse=false,limit=Infinity}={})=>{let keys=[...kept.keys()].filter(key=>key.startsWith(prefix)).sort();if(reverse)keys.reverse();
    return new Map(keys.slice(0,limit).map(key=>[key,structuredClone(kept.get(key))]));}};
const hub=new ChatHub({acceptWebSocket:s=>sockets.add(s),getWebSockets:()=>[...sockets],storage});
const socket=()=>{let attachment=null;return {readyState:1,inbox:[],send(t){this.inbox.push(JSON.parse(t));},close(){this.readyState=3;sockets.delete(this);},
  serializeAttachment(v){attachment=v;},deserializeAttachment(){return attachment;},last(type){return this.inbox.filter(m=>m.type===type).at(-1);},all(type){return this.inbox.filter(m=>m.type===type);}};};
const say=(s,m)=>hub.webSocketMessage(s,JSON.stringify(m));
const people={};
for(const name of ['ann','ben','cat','eve']) {
  const s=socket(), id='member:'+name;
  assert.equal(await hub.accept(s,{id,name}),null);
  const keys={...await createDeviceKeys(),device:name+'-device-1'};
  await say(s,{type:'key',device:keys.device,pub:keys.pub});
  people[name]={s,id,keys};
}
const {ann,ben,cat,eve}=people;
// Аня и Бен знакомы, с Катей Аня ещё не общалась.
const box=await sealMessage('привет',ann.keys,[ben.keys],ann.id,ben.id);
await say(ann.s,{type:'dm',to:ben.id,device:ann.keys.device,pub:ann.keys.pub,boxes:box,person:{name:'ben'}});
await say(ben.s,{type:'accept',id:ann.id});

await say(ann.s,{type:'group-new',name:'  ',ids:[ben.id]});
assert.equal(ann.s.last('error').error,'group_name');
await say(ann.s,{type:'group-new',name:'Свои',ids:[ben.id,cat.id,'member:nobody',ann.id]});
const ready=ann.s.last('group-ready'), id=ready.id;
assert.match(id,/^group:[0-9a-f]{16}$/);
assert.equal(ready.refused,1,'несуществующего человека не добавили');
assert.equal(ready.asked,1);
assert.equal(ben.s.last('threads').threads[id].request,undefined,'знакомый сразу в группе');
assert.equal(cat.s.last('threads').threads[id].request,true,'незнакомому — запрос');
assert.equal(cat.s.last('threads').threads[id].by,'ann');

const post=async(who,text)=>{
  await say(who.s,{type:'keys',group:id,ref:1});
  const keys=who.s.last('keys').keys;
  if(!keys)return null;
  await say(who.s,{type:'gm',to:id,device:who.keys.device,pub:who.keys.pub,...await sealGroup(text,who.keys,Object.values(keys).flat(),who.id,id)});
  return keys;
};
const keys=await post(ann,'секрет группы');
assert.deepEqual(Object.keys(keys).sort(),[ann.id,ben.id],'ключи только у вступивших');
const got=ben.s.last('gm');
assert.equal(await openGroup(got.message,ben.keys),'секрет группы');
assert.deepEqual(Object.keys(got.message.wraps),[ben.keys.device],'чужие ключи не рассылаются');
assert.equal(got.thread.unread,1);
assert.equal(got.thread.group,true);
assert.equal(await openGroup(got.message,eve.keys),null);
assert.equal(await openGroup({...got.message,from:cat.id},ben.keys),null,'автора подменить нельзя');
assert.equal(cat.s.last('gm'),undefined,'до согласия сообщения не приходят');
assert.ok(!JSON.stringify([...kept]).includes('секрет группы'),'сервер видит только шифр');

// Посторонние ничего не могут
const before=eve.s.inbox.length;
await say(eve.s,{type:'history',with:id});await say(eve.s,{type:'group-info',id});
assert.equal(eve.s.inbox.length,before,'посторонним не отвечаем');
assert.equal(await post(eve,'я тут'),null);
await say(eve.s,{type:'gm',to:id,device:eve.keys.device,pub:eve.keys.pub,...await sealGroup('x',eve.keys,[ben.keys],eve.id,id)});
assert.equal(eve.s.last('error').error,'no_group');
await say(cat.s,{type:'group-add',id,ids:[eve.id]});
assert.equal(cat.s.last('error').error,'no_group','пока не вступила, звать нельзя');
await say(eve.s,{type:'dm',to:id,device:eve.keys.device,pub:eve.keys.pub,boxes:box});
assert.equal(eve.s.last('error').error,'bad_message');
await say(eve.s,{type:'group-answer',id,join:true});
assert.equal(eve.s.last('error').error,'no_group','без приглашения не войти');

// Катя соглашается: старого не видит, новое читает
await new Promise(done=>setTimeout(done,20));
await say(cat.s,{type:'accept',id});
assert.equal(cat.s.last('threads').threads[id].request,undefined);
await say(cat.s,{type:'history',with:id});
assert.deepEqual(cat.s.last('history').messages.map(entry=>entry.system),['joined']);
await post(ben,'всем привет');
assert.equal(await openGroup(cat.s.last('gm').message,cat.keys),'всем привет');
await say(ann.s,{type:'history',with:id});
assert.deepEqual(ann.s.last('history').messages.map(entry=>entry.system||'text'),['created','added','text','joined','text']);
await say(ann.s,{type:'threads'});
assert.equal(ann.s.last('threads').threads[id].unread,0);

// Новое устройство Бена: старое передаёт ему ключи сообщений
const fresh={...await createDeviceKeys(),device:'ben-device-2'};
await say(ben.s,{type:'key',device:fresh.device,pub:fresh.pub});
await say(ben.s,{type:'history',with:id,peek:true});
const old=ben.s.last('history').messages.find(entry=>entry.wraps && entry.from===ann.id);
const boxes=await sealMessage(await groupSecret(old,ben.keys),ben.keys,[fresh],old.from,old.to);
await say(ben.s,{type:'share',with:id,pub:ben.keys.pub,items:[{id:old.id,at:old.at,boxes}]});
await say(ben.s,{type:'history',with:id});
assert.equal(await openGroup(ben.s.last('history').messages.find(entry=>entry.id===old.id),fresh),'секрет группы');

// Картинка: ставит создатель, видят только участники
const jpeg=btoa('\xff\xd8\xff'+'x'.repeat(300)+'\xff\xd9');
await say(ben.s,{type:'group-photo',id,photo:jpeg});
assert.equal(ben.s.last('error').error,'not_group_owner');
await say(ann.s,{type:'group-photo',id,photo:btoa('<svg onload=alert(1)>')});
assert.equal(ann.s.last('error').error,'bad_photo');
await say(ann.s,{type:'group-photo',id,photo:jpeg});
const link=ben.s.last('group').group.avatar;
assert.match(link,/^\/api\/chat\/group\/[0-9a-f]{16}\/[0-9a-f]{16}$/);
assert.equal(ben.s.last('gm').thread.avatar,link);
const picture=who=>hub.fetch(new Request('https://chat/picture/'+id.slice(6),{headers:{'X-Chat-Member':who.id}}));
assert.equal((await picture(ben)).headers.get('Content-Type'),'image/jpeg');
assert.equal((await (await picture(ben)).arrayBuffer()).byteLength,305);
assert.equal((await picture(eve)).status,404,'посторонний картинку не увидит');
await say(ann.s,{type:'group-photo',id,photo:null});
assert.equal(ben.s.last('group').group.avatar,null);
assert.equal((await picture(ben)).status,404);
await say(ann.s,{type:'group-photo',id,photo:jpeg});
// Права создателя
await say(ben.s,{type:'group-kick',id,who:cat.id});
assert.equal(ben.s.last('error').error,'not_group_owner');
await say(ben.s,{type:'group-name',id,name:'Взлом'});
assert.equal(ben.s.last('error').error,'not_group_owner');
await say(ann.s,{type:'group-name',id,name:'Наши'});
assert.equal(cat.s.last('group').group.name,'Наши');
assert.equal(cat.s.last('gm').message.system,'renamed');
await say(ann.s,{type:'group-kick',id,who:cat.id});
assert.equal(cat.s.last('cleared').id,id);
assert.equal(cat.s.last('threads').threads[id],undefined);
const count=cat.s.all('gm').length;
await post(ben,'без Кати');
assert.equal(cat.s.all('gm').length,count,'удалённому ничего не приходит');
// Группу нельзя «удалить у себя», оставшись в ней; заглушить можно
await say(ben.s,{type:'clear',id});await say(ben.s,{type:'flag',id,muted:true});
assert.equal(ben.s.last('threads').threads[id].muted,true);
// Создатель ушёл — группа переходит следующему, последний стирает всё
await say(ann.s,{type:'group-leave',id});
assert.equal(ben.s.last('group').group.owner,ben.id);
await say(ben.s,{type:'group-leave',id});
assert.ok(![...kept.keys()].some(key=>key.includes(id)),'от группы ничего не осталось');
// Блокировка: звать нельзя
await say(ben.s,{type:'block',id:ann.id,blocked:true});
await say(ann.s,{type:'group-new',name:'Ещё раз',ids:[ben.id]});
assert.equal(ann.s.last('group-ready').refused,1);
// Большая группа помещается: 30 человек по 8 устройств
const many=[];for(let i=0;i<240;i++)many.push({device:'device-'+String(i).padStart(4,'0'),pub:ben.keys.pub});
const big=await sealGroup('я'.repeat(2000),ann.keys,many,ann.id,id);
assert.ok(JSON.stringify(big).length<150000,'сообщение проходит по размеру');
assert.equal(typeof await openMessage({boxes:big.wraps,pub:ann.keys.pub,from:ann.id,to:id},{...ben.keys,device:'device-0003'}),'string');
console.log('chat groups ok');
