// «Общение»: общий чат на весь сайт и личные сообщения.
// Один Durable Object на весь сайт. Общий чат — обычный текст (без картинок и видео), его видит сервер.
// Личные сообщения шифруются в браузере (ECDH P-256 + AES-GCM): сервер хранит и пересылает только шифр
// и не может их прочитать. Ключ расшифровки есть только на устройствах собеседников.
const chatGlobalLimit=200, chatDirectLimit=80, chatDeviceLimit=4;
const chatDevicePattern=/^[A-Za-z0-9_-]{8,64}$/;
const chatBase64=/^[A-Za-z0-9+/=]{16,4000}$/;
const chatMemberPattern=/^[A-Za-z0-9:_@.-]{1,120}$/;
const chatPair=(a,b)=>[a,b].sort().join('|');
const chatKey=()=>crypto.randomUUID().replace(/-/g,'').slice(0,16);
// В общем чате только текст: убираем управляющие символы и перевороты текста, длинные сообщения обрезаем.
const chatText=value=>String(value??'').normalize('NFC').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'')
  .replace(/\n{3,}/g,'\n\n').trim().slice(0,500);

export class ChatHub {
  constructor(state) {
    this.state=state;
    this.global=undefined;
    this.rates=new Map();
    try {this.state.setWebSocketAutoResponse?.(new WebSocketRequestResponsePair('ping','pong'));} catch {}
  }
  get storage() {return this.state.storage;}
  async globalMessages() {
    if(this.global===undefined)this.global=(await this.storage.get('global'))||[];
    return this.global;
  }
  sockets(except) {
    return this.state.getWebSockets().filter(socket=>socket!==except && socket.readyState!==3 && socket.readyState!==2);
  }
  info(socket) {
    try {return socket.deserializeAttachment()||null;} catch {return null;}
  }
  send(socket,message) {
    try {socket.send(JSON.stringify(message));} catch {}
  }
  socketsOf(id) {
    return this.sockets().filter(socket=>this.info(socket)?.member?.id===id);
  }
  online() {
    return new Set(this.sockets().map(socket=>this.info(socket)?.member?.id).filter(Boolean)).size;
  }
  limited(id,kind,count,windowMs) {
    const now=Date.now(), key=kind+':'+id;
    const times=(this.rates.get(key)||[]).filter(time=>time>now-windowMs);
    if(times.length>=count)return true;
    times.push(now);
    this.rates.set(key,times);
    return false;
  }
  async fetch(request) {
    if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return new Response('WebSocket expected',{status:426});
    let member=null;
    try {member=JSON.parse(request.headers.get('X-Chat-Member')||'null');} catch {}
    const pair=new WebSocketPair();
    const [client,server]=Object.values(pair);
    const refused=await this.accept(server,member);
    if(refused)return new Response(refused.text,{status:refused.status});
    return new Response(null,{status:101,webSocket:client});
  }
  async accept(server,member) {
    if(!member?.id || typeof member.name!=='string')return {status:400,text:'Bad member'};
    if(this.state.getWebSockets().length>=2000)return {status:429,text:'Busy'};
    this.state.acceptWebSocket(server);
    const key=typeof member.key==='string'?member.key.slice(0,40):null;
    server.serializeAttachment({member:{id:member.id,name:member.name.slice(0,40),avatar:member.avatar||null,key,admin:member.admin===true}});
    // Поиск людей отдаёт адрес профиля (@ник или ~код). Запоминаем, кому он принадлежит, чтобы можно было написать лично.
    if(key)await this.storage.put('who:'+key.toLowerCase(),{id:member.id,name:member.name.slice(0,40),avatar:member.avatar||null});
    const banned=!!(await this.storage.get('ban:'+member.id));
    this.send(server,{type:'hello',you:member.id,admin:member.admin===true,banned,messages:await this.globalMessages(),online:this.online()});
    return null;
  }
  async remember(id,other,person,at,unread) {
    const key='threads:'+id;
    const threads=(await this.storage.get(key))||{};
    const before=threads[other.id];
    threads[other.id]={name:person.name,avatar:person.avatar||null,at,unread:unread?(before?.unread||0)+1:0};
    const ids=Object.keys(threads);
    if(ids.length>200) {
      ids.sort((a,b)=>threads[a].at-threads[b].at);
      for(const old of ids.slice(0,ids.length-200))delete threads[old];
    }
    await this.storage.put(key,threads);
  }
  async webSocketMessage(socket,raw) {
    if(typeof raw!=='string' || raw.length>200000)return;
    let message;
    try {message=JSON.parse(raw);} catch {return;}
    const info=this.info(socket);
    if(!info || !message || typeof message!=='object')return;
    const member=info.member, now=Date.now();
    const deny=error=>this.send(socket,{type:'error',error});
    switch(message.type) {
      case 'say': {
        if(await this.storage.get('ban:'+member.id))return deny('banned');
        const text=chatText(message.text);
        if(!text)return;
        if(this.limited(member.id,'say',5,15000))return deny('slow_down');
        const list=await this.globalMessages();
        const entry={id:chatKey(),from:member.id,name:member.name,avatar:member.avatar,key:member.key||undefined,admin:member.admin||undefined,text,at:now};
        list.push(entry);
        if(list.length>chatGlobalLimit)list.splice(0,list.length-chatGlobalLimit);
        await this.storage.put('global',list);
        for(const other of this.sockets())this.send(other,{type:'message',message:entry});
        return;
      }
      case 'delete': {
        const list=await this.globalMessages();
        const index=list.findIndex(entry=>entry.id===message.id);
        if(index<0)return;
        if(!member.admin && list[index].from!==member.id)return deny('not_allowed');
        list.splice(index,1);
        await this.storage.put('global',list);
        for(const other of this.sockets())this.send(other,{type:'deleted',id:message.id});
        return;
      }
      case 'ban': {
        // Владелец сайта блокирует человека в общем чате и убирает его сообщения.
        if(!member.admin || typeof message.id!=='string' || message.id===member.id)return deny('not_allowed');
        await this.storage.put('ban:'+message.id,{at:now,by:member.id});
        const list=await this.globalMessages();
        const removed=list.filter(entry=>entry.from===message.id).map(entry=>entry.id);
        this.global=list.filter(entry=>entry.from!==message.id);
        await this.storage.put('global',this.global);
        for(const other of this.sockets()) {
          for(const id of removed)this.send(other,{type:'deleted',id});
          if(this.info(other)?.member?.id===message.id)this.send(other,{type:'banned'});
        }
        return;
      }
      case 'key': {
        // Открытый ключ устройства. Закрытый ключ никогда не покидает браузер.
        if(!chatDevicePattern.test(message.device||'') || !chatBase64.test(message.pub||''))return;
        const keys=((await this.storage.get('keys:'+member.id))||[]).filter(entry=>entry.device!==message.device);
        keys.unshift({device:message.device,pub:message.pub,at:now});
        await this.storage.put('keys:'+member.id,keys.slice(0,chatDeviceLimit));
        return;
      }
      case 'keys': {
        const ids=(Array.isArray(message.ids)?message.ids:[]).filter(id=>typeof id==='string' && chatMemberPattern.test(id)).slice(0,4);
        const keys={};
        for(const id of ids)keys[id]=(await this.storage.get('keys:'+id))||[];
        this.send(socket,{type:'keys',keys,ref:message.ref});
        return;
      }
      case 'dm': {
        const to=message.to;
        if(typeof to!=='string' || !chatMemberPattern.test(to) || to===member.id)return deny('bad_message');
        if(!chatDevicePattern.test(message.device||'') || !chatBase64.test(message.pub||''))return deny('bad_message');
        const boxes={};
        for(const [device,box] of Object.entries(message.boxes||{}).slice(0,chatDeviceLimit*2)) {
          if(chatDevicePattern.test(device) && box && typeof box.iv==='string' && typeof box.ct==='string' &&
            /^[A-Za-z0-9+/=]{12,40}$/.test(box.iv) && /^[A-Za-z0-9+/=]{16,8000}$/.test(box.ct))boxes[device]={iv:box.iv,ct:box.ct};
        }
        if(!Object.keys(boxes).length)return deny('bad_message');
        if((await this.storage.get('blocked:'+to))?.[member.id])return deny('blocked');
        if(this.limited(member.id,'dm',20,20000))return deny('slow_down');
        const person=message.person && typeof message.person.name==='string'?{name:message.person.name.slice(0,40),avatar:typeof message.person.avatar==='string'?message.person.avatar.slice(0,200):null}:{name:'',avatar:null};
        const entry={id:chatKey(),from:member.id,to,at:now,device:message.device,pub:message.pub,boxes};
        const pair=chatPair(member.id,to);
        await this.storage.put('dm:'+pair+':'+String(now).padStart(15,'0')+':'+entry.id,entry);
        // Старые сообщения переписки удаляем, храним последние chatDirectLimit.
        const old=await this.storage.list({prefix:'dm:'+pair+':',reverse:true});
        const keys=[...old.keys()];
        if(keys.length>chatDirectLimit)await this.storage.delete(keys.slice(chatDirectLimit));
        await this.remember(member.id,{id:to},person,now,false);
        await this.remember(to,{id:member.id},{name:member.name,avatar:member.avatar},now,true);
        for(const other of [...this.socketsOf(to),...this.socketsOf(member.id)])this.send(other,{type:'dm',message:entry});
        return;
      }
      case 'history': {
        const other=message.with;
        if(typeof other!=='string' || !chatMemberPattern.test(other))return;
        const found=await this.storage.list({prefix:'dm:'+chatPair(member.id,other)+':',reverse:true,limit:chatDirectLimit});
        const threads=(await this.storage.get('threads:'+member.id))||{};
        if(threads[other]?.unread){threads[other].unread=0;await this.storage.put('threads:'+member.id,threads);}
        this.send(socket,{type:'history',with:other,messages:[...found.values()].reverse()});
        return;
      }
      case 'read': {
        const other=message.with;
        const threads=(await this.storage.get('threads:'+member.id))||{};
        if(threads[other]?.unread){threads[other].unread=0;await this.storage.put('threads:'+member.id,threads);}
        return;
      }
      case 'threads': {
        const threads=(await this.storage.get('threads:'+member.id))||{};
        const blocked=(await this.storage.get('blocked:'+member.id))||{};
        this.send(socket,{type:'threads',threads,blocked:Object.keys(blocked)});
        return;
      }
      case 'block': {
        if(typeof message.id!=='string' || !chatMemberPattern.test(message.id))return;
        const blocked=(await this.storage.get('blocked:'+member.id))||{};
        if(message.blocked===false)delete blocked[message.id]; else blocked[message.id]=now;
        await this.storage.put('blocked:'+member.id,blocked);
        this.send(socket,{type:'threads',threads:(await this.storage.get('threads:'+member.id))||{},blocked:Object.keys(blocked)});
        return;
      }
      case 'resolve': {
        const key=typeof message.key==='string'?message.key.toLowerCase().replace(/^@/,'').slice(0,40):'';
        const person=key?await this.storage.get('who:'+key):null;
        this.send(socket,{type:'resolved',key:message.key,person:person&&person.id!==member.id?{...person,key:message.key}:null,self:person?.id===member.id});
        return;
      }
      case 'online':
        this.send(socket,{type:'online',online:this.online()});
        return;
    }
  }
  async webSocketClose(socket) {
    try {socket.close(1000,'bye');} catch {}
  }
  async webSocketError(socket) {return this.webSocketClose(socket);}
}

async function chatSocket(request,url,env,account) {
  if(!env.CHAT)return accessReply({error:'chat_unavailable'},503);
  if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return accessReply({error:'websocket_expected'},426);
  // Куки уходят и с WebSocket: чужие сайты не пускаем.
  if(request.headers.get('Origin')!==url.origin)return accessReply({error:'invalid_origin'},403);
  const member={...await roomMember(env.DB,account,env.VOLNA_OWNER_ID),admin:account.admin===true};
  const headers=new Headers(request.headers);
  headers.set('X-Chat-Member',JSON.stringify(member));
  return env.CHAT.get(env.CHAT.idFromName('seele-chat')).fetch(new Request('https://chat/socket',{headers}));
}
