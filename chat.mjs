// «Общение»: общий чат на весь сайт и личные сообщения.
// Один Durable Object на весь сайт. Общий чат — обычный текст (без картинок и видео), его видит сервер.
// Личные сообщения шифруются в браузере (ECDH P-256 + AES-GCM): сервер хранит и пересылает только шифр
// и не может их прочитать. Ключ расшифровки есть только на устройствах собеседников.
const chatGlobalLimit=200, chatDirectLimit=80, chatDeviceLimit=10;
// Клиент шлёт ping каждые 30 с (в фоне браузер растягивает до минуты). Дольше молчит — соединение мёртвое.
const chatStaleMs=150000;
const chatDevicePattern=/^[A-Za-z0-9_-]{8,64}$/;
const chatBase64=/^[A-Za-z0-9+/=]{16,4000}$/;
const chatMemberPattern=/^[A-Za-z0-9:_@.-]{1,120}$/;
const chatPair=(a,b)=>[a,b].sort().join('|');
const chatKey=()=>crypto.randomUUID().replace(/-/g,'').slice(0,16);
// В общем чате только текст: убираем управляющие символы и перевороты текста, длинные сообщения обрезаем.
const chatText=value=>String(value??'').normalize('NFC').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'')
  .replace(/\n{3,}/g,'\n\n').trim().slice(0,500);

// Незнакомец может прислать не больше трёх сообщений, пока его запрос не приняли, и не больше 20 новых запросов в сутки.
const chatRequestMessages=3, chatRequestsPerDay=20, chatPushLimit=6;
const chatNotices={
  ru:{message:'Новое сообщение',request:'Хочет тебе написать',group:'Зовёт тебя в группу'},
  en:{message:'New message',request:'Wants to message you',group:'Invites you to a group'},
  de:{message:'Neue Nachricht',request:'Möchte dir schreiben',group:'Lädt dich in eine Gruppe ein'}
};
// Группы: до 30 человек. Сообщение шифруется один раз случайным ключом, а сам ключ — отдельно для каждого устройства
// участников (wraps). Сервер, как и в личных сообщениях, видит только шифр, состав группы и её название.
const chatGroupLimit=30, chatGroupsPerPerson=50;
const chatGroupPattern=/^group:[0-9a-f]{16}$/;
const chatGroupName=value=>chatText(value).replace(/\s+/g,' ').slice(0,40).trim();

export class ChatHub {
  constructor(state,env) {
    this.state=state;
    this.env=env;
    this.global=undefined;
    this.rates=new Map();
    this.faces=new Map();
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
  // Телефон заснул или сменил сеть — соединение остаётся «открытым», хотя на том конце никого нет.
  alive(socket,now=Date.now()) {
    if(typeof this.state.getWebSocketAutoResponseTimestamp!=='function')return true;
    let ping=0;
    try {ping=this.state.getWebSocketAutoResponseTimestamp(socket)?.getTime()||0;} catch {}
    return now-Math.max(ping,this.info(socket)?.at||0)<chatStaleMs;
  }
  sweep() {
    const now=Date.now();
    for(const socket of this.sockets())if(!this.alive(socket,now))try {socket.close(4000,'stale');} catch {}
  }
  online() {
    return new Set(this.sockets().filter(socket=>this.alive(socket)).map(socket=>this.info(socket)?.member?.id).filter(Boolean)).size;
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
    const path=new URL(request.url).pathname;
    if(path.startsWith('/picture/'))return this.groupPicture('group:'+path.slice(9),request.headers.get('X-Chat-Member')||'');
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
    if(!member?.id || typeof member.name!=='string' || chatGroupPattern.test(member.id))return {status:400,text:'Bad member'};
    this.sweep();
    if(this.sockets().length>=2000)return {status:429,text:'Busy'};
    this.state.acceptWebSocket(server);
    const key=typeof member.key==='string'?member.key.slice(0,40):null;
    server.serializeAttachment({member:{id:member.id,name:member.name.slice(0,40),avatar:member.avatar||null,key,admin:member.admin===true},at:Date.now()});
    // Поиск людей отдаёт адрес профиля (@ник или ~код). Запоминаем, кому он принадлежит, чтобы можно было написать лично.
    if(key)await this.storage.put('who:'+key.toLowerCase(),{id:member.id,name:member.name.slice(0,40),avatar:member.avatar||null});
    const banned=!!(await this.storage.get('ban:'+member.id));
    this.faces.delete(member.id);
    const list=await this.globalMessages();
    await this.freshFaces([member.id,...list.map(entry=>entry.from)]);
    this.send(server,{type:'hello',you:member.id,admin:member.admin===true,banned,messages:list.map(entry=>this.face(entry,entry.from)),online:this.online(),push:(await this.pushKeys()).pub});
    return null;
  }
  // Имена и аватарки из профилей; в памяти держим 5 минут, а о своей смене клиент сообщает сразу (type: 'profile').
  async freshFaces(ids,force=false) {
    if(!this.env?.DB)return this.faces;
    const now=Date.now(), missing=[...new Set(ids)].filter(id=>force || !(now-this.faces.get(id)?.at<300000));
    if(missing.length)try {
      const found=await currentFaces(this.env.DB,missing,this.env.VOLNA_OWNER_ID);
      for(const id of missing)this.faces.set(id,{...found.get(id),known:found.has(id),at:now});
    } catch {}
    if(this.faces.size>5000)this.faces=new Map([...this.faces].slice(-2500));
    return this.faces;
  }
  face(person,id) {
    const face=this.faces.get(id);
    return withFace(person,face?.known?face:null);
  }
  async threadsOf(id) {
    const threads=(await this.storage.get('threads:'+id))||{};
    await this.freshFaces(Object.keys(threads).filter(other=>!chatGroupPattern.test(other)));
    return Object.fromEntries(Object.entries(threads).map(([other,thread])=>[other,this.face(thread,other)]));
  }
  async threadsFor(id) {
    return {type:'threads',threads:await this.threadsOf(id),blocked:await this.blockedList(id),prefs:(await this.storage.get('prefs:'+id))||{}};
  }
  // Список переписок изменился: обновляем его на всех устройствах человека.
  async refreshThreads(id) {
    const own=this.socketsOf(id);
    if(!own.length)return;
    const list=await this.threadsFor(id);
    for(const socket of own)this.send(socket,list);
  }
  // Можно ли писать: 'ok' — знакомы, 'request' — придёт как запрос, иначе код отказа.
  async knock(from,to) {
    const theirs=((await this.storage.get('threads:'+to))||{})[from];
    if(theirs && !theirs.request)return 'ok';
    // Удалил переписку, но знакомыми остались: новое сообщение придёт как обычно, а не запросом.
    if(!theirs && (await this.storage.get('cleared:'+to+':'+from))?.known)return 'ok';
    if(((await this.storage.get('threads:'+from))||{})[to]?.request)return 'ok';
    if(await this.follows(to,from))return 'ok';
    // Об отказе не сообщаем: для отправителя запрос просто остаётся без ответа.
    if(((await this.storage.get('declined:'+to))||{})[from] || theirs?.count>=chatRequestMessages)return 'wait_request';
    if(!theirs) {
      const day=Date.now()-86400000, asks=((await this.storage.get('asks:'+from))||[]).filter(at=>at>day);
      if(asks.length>=chatRequestsPerDay)return 'too_many_requests';
      await this.storage.put('asks:'+from,[...asks,Date.now()]);
    }
    return 'request';
  }
  async follows(id,other) {
    if(!this.env?.DB)return false;
    try {return !!(await listenerView(this.env.DB).prepare('SELECT 1 AS yes FROM seele_listener_follows WHERE followed_id=? AND follower_id=?').bind(other,id).first());} catch {return false;}
  }
  // Запрос принят (кнопкой или ответом): дальше обычная переписка.
  async approve(id,other) {
    const mine=(await this.storage.get('threads:'+id))||{};
    if(mine[other]?.request){delete mine[other].request;delete mine[other].count;await this.storage.put('threads:'+id,mine);}
    const theirs=(await this.storage.get('threads:'+other))||{};
    if(theirs[id]?.pending){delete theirs[id].pending;delete theirs[id].count;await this.storage.put('threads:'+other,theirs);await this.refreshThreads(other);}
    const declined=(await this.storage.get('declined:'+id))||{};
    if(declined[other]){delete declined[other];await this.storage.put('declined:'+id,declined);}
  }
  async pushKeys() {
    if(!this.vapid) {
      this.vapid=await this.storage.get('vapid');
      if(!this.vapid){this.vapid=await pushServerKeys();await this.storage.put('vapid',this.vapid);}
    }
    return this.vapid;
  }
  async forgetPush(id,endpoint) {
    const list=(await this.storage.get('push:'+id))||[], left=list.filter(entry=>entry.endpoint!==endpoint);
    if(left.length!==list.length)await this.storage.put('push:'+id,left);
  }
  // Уведомление шлём, только если человек сейчас не смотрит на Seele ни на одном устройстве.
  async notify(to,member,request,group=null) {
    if(this.socketsOf(to).some(socket=>this.info(socket)?.active && this.alive(socket)))return;
    const list=(await this.storage.get('push:'+to))||[];
    if(!list.length || this.limited(to+'|'+(group?.id||member.id),'push',10,60000))return;
    const keys=await this.pushKeys();
    await Promise.all(list.map(async entry=>{
      const words=chatNotices[entry.lang]||chatNotices.ru;
      try {
        const result=await pushSend(keys,entry,group?{title:group.name,body:member.name+': '+(request?words.group:words.message),id:group.id}:{title:member.name,body:request?words.request:words.message,id:member.id},this.env?.fetch||fetch);
        if(result==='gone')await this.forgetPush(to,entry.endpoint);
      } catch {}
    }));
  }
  // Список заблокированных один на весь сайт и лежит в базе D1 (см. privacy.mjs). Блокировки, сделанные раньше только
  // в чате, переносим туда при первом обращении. Без базы (тесты) список хранится здесь же.
  async moveBlocks(id) {
    const old=await this.storage.get('blocked:'+id);
    if(!old)return;
    for(const [other,at] of Object.entries(old))if(other!==id)await this.env.DB.prepare(
      'INSERT INTO seele_blocks(blocker,blocked,created) VALUES (?,?,?) ON CONFLICT DO NOTHING').bind(id,other,Number(at)||Date.now()).run();
    await this.storage.delete(['blocked:'+id]);
  }
  async blockedList(id) {
    if(!this.env?.DB)return Object.keys((await this.storage.get('blocked:'+id))||{});
    await this.moveBlocks(id);
    return ((await listenerView(this.env.DB).prepare('SELECT blocked FROM seele_blocks WHERE blocker=? LIMIT 2000').bind(id).all()).results||[]).map(row=>row.blocked);
  }
  async hasBlocked(id,other) {
    if(!this.env?.DB)return !!(await this.storage.get('blocked:'+id))?.[other];
    await this.moveBlocks(id);
    return !!(await listenerView(this.env.DB).prepare('SELECT 1 AS yes FROM seele_blocks WHERE blocker=? AND blocked=?').bind(id,other).first());
  }
  async remember(id,other,person,at,unread,state={}) {
    const key='threads:'+id;
    const threads=(await this.storage.get(key))||{};
    const before=threads[other.id];
    const next=threads[other.id]={name:person.name,avatar:person.avatar||null,at,unread:unread?(before?.unread||0)+1:0};
    if(before?.muted)next.muted=true;
    // Как в Telegram: новое сообщение возвращает переписку из архива, а заглушённая остаётся там.
    if(before?.archived && (before.muted || !unread))next.archived=true;
    if(state.request)Object.assign(next,{request:true,count:(before?.count||0)+1});
    if(state.pending)Object.assign(next,{pending:true,count:(before?.count||0)+1});
    const ids=Object.keys(threads);
    if(ids.length>200) {
      // Сначала вытесняем непринятые запросы: спам не должен выбить настоящие переписки.
      ids.sort((a,b)=>(threads[b].request?1:0)-(threads[a].request?1:0) || threads[a].at-threads[b].at);
      for(const old of ids.slice(0,ids.length-200))delete threads[old];
    }
    await this.storage.put(key,threads);
    return next;
  }
  // ---------- группы ----------
  // Группа, в которой человек состоит (pending — его позвали, но он ещё не согласился).
  async groupOf(id,member,pending=false) {
    if(typeof id!=='string' || !chatGroupPattern.test(id))return null;
    const group=await this.storage.get(id);
    const own=group && Object.hasOwn(group.members,member)?group.members[member]:null;
    return own && (pending || !own.pending)?group:null;
  }
  groupPeople(group) {return Object.keys(group.members).filter(id=>!group.members[id].pending);}
  // Картинка группы: лежит отдельно от самой группы, видят её только участники и приглашённые.
  async groupPicture(id,member) {
    const jpeg=await this.groupOf(id,member,true) && await this.storage.get('gpic:'+id);
    if(!jpeg)return new Response(null,{status:404,headers:{'Cache-Control':'private, no-store'}});
    // В адресе есть случайный ключ, он меняется вместе с картинкой: браузеру незачем спрашивать её снова.
    return new Response(Uint8Array.from(atob(jpeg),char=>char.charCodeAt(0)),{headers:{'Content-Type':'image/jpeg','Cache-Control':'private, max-age=31536000, immutable',
      'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}});
  }
  async setPicture(group,photo) {
    if(photo){await this.storage.put('gpic:'+group.id,photo);group.picture=chatKey();}
    else {await this.storage.delete('gpic:'+group.id);delete group.picture;}
  }
  pictureLink(group) {return group.picture?'/api/chat/group/'+group.id.slice(6)+'/'+group.picture:null;}
  async groupCard(group) {
    const ids=Object.keys(group.members);
    await this.freshFaces(ids);
    return {type:'group',group:{id:group.id,name:group.name,avatar:this.pictureLink(group),owner:group.owner,people:ids.map(id=>{
      const {name,avatar=null,pending}=group.members[id];
      return {...this.face({name,avatar},id),id,...(pending?{pending:true}:{})};
    })}};
  }
  async tellGroup(group) {
    const card=await this.groupCard(group);
    for(const id of this.groupPeople(group))for(const own of this.socketsOf(id))this.send(own,card);
  }
  async touchGroup(id,group,at,add,state={}) {
    const key='threads:'+id, threads=(await this.storage.get(key))||{}, before=threads[group.id];
    const next=threads[group.id]={name:group.name,avatar:this.pictureLink(group),group:true,people:this.groupPeople(group).length,at:at||before?.at||Date.now(),unread:(before?.unread||0)+(add?1:0)};
    if(state.read)next.unread=0;
    if(before?.muted)next.muted=true;
    if(before?.archived && (before.muted || !add))next.archived=true;
    if(state.request)Object.assign(next,{request:true,by:state.by});
    await this.storage.put(key,threads);
    return next;
  }
  async forgetGroup(id,groupId) {
    const threads=(await this.storage.get('threads:'+id))||{};
    if(!threads[groupId])return;
    delete threads[groupId];
    await this.storage.put('threads:'+id,threads);
    for(const own of this.socketsOf(id))this.send(own,{type:'cleared',id:groupId});
    await this.refreshThreads(id);
  }
  // Кладёт сообщение в группу и раздаёт участникам. Каждому уходят ключи только для его собственных устройств.
  async postGroup(group,entry,author=null) {
    const past=(await this.storage.get('glog:'+group.id))||[];
    // Два события в одну миллисекунду не должны поменяться местами.
    entry.at=Math.max(entry.at,(Number(past.at(-1)?.slice(-32,-17))||0)+1);
    const key='gm:'+group.id+':'+String(entry.at).padStart(15,'0')+':'+entry.id;
    await this.storage.put(key,entry);
    const log=[...past,key];
    if(log.length>chatDirectLimit)await this.storage.delete(log.splice(0,log.length-chatDirectLimit));
    await this.storage.put('glog:'+group.id,log);
    await this.freshFaces([entry.from]);
    for(const id of this.groupPeople(group)) {
      const mine=id===entry.from, thread=await this.touchGroup(id,group,entry.at,!mine && !entry.system,{read:mine});
      const own=this.socketsOf(id);
      if(own.length) {
        const message=await this.groupEntry(entry,id);
        for(const other of own)this.send(other,{type:'gm',message,thread});
      }
      if(author && !mine && !thread.muted && !(await this.hasBlocked(id,entry.from)))await this.notify(id,author,false,group);
    }
  }
  async groupEntry(entry,id) {
    const shown=this.face(entry,entry.from);
    if(!entry.wraps)return shown;
    const own=((await this.storage.get('keys:'+id))||[]).map(key=>key.device);
    return {...shown,wraps:Object.fromEntries(Object.entries(entry.wraps).filter(([device])=>own.includes(device)))};
  }
  systemEntry(group,member,system,extra='') {
    return {id:chatKey(),from:member.id,name:member.name,avatar:member.avatar||null,to:group.id,at:Date.now(),system,extra};
  }
  // Зовёт людей. Знакомых добавляем сразу, незнакомые сначала получают запрос, как и с личными сообщениями.
  async callToGroup(group,member,ids) {
    const known=(await this.storage.get('threads:'+member.id))||{}, added=[], asked=[];
    let refused=0;
    const wanted=[...new Set(Array.isArray(ids)?ids:[])].filter(id=>typeof id==='string' && chatMemberPattern.test(id) && !chatGroupPattern.test(id) && !Object.hasOwn(group.members,id)).slice(0,chatGroupLimit);
    await this.freshFaces(wanted);
    for(const id of wanted) {
      if(Object.keys(group.members).length>=chatGroupLimit){refused++;continue;}
      const face=this.face({name:known[id]?.name||this.info(this.socketsOf(id)[0]||{})?.member?.name||'',avatar:known[id]?.avatar||null},id);
      // Ни имени в базе, ни переписки: такого человека нет.
      if(!face.name || await this.hasBlocked(id,member.id) || await this.hasBlocked(member.id,id)){refused++;continue;}
      const knock=await this.knock(member.id,id);
      if(knock!=='ok' && knock!=='request'){refused++;continue;}
      group.members[id]={name:face.name,avatar:face.avatar||null,at:Date.now(),...(knock==='request'?{pending:true}:{})};
      (knock==='ok'?added:asked).push(id);
    }
    return {added,asked,refused};
  }
  async welcome(group,member,{added,asked}) {
    for(const id of added)await this.postGroup(group,this.systemEntry(group,member,'added',group.members[id].name));
    for(const id of asked)await this.touchGroup(id,group,Date.now(),true,{request:true,by:member.name});
    for(const id of [...added,...asked]) {
      await this.refreshThreads(id);
      await this.notify(id,member,true,group);
    }
    await this.tellGroup(group);
  }
  async groupMessage(socket,member,message,now) {
    const deny=error=>this.send(socket,{type:'error',error,dm:message.to});
    switch(message.type) {
      case 'group-new': {
        const name=chatGroupName(message.name);
        if(!name)return deny('group_name');
        if(message.photo && !validAvatar(message.photo))return deny('bad_photo');
        if(this.limited(member.id,'group',10,3600000))return deny('slow_down');
        const threads=(await this.storage.get('threads:'+member.id))||{};
        if(Object.values(threads).filter(thread=>thread.group).length>=chatGroupsPerPerson)return deny('many_groups');
        const group={id:'group:'+chatKey(),name,owner:member.id,at:now,members:{[member.id]:{name:member.name,avatar:member.avatar||null,at:now}}};
        const called=await this.callToGroup(group,member,message.ids);
        if(message.photo)await this.setPicture(group,message.photo);
        await this.storage.put(group.id,group);
        await this.postGroup(group,this.systemEntry(group,member,'created'));
        await this.welcome(group,member,called);
        await this.refreshThreads(member.id);
        this.send(socket,{type:'group-ready',id:group.id,name,refused:called.refused,asked:called.asked.length});
        return;
      }
      case 'group-info': {
        const group=await this.groupOf(message.id,member.id);
        if(group)this.send(socket,await this.groupCard(group));
        return;
      }
      case 'group-add': {
        const group=await this.groupOf(message.id,member.id);
        if(!group)return deny('no_group');
        if(this.limited(member.id,'group-add',20,600000))return deny('slow_down');
        const called=await this.callToGroup(group,member,message.ids);
        if(called.added.length || called.asked.length) {
          await this.storage.put(group.id,group);
          await this.welcome(group,member,called);
        }
        this.send(socket,{type:'group-called',id:group.id,added:called.added.length,asked:called.asked.length,refused:called.refused});
        return;
      }
      case 'group-answer': {
        // Согласие или отказ вступить.
        const group=await this.groupOf(message.id,member.id,true);
        if(!group){await this.forgetGroup(member.id,message.id);return deny('no_group');}
        if(!group.members[member.id].pending)return;
        if(message.join===true) {
          group.members[member.id]={name:member.name,avatar:member.avatar||null,at:now};
          await this.storage.put(group.id,group);
          await this.touchGroup(member.id,group,now,false,{read:true});
          await this.postGroup(group,this.systemEntry(group,member,'joined'));
          await this.refreshThreads(member.id);
        } else {
          delete group.members[member.id];
          await this.storage.put(group.id,group);
          await this.forgetGroup(member.id,group.id);
        }
        await this.tellGroup(group);
        return;
      }
      case 'group-kick': {
        const group=await this.groupOf(message.id,member.id), who=message.who;
        if(!group || group.owner!==member.id || who===member.id || typeof who!=='string' || !Object.hasOwn(group.members,who))return deny('not_group_owner');
        const gone=group.members[who];
        delete group.members[who];
        await this.storage.put(group.id,group);
        await this.forgetGroup(who,group.id);
        if(!gone.pending)await this.postGroup(group,this.systemEntry(group,member,'kicked',gone.name));
        await this.tellGroup(group);
        return;
      }
      case 'group-name': {
        const group=await this.groupOf(message.id,member.id), name=chatGroupName(message.name);
        if(!group || group.owner!==member.id)return deny('not_group_owner');
        if(!name)return deny('group_name');
        if(name===group.name)return;
        if(this.limited(member.id,'group-name',10,600000))return deny('slow_down');
        group.name=name;
        await this.storage.put(group.id,group);
        await this.postGroup(group,this.systemEntry(group,member,'renamed',name));
        await this.tellGroup(group);
        return;
      }
      case 'group-photo': {
        const group=await this.groupOf(message.id,member.id), photo=message.photo||null;
        if(!group || group.owner!==member.id)return deny('not_group_owner');
        if(photo && !validAvatar(photo))return deny('bad_photo');
        if(!photo && !group.picture)return;
        if(this.limited(member.id,'group-photo',10,600000))return deny('slow_down');
        await this.setPicture(group,photo);
        await this.storage.put(group.id,group);
        await this.postGroup(group,this.systemEntry(group,member,photo?'photo':'unphoto'));
        await this.tellGroup(group);
        return;
      }
      case 'group-leave': {
        const group=await this.groupOf(message.id,member.id);
        if(!group){await this.forgetGroup(member.id,message.id);return;}
        delete group.members[member.id];
        await this.forgetGroup(member.id,group.id);
        const left=this.groupPeople(group);
        if(!left.length) {
          // Ушёл последний: стираем группу со всеми сообщениями и приглашениями.
          for(const id of Object.keys(group.members))await this.forgetGroup(id,group.id);
          const log=(await this.storage.get('glog:'+group.id))||[];
          await this.storage.delete([...log,'glog:'+group.id,'gpic:'+group.id,group.id].slice(0,128));
          return;
        }
        if(group.owner===member.id)group.owner=left.sort((a,b)=>group.members[a].at-group.members[b].at)[0];
        await this.storage.put(group.id,group);
        await this.postGroup(group,this.systemEntry(group,member,'left'));
        await this.tellGroup(group);
        return;
      }
      case 'gm': {
        const group=await this.groupOf(message.to,member.id);
        if(!group)return deny('no_group');
        if(!chatDevicePattern.test(message.device||'') || !chatBase64.test(message.pub||''))return deny('bad_message');
        if(!/^[A-Za-z0-9+/=]{12,40}$/.test(message.iv||'') || !/^[A-Za-z0-9+/=]{16,20000}$/.test(message.ct||''))return deny('bad_message');
        const wraps={};
        for(const [device,box] of Object.entries(message.wraps||{}).slice(0,chatGroupLimit*chatDeviceLimit)) {
          if(chatDevicePattern.test(device) && typeof box?.iv==='string' && typeof box.ct==='string' &&
            /^[A-Za-z0-9+/=]{12,40}$/.test(box.iv) && /^[A-Za-z0-9+/=]{16,200}$/.test(box.ct))wraps[device]={iv:box.iv,ct:box.ct};
        }
        if(!Object.keys(wraps).length)return deny('bad_message');
        if(this.limited(member.id,'dm',20,20000))return deny('slow_down');
        await this.postGroup(group,{id:chatKey(),from:member.id,name:member.name,avatar:member.avatar||null,key:member.key||undefined,to:group.id,at:now,
          device:message.device,pub:message.pub,iv:message.iv,ct:message.ct,wraps},member);
        return;
      }
    }
  }
  async webSocketMessage(socket,raw) {
    if(typeof raw!=='string' || raw.length>200000)return;
    let message;
    try {message=JSON.parse(raw);} catch {return;}
    const info=this.info(socket);
    if(!info || !message || typeof message!=='object')return;
    const member=info.member, now=Date.now();
    const deny=error=>this.send(socket,{type:'error',error});
    if(message.type==='gm' || String(message.type).startsWith('group-'))return this.groupMessage(socket,member,message,now);
    switch(message.type) {
      case 'say': {
        // cid — номер отправки: по нему клиент узнаёт, что сообщение дошло, а повтор после обрыва не создаёт копию.
        const cid=typeof message.cid==='string' && /^[a-z0-9]{8,32}$/.test(message.cid)?message.cid:undefined;
        const deny=error=>this.send(socket,{type:'error',error,cid});
        if(await this.storage.get('ban:'+member.id))return deny('banned');
        const text=chatText(message.text);
        if(!text)return deny('bad_message');
        await this.freshFaces([member.id]);
        const list=await this.globalMessages();
        const sent=cid && list.find(entry=>entry.cid===cid && entry.from===member.id);
        if(sent){this.send(socket,{type:'message',message:sent});return;}
        if(this.limited(member.id,'say',5,15000))return deny('slow_down');
        const entry={id:chatKey(),cid,from:member.id,name:member.name,avatar:member.avatar,key:member.key||undefined,admin:member.admin||undefined,marks:this.faces.get(member.id)?.marks,text,at:now};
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
        keys.unshift({device:message.device,pub:message.pub,at:now,phone:message.phone===true,temp:message.temp===true||undefined});
        socket.serializeAttachment({...info,device:message.device});
        // Лишние устройства убираем, но не те, что сейчас в сети: иначе включённый компьютер молча перестаёт получать сообщения.
        // Первыми уходят приватные вкладки (их ключ всё равно пропадает), потом те, что не заходили дольше всех.
        const live=new Set(this.socketsOf(member.id).map(other=>this.info(other)?.device).filter(Boolean));
        while(keys.length>chatDeviceLimit) {
          const spare=keys.findLastIndex(entry=>entry.temp && !live.has(entry.device)), idle=keys.findLastIndex(entry=>!live.has(entry.device));
          keys.splice(spare>=0?spare:idle>=0?idle:keys.length-1,1);
        }
        await this.storage.put('keys:'+member.id,keys);
        return;
      }
      case 'keys': {
        if(message.group!==undefined) {
          const group=await this.groupOf(message.group,member.id), keys={};
          if(group)for(const id of this.groupPeople(group))keys[id]=(await this.storage.get('keys:'+id))||[];
          this.send(socket,{type:'keys',keys:group?keys:null,ref:message.ref});
          return;
        }
        const ids=(Array.isArray(message.ids)?message.ids:[]).filter(id=>typeof id==='string' && chatMemberPattern.test(id)).slice(0,4);
        const keys={};
        for(const id of ids)keys[id]=(await this.storage.get('keys:'+id))||[];
        this.send(socket,{type:'keys',keys,ref:message.ref});
        return;
      }
      case 'dm': {
        const to=message.to;
        const deny=error=>this.send(socket,{type:'error',error,dm:to});
        if(typeof to!=='string' || !chatMemberPattern.test(to) || chatGroupPattern.test(to) || to===member.id)return deny('bad_message');
        if(!chatDevicePattern.test(message.device||'') || !chatBase64.test(message.pub||''))return deny('bad_message');
        const boxes={};
        for(const [device,box] of Object.entries(message.boxes||{}).slice(0,chatDeviceLimit*2)) {
          if(chatDevicePattern.test(device) && box && typeof box.iv==='string' && typeof box.ct==='string' &&
            /^[A-Za-z0-9+/=]{12,40}$/.test(box.iv) && /^[A-Za-z0-9+/=]{16,8000}$/.test(box.ct))boxes[device]={iv:box.iv,ct:box.ct};
        }
        if(!Object.keys(boxes).length)return deny('bad_message');
        if(await this.hasBlocked(to,member.id))return deny('blocked');
        if(this.limited(member.id,'dm',20,20000))return deny('slow_down');
        const knock=await this.knock(member.id,to);
        if(knock!=='ok' && knock!=='request')return deny(knock);
        const request=knock==='request';
        if(!request)await this.approve(member.id,to);
        const person=message.person && typeof message.person.name==='string'?{name:message.person.name.slice(0,40),avatar:typeof message.person.avatar==='string'?message.person.avatar.slice(0,200):null}:{name:'',avatar:null};
        const entry={id:chatKey(),from:member.id,to,at:now,device:message.device,pub:message.pub,boxes};
        const pair=chatPair(member.id,to);
        await this.storage.put('dm:'+pair+':'+String(now).padStart(15,'0')+':'+entry.id,entry);
        // Старые сообщения переписки удаляем, храним последние chatDirectLimit.
        const old=await this.storage.list({prefix:'dm:'+pair+':',reverse:true});
        const keys=[...old.keys()];
        if(keys.length>chatDirectLimit)await this.storage.delete(keys.slice(chatDirectLimit));
        const mine=await this.remember(member.id,{id:to},person,now,false,{pending:request});
        const theirs=await this.remember(to,{id:member.id},{name:member.name,avatar:member.avatar},now,true,{request});
        await this.freshFaces([to,member.id]);
        for(const other of this.socketsOf(to))this.send(other,{type:'dm',message:entry,thread:this.face(theirs,member.id)});
        for(const other of this.socketsOf(member.id))this.send(other,{type:'dm',message:entry,thread:this.face(mine,to)});
        // О запросе от незнакомца напоминаем один раз, о заглушённых не напоминаем совсем.
        if(!theirs.muted && !(request && theirs.count>1))await this.notify(to,member,request);
        return;
      }
      case 'accept':
      case 'decline': {
        const other=message.id;
        if(typeof other!=='string' || !chatMemberPattern.test(other))return;
        if(chatGroupPattern.test(other))return this.groupMessage(socket,member,{type:'group-answer',id:other,join:message.type==='accept'},now);
        const threads=(await this.storage.get('threads:'+member.id))||{};
        if(!threads[other]?.request)return;
        if(message.type==='accept')await this.approve(member.id,other);
        else {
          delete threads[other];
          await this.storage.put('threads:'+member.id,threads);
          const declined=Object.entries({...await this.storage.get('declined:'+member.id),[other]:now}).slice(-1000);
          await this.storage.put('declined:'+member.id,Object.fromEntries(declined));
        }
        await this.refreshThreads(member.id);
        return;
      }
      case 'flag': {
        // Заглушить или убрать в архив.
        const threads=(await this.storage.get('threads:'+member.id))||{};
        const thread=typeof message.id==='string' && Object.hasOwn(threads,message.id)?threads[message.id]:null;
        if(!thread || thread.request)return;
        for(const name of ['muted','archived'])if(typeof message[name]==='boolean') {
          if(message[name])thread[name]=true; else delete thread[name];
        }
        await this.storage.put('threads:'+member.id,threads);
        await this.refreshThreads(member.id);
        return;
      }
      case 'clear': {
        // Удалить переписку у себя. У собеседника она остаётся; когда удалили оба, стираем и сами сообщения.
        const other=message.id;
        if(typeof other!=='string' || !chatMemberPattern.test(other))return;
        const threads=(await this.storage.get('threads:'+member.id))||{};
        if(!Object.hasOwn(threads,other) || threads[other].request || chatGroupPattern.test(other))return;
        const known=!threads[other].pending;
        delete threads[other];
        await this.storage.put('threads:'+member.id,threads);
        await this.storage.put('cleared:'+member.id+':'+other,{at:now,known});
        const theirs=await this.storage.get('cleared:'+other+':'+member.id);
        if(theirs) {
          const old=await this.storage.list({prefix:'dm:'+chatPair(member.id,other)+':'});
          const gone=[...old].filter(([,entry])=>entry.at<=Math.min(now,theirs.at)).map(([key])=>key);
          for(let i=0;i<gone.length;i+=100)await this.storage.delete(gone.slice(i,i+100));
        }
        for(const own of this.socketsOf(member.id))this.send(own,{type:'cleared',id:other});
        await this.refreshThreads(member.id);
        return;
      }
      case 'prefs': {
        await this.storage.put('prefs:'+member.id,{archiveHidden:message.archiveHidden===true});
        await this.refreshThreads(member.id);
        return;
      }
      case 'active':
        socket.serializeAttachment({...info,active:message.on===true});
        return;
      case 'push': {
        const entry=pushSubscription(message.subscription||{});
        if(!entry || this.limited(member.id,'subscribe',20,60000))return;
        // Один браузер — один получатель: после смены аккаунта прежнему уведомления сюда не идут.
        const owner='pushowner:'+pushB64(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(entry.endpoint)));
        const before=await this.storage.get(owner);
        if(before && (before!==member.id || message.off===true))await this.forgetPush(before,entry.endpoint);
        if(message.off===true){await this.storage.delete([owner]);return;}
        const list=((await this.storage.get('push:'+member.id))||[]).filter(old=>old.endpoint!==entry.endpoint);
        await this.storage.put('push:'+member.id,[{...entry,lang:Object.hasOwn(chatNotices,message.lang)?message.lang:'ru'},...list].slice(0,chatPushLimit));
        await this.storage.put(owner,member.id);
        return;
      }
      case 'history': {
        const other=message.with;
        if(typeof other!=='string' || !chatMemberPattern.test(other))return;
        if(chatGroupPattern.test(other)) {
          const group=await this.groupOf(other,member.id);
          if(!group)return;
          const since=group.members[member.id].at, list=[...(await this.storage.list({prefix:'gm:'+other+':',reverse:true,limit:chatDirectLimit})).values()].reverse().filter(entry=>entry.at>=since);
          if(message.peek!==true) {
            const threads=(await this.storage.get('threads:'+member.id))||{};
            if(threads[other]?.unread){threads[other].unread=0;await this.storage.put('threads:'+member.id,threads);}
          }
          await this.freshFaces(list.map(entry=>entry.from));
          this.send(socket,{type:'history',with:other,messages:await Promise.all(list.map(entry=>this.groupEntry(entry,member.id))),ref:message.ref});
          return;
        }
        const found=await this.storage.list({prefix:'dm:'+chatPair(member.id,other)+':',reverse:true,limit:chatDirectLimit});
        // peek — фоновое чтение для передачи переписки своему новому устройству: непрочитанное не сбрасываем.
        if(message.peek!==true) {
          const threads=(await this.storage.get('threads:'+member.id))||{};
          if(threads[other]?.unread){threads[other].unread=0;await this.storage.put('threads:'+member.id,threads);}
        }
        const cleared=(await this.storage.get('cleared:'+member.id+':'+other))?.at||0;
        this.send(socket,{type:'history',with:other,messages:[...found.values()].reverse().filter(entry=>entry.at>cleared),ref:message.ref});
        return;
      }
      case 'share': {
        // Своё старое устройство перешифровало переписку для своего же нового. Сервер по-прежнему видит только шифр.
        // Добавить можно только недостающий шифр и только для собственных устройств: чужие и готовые не меняются.
        const other=message.with;
        if(typeof other!=='string' || !chatMemberPattern.test(other) || !Array.isArray(message.items))return;
        if(this.limited(member.id,'share',400,60000))return;
        const own=(await this.storage.get('keys:'+member.id))||[];
        if(!own.some(entry=>entry.pub===message.pub))return;
        const devices=new Set(own.map(entry=>entry.device));
        const group=chatGroupPattern.test(other);
        if(group && !(await this.groupOf(other,member.id)))return;
        let added=0;
        for(const item of message.items.slice(0,chatDirectLimit)) {
          if(!/^[0-9a-f]{16}$/.test(item?.id||'') || !Number.isSafeInteger(item.at))continue;
          const key=(group?'gm:'+other:'dm:'+chatPair(member.id,other))+':'+String(item.at).padStart(15,'0')+':'+item.id;
          const entry=await this.storage.get(key);
          const boxes=entry?.[group?'wraps':'boxes'];
          if(!boxes)continue;
          let changed=false;
          for(const [device,box] of Object.entries(item.boxes||{}).slice(0,chatDeviceLimit)) {
            if(!devices.has(device) || boxes[device] || typeof box?.iv!=='string' || typeof box.ct!=='string')continue;
            if(!/^[A-Za-z0-9+/=]{12,40}$/.test(box.iv) || !/^[A-Za-z0-9+/=]{16,8000}$/.test(box.ct))continue;
            boxes[device]={iv:box.iv,ct:box.ct,pub:message.pub};
            changed=true;
          }
          if(changed){await this.storage.put(key,entry);added++;}
        }
        if(added)for(const mine of this.socketsOf(member.id))this.send(mine,{type:'shared',with:other});
        return;
      }
      case 'need': {
        // Это устройство не может прочитать часть переписки: просим другие свои устройства в сети прислать для него шифр.
        const other=message.with;
        if(typeof other!=='string' || !chatMemberPattern.test(other) || this.limited(member.id,'need',30,60000))return;
        for(const mine of this.socketsOf(member.id))if(mine!==socket)this.send(mine,{type:'need',with:other});
        return;
      }
      case 'read': {
        const other=message.with;
        const threads=(await this.storage.get('threads:'+member.id))||{};
        if(threads[other]?.unread){threads[other].unread=0;await this.storage.put('threads:'+member.id,threads);}
        return;
      }
      case 'threads': {
        this.send(socket,await this.threadsFor(member.id));
        return;
      }
      case 'block': {
        if(typeof message.id!=='string' || !chatMemberPattern.test(message.id) || message.id===member.id)return;
        if(this.env?.DB)await setBlocked(this.env.DB,member.id,message.id,message.blocked!==false);
        else {
          const blocked=(await this.storage.get('blocked:'+member.id))||{};
          if(message.blocked===false)delete blocked[message.id]; else blocked[message.id]=now;
          await this.storage.put('blocked:'+member.id,blocked);
        }
        await this.refreshThreads(member.id);
        return;
      }
      case 'resolve': {
        const key=typeof message.key==='string'?message.key.toLowerCase().replace(/^@/,'').slice(0,40):'';
        let person=key?await this.storage.get('who:'+key):null;
        if(person){await this.freshFaces([person.id]);person=this.face(person,person.id);}
        this.send(socket,{type:'resolved',key:message.key,person:person&&person.id!==member.id?{...person,key:message.key}:null,self:person?.id===member.id});
        return;
      }
      case 'profile': {
        // Человек сменил имя или аватарку: берём их из базы (клиенту на слово не верим) и обновляем у всех.
        if(!this.env?.DB || this.limited(member.id,'profile',10,60000))return;
        await this.freshFaces([member.id],true);
        const fresh=this.face(member,member.id);
        for(const own of this.socketsOf(member.id))own.serializeAttachment({...this.info(own),member:{...this.info(own).member,name:fresh.name,avatar:fresh.avatar,key:fresh.key}});
        const person={id:member.id,name:fresh.name,avatar:fresh.avatar,key:fresh.key,marks:fresh.marks};
        if(fresh.key)await this.storage.put('who:'+fresh.key.toLowerCase(),{id:member.id,name:fresh.name,avatar:fresh.avatar});
        for(const other of this.sockets())this.send(other,{type:'person',person});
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

async function chatPicture(request,url,env,account) {
  if(!env.CHAT)return accessReply({error:'chat_unavailable'},503);
  const id=/^\/api\/chat\/group\/([0-9a-f]{16})\/[0-9a-f]{16}$/.exec(url.pathname)?.[1];
  if(request.method!=='GET' || !id)return accessReply({error:'not_found'},404);
  return env.CHAT.get(env.CHAT.idFromName('seele-chat')).fetch(new Request('https://chat/picture/'+id,{headers:{'X-Chat-Member':account.id}}));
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
