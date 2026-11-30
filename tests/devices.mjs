// «Устройства»: the hub lists devices, relays playback state and delivers commands only to the chosen device.
import assert from 'node:assert/strict';
const {DeviceHub}=await import('../dist/server/index.js');
const sockets=new Set();
const hub=new DeviceHub({acceptWebSocket:s=>sockets.add(s),getWebSockets:()=>[...sockets]});
function socket() {
  let attachment=null;
  const s={readyState:1,inbox:[],send(t){this.inbox.push(JSON.parse(t));},close(){this.readyState=3;sockets.delete(this);},
    serializeAttachment(v){attachment=v;},deserializeAttachment(){return attachment;}};
  return s;
}
const connect=(device,name,kind)=>{const s=socket();assert.equal(hub.accept(s,new URL('https://x/api/devices/socket?'+new URLSearchParams({device,name,kind}))),null);return s;};
assert.equal(hub.accept(socket(),new URL('https://x/?device=bad id')).status,400);
const phone=connect('phone-123456','Телефон','phone');
const pc=connect('pc-12345678','Компьютер','computer');
assert.deepEqual(phone.inbox.at(-1).devices.map(d=>d.id),['phone-123456','pc-12345678']);
await hub.webSocketMessage(pc,JSON.stringify({type:'state',state:{playing:true,title:'DINERO',time:10}}));
assert.equal(phone.inbox.at(-1).type,'state');assert.equal(phone.inbox.at(-1).from,'pc-12345678');
await hub.webSocketMessage(phone,JSON.stringify({type:'command',to:'pc-12345678',command:{action:'pause'}}));
assert.deepEqual(pc.inbox.at(-1),{type:'command',from:'phone-123456',fromName:'Телефон',command:{action:'pause'}});
await hub.webSocketMessage(phone,JSON.stringify({type:'command',to:'pc-12345678',command:{action:'format-disk'}}));
assert.equal(pc.inbox.at(-1).command.action,'pause');
await hub.webSocketMessage(phone,JSON.stringify({type:'command',to:'nobody-1234',command:{action:'pause'}}));
assert.equal(phone.inbox.at(-1).error,'device_offline');
// Reconnecting the same device replaces the old socket
const pc2=connect('pc-12345678','Компьютер','computer');
assert.equal(pc.readyState,3);
assert.equal(pc2.inbox.at(-1).devices.length,2);
pc2.close();await hub.webSocketClose(pc2);
assert.deepEqual(phone.inbox.at(-1).devices.map(d=>d.id),['phone-123456']);
console.log('devices ok');
