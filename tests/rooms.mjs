// «Комнаты»: общая очередь, права гостей, чат, переключение трека по окончании и закрытие комнаты.
import assert from 'node:assert/strict';
const {RoomHub}=await import('../dist/server/index.js');
const sockets=new Set(), kept=new Map();
const storage={get:async key=>kept.get(key),put:async(key,value)=>{kept.set(key,structuredClone(value));},deleteAll:async()=>kept.clear(),setAlarm:async()=>{}};
let hub=new RoomHub({acceptWebSocket:s=>sockets.add(s),getWebSockets:()=>[...sockets],storage});
function socket() {
  let attachment=null;
  return {readyState:1,inbox:[],send(t){this.inbox.push(JSON.parse(t));},close(){this.readyState=3;sockets.delete(this);},
    serializeAttachment(v){attachment=v;},deserializeAttachment(){return attachment;},
    last(type){return this.inbox.filter(m=>m.type===type).at(-1);}};
}
const track=(id,duration=180)=>({id,title:'Трек '+id,artist:'Артист',duration,cover:'https://img.example/'+id+'.jpg',url:'javascript:alert(1)'});
const host={id:'member:host',name:'Хост'}, guest={id:'member:guest',name:'Гость'};
const create=await hub.fetch(new Request('https://room/create',{method:'POST',body:JSON.stringify({code:'abcdefgh',member:host,name:'для двоих',perms:{add:true},track:track('a')})}));
assert.equal(create.status,200);
assert.equal((await hub.fetch(new Request('https://room/create',{method:'POST',body:JSON.stringify({code:'abcdefgh',member:host})}))).status,409);
const info=await (await hub.fetch(new Request('https://room/info'))).json();
assert.equal(info.name,'для двоих');assert.equal(info.track.title,'Трек a');

const h=socket(), g=socket();
assert.equal(await hub.accept(h,host),null);
assert.equal(await hub.accept(g,guest),null);
let room=g.last('room').room;
assert.equal(room.queue.length,1);assert.equal(room.current,0);assert.equal(room.playing,true);
assert.equal(room.queue[0].track.url,undefined,'небезопасные ссылки отбрасываются');
assert.deepEqual(room.people.map(p=>p.name),['Хост','Гость']);

// Гость может добавлять, но не управлять плеером
await hub.webSocketMessage(g,JSON.stringify({type:'add',track:track('b')}));
assert.equal(h.last('room').room.queue.length,2);
await hub.webSocketMessage(g,JSON.stringify({type:'next'}));
assert.equal(g.last('error').error,'not_allowed');
await hub.webSocketMessage(g,JSON.stringify({type:'move',key:h.last('room').room.queue[1].key,direction:-1}));
assert.equal(g.last('error').error,'not_allowed');
// Свой трек гость удалить может
const bKey=h.last('room').room.queue[1].key;
await hub.webSocketMessage(g,JSON.stringify({type:'remove',key:bKey}));
assert.equal(h.last('room').room.queue.length,1);
await hub.webSocketMessage(g,JSON.stringify({type:'add',tracks:[track('b'),track('c')]}));

// «Закончилось» сразу после начала от гостя не переключает (у него трек мог не загрузиться)
const aKey=h.last('room').room.queue[0].key;
await hub.webSocketMessage(g,JSON.stringify({type:'ended',key:aKey}));
assert.equal(h.last('room').room.current,0);
// От хоста переключает, и только один раз
await hub.webSocketMessage(h,JSON.stringify({type:'ended',key:aKey}));
await hub.webSocketMessage(h,JSON.stringify({type:'ended',key:aKey}));
room=g.last('room').room;
assert.equal(room.current,1);assert.equal(room.queue[1].track.id,'b');

// Хост ставит паузу, перематывает, меняет права
await hub.webSocketMessage(h,JSON.stringify({type:'toggle',playing:false,position:42}));
room=g.last('room').room;assert.equal(room.playing,false);assert.equal(room.position,42);
await hub.webSocketMessage(h,JSON.stringify({type:'settings',perms:{add:true,reorder:true,control:true}}));
await hub.webSocketMessage(g,JSON.stringify({type:'next'}));
assert.equal(h.last('room').room.current,2);
await hub.webSocketMessage(g,JSON.stringify({type:'next'}));
room=h.last('room').room;assert.equal(room.playing,false);assert.equal(room.finished,true);
// В доигравшую комнату добавили трек — он сразу играет
await hub.webSocketMessage(g,JSON.stringify({type:'add',track:track('d')}));
room=h.last('room').room;assert.equal(room.current,3);assert.equal(room.playing,true);

// Чат и ограничение частоты
await hub.webSocketMessage(g,JSON.stringify({type:'chat',text:'  ага,\u202e музыку слушаю  '}));
assert.equal(h.last('message').message.text,'ага, музыку слушаю');
for(let i=0;i<10;i++)await hub.webSocketMessage(g,JSON.stringify({type:'chat',text:'спам '+i}));
assert.equal(g.last('error').error,'slow_down');

// После «сна» объекта комната берётся из хранилища
hub=new RoomHub({acceptWebSocket:s=>sockets.add(s),getWebSockets:()=>[...sockets],storage});
await hub.webSocketMessage(g,JSON.stringify({type:'hello'}));
assert.equal(g.last('room').room.queue.length,4);

// Хост выгоняет гостя: тот больше не войдёт
await hub.webSocketMessage(g,JSON.stringify({type:'kick',id:host.id}));
assert.equal(g.last('error').error,'not_allowed');
await hub.webSocketMessage(h,JSON.stringify({type:'kick',id:guest.id}));
assert.equal(g.last('kicked').type,'kicked');assert.equal(g.readyState,3);
assert.equal((await hub.accept(socket(),guest)).status,403);

// Хост закрывает комнату — она удаляется
await hub.webSocketMessage(h,JSON.stringify({type:'end'}));
assert.equal(h.last('closed').type,'closed');
assert.equal(kept.size,0);
assert.equal((await hub.fetch(new Request('https://room/info'))).status,404);
console.log('rooms ok');
// Большой плейлист добавляется одним сообщением, но не больше лимита очереди
{
  const big=new RoomHub({acceptWebSocket:s=>sockets.add(s),getWebSockets:()=>[...sockets],storage:{get:async()=>null,put:async()=>{},deleteAll:async()=>{},setAlarm:async()=>{}}});
  await big.fetch(new Request('https://room/create',{method:'POST',body:JSON.stringify({code:'bigbigbi',member:host,perms:{add:true}})}));
  sockets.clear();
  const s1=socket();await big.accept(s1,guest);
  const many=Array.from({length:250},(_,i)=>track('p'+i));
  await big.webSocketMessage(s1,JSON.stringify({type:'add',tracks:many}));
  assert.equal(s1.last('room').room.queue.length,250);
  assert.equal(s1.last('room').room.playing,true);
  await big.webSocketMessage(s1,JSON.stringify({type:'add',tracks:many.slice(0,60)}));
  assert.equal(s1.last('error').error,'queue_full');
  console.log('rooms bulk ok');
}
