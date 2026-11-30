// «Устройства»: every signed-in tab or app of one account connects here over a WebSocket.
// The hub only relays: the device list, the state of what is playing, and commands to a chosen device.
const deviceIdPattern=/^[A-Za-z0-9_-]{8,64}$/;
const deviceKinds=new Set(['computer','phone','tablet','app']);
const cleanDeviceName=value=>String(value||'').replace(/[\p{Cc}‪-‮⁦-⁩]/gu,'').trim().slice(0,40)||'Устройство';
const deviceCommands=new Set(['play','pause','resume','next','previous','seek','volume','stop']);

export class DeviceHub {
  constructor(state) {
    this.state=state;
    this.playing=new Map();   // device -> last reported state (memory only; devices resend after a wake-up)
    try {this.state.setWebSocketAutoResponse?.(new WebSocketRequestResponsePair('ping','pong'));} catch {}
  }
  sockets(except) {
    return this.state.getWebSockets().filter(socket=>socket!==except && socket.readyState!==3 && socket.readyState!==2);
  }
  info(socket) {
    try {return socket.deserializeAttachment()||null;} catch {return null;}
  }
  list(except) {
    const seen=new Set(), devices=[];
    for(const socket of this.sockets(except)) {
      const info=this.info(socket);
      if(!info || seen.has(info.device))continue;
      seen.add(info.device);
      devices.push({id:info.device,name:info.name,kind:info.kind,since:info.since,state:this.playing.get(info.device)||null});
    }
    return devices;
  }
  send(socket,message) {
    try {socket.send(JSON.stringify(message));} catch {}
  }
  announce(except) {
    const devices=this.list(except);
    for(const socket of this.sockets(except))this.send(socket,{type:'devices',devices});
  }
  async fetch(request) {
    if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return new Response('WebSocket expected',{status:426});
    const pair=new WebSocketPair();
    const [client,server]=Object.values(pair);
    const refused=this.accept(server,new URL(request.url));
    if(refused)return new Response(refused.text,{status:refused.status});
    return new Response(null,{status:101,webSocket:client});
  }
  /** Registers a server-side socket; returns {status,text} when the connection is refused. */
  accept(server,url) {
    const device=url.searchParams.get('device')||'';
    if(!deviceIdPattern.test(device))return {status:400,text:'Bad device'};
    const kind=deviceKinds.has(url.searchParams.get('kind'))?url.searchParams.get('kind'):'computer';
    const name=cleanDeviceName(url.searchParams.get('name'));
    if(this.state.getWebSockets().length>=24)return {status:429,text:'Too many devices'};
    for(const socket of this.state.getWebSockets()) {
      if(this.info(socket)?.device===device) try {socket.close(4000,'replaced');} catch {}
    }
    this.state.acceptWebSocket(server);
    server.serializeAttachment({device,name,kind,since:Date.now()});
    this.announce();
    return null;
  }
  async webSocketMessage(socket,raw) {
    if(typeof raw!=='string' || raw.length>65536)return;
    let message;
    try {message=JSON.parse(raw);} catch {return;}
    const info=this.info(socket);
    if(!info || !message || typeof message!=='object')return;
    if(message.type==='hello') {this.send(socket,{type:'devices',devices:this.list()});return;}
    if(message.type==='state') {
      const state=message.state && typeof message.state==='object'?message.state:null;
      if(state)this.playing.set(info.device,{...state,at:Date.now()}); else this.playing.delete(info.device);
      for(const other of this.sockets(socket))this.send(other,{type:'state',from:info.device,state:this.playing.get(info.device)||null});
      return;
    }
    if(message.type==='command') {
      const command=message.command;
      if(!command || !deviceCommands.has(command.action) || typeof message.to!=='string')return;
      const target=this.sockets(socket).find(other=>this.info(other)?.device===message.to);
      if(!target){this.send(socket,{type:'error',error:'device_offline',to:message.to});return;}
      this.send(target,{type:'command',from:info.device,fromName:info.name,command});
    }
  }
  async webSocketClose(socket) {
    const info=this.info(socket);
    if(info && !this.sockets(socket).some(other=>this.info(other)?.device===info.device))this.playing.delete(info.device);
    try {socket.close(1000,'bye');} catch {}
    this.announce(socket);
  }
  async webSocketError(socket) {return this.webSocketClose(socket);}
}

async function deviceSocket(request,url,env,account) {
  if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return accessReply({error:'websocket_expected'},426);
  // Cookies travel with WebSocket handshakes: refuse other sites.
  if(request.headers.get('Origin')!==url.origin)return accessReply({error:'invalid_origin'},403);
  if(!env.DEVICES)return accessReply({error:'devices_unavailable'},503);
  const hub=env.DEVICES.get(env.DEVICES.idFromName('account:'+account.id));
  return hub.fetch(request);
}
