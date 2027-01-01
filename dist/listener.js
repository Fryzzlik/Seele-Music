import {trackKey} from './music.js?v=13';
// Few requests: listening time goes once every 3 minutes (and on pause / leaving), sign-in is rechecked every 5 minutes on screen.
// Экономия запросов Cloudflare: раньше время уходило раз в минуту. Сервер принимает до 185 с за раз.
const heartbeat=180000;
const refreshEvery=300000;
const maximumCredit=185000;
const pauseDelay=12000;
// Музыка, которую три часа никто не трогал, играет дальше, но время не засчитывается: иначе часы набирают, оставив Seele на ночь.
export const awakeFor=3*60*60000;
// Совсем тихо — всё равно что без звука.
export const audible=state=>state.volume>.02;

export function playbackProgress(before,state,now) {
  if(!state.isPlaying || !state.mode || state.detached || !audible(state) || !Number.isFinite(state.time)) {
    return {sample:null,milliseconds:0};
  }
  if(before && before.generation===state.generation && before.position===state.time) {
    return {sample:before,milliseconds:0};
  }
  const sample={generation:state.generation,position:state.time,time:now};
  if(!before || before.generation!==sample.generation)return {sample,milliseconds:0};
  const elapsed=now-before.time;
  const progress=(sample.position-before.position)*1000;
  const milliseconds=elapsed>0 && elapsed<=30000 && progress>0 && progress<=elapsed*1.2+300
    ? Math.min(elapsed,progress,maximumCredit) : 0;
  return {sample,milliseconds};
}

// Что записать о треке: исполнитель, жанр и обложка из данных площадки.
function trackFacts(track) {
  const key=trackKey(track).slice(0,200), title=(track?.title||'').slice(0,120);
  if(!key || !title)return null;
  const artist=(track.artist||'').replace(/\s+-\s+Topic$/i,'').trim().slice(0,100);
  return {key,title,artist,genre:(track.genre||'').split(/[,;]/)[0].trim().slice(0,40),
    cover:/^(?:https:|\/api\/community\/)/.test(track.cover||'') && track.cover.length<=400?track.cover:'',ms:0};
}

export function createListenerSession({browserProfile,onProfile,onNotice=()=>{},onExpired}) {
  let profile=null, checkedAt=-Infinity, clock=0, sample=null;
  let refreshing=null, fullRefresh=null, sending=null, pauseTimer, expired=false, started=false;
  let accumulated=0, endedAt=0, touchedAt=Date.now(); // Date.now идёт и во время сна устройства
  const touch=()=>{touchedAt=Date.now();};
  const heard=new Map(); // время по трекам, которое ещё не ушло на сервер
  let turn={key:'',generation:-1,position:0,ms:0,counted:false}; // сколько подряд играет текущий трек
  // Прослушивание засчитывается после 30 секунд (у коротких треков — после половины). Повтор трека считается заново.
  function playCounted(facts,state,milliseconds) {
    if(turn.key!==facts.key || turn.generation!==state.generation || (state.time<10 && state.time<turn.position-10)) {
      turn={key:facts.key,generation:state.generation,position:0,ms:0,counted:false};
    }
    turn.position=state.time;
    turn.ms+=milliseconds;
    if(turn.counted || turn.ms<Math.min(30000,state.total>0?state.total*500:30000))return 0;
    turn.counted=true;
    return 1;
  }
  function addHeard(facts,milliseconds,plays=0) {
    const item=heard.get(facts.key);
    if(item){item.ms+=milliseconds;item.plays+=plays;}
    else if(heard.size<20)heard.set(facts.key,{...facts,ms:milliseconds,plays});
  }

  function expire() {
    if(expired)return;
    expired=true;
    clearTimeout(pauseTimer);
    sample=null;
    accumulated=0;
    heard.clear();
    onExpired();
  }
  async function request(url,body,keepalive=false) {
    const options={credentials:'same-origin',cache:'no-store',redirect:'manual'};
    if(keepalive)options.keepalive=true;
    else options.signal=AbortSignal.timeout(9000);
    if(body)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const response=await fetch(url,options);
    if(response.status===401 || response.status===409 || response.type==='opaqueredirect') {
      expire();
      throw new Error('session_expired');
    }
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'unavailable');
    return result;
  }
  function update(result,start) {
    if(expired)return false;
    if(!result.accountId || (browserProfile ? result.accountId!==browserProfile : !result.admin) ||
      (profile && result.accountId!==profile.accountId)) {
      expire();
      return false;
    }
    checkedAt=performance.now();
    const offset=result.serverTime-(start+checkedAt)/2;
    if(!profile || Math.abs(offset-clock)>850) {
      clock=offset;
      sample=null;
    }
    const previous=profile;
    profile={...profile,...result};
    if(!previous || ['nickname','avatar','handle','premium'].some(field=>previous[field]!==profile[field]))onProfile(profile);
    if(result.hoursNotice?.length || result.giftNotice?.length)onNotice(profile);
    return true;
  }
  function refresh(full=false) {
    if(expired)return Promise.resolve(false);
    if(fullRefresh)return fullRefresh;
    if(full) {
      const start=performance.now();
      fullRefresh=request('/api/profile').then(result=>update(result,start),()=>false).finally(()=>{fullRefresh=null;});
      return fullRefresh;
    }
    if(refreshing)return refreshing;
    const start=performance.now();
    refreshing=request('/api/profile?summary=1').then(result=>update(result,start),()=>false).finally(()=>{refreshing=null;});
    return refreshing;
  }
  const authorized=()=>!expired&&performance.now()-checkedAt<refreshEvery+5000;
  function observe(state,track) {
    if(expired || !profile)return;
    const now=performance.now();
    const next=playbackProgress(sample,state,now);
    sample=next.sample;
    if(next.milliseconds && Date.now()-touchedAt<awakeFor) {
      const total=Math.min(maximumCredit,accumulated+next.milliseconds), facts=total>accumulated && track?trackFacts(track):null;
      if(facts)addHeard(facts,total-accumulated,playCounted(facts,state,total-accumulated));
      accumulated=total;
      endedAt=Math.round(now+clock);
    }
    // Let ordinary track transitions finish before sending accumulated time.
    if(state.isPlaying) {
      clearTimeout(pauseTimer);
      pauseTimer=undefined;
    } else if(accumulated>=1000 && pauseTimer===undefined) {
      pauseTimer=setTimeout(()=>{pauseTimer=undefined;flush();},pauseDelay);
    }
  }
  function flush(last=false) {
    if(sending&&!last)return sending;
    clearTimeout(pauseTimer);
    pauseTimer=undefined;
    if(!profile || expired || accumulated<100)return Promise.resolve();
    if(performance.now()+clock-endedAt>38000) {
      accumulated=0;
      heard.clear();
      return Promise.resolve();
    }
    const credit={accountId:profile.accountId,milliseconds:Math.floor(accumulated),endedAt,offset:-new Date().getTimezoneOffset()};
    accumulated-=credit.milliseconds;
    const tracks=[...heard.values()];
    heard.clear();
    credit.tracks=tracks.map(item=>({...item,ms:Math.round(item.ms)}));
    const post=request('/api/listening',credit,last).catch(error=>{
      if(!last && !expired && error.message!=='invalid_progress') {
        accumulated=Math.min(maximumCredit,accumulated+credit.milliseconds);
        for(const item of tracks)addHeard(item,item.ms,item.plays);
      }
    });
    if(last)return post;
    sending=post.finally(()=>{sending=null;});
    return sending;
  }
  function start() {
    if(started)return;
    started=true;
    refresh();
    for(const type of ['pointerdown','keydown','wheel','touchstart'])window.addEventListener(type,event=>{if(event.isTrusted)touch();},{capture:true,passive:true});
    setInterval(()=>{if(!document.hidden && !authorized())refresh();},60000);
    setInterval(()=>flush(),heartbeat);
    const refreshVisible=()=>{if(!document.hidden && !authorized())refresh();};
    window.addEventListener('focus',refreshVisible);
    window.addEventListener('online',()=>refresh());
    window.addEventListener('pageshow',event=>{if(event.persisted)refreshVisible();});
    window.addEventListener('pagehide',()=>{flush(true);sample=null;});
    document.addEventListener('visibilitychange',()=>{
      if(!document.hidden){touch();refreshVisible();}
      else flush();
    });
  }
  async function getProfile() {
    await flush();
    if(!await refresh(true))throw new Error('unavailable');
    return profile;
  }
  return {
    start,expire,observe,touch,flush,authorized,canContinuePlayback:()=>!!profile&&!expired,
    ensure:()=>authorized()?Promise.resolve(true):refresh(),
    getProfile,
    async saveProfile(changes) {
      if(!profile)throw new Error('unavailable');
      const start=performance.now();
      const result=await request('/api/profile',{...changes,accountId:profile.accountId});
      if(!update(result,start))throw new Error('session_expired');
      return result;
    },
    async searchPeople(query) {
      return request('/api/people?q='+encodeURIComponent(query));
    },
    async person(handle) {
      return request('/api/people/'+encodeURIComponent(handle));
    },
    async followPerson(key,following) {
      return request('/api/people/'+encodeURIComponent(key),{following});
    },
    async listeningPeriods() {
      await flush();
      return request('/api/listening?offset='+-new Date().getTimezoneOffset());
    },
    listeningTop:()=>request('/api/listening?top=1'),
    async yearReview(year=0) {
      await flush();
      return request('/api/listening?year=1&offset='+-new Date().getTimezoneOffset()+(year?'&of='+year:''));
    },
    personLikes:(key,offset=0)=>request('/api/people/'+encodeURIComponent(key)+'/likes?offset='+offset),
    personReview:(key,year)=>request('/api/people/'+encodeURIComponent(key)+'/review?year='+year),
    changeReview:changes=>request('/api/listening',{...changes,accountId:profile.accountId,offset:-new Date().getTimezoneOffset()}),
    async trackTime(track) {
      const key=trackKey(track).slice(0,200);
      await sending; // время, которое прямо сейчас уходит на сервер, тоже должно попасть в ответ
      const saved=await request('/api/listening?track='+encodeURIComponent(key));
      return saved.milliseconds+(heard.get(key)?.ms||0);
    },
    async leaderboard(period) {
      await flush();
      return request('/api/leaderboard'+(period==='week'?'?period=week':''));
    },
    premium:()=>request('/api/premium'),
    async checkout(plan) {
      if(!profile)throw new Error('unavailable');
      return request('/api/premium/checkout',{plan,accountId:profile.accountId});
    },
    async portal() {
      if(!profile)throw new Error('unavailable');
      return request('/api/premium/portal',{accountId:profile.accountId});
    },
    shop:()=>request('/api/shop'),
    shopCheckout:order=>request('/api/shop/checkout',{...order,accountId:profile.accountId}),
    shopConfirm:id=>request('/api/shop/confirm',{session:id,accountId:profile.accountId}),
    shopGrant:(person,item,granted)=>request('/api/shop/grant',{person,item,granted,accountId:profile.accountId}),
    giftSeen:at=>request('/api/listening',{giftSeen:at,accountId:profile.accountId}),
    premiumList:()=>request('/api/premium/list'),
    adminStats:()=>request('/api/admin/stats'),
    noticeSeen:at=>request('/api/listening',{noticeSeen:at,accountId:profile.accountId}),
    async grantListening(person,hours,reason='') {
      if(!profile)throw new Error('unavailable');
      return request('/api/listening/grant',{person,hours,reason,accountId:profile.accountId});
    },
    async grantPremium(person,days) {
      if(!profile)throw new Error('unavailable');
      return request('/api/premium/grant',{person,days,accountId:profile.accountId});
    }
  };
}

export async function prepareAvatar(file,choose) {
  if(file.size>12*1024*1024 || !/^image\/(?:jpe?g|png|webp|gif|avif|heic|heif|bmp)$/i.test(file.type)) {
    throw new Error('invalid_avatar_file');
  }
  const url=URL.createObjectURL(file);
  try {
    const image=new Image();
    image.src=url;
    await image.decode();
    const side=Math.min(image.naturalWidth,image.naturalHeight);
    if(!side)throw new Error('invalid_avatar_file');
    const area=choose?await choose(image):{x:(image.naturalWidth-side)/2,y:(image.naturalHeight-side)/2,width:side,height:side};
    if(!area)return null;
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=160;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#151515';
    ctx.fillRect(0,0,160,160);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,area.x,area.y,area.width,area.height,0,0,160,160);
    const preview=canvas.toDataURL('image/jpeg',.82);
    return {preview,encoded:preview.split(',')[1]};
  } finally {URL.revokeObjectURL(url);}
}

// Banner: 1500×500 JPEG, compressed until it fits the server limit.
// choose(картинка) — человек сам выбирает часть фото; null — передумал.
export async function prepareBanner(file,choose) {
  if(file.size>16*1024*1024 || !/^image\/(?:jpe?g|png|webp|gif|avif|heic|heif|bmp)$/i.test(file.type)) throw new Error('invalid_banner_file');
  const url=URL.createObjectURL(file);
  try {
    const image=new Image();
    image.src=url;
    await image.decode();
    const {naturalWidth:w,naturalHeight:h}=image;
    if(!w || !h)throw new Error('invalid_banner_file');
    const ratio=3, wide=Math.min(w,h*ratio);
    const area=choose?await choose(image):{x:(w-wide)/2,y:(h-wide/ratio)/2,width:wide,height:wide/ratio};
    if(!area)return null;
    const canvas=document.createElement('canvas');
    canvas.width=1500;canvas.height=500;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#151515';ctx.fillRect(0,0,1500,500);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,area.x,area.y,area.width,area.height,0,0,1500,500);
    for(const quality of [.82,.72,.6,.48]) {
      const preview=canvas.toDataURL('image/jpeg',quality);
      const encoded=preview.split(',')[1];
      if(encoded.length<=410000)return {preview,encoded};
    }
    throw new Error('invalid_banner_file');
  } finally {URL.revokeObjectURL(url);}
}
