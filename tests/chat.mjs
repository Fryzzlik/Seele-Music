// «Общение»: общий чат (только текст, модерация владельцем) и личные сообщения, которые сервер не может прочитать.
import assert from 'node:assert/strict';
const {ChatHub}=await import('../dist/server/index.js');
const {createDeviceKeys,sealMessage,openMessage,safetyCode}=await import('../dist/chat-crypto.js');

const kept=new Map(), sockets=new Set();
const storage={
  get:async key=>structuredClone(kept.get(key)),
  put:async(key,value)=>{kept.set(key,structuredClone(value));},
  delete:async keys=>{for(const key of [].concat(keys))kept.delete(key);},
  list:async({prefix='',reverse=false,limit=Infinity}={})=>{
    let keys=[...kept.keys()].filter(key=>key.startsWith(prefix)).sort();
    if(reverse)keys.reverse();
    return new Map(keys.slice(0,limit).map(key=>[key,structuredClone(kept.get(key))]));
  },
};
const hub=new ChatHub({acceptWebSocket:s=>sockets.add(s),getWebSockets:()=>[...sockets],storage});
function socket() {
  let attachment=null;
  return {readyState:1,inbox:[],send(t){this.inbox.push(JSON.parse(t));},close(){this.readyState=3;sockets.delete(this);},
    serializeAttachment(v){attachment=v;},deserializeAttachment(){return attachment;},last(type){return this.inbox.filter(m=>m.type===type).at(-1);}};
}
const owner={id:'owner',name:'Владелец',admin:true}, alice={id:'member:alice',name:'Алиса'}, bob={id:'member:bob',name:'Боб'}, eve={id:'member:eve',name:'Ева'};
const o=socket(), a=socket(), b=socket(), e=socket();
for(const [s,m] of [[o,owner],[a,alice],[b,bob],[e,eve]])assert.equal(await hub.accept(s,m),null);
const say=(s,m)=>hub.webSocketMessage(s,JSON.stringify(m));

// Общий чат: только текст, управляющие символы вырезаются
await say(a,{type:'say',text:'  всем привет\u202e  '});
assert.equal(b.last('message').message.text,'всем привет');
await say(e,{type:'say',text:'спам'});
const spam=b.last('message').message.id;
await say(a,{type:'delete',id:spam});
assert.equal(a.last('error').error,'not_allowed','чужое удалять нельзя');
// Владелец блокирует Еву: её сообщения пропадают, писать она больше не может
await say(o,{type:'ban',id:eve.id});
assert.equal(b.last('deleted').id,spam);
assert.equal(e.last('banned').type,'banned');
await say(e,{type:'say',text:'я снова'});
assert.equal(e.last('error').error,'banned');
for(let i=0;i<7;i++)await say(b,{type:'say',text:'сообщение '+i});
assert.equal(b.last('error').error,'slow_down');

// Личные сообщения: у каждого устройства свой ключ
const aliceKeys={...await createDeviceKeys(),device:'alice-phone-1'};
const bobKeys={...await createDeviceKeys(),device:'bob-laptop-1'};
const evilKeys={...await createDeviceKeys(),device:'eve-device-1'};
await say(a,{type:'key',device:aliceKeys.device,pub:aliceKeys.pub});
await say(b,{type:'key',device:bobKeys.device,pub:bobKeys.pub});
await say(a,{type:'keys',ids:[bob.id,alice.id]});
const keys=a.last('keys').keys;
assert.equal(keys[bob.id][0].pub,bobKeys.pub);
const boxes=await sealMessage('секрет для Боба',aliceKeys,[...keys[bob.id],...keys[alice.id]],alice.id,bob.id);
await say(a,{type:'dm',to:bob.id,device:aliceKeys.device,pub:aliceKeys.pub,boxes,person:{name:'Боб'}});
const delivered=b.last('dm').message;
assert.equal(e.last('dm'),undefined,'чужим не приходит');
// Сервер хранит только шифр
const stored=JSON.stringify([...kept.entries()].filter(([key])=>key.startsWith('dm:')));
assert.ok(!stored.includes('секрет'),'на сервере нет текста');
assert.equal(await openMessage(delivered,bobKeys),'секрет для Боба');
assert.equal(await openMessage(delivered,aliceKeys),'секрет для Боба','отправитель видит своё сообщение');
assert.equal(await openMessage(delivered,evilKeys),null,'чужой ключ не расшифрует');
// Подмена: сервер не может переадресовать сообщение другому человеку
assert.equal(await openMessage({...delivered,to:eve.id},bobKeys),null);
const tampered=structuredClone(delivered);tampered.boxes[bobKeys.device].ct=tampered.boxes[aliceKeys.device].ct;
assert.equal(await openMessage(tampered,bobKeys),null);
// Код безопасности одинаков у обоих
assert.equal(await safetyCode([aliceKeys.pub,bobKeys.pub]),await safetyCode([bobKeys.pub,aliceKeys.pub]));
// История и список переписок
await say(b,{type:'threads'});
assert.equal(b.last('threads').threads[alice.id].unread,1);
await say(b,{type:'history',with:alice.id});
assert.equal(b.last('history').messages.length,1);
await say(b,{type:'threads'});
assert.equal(b.last('threads').threads[alice.id].unread,0);
// Блокировка: Боб заблокировал Алису — её сообщения не доходят
await say(b,{type:'block',id:alice.id});
await say(a,{type:'dm',to:bob.id,device:aliceKeys.device,pub:aliceKeys.pub,boxes});
assert.equal(a.last('error').error,'blocked');
// Хранится не больше 80 последних сообщений переписки
await say(b,{type:'block',id:alice.id,blocked:false});
hub.rates.clear();
for(let i=0;i<85;i++){hub.rates.clear();await say(a,{type:'dm',to:bob.id,device:aliceKeys.device,pub:aliceKeys.pub,boxes});}
assert.ok([...kept.keys()].filter(key=>key.startsWith('dm:')).length<=80);
console.log('chat ok');
// Найти человека по нику и написать ему: адрес профиля превращается в собеседника, только если он заходил в «Общение»
{
  const c=socket();await hub.accept(c,{id:'member:carol',name:'Кэрол',key:'carol'});
  await say(a,{type:'resolve',key:'@Carol'});
  assert.equal(a.last('resolved').person.id,'member:carol');
  await say(a,{type:'resolve',key:'nobody'});
  assert.equal(a.last('resolved').person,null);
  await say(c,{type:'resolve',key:'carol'});
  assert.equal(c.last('resolved').self,true);
  await say(c,{type:'say',text:'привет'});
  assert.equal(a.last('message').message.key,'carol','в общем чате есть адрес профиля');
  console.log('chat people ok');
}
