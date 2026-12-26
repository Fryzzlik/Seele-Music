import {supportedTrack, trackKey} from './music.js?v=13';
import {browserProfile} from './ui.js?v=38';

const endpoint='./api/account/likes';
const root='volna.fm.likes-sync.v1.'+(browserProfile?browserProfile+'.':'');
const marker=root+'current';
const batchSize=55;
const queuePrefix=owner=>root+'pending.'+encodeURIComponent(owner||'guest')+'.';
const importMarker=owner=>root+'imported.'+encodeURIComponent(owner);

const orderMarker=owner=>root+'order.'+encodeURIComponent(owner||'guest');
// Расставляет items по списку ключей order. Чего в нём нет (например, лайк с другого устройства), остаётся на своём месте.
function arrange(items,order) {
  const found=new Map(items.map(item=>[trackKey(item),item]));
  const wanted=order.filter(key=>found.has(key)), known=new Set(wanted);
  let next=0;
  return items.map(item=>known.has(trackKey(item))?found.get(wanted[next++]):item);
}

function read(key) {
  try {return localStorage.getItem(key)||'';} catch {return '';}
}
function write(key,value) {
  try {localStorage.setItem(key,value);} catch {}
}
function remove(key) {
  try {localStorage.removeItem(key);} catch {}
}
function allKeys(prefix) {
  try {return Object.keys(localStorage).filter(key=>key.startsWith(prefix));} catch {return [];}
}
function trackMap(likes) {
  return new Map(likes.filter(track=>track?.id&&track?.title).map(track=>[trackKey(track),track]));
}
async function cloud(body) {
  const options={credentials:'same-origin',cache:'no-store',redirect:'manual',signal:AbortSignal.timeout(12000)};
  if(body)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const response=await fetch(endpoint,options);
  if(!response.ok) {
    const error=new Error('Cloud sync '+response.status);
    error.status=response.type==='opaqueredirect'?401:response.status;
    throw error;
  }
  return response.json();
}

export function createLikesSync({getLikes,replaceLikes,onState}) {
  let owner=read(marker);
  let profile=null;
  let baseline=trackMap(getLikes());
  let inFlight=false, again=false, timer, retryIn=2000, lastOrder=Date.now();
  let lastSync=-Infinity;
  const memory=new Map();
  // Отметка «порядок меняли, на сервере его ещё нет». Лежит в браузере, поэтому переживает перезапуск без интернета.
  let orderMemory='';
  const orderPending=()=>read(orderMarker(owner))||orderMemory;

  function pending(account=owner) {
    const prefix=queuePrefix(account);
    const entries=new Map();
    for(const key of allKeys(prefix)) {
      try {
        const item=JSON.parse(read(key));
        if(item?.id&&item.key&&Number.isFinite(item.order))entries.set(key,item);
      } catch {}
    }
    for(const [key,entry] of memory)if(key.startsWith(prefix))entries.set(key,entry);
    return [...entries.entries()].sort((a,b)=>a[1].order-b[1].order || a[0].localeCompare(b[0]));
  }
  function enqueue(item,account=owner) {
    const key=queuePrefix(account)+item.id;
    memory.set(key,item);
    write(key,JSON.stringify(item));
  }
  function acknowledge(key) {
    memory.delete(key);
    remove(key);
  }
  function operation(key,track) {
    lastOrder=Math.max(Date.now(),lastOrder+1);
    enqueue({id:crypto.randomUUID(),key,track,order:lastOrder});
  }
  function observe() {
    const current=trackMap(getLikes());
    const removals=[...baseline.keys()].filter(key=>!current.has(key));
    const additions=[...current].filter(([key,track])=>!baseline.has(key) ||
      baseline.get(key)!==track && !supportedTrack(baseline.get(key)) && supportedTrack(track)).reverse();
    baseline=current;
    if(!removals.length&&!additions.length)return;
    removals.forEach(key=>operation(key,null));
    additions.forEach(([key,track])=>operation(key,track));
    onState({status:'syncing',account:profile});
    schedule(180);
  }
  function apply(rows,removed) {
    const local=trackMap(getLikes());
    const next=trackMap(rows.map(track=>{
      const previous=local.get(trackKey(track));
      // Обложку, найденную на этом устройстве, тоже не теряем.
      const kept={...(previous?.playPlatform&&!track.playPlatform?{playPlatform:previous.playPlatform}:{}),...(previous?.cover&&!track.cover?{cover:previous.cover}:{})};
      return Object.keys(kept).length ? {...track,...kept} : track;
    }));
    const newLikes=new Map();
    for(const [,change] of pending()) {
      next.delete(change.key);
      newLikes.delete(change.key);
      if(change.track)newLikes.set(change.key,change.track);
    }
    const deleted=new Set(removed||[]);
    const pendingKeys=new Set(pending().map(([,change])=>change.key));
    const localOnly=[...local].filter(([key])=>!next.has(key) && !deleted.has(key) && !pendingKeys.has(key));
    let following=[...[...newLikes.values()].reverse(),...next.values(),...localOnly.map(([,track])=>track)];
    if(orderPending())following=arrange(following,[...local.keys()]);
    const current=getLikes();
    baseline=trackMap(following);
    if (following.length!==current.length || following.some((track,i)=>JSON.stringify(track)!==JSON.stringify(current[i]))) {
      replaceLikes(following);
    }
  }
  function schedule(delay=0) {
    clearTimeout(timer);
    timer=setTimeout(sync,delay);
  }
  async function sync() {
    if(inFlight){again=true;return;}
    inFlight=true;
    try {
      const hasPending=pending().length>0 || !!orderPending();
      if(!profile||hasPending)onState({status:'syncing',account:profile});
      // The write checks the signed-in account on the server. Established clients can skip the initial read.
      let snapshot=!profile || !hasPending || !read(importMarker(owner))?await cloud():null;
      const account=snapshot?snapshot.account:profile;
      if(!account?.id || snapshot && !Array.isArray(snapshot.likes))throw new Error('Invalid account');
      if((browserProfile && account.id!==browserProfile) || (!browserProfile && !account.admin)) {
        location.reload();
        return;
      }
      if(account.id!==owner) {
        const previous=owner;
        owner=account.id;
        write(marker,owner);
        if(!previous) {
          for(const [key,item] of pending('')){
            enqueue(item,owner);
            acknowledge(key);
          }
        } else {
          // An existing browser cache belongs to the previous signed-in account.
          replaceLikes([]);
          remove(orderMarker(owner));
          orderMemory='';
          baseline=new Map();
        }
      }
      profile=account;
      const needsImport=!read(importMarker(owner));
      const local=needsImport?[...getLikes()]:[];
      if(needsImport) {
        for(let i=0;i<local.length;i+=batchSize)await cloud({accountId:owner,seed:local.slice(i,i+batchSize),offset:i});
        if(!local.length)await cloud({accountId:owner,seed:[]});
        write(importMarker(owner),'1');
      }
      const queue=pending();
      for(let i=0;i<queue.length;i+=batchSize) {
        const batch=queue.slice(i,i+batchSize);
        await cloud({accountId:owner,changes:batch.map(([,change])=>change)});
        batch.forEach(([key])=>acknowledge(key));
      }
      const ordered=orderPending();
      if(ordered) {
        const keys=[...trackMap(getLikes()).keys()];
        if(keys.length>1)await cloud({accountId:owner,order:keys});
        // Если за это время порядок поменяли ещё раз, отметка уже другая и отправится следующим заходом.
        if(orderPending()===ordered){remove(orderMarker(owner));orderMemory='';}
      }
      if(!snapshot||needsImport||queue.length||ordered)snapshot=await cloud();
      if(snapshot.account?.id!==owner){profile=null;again=true;return;}
      if(!Array.isArray(snapshot.likes))throw new Error('Invalid account');
      if(Array.isArray(snapshot.removed)) {
        const remoteKeys=new Set([...snapshot.likes.map(trackKey),...snapshot.removed,...pending().map(([,change])=>change.key)]);
        const recoverable=[...trackMap(getLikes())].filter(([key,track])=>!remoteKeys.has(key) && supportedTrack(track)).map(([,track])=>track);
        for(let i=0;i<recoverable.length;i+=batchSize)await cloud({accountId:owner,seed:recoverable.slice(i,i+batchSize),offset:i});
        if(recoverable.length)snapshot=await cloud();
      }
      if(snapshot.account?.id!==owner || !Array.isArray(snapshot.likes))throw new Error('Invalid account');
      apply(snapshot.likes,snapshot.removed);
      const remaining=pending().length || orderPending();
      onState({status:remaining?'syncing':'saved',account:profile});
      retryIn=2000;
      lastSync=Date.now();
      if(remaining)again=true;
    } catch(error) {
      if(error.status===401) {
        profile=null;
        onState({status:'signedOut',account:null});
      } else if(error.status===409) {
        profile=null;
        again=true;
      } else {
        onState({status:'offline',account:profile});
        if(navigator.onLine && (!profile||pending().length||orderPending())) {
          schedule(retryIn);
          retryIn=Math.min(retryIn*2,30000);
        }
      }
    } finally {
      inFlight=false;
      if(again){again=false;schedule(100);}
    }
  }
  function start() {
    schedule();
    const refreshVisible=()=>{if(!document.hidden && navigator.onLine && Date.now()-lastSync>=60000)schedule();};
    window.addEventListener('online',()=>schedule());
    window.addEventListener('focus',refreshVisible);
    window.addEventListener('storage',event=>{
      if(event.newValue&&event.key?.startsWith(queuePrefix(owner)))schedule(200);
    });
    document.addEventListener('visibilitychange',refreshVisible);
    setInterval(refreshVisible,600000);
  }
  // Новый порядок всего списка: на сервер уходит один запрос с ключами треков.
  function reorder() {
    observe();
    orderMemory=crypto.randomUUID();
    write(orderMarker(owner),orderMemory);
    onState({status:'syncing',account:profile});
    schedule(180);
  }
  return {observe,start,reorder,refresh:()=>schedule()};
}

