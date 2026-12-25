// «Комнаты»: несколько человек слушают одну очередь и переписываются.
// Каждая комната — свой Durable Object. Он хранит очередь, чат и состояние плеера (какой трек, играет ли, с какой секунды).
// Сервер ничего не воспроизводит: он только решает, что сейчас играет, а каждый участник включает это у себя.
const roomCodePattern=/^[a-z2-9]{8}$/;
const roomAlphabet='abcdefghjkmnpqrstuvwxyz23456789';
const roomQueueLimit=300, roomChatLimit=150, roomSocketLimit=40, roomPeopleLimit=200;
const roomIdleMs=7*86400000;
const cleanRoomText=(value,limit)=>String(value??'').normalize('NFC').replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu,' ').replace(/\s+/g,' ').trim().slice(0,limit);
const roomPerms=value=>({add:value?.add!==false,reorder:value?.reorder===true,control:value?.control===true});
const roomTrackStrings=['id','title','artist','album','genre','platform','playPlatform','video','type','fileName'];
const roomTrackLinks=['url','preview','spotify','soundcloud','cover'];
function cleanRoomTrack(value) {
  if(!value || typeof value!=='object' || typeof value.id!=='string' || typeof value.title!=='string')return null;
  if(value.platform==='file')return null; // файлы с устройства есть только у их владельца
  const track={};
  for(const key of roomTrackStrings)if(typeof value[key]==='string' && value[key])track[key]=value[key].slice(0,500);
  for(const key of roomTrackLinks) {
    const link=value[key];
    if(typeof link!=='string' || link.length>2000)continue;
    if(/^https:\/\//i.test(link) || /^\/(?!\/)/.test(link) || /^\.\/assets\/cover-[0-4]\.jpg$/.test(link))track[key]=link;
  }
  if(Number.isFinite(value.duration))track.duration=Math.max(0,Math.min(18000,value.duration));
  if(!track.id || !track.title)return null;
  return track;
}
function newRoomCode() {
  const bytes=crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map(byte=>roomAlphabet[byte%roomAlphabet.length]).join('');
}
function newRoomKey() {
  return crypto.randomUUID().replace(/-/g,'').slice(0,12);
}

export class RoomHub {
  constructor(state,env) {
    this.state=state;
    this.env=env;
    this.room=undefined;
    this.chatTimes=new Map();
    try {this.state.setWebSocketAutoResponse?.(new WebSocketRequestResponsePair('ping','pong'));} catch {}
  }
  async load() {
    if(this.room===undefined)this.room=(await this.state.storage?.get('room'))||null;
    return this.room;
  }
  async store() {
    if(this.room)await this.state.storage?.put('room',this.room);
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
  online(except) {
    return new Set(this.sockets(except).map(socket=>this.info(socket)?.member?.id).filter(Boolean));
  }
  position(room=this.room,now=Date.now()) {
    return room.playing?room.position+Math.max(0,now-room.at)/1000:room.position;
  }
  view(except) {
    const room=this.room, online=this.online(except);
    const people=Object.entries(room.people)
      .filter(([id])=>online.has(id) || id===room.host)
      .map(([id,person])=>({id,name:person.name,avatar:person.avatar||null,key:person.key||null,marks:person.marks||[],online:online.has(id),host:id===room.host}));
    return {code:room.code,name:room.name,host:room.host,perms:room.perms,queue:room.queue,current:room.current,
      playing:room.playing,finished:!!room.finished,position:room.position,at:room.at,people,created:room.created};
  }
  broadcast(except) {
    const view=this.view(except), now=Date.now();
    for(const socket of this.sockets(except))this.send(socket,{type:'room',room:view,now,you:this.info(socket)?.member?.id});
  }
  say(message,except) {
    const room=this.room;
    room.chat.push(message);
    if(room.chat.length>roomChatLimit)room.chat.splice(0,room.chat.length-roomChatLimit);
    for(const socket of this.sockets(except))this.send(socket,{type:'message',message});
  }
  notice(text,member,extra='') {
    this.say({id:newRoomKey(),system:true,text,name:member?.name||'',extra:String(extra).slice(0,200),at:Date.now()});
  }
  async fetch(request) {
    const url=new URL(request.url);
    if(url.pathname==='/create' && request.method==='POST') {
      if(await this.load())return Response.json({error:'room_exists'},{status:409});
      const body=await request.json().catch(()=>null);
      const member=body?.member;
      if(!member?.id || !roomCodePattern.test(body?.code||''))return Response.json({error:'invalid_request'},{status:400});
      const now=Date.now();
      const track=cleanRoomTrack(body.track);
      this.room={code:body.code,name:cleanRoomText(body.name,60)||'Комната',host:member.id,perms:roomPerms(body.perms),
        created:now,queue:track?[{key:newRoomKey(),track,by:{id:member.id,name:member.name}}]:[],current:track?0:-1,
        playing:!!track,finished:false,position:0,at:now,chat:[],people:{[member.id]:{name:member.name,avatar:member.avatar||null,marks:member.marks}},banned:[]};
      await this.store();
      await this.state.storage?.setAlarm?.(now+roomIdleMs);
      return Response.json({code:body.code});
    }
    if(url.pathname==='/info') {
      const room=await this.load();
      if(!room)return Response.json({error:'room_not_found'},{status:404});
      const current=room.queue[room.current]?.track;
      return Response.json({code:room.code,name:room.name,hostName:room.people[room.host]?.name||'',
        listeners:this.online().size,track:current?{title:current.title,artist:current.artist||'',cover:current.cover||''}:null});
    }
    if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return new Response('WebSocket expected',{status:426});
    let member=null;
    try {member=JSON.parse(request.headers.get('X-Room-Member')||'null');} catch {}
    const pair=new WebSocketPair();
    const [client,server]=Object.values(pair);
    const refused=await this.accept(server,member);
    if(refused)return new Response(refused.text,{status:refused.status});
    return new Response(null,{status:101,webSocket:client});
  }
  /** Подключает участника. Возвращает {status,text}, если в комнату нельзя. */
  async accept(server,member) {
    const room=await this.load();
    if(!room)return {status:404,text:'Room not found'};
    if(!member?.id || typeof member.name!=='string')return {status:400,text:'Bad member'};
    if(room.banned.includes(member.id))return {status:403,text:'Banned'};
    if(this.state.getWebSockets().length>=roomSocketLimit)return {status:429,text:'Room is full'};
    const first=!room.people[member.id];
    if(first && Object.keys(room.people).length>=roomPeopleLimit)return {status:429,text:'Room is full'};
    room.people[member.id]={name:cleanRoomText(member.name,40)||'Слушатель',avatar:member.avatar||null,key:typeof member.key==='string'?member.key.slice(0,40):null,
      marks:Array.isArray(member.marks)?member.marks:[]};
    this.state.acceptWebSocket(server);
    server.serializeAttachment({member:{id:member.id,name:room.people[member.id].name,avatar:room.people[member.id].avatar},since:Date.now()});
    this.send(server,{type:'chat',messages:room.chat.map(message=>message.from && room.people[message.from]?
      {...message,avatar:room.people[message.from].avatar||null,marks:room.people[message.from].marks}:message)});
    if(first)this.notice('joined',room.people[member.id]);
    await this.store();
    this.broadcast();
    return null;
  }
  allowed(member,what) {
    const room=this.room;
    return member.id===room.host || room.perms[what]===true;
  }
  play(index,now=Date.now()) {
    const room=this.room;
    room.current=index;
    room.position=0;
    room.at=now;
    room.playing=index>=0;
    room.finished=false;
  }
  async webSocketMessage(socket,raw) {
    if(typeof raw!=='string' || raw.length>400000)return;
    let message;
    try {message=JSON.parse(raw);} catch {return;}
    const info=this.info(socket);
    const room=await this.load();
    if(!info || !room || !message || typeof message!=='object')return;
    const member=info.member, now=Date.now();
    const deny=error=>this.send(socket,{type:'error',error});
    const keyIndex=key=>typeof key==='string'?room.queue.findIndex(item=>item.key===key):-1;
    switch(message.type) {
      case 'hello':
        this.send(socket,{type:'room',room:this.view(),now,you:member.id});
        return;
      case 'profile': {
        // Сменилось имя или аватарка: берём свежие из базы и показываем всем в комнате.
        if(!this.env?.DB || !room.people[member.id] || now-(info.refreshed||0)<3000)return;
        const face=(await currentFaces(this.env.DB,[member.id],this.env.VOLNA_OWNER_ID)).get(member.id);
        if(!face)return;
        const fresh=withFace(room.people[member.id],face);
        room.people[member.id]=fresh;
        for(const own of this.sockets())if(this.info(own)?.member?.id===member.id)
          own.serializeAttachment({...this.info(own),refreshed:now,member:{id:member.id,name:fresh.name,avatar:fresh.avatar}});
        for(const message of room.chat)if(message.from===member.id)Object.assign(message,{avatar:fresh.avatar,marks:fresh.marks});
        await this.store();
        for(const other of this.sockets())this.send(other,{type:'chat',messages:room.chat});
        this.broadcast();
        return;
      }
      case 'chat': {
        const text=cleanRoomText(message.text,500);
        if(!text)return;
        const times=(this.chatTimes.get(member.id)||[]).filter(time=>time>now-10000);
        if(times.length>=8)return deny('slow_down');
        times.push(now);
        this.chatTimes.set(member.id,times);
        this.say({id:newRoomKey(),from:member.id,name:member.name,avatar:member.avatar||null,marks:room.people[member.id]?.marks,text,at:now});
        await this.store();
        return;
      }
      case 'add': {
        if(!this.allowed(member,'add'))return deny('not_allowed');
        const tracks=(Array.isArray(message.tracks)?message.tracks:[message.track]).slice(0,roomQueueLimit).map(cleanRoomTrack).filter(Boolean);
        if(!tracks.length)return deny('bad_track');
        if(room.queue.length+tracks.length>roomQueueLimit)return deny('queue_full');
        const items=tracks.map(track=>({key:newRoomKey(),track,by:{id:member.id,name:member.name}}));
        // «Сыграть следующим» ставит треки сразу за текущим, иначе — в конец очереди.
        const at=message.next && room.current>=0?room.current+1:room.queue.length;
        room.queue.splice(at,0,...items);
        // Пустая или доигравшая комната сразу включает добавленное.
        if(room.current<0 || room.finished)this.play(at,now);
        this.notice(items.length>1?'added_many':'added',member,items.length>1?items.length:items[0].track.title);
        break;
      }
      case 'remove': {
        const index=keyIndex(message.key);
        if(index<0)return;
        const own=room.queue[index].by?.id===member.id;
        if(!own && !this.allowed(member,'reorder'))return deny('not_allowed');
        room.queue.splice(index,1);
        if(index<room.current)room.current--;
        else if(index===room.current) {
          if(room.current>=room.queue.length)this.play(-1,now);
          else this.play(room.current,now);
        }
        break;
      }
      case 'move': {
        if(!this.allowed(member,'reorder'))return deny('not_allowed');
        const index=keyIndex(message.key), to=index+(message.direction<0?-1:1);
        if(index<0 || to<0 || to>=room.queue.length)return;
        const currentKey=room.queue[room.current]?.key;
        [room.queue[index],room.queue[to]]=[room.queue[to],room.queue[index]];
        if(currentKey)room.current=keyIndex(currentKey);
        break;
      }
      case 'jump': {
        if(!this.allowed(member,'control'))return deny('not_allowed');
        const index=keyIndex(message.key);
        if(index<0)return;
        this.play(index,now);
        break;
      }
      case 'toggle': {
        if(!this.allowed(member,'control'))return deny('not_allowed');
        if(room.current<0) {
          if(!room.queue.length)return;
          this.play(0,now);
          break;
        }
        const playing=message.playing===undefined?!room.playing:message.playing===true;
        if(playing===room.playing)return;
        room.position=Number.isFinite(message.position)&&message.position>=0?Math.min(18000,message.position):this.position(room,now);
        room.at=now;
        room.playing=playing;
        break;
      }
      case 'seek': {
        if(!this.allowed(member,'control'))return deny('not_allowed');
        if(room.current<0 || !Number.isFinite(message.position))return;
        room.position=Math.max(0,Math.min(18000,message.position));
        room.at=now;
        break;
      }
      case 'next':
      case 'previous': {
        if(!this.allowed(member,'control'))return deny('not_allowed');
        const index=room.current+(message.type==='next'?1:-1);
        if(index<0) {room.position=0;room.at=now;break;}
        if(index>=room.queue.length){room.playing=false;room.finished=true;room.position=0;room.at=now;break;}
        this.play(index,now);
        break;
      }
      case 'ended': {
        // Трек закончился у кого-то из участников. Переключаем один раз и только если он и правда доигрывал:
        // если трек не загрузился у одного человека, у остальных он не должен пропасть.
        const item=room.queue[room.current];
        if(!item || item.key!==message.key || !room.playing)return;
        const total=Number(item.track.duration)||Number(message.total)||0;
        const played=this.position(room,now);
        if(member.id!==room.host && played<(total>0?Math.min(total-20,total*0.8):30))return;
        if(room.current+1<room.queue.length)this.play(room.current+1,now);
        else {room.playing=false;room.finished=true;room.position=0;room.at=now;}
        break;
      }
      case 'settings': {
        if(member.id!==room.host)return deny('not_allowed');
        if(typeof message.name==='string')room.name=cleanRoomText(message.name,60)||room.name;
        if(message.perms && typeof message.perms==='object')room.perms=roomPerms(message.perms);
        break;
      }
      case 'kick': {
        if(member.id!==room.host || message.id===room.host || typeof message.id!=='string')return deny('not_allowed');
        if(!room.banned.includes(message.id))room.banned.push(message.id);
        for(const other of this.sockets())if(this.info(other)?.member?.id===message.id) {
          this.send(other,{type:'kicked'});
          try {other.close(4003,'kicked');} catch {}
        }
        this.notice('kicked',room.people[message.id]);
        break;
      }
      case 'end': {
        if(member.id!==room.host)return deny('not_allowed');
        for(const other of this.sockets()) {
          this.send(other,{type:'closed'});
          try {other.close(4004,'closed');} catch {}
        }
        this.room=null;
        await this.state.storage?.deleteAll?.();
        return;
      }
      default:
        return;
    }
    await this.store();
    this.broadcast();
  }
  async webSocketClose(socket) {
    try {socket.close(1000,'bye');} catch {}
    if(!await this.load())return;
    this.broadcast(socket);
    if(!this.sockets(socket).length)await this.state.storage?.setAlarm?.(Date.now()+roomIdleMs);
  }
  async webSocketError(socket) {return this.webSocketClose(socket);}
  // Комната, в которую неделю никто не заходил, удаляется.
  async alarm() {
    if(this.sockets().length){await this.state.storage?.setAlarm?.(Date.now()+roomIdleMs);return;}
    this.room=null;
    await this.state.storage?.deleteAll?.();
  }
}

async function roomMember(db,account,ownerId) {
  let row=null;
  try {row=await db.prepare(
    'SELECT coalesce(p.nickname,m.name) AS name,p.avatar_key,p.handle FROM (SELECT ? AS id) a '+
    'LEFT JOIN volna_members m ON m.id=a.id LEFT JOIN volna_listener_profiles p ON p.account_id=a.id'
  ).bind(account.id).first();} catch {}
  const name=cleanRoomText(row?.name,40)||(account.id===ownerId?'Seele':'Слушатель');
  // key — адрес профиля (@ник или ~код), по нему из чата и комнаты открывается профиль человека.
  const key=row?.handle||await personRef(account.id);
  const marks=(await marksOf(db,[account.id],ownerId))(account.id);
  return {id:account.id,name,key,marks,avatar:row?.avatar_key?'/api/profile/avatar/'+row.avatar_key:null};
}
function roomStub(env,code) {
  return env.ROOMS.get(env.ROOMS.idFromName('room:'+code));
}
async function roomsApi(request,url,env,account) {
  if(!env.ROOMS)return accessReply({error:'rooms_unavailable'},503);
  if(url.pathname==='/api/rooms/socket') {
    if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return accessReply({error:'websocket_expected'},426);
    // Куки уходят и с WebSocket: чужие сайты не пускаем.
    if(request.headers.get('Origin')!==url.origin)return accessReply({error:'invalid_origin'},403);
    const code=url.searchParams.get('code')||'';
    if(!roomCodePattern.test(code))return accessReply({error:'room_not_found'},404);
    const member=await roomMember(env.DB,account,env.VOLNA_OWNER_ID);
    const headers=new Headers(request.headers);
    headers.set('X-Room-Member',JSON.stringify(member));
    return roomStub(env,code).fetch(new Request('https://room/socket',{headers}));
  }
  if(request.method==='GET') {
    const code=url.searchParams.get('code')||'';
    if(!roomCodePattern.test(code))return accessReply({error:'room_not_found'},404);
    const response=await roomStub(env,code).fetch(new Request('https://room/info'));
    return accessReply(await response.json(),response.status);
  }
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const input=await accessInput(request,url,16384);
  if(!input)return accessReply({error:'invalid_request'},400);
  const member=await roomMember(env.DB,account,env.VOLNA_OWNER_ID);
  for(let attempt=0;attempt<4;attempt++) {
    const code=newRoomCode();
    const response=await roomStub(env,code).fetch(new Request('https://room/create',{method:'POST',
      body:JSON.stringify({code,member,name:input.name,perms:input.perms,track:input.track})}));
    if(response.status===409)continue;
    return accessReply(await response.json(),response.status);
  }
  return accessReply({error:'try_later'},503);
}
