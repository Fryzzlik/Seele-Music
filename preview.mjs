import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import handler from './dist/server/index.js';

export function previewDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  const folder = new URL('./drizzle/',import.meta.url);
  for (const migration of readdirSync(folder).filter(file=>file.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL(migration,folder),'utf8'));
  }
  return {
    prepare(sql) {
      return {bind(...values) {
        const query=sqlite.prepare(sql);
        const bindings=values.map(value=>value instanceof ArrayBuffer?new Uint8Array(value):value);
        return {
          all:()=>({results:query.all(...bindings)}),
          first:()=>query.get(...bindings)||null,
          run:()=>query.run(...bindings)
        };
      }};
    },
    async batch(items) {
      sqlite.exec('BEGIN');
      try {
        const results=items.map(item=>item.all());
        sqlite.exec('COMMIT');
        return results;
      } catch(error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    }
  };
}

if (import.meta.main) {
  const port = Number(process.env.VOLNA_PREVIEW_PORT || 4317);
  const origin = 'http://127.0.0.1:' + port;
  // Несколько людей для проверки профилей и подписчиков.
  const demo=previewDatabase();
  for(const [id,name,handle] of [['demo-1','Лёха','lexa'],['demo-2','Маша','masha'],['demo-3','Аня','anya']]) {
    demo.prepare('INSERT INTO volna_members (id,name,created_at) VALUES (?,?,?)').bind(id,name,Date.now()).run();
    demo.prepare('INSERT INTO volna_listener_profiles (account_id,nickname,handle,listening_ms) VALUES (?,?,?,?)').bind(id,name,handle,60000).run();
    if(id!=='demo-1')for(const followed of ['demo-1','local-preview-owner'])demo.prepare('INSERT INTO seele_listener_follows (followed_id,follower_id) VALUES (?,?)').bind(followed,id).run();
  }
  demo.prepare("INSERT INTO seele_privacy (account_id,followers) VALUES ('demo-3','me')").bind().run();
  // «Комнаты» в превью: те же RoomHub, хранилище в памяти.
  const roomHubs=new Map();
  const roomHub=async name=>{
    if(!roomHubs.has(name)) {
      const {RoomHub}=await import('./dist/server/index.js');
      const sockets=new Set(), kept=new Map();
      const hub=new RoomHub({acceptWebSocket:socket=>sockets.add(socket),getWebSockets:()=>[...sockets],
        storage:{get:async key=>kept.get(key),put:async(key,value)=>{kept.set(key,structuredClone(value));},deleteAll:async()=>kept.clear()}},{DB:env.DB});
      hub.previewSockets=sockets;
      roomHubs.set(name,hub);
    }
    return roomHubs.get(name);
  };
  const rooms={idFromName:name=>name,get:name=>({fetch:async request=>(await roomHub(name)).fetch(request)})};
  // «Общение» в превью: общий чат и личные сообщения, хранилище в памяти.
  let chatHub=null;
  const previewStorage=()=>{
    const kept=new Map();
    return {get:async key=>structuredClone(kept.get(key)),put:async(key,value)=>{kept.set(key,structuredClone(value));},
      delete:async keys=>{for(const key of [].concat(keys))kept.delete(key);},deleteAll:async()=>kept.clear(),
      list:async({prefix='',reverse=false,limit=Infinity}={})=>{let keys=[...kept.keys()].filter(key=>key.startsWith(prefix)).sort();if(reverse)keys.reverse();
        return new Map(keys.slice(0,limit).map(key=>[key,structuredClone(kept.get(key))]));}};
  };
  const chatSockets=new Set();
  const getChatHub=async()=>{
    if(!chatHub){const {ChatHub}=await import('./dist/server/index.js');chatHub=new ChatHub({acceptWebSocket:socket=>chatSockets.add(socket),getWebSockets:()=>[...chatSockets],getWebSocketAutoResponseTimestamp:socket=>socket.lastPing||null,storage:previewStorage()},{DB:env.DB});}
    return chatHub;
  };
  const env={ROOMS:rooms,DB:demo,VOLNA_TRUST_OAI_HEADERS:'1',VOLNA_OWNER_ID:'local-preview-owner',VOLNA_INVITE_SECRET:randomBytes(32).toString('hex')};
  const server = createServer(async (req, res) => {
    try {
      const headers = new Headers(req.headers);
      headers.set('oai-authenticated-user-id',env.VOLNA_OWNER_ID);
      const options={method:req.method,headers};
      if (['POST','PUT'].includes(req.method)) Object.assign(options,{body:req,duplex:'half'});
      const url = new URL(origin);
      const requested = new URL(req.url,origin);
      url.pathname=requested.pathname;
      url.search=requested.search;
      const guest=/(?:^|;\s*)preview_as=([^;]+)/.exec(req.headers.cookie||'')?.[1];
      env.CHAT={idFromName:()=>'',get:()=>({fetch:async request=>(await getChatHub()).fetch(new Request(request.url,{headers:{'X-Chat-Member':guest?'preview:'+decodeURIComponent(guest).slice(0,40):env.VOLNA_OWNER_ID}}))})};
      const response = await handler.fetch(new Request(url,options),env);
      res.writeHead(response.status,Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      res.writeHead(500,{'Content-Type':'text/plain'});
      res.end('Internal error');
    }
  });
  // «Устройства» in the preview: the same DeviceHub, with the `ws` package standing in for Durable Object sockets.
  try {
    const {WebSocketServer}=await import('ws');
    const {DeviceHub}=await import('./dist/server/index.js');
    const sockets=new Set();
    const hub=new DeviceHub({acceptWebSocket:socket=>sockets.add(socket),getWebSockets:()=>[...sockets]});
    const wss=new WebSocketServer({noServer:true});
    server.on('upgrade',(req,socket,head)=>{
      const url=new URL(req.url,origin);
      if(url.pathname==='/api/chat/socket' && req.headers.origin===origin) {
        wss.handleUpgrade(req,socket,head,async ws=>{
          const hub=await getChatHub();
          let attachment=null;
          ws.serializeAttachment=value=>{attachment=value;};
          ws.deserializeAttachment=()=>attachment;
          ws.on('message',data=>{const text=String(data);if(text==='ping'){ws.lastPing=new Date();ws.send('pong');}else hub.webSocketMessage(ws,text);});
          ws.on('close',()=>{chatSockets.delete(ws);hub.webSocketClose(ws);});
          const as=/(?:^|;\s*)preview_as=([^;]+)/.exec(req.headers.cookie||'')?.[1];
          const name=as?decodeURIComponent(as).slice(0,40):'Владелец';
          let key=null;
          if(!as)try {key=(await env.DB.prepare('SELECT handle FROM volna_listener_profiles WHERE account_id=?').bind(env.VOLNA_OWNER_ID).first())?.handle||null;} catch {}
          await hub.accept(ws,{id:as?'preview:'+name:env.VOLNA_OWNER_ID,name,key,avatar:null,admin:!as});
        });
        return;
      }
      if(url.pathname==='/api/rooms/socket' && req.headers.origin===origin && /^[a-z2-9]{8}$/.test(url.searchParams.get('code')||'')) {
        wss.handleUpgrade(req,socket,head,async ws=>{
          const hub=await roomHub('room:'+url.searchParams.get('code'));
          let attachment=null;
          ws.serializeAttachment=value=>{attachment=value;};
          ws.deserializeAttachment=()=>attachment;
          ws.on('message',data=>{const text=String(data);if(text==='ping')ws.send('pong');else hub.webSocketMessage(ws,text);});
          ws.on('close',()=>{hub.previewSockets.delete(ws);hub.webSocketClose(ws);});
          // В превью второго участника можно открыть с ?as=Имя в адресе страницы (передаётся через куку preview_as).
          const as=/(?:^|;\s*)preview_as=([^;]+)/.exec(req.headers.cookie||'')?.[1];
          const name=as?decodeURIComponent(as).slice(0,40):'Владелец';
          let key=null;
          if(!as)try {key=(await env.DB.prepare('SELECT handle FROM volna_listener_profiles WHERE account_id=?').bind(env.VOLNA_OWNER_ID).first())?.handle||null;} catch {}
          const refused=await hub.accept(ws,{id:as?'preview:'+name:env.VOLNA_OWNER_ID,name,key,avatar:null});
          if(refused)ws.close(1008,refused.text);
        });
        return;
      }
      if(url.pathname!=='/api/devices/socket' || req.headers.origin!==origin){socket.destroy();return;}
      wss.handleUpgrade(req,socket,head,ws=>{
        let attachment=null;
        ws.serializeAttachment=value=>{attachment=value;};
        ws.deserializeAttachment=()=>attachment;
        ws.on('message',data=>{
          const text=String(data);
          if(text==='ping')ws.send('pong');
          else hub.webSocketMessage(ws,text);
        });
        ws.on('close',()=>{sockets.delete(ws);hub.webSocketClose(ws);});
        const refused=hub.accept(ws,url);
        if(refused)ws.close(1008,refused.text);
      });
    });
  } catch {}
  server.listen(port,'127.0.0.1',()=>console.log(origin));
}

