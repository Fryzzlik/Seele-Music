// Уведомления в приложении Android: страница и приложение договариваются через SeeleNative.messages и событие seele-native.
import assert from 'node:assert/strict';
const page=new EventTarget(), store={}, calls=[], sent=[], opened=[];
let phone='ask';
page.SeeleNative={messageState:()=>phone,messages:(...args)=>calls.push(args)};
Object.assign(globalThis,{window:page,localStorage:{getItem:key=>store[key]??null,setItem:(key,value)=>{store[key]=value;},removeItem:key=>{delete store[key];}},
  document:Object.assign(new EventTarget(),{hidden:false,hasFocus:()=>false,documentElement:{lang:'ru'}})});
const {createNotices}=await import('../dist/notify.js');
const answer=detail=>page.dispatchEvent(Object.assign(new Event('seele-native'),{detail}));
const notices=createNotices({send:message=>{sent.push(message);return true;},opened:id=>opened.push(id),changed(){}});
const pushes=()=>sent.filter(message=>message.type==='push');
assert.equal(notices.state(),'ask');assert.equal(notices.hint(),true);
notices.ready('KEY');assert.equal(calls.length,0,'без разрешения не подписываемся');
const waiting=notices.enable();
assert.deepEqual(calls.pop(),['enable','KEY','ru']);
phone='on';
const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/abc',p256dh:'p',auth:'a'};
answer({subscription});answer({state:'on'});
assert.equal(await waiting,'on');
assert.deepEqual(pushes(),[{type:'push',subscription,lang:'ru'}]);
notices.ready('KEY');assert.equal(pushes().length,2,'после переподключения подписка отправляется снова');
answer({open:'member:masha'});
assert.deepEqual(opened,['member:masha']);assert.equal(calls.pop()[0],'opened');
await notices.disable();
assert.equal(pushes().at(-1).off,true);assert.equal(calls.pop()[0],'stop');assert.equal(notices.state(),'off');
const count=pushes().length;answer({subscription});assert.equal(pushes().length,count,'выключено — подписку не отправляем');
await notices.enable();assert.equal(notices.state(),'on');
console.log('android notices ok');
