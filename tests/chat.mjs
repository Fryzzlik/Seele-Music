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
// Мёртвые соединения не считаются «в сети» и закрываются при следующем входе
{
  const live=new Set(), pings=new Map();
  const quiet=new ChatHub({acceptWebSocket:s=>live.add(s),getWebSockets:()=>[...live],getWebSocketAutoResponseTimestamp:s=>pings.get(s)||null,storage});
  const one=socket(), two=socket(), three=socket();
  await quiet.accept(one,{id:'member:one',name:'1'});await quiet.accept(two,{id:'member:two',name:'2'});
  assert.equal(quiet.online(),2);
  for(const s of [one,two])s.serializeAttachment({...s.deserializeAttachment(),at:Date.now()-600000});
  pings.set(two,new Date(Date.now()-20000));
  assert.equal(quiet.online(),1,'телефон без связи не в сети');
  await quiet.accept(three,{id:'member:three',name:'3'});
  assert.equal(one.readyState,3,'мёртвое соединение закрыто');
  assert.equal(two.readyState,1);
  assert.equal(three.last('hello').online,2);
  console.log('chat online ok');
}
// Повтор отправки после обрыва не создаёт копию, а отправитель получает подтверждение
{
  hub.rates.clear();
  const before=hub.global.length, cid='abcdef0123456789';
  await say(a,{type:'say',text:'один раз',cid});await say(a,{type:'say',text:'один раз',cid});
  assert.equal(hub.global.length,before+1);
  assert.equal(a.last('message').message.cid,cid);
  await say(a,{type:'say',text:' \u202e ',cid:'abcdef0123456700'});
  assert.equal(a.last('error').cid,'abcdef0123456700');
  console.log('chat resend ok');
}
// Новый компьютер читает старую переписку после того, как телефон перешифровал её для него
{
  const pc={...await createDeviceKeys(),device:'bob-pc-00001'};
  await say(b,{type:'key',device:pc.device,pub:pc.pub});
  await say(b,{type:'history',with:alice.id});
  const old=b.last('history').messages[0];
  assert.equal(await openMessage(old,pc),null);
  const text=await openMessage(old,bobKeys);
  const fresh=await sealMessage(text,bobKeys,[{device:pc.device,pub:pc.pub}],old.from,old.to);
  const items=[{id:old.id,at:old.at,boxes:fresh}];
  // Посторонний и собеседник не могут подложить шифр для чужого устройства
  await say(a,{type:'share',with:bob.id,pub:aliceKeys.pub,items});
  await say(o,{type:'share',with:bob.id,pub:bobKeys.pub,items});
  const read=async()=>{await say(b,{type:'history',with:alice.id});return b.last('history').messages.find(m=>m.id===old.id);};
  assert.equal((await read()).boxes[pc.device],undefined);
  await say(b,{type:'share',with:alice.id,pub:bobKeys.pub,items});
  assert.equal(b.last('shared').with,alice.id);
  assert.equal(await openMessage(await read(),pc),'секрет для Боба');
  assert.equal(await openMessage(await read(),bobKeys),'секрет для Боба','старое устройство читает как раньше');
  // Готовый шифр заменить нельзя
  await say(b,{type:'share',with:alice.id,pub:bobKeys.pub,items:[{...items[0],boxes:{[bobKeys.device]:fresh[pc.device]}}]});
  assert.equal(await openMessage(await read(),bobKeys),'секрет для Боба');
  console.log('chat share ok');
}
// Включённый компьютер не выпадает из списка устройств, сколько бы новых входов ни было
{
  const carol={id:'member:carol',name:'Кэрол'}, pc=socket(), phone=socket();
  for(const s of [pc,phone])await hub.accept(s,carol);
  const pub=aliceKeys.pub, add=(s,device,temp)=>say(s,{type:'key',device,pub,temp});
  await add(pc,'carol-pc-0001');
  await add(phone,'carol-old-0001');
  for(let i=0;i<6;i++)await add(phone,'carol-tab-000'+i,true);
  for(let i=0;i<4;i++)await add(phone,'carol-new-000'+i);
  const list=async()=>{await say(phone,{type:'keys',ids:[carol.id]});return phone.last('keys').keys[carol.id].map(entry=>entry.device);};
  let devices=await list();
  assert.equal(devices.length,10);
  assert.ok(devices.includes('carol-pc-0001') && devices.includes('carol-old-0001'),'сначала уходят приватные вкладки');
  for(let i=4;i<16;i++)await add(phone,'carol-new-00'+(10+i));
  devices=await list();
  assert.equal(devices.length,10);
  assert.ok(devices.includes('carol-pc-0001'),'компьютер в сети остаётся');
  assert.ok(!devices.includes('carol-old-0001'),'давно не заходивший уходит');
  // Просьба прислать шифр доходит только до своих устройств
  const before=b.inbox.length;
  await say(pc,{type:'need',with:bob.id});
  assert.deepEqual(phone.last('need'),{type:'need',with:bob.id});
  assert.equal(pc.last('need'),undefined);
  assert.equal(b.inbox.length,before);
  console.log('chat devices ok');
}
// Запросы на переписку: незнакомец шлёт не больше трёх сообщений, пока его не приняли
{
  const from=socket(), to=socket(), other=socket();
  const x={id:'member:xavier',name:'Ксавье'}, y={id:'member:yana',name:'Яна'};
  await hub.accept(from,x);await hub.accept(to,y);
  const mail={device:aliceKeys.device,pub:aliceKeys.pub,boxes};
  const write=(s,id)=>{hub.rates.clear();return say(s,{type:'dm',to:id,...mail});};
  const threads=async s=>{await say(s,{type:'threads'});return s.last('threads').threads;};
  for(let i=0;i<3;i++)await write(from,y.id);
  assert.equal(to.last('dm').thread.request,true);
  assert.equal(from.last('dm').thread.pending,true);
  await write(from,y.id);
  assert.deepEqual([from.last('error').error,from.last('error').dm],['wait_request',y.id]);
  assert.equal((await threads(to))[x.id].unread,3,'лишнее не дошло');
  // Отказ: запрос исчезает, повторить нельзя, отправитель об отказе не узнаёт
  await say(to,{type:'decline',id:x.id});
  assert.equal((await threads(to))[x.id],undefined);
  assert.equal((await threads(from))[y.id].pending,true);
  await write(from,y.id);
  assert.equal(from.last('error').error,'wait_request');
  assert.equal((await threads(to))[x.id],undefined);
  // Яна сама написала — значит, разрешила
  await write(to,x.id);
  assert.equal((await threads(from))[y.id].pending,undefined);
  const errors=from.inbox.filter(m=>m.type==='error').length;
  for(let i=0;i<5;i++)await write(from,y.id);
  assert.equal(from.inbox.filter(m=>m.type==='error').length,errors,'после ответа пишет свободно');
  // Кнопка «Принять»
  const z={id:'member:zoe',name:'Зоя'};await hub.accept(other,z);
  await write(other,y.id);
  await say(other,{type:'accept',id:y.id});
  assert.equal((await threads(to))[z.id].request,true,'сам себе запрос не примешь');
  await say(to,{type:'accept',id:z.id});
  assert.equal((await threads(to))[z.id].request,undefined);
  assert.equal(other.last('threads').threads[y.id].pending,undefined,'отправителю пришло обновление');
  // Рассылка незнакомцам ограничена
  for(let i=0;i<20;i++)await write(other,'member:crowd'+i);
  assert.equal(other.last('error')?.error,'too_many_requests');
  // Заглушённая остаётся в архиве, обычная возвращается при новом сообщении
  await say(to,{type:'flag',id:x.id,archived:true});
  assert.equal(to.last('threads').threads[x.id].archived,true);
  await write(from,y.id);
  assert.equal((await threads(to))[x.id].archived,undefined);
  await say(to,{type:'flag',id:x.id,archived:true,muted:true});
  await write(from,y.id);
  const kept2=(await threads(to))[x.id];
  assert.deepEqual([kept2.archived,kept2.muted],[true,true]);
  await say(to,{type:'prefs',archiveHidden:true});
  assert.equal(to.last('threads').prefs.archiveHidden,true);
  await say(to,{type:'flag',id:'__proto__',muted:true});
  // Удаление чата: только у себя, новое сообщение приходит как от знакомого и без старых
  const history=async(s,id)=>{await say(s,{type:'history',with:id});return s.last('history').messages.length;};
  const stored=()=>[...kept].filter(([key,value])=>key.startsWith('dm:') && [value.from,value.to].includes(x.id) && [value.from,value.to].includes(y.id)).length;
  const before=await history(from,y.id), all=stored();
  assert.ok(before>1);
  await new Promise(r=>setTimeout(r,3));
  await say(to,{type:'clear',id:x.id});
  assert.equal(to.last('cleared').id,x.id);
  assert.equal((await threads(to))[x.id],undefined);
  assert.equal(await history(to,x.id),0);
  assert.equal(await history(from,y.id),before,'у собеседника переписка осталась');
  assert.ok((await threads(from))[y.id]);
  await new Promise(r=>setTimeout(r,3));
  await write(from,y.id);
  assert.equal((await threads(to))[x.id].request,undefined);
  assert.equal(await history(to,x.id),1);
  assert.equal(stored(),all+1);
  await new Promise(r=>setTimeout(r,3));
  await say(from,{type:'clear',id:y.id});
  assert.equal(stored(),1,'удалённое обоими стёрто с сервера, остальное цело');
  assert.equal(await history(to,x.id),1);
  await say(to,{type:'clear',id:'__proto__'});
  console.log('chat requests ok');
}
// Уведомления: шифруются для браузера получателя, не идут, пока он смотрит на сайт, и не уходят на чужие адреса
{
  const b64=bytes=>Buffer.from(bytes).toString('base64url');
  const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const pub=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey)), auth=crypto.getRandomValues(new Uint8Array(16));
  const sent=[];let status=201;
  hub.env={fetch:async(url,options)=>{sent.push({url,...options});return new Response(null,{status});}};
  const {createECDH,hkdfSync,createDecipheriv,createPublicKey,verify}=await import('node:crypto');
  const open=async body=>{
    const data=Buffer.from(body), salt=data.subarray(0,16), key=data.subarray(21,86), sealed=data.subarray(86);
    const jwk=await crypto.subtle.exportKey('jwk',pair.privateKey), ecdh=createECDH('prime256v1');
    ecdh.setPrivateKey(Buffer.from(jwk.d,'base64url'));
    const secret=hkdfSync('sha256',ecdh.computeSecret(key),auth,Buffer.concat([Buffer.from('WebPush: info\0'),pub,key]),32);
    const cek=Buffer.from(hkdfSync('sha256',secret,salt,'Content-Encoding: aes128gcm\0',16)), iv=Buffer.from(hkdfSync('sha256',secret,salt,'Content-Encoding: nonce\0',12));
    const decipher=createDecipheriv('aes-128-gcm',cek,iv);decipher.setAuthTag(sealed.subarray(-16));
    const text=Buffer.concat([decipher.update(sealed.subarray(0,-16)),decipher.final()]);
    assert.equal(text.at(-1),2);
    return JSON.parse(text.subarray(0,-1));
  };
  const p=socket(), q=socket();
  await hub.accept(p,{id:'member:pavel',name:'Павел'});await hub.accept(q,{id:'member:quinn',name:'Квин'});
  const mail={device:aliceKeys.device,pub:aliceKeys.pub,boxes};
  const write=()=>{hub.rates.clear();return say(p,{type:'dm',to:'member:quinn',...mail});};
  const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/abc',p256dh:b64(pub),auth:b64(auth)};
  for(const endpoint of ['https://example.com/x','http://fcm.googleapis.com/x','https://fcm.googleapis.com.evil.com/x','https://127.0.0.1/'])
    await say(q,{type:'push',subscription:{...subscription,endpoint}});
  assert.equal(kept.get('push:member:quinn'),undefined,'чужие адреса не принимаем');
  await say(q,{type:'push',subscription,lang:'en'});
  await write();
  assert.equal(sent.length,1);
  assert.deepEqual(await open(sent[0].body),{title:'Павел',body:'Wants to message you',id:'member:pavel'});
  const [,token,key]=/^vapid t=(.+), k=(.+)$/.exec(sent[0].headers.Authorization), cut=token.lastIndexOf('.');
  assert.equal(key,q.last('hello').push);
  const raw=Buffer.from(key,'base64url');
  assert.ok(verify('sha256',Buffer.from(token.slice(0,cut)),{key:createPublicKey({key:{kty:'EC',crv:'P-256',x:raw.subarray(1,33).toString('base64url'),y:raw.subarray(33).toString('base64url')},format:'jwk'}),dsaEncoding:'ieee-p1363'},Buffer.from(token.slice(cut+1),'base64url')),'подпись верна');
  await write();
  assert.equal(sent.length,1,'о запросе напоминаем один раз');
  await say(q,{type:'accept',id:'member:pavel'});
  await write();
  assert.equal((await open(sent[1].body)).body,'New message');
  await say(q,{type:'active',on:true});await write();
  assert.equal(sent.length,2,'человек и так смотрит на Seele');
  await say(q,{type:'active',on:false});await say(q,{type:'flag',id:'member:pavel',muted:true});await write();
  assert.equal(sent.length,2,'заглушённые молчат');
  await say(q,{type:'flag',id:'member:pavel',muted:false});
  // Тот же браузер, другой аккаунт: прежнему владельцу уведомления сюда больше не идут
  await say(p,{type:'push',subscription});
  assert.equal(kept.get('push:member:quinn').length,0);
  await say(q,{type:'push',subscription});
  status=410;await write();
  assert.equal(sent.length,3);
  assert.equal(kept.get('push:member:quinn').length,0,'исчезнувшая подписка забыта');
  console.log('chat push ok');
}
