import {trackKey} from './music.js?v=13';

// Свои плейлисты в аккаунте. Для каждого помним, каким он был при последней сверке (base):
// по нему видно, что поменяли здесь, а что на другом устройстве, и обе правки объединяются.
const content=playlist=>({name:playlist.name,publicId:playlist.publicId||'',published:playlist.published===true,tracks:[...playlist.tracks]});
const trackList=tracks=>tracks.map(track=>track.id+'\n'+track.title+'\n'+(track.artist||'')).join('\n\n');
const mark=value=>[value.name,value.publicId||'',value.published===true,trackList(value.tracks)].join('\n\n');
const goodId=/^[a-zA-Z0-9_-]{1,100}$/;

export function mergePlaylist(base,local,remote,most=4000) {
  const localKeys=new Set(local.tracks.map(trackKey)), remoteKeys=new Set(remote.tracks.map(trackKey));
  if(!base) {
    // Сравнить не с чем: берём всё, что есть с обеих сторон.
    const link=remote.publicId?remote:local;
    return {name:remote.name,publicId:link.publicId||'',published:link.published===true,
      tracks:[...remote.tracks,...local.tracks.filter(track=>!remoteKeys.has(trackKey(track)))].slice(0,most)};
  }
  const link=(local.publicId||'')!==(base.publicId||'') || (local.published===true)!==(base.published===true)?local:remote;
  const before=trackList(base.tracks), known=new Set(base.tracks.map(trackKey));
  let tracks;
  if(trackList(local.tracks)===before)tracks=remote.tracks;
  else if(trackList(remote.tracks)===before)tracks=local.tracks;
  else tracks=[...remote.tracks.filter(track=>!known.has(trackKey(track)) || localKeys.has(trackKey(track))),
    ...local.tracks.filter(track=>!known.has(trackKey(track)) && !remoteKeys.has(trackKey(track)))];
  return {name:local.name===base.name?remote.name:local.name,publicId:link.publicId||'',published:link.published===true,tracks:tracks.slice(0,most)};
}

function stateStorage() {
  let connection;
  const run=(mode,operation)=>{
    connection??=new Promise((resolve,reject)=>{
      const request=indexedDB.open('seele-playlist-sync',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('state');
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    }).catch(error=>{connection=null;throw error;});
    return connection.then(db=>new Promise((resolve,reject)=>{
      const tx=db.transaction('state',mode), request=operation(tx.objectStore('state'));
      tx.oncomplete=()=>resolve(request.result);
      tx.onabort=()=>reject(tx.error);
    }));
  };
  return {
    list:account=>run('readonly',store=>store.getAll(IDBKeyRange.bound([account],[account,[]]))),
    set:(account,state)=>run('readwrite',store=>store.put(state,[account,state.id])),
    remove:(account,id)=>run('readwrite',store=>store.delete([account,id]))
  };
}

// list — плейлисты плеера, replace — заменить весь список, busy — плейлист сейчас публикуют или удаляют,
// hasRoom — поместится ли ещё столько текста в память браузера, cover/setCover — картинка обложки.
export function createPlaylistSync({list,replace,busy,hasRoom,limit,cover,setCover,changed}) {
  const storage=stateStorage(), states=new Map(), early=[];
  let account='', ready=false, running=false, again=false, timer=0, last=-Infinity, retry=2000;
  const find=id=>list().find(item=>item.id===id);
  const remember=state=>{states.set(state.id,state);return storage.set(account,state).catch(()=>{});};
  const forget=id=>{states.delete(id);return storage.remove(account,id).catch(()=>{});};
  const stateOf=id=>states.get(id)||{id,revision:0,base:null,cover:{version:0,dirty:''}};
  const schedule=delay=>{if(account){clearTimeout(timer);timer=setTimeout(sync,delay);}};
  const baseOf=playlist=>{
    const state=states.get(playlist.id);
    return state?.base && state.revision===playlist.rev?state.base:null;
  };
  // Что сервер не принял (например, плейлистов уже слишком много), второй раз без изменений не шлём.
  const refused=new Map();
  const dirty=playlist=>{
    const base=baseOf(playlist), now=mark(playlist);
    return refused.get(playlist.id)!==now && (!base || mark(base)!==now);
  };

  async function call(path,{method='GET',json,body}={}) {
    const response=await fetch('./api/account/playlists'+path+'?account='+encodeURIComponent(account),{method,credentials:'same-origin',cache:'no-store',redirect:'manual',
      signal:AbortSignal.timeout(body || path.endsWith('/cover')?120000:20000),
      ...(json?{headers:{'Content-Type':'application/json'},body:JSON.stringify(json)}:body?{body}:{})});
    if(response.ok)return response;
    const error=new Error((await response.json().catch(()=>null))?.error||'offline');
    error.status=response.status;
    throw error;
  }
  const fetchRemote=async id=>{
    const remote=await (await call('/'+id)).json();
    return {...remote,tracks:remote.tracks.filter(track=>track?.id && track?.title)};
  };
  function put(playlist,value,revision) {
    playlist.name=value.name;
    playlist.tracks=[...value.tracks];
    playlist.rev=revision;
    if(value.publicId){playlist.publicId=value.publicId;playlist.published=value.published;}
    else {delete playlist.publicId;delete playlist.published;}
  }
  async function syncOne(playlist,row,touched) {
    const {id}=playlist;
    if(row?.deleted && playlist.rev && (!baseOf(playlist) || !dirty(playlist))) {
      replace(list().filter(item=>item!==playlist));
      touched.add(id);
      setCover(id,null);
      await forget(id);
      return;
    }
    let revision=row?.revision||0;
    if(row && !row.deleted && (row.revision!==playlist.rev || !baseOf(playlist))) {
      const remote=await fetchRemote(id);
      if(find(id)!==playlist || busy(id))return;
      const before=mark(playlist);
      const merged=mergePlaylist(baseOf(playlist),playlist,remote);
      revision=remote.revision;
      put(playlist,merged,revision);
      if(mark(playlist)!==before)touched.add(id);
      await remember({...stateOf(id),revision,base:content(remote)});
    }
    if(find(id)!==playlist || busy(id))return;
    if((row && !row.deleted || refused.has(id)) && !dirty(playlist))return;
    const sent=content(playlist);
    let saved;
    try {saved=await (await call('/'+id,{method:'PUT',json:{...sent,base:revision}})).json();}
    catch(error) {
      if(error.status===400)refused.set(id,mark(sent));
      throw error;
    }
    refused.delete(id);
    playlist.rev=saved.revision;
    touched.add('');
    if(!states.get(id)?.deleted)await remember({...stateOf(id),revision:saved.revision,base:sent});
  }
  async function syncCover(playlist,row) {
    const {id}=playlist, state=stateOf(id), meta=state.cover||{version:0,dirty:''}, version=row?.cover||0, image=cover(id);
    const keep=next=>states.get(id)?.deleted?null:remember({...stateOf(id),cover:next});
    const settled=next=>{
      // Пока картинка шла на сервер, её могли поменять ещё раз: новую отметку не снимаем.
      const now=stateOf(id).cover;
      return keep(now.dirty && now.token!==meta.token?{...now,version:next}:{version:next,dirty:''});
    };
    if(meta.dirty==='set' && image || !meta.dirty && image && !version && !meta.version && !meta.refused) {
      try {await settled((await (await call('/'+id+'/cover',{method:'PUT',body:image})).json()).cover);}
      catch(error) {
        if(![400,413].includes(error.status))throw error;
        await keep({version,dirty:'',refused:true});
      }
    } else if(meta.dirty==='removed') {
      if(version)await call('/'+id+'/cover',{method:'DELETE'});
      await settled(0);
    } else if(version && (version!==meta.version || !image)) {
      const blob=await (await call('/'+id+'/cover')).blob();
      if(!find(id) || stateOf(id).cover?.dirty)return;
      await setCover(id,blob);
      await keep({version,dirty:''});
    } else if(!version && meta.version) {
      await setCover(id,null);
      await keep({version:0,dirty:''});
    }
  }
  async function sync() {
    if(!ready || !navigator.onLine)return;
    if(running){again=true;return;}
    running=true;
    const touched=new Set();
    let failed=false;
    const guard=async work=>{
      try {await work();}
      catch(error) {
        if(error.message==='revision_conflict'){again=true;return;}
        if(error.message==='account_changed' || error.status===401 || error.status===0)throw error;
        if(![400,404,413].includes(error.status))failed=true;
      }
    };
    try {
      const rows=new Map((await (await call('')).json()).playlists.map(row=>[row.id,row]));
      for(const state of [...states.values()].filter(item=>item.deleted)) {
        if(find(state.id)){await remember({...state,deleted:false});continue;}
        await guard(async()=>{
          const row=rows.get(state.id);
          if(row && !row.deleted)await call('/'+state.id,{method:'DELETE'});
          rows.delete(state.id);
          await forget(state.id);
        });
        rows.delete(state.id);
      }
      for(const playlist of [...list()]) {
        if(goodId.test(playlist.id) && find(playlist.id)===playlist && !busy(playlist.id))await guard(()=>syncOne(playlist,rows.get(playlist.id),touched));
      }
      for(const row of rows.values()) {
        if(row.deleted || find(row.id) || states.get(row.id)?.deleted || list().length>=limit)continue;
        await guard(async()=>{
          const remote=await fetchRemote(row.id);
          if(find(row.id) || states.get(row.id)?.deleted || !hasRoom(JSON.stringify(remote).length))return;
          const playlist={id:row.id,name:'',tracks:[]};
          put(playlist,remote,remote.revision);
          replace([...list(),playlist]);
          touched.add(row.id);
          await remember({id:row.id,revision:remote.revision,base:content(remote),cover:{version:0,dirty:''}});
        });
      }
      if(touched.size)changed(touched);
      touched.clear();
      for(const playlist of [...list()]) {
        if(states.has(playlist.id) && !states.get(playlist.id).deleted)await guard(()=>syncCover(playlist,rows.get(playlist.id)));
      }
      last=Date.now();
      if(!failed)retry=2000;
    } catch(error) {
      failed=error.message!=='account_changed' && error.status!==401 && error.status!==0;
    } finally {
      running=false;
      if(touched.size)changed(touched);
      if(again){again=false;schedule(300);}
      else if(failed){schedule(retry);retry=Math.min(retry*2,60000);}
    }
  }
  async function start(id,covers) {
    if(account || !id)return;
    account=id;
    const [saved]=await Promise.all([storage.list(id).catch(()=>[]),covers]);
    for(const state of saved)if(!states.has(state.id))states.set(state.id,state);
    ready=true;
    for(const work of early.splice(0))work();
    schedule(0);
    // Экономия запросов Cloudflare: свои правки уходят сразу (observe), чужие устройства сверяем при возврате в Seele и раз в 10 минут.
    const visible=wait=>{if(!document.hidden && Date.now()-last>=wait)schedule(0);};
    window.addEventListener('online',()=>schedule(0));
    window.addEventListener('focus',()=>visible(60000));
    document.addEventListener('visibilitychange',()=>visible(60000));
    setInterval(()=>visible(595000),600000);
  }
  const later=work=>{if(ready)work();else early.push(work);};
  return {
    start,
    // Зовётся при каждом сохранении плеера, поэтому сверяется не сразу и только если плейлисты правда поменялись.
    observe() {
      if(!ready)return;
      clearTimeout(timer);
      timer=setTimeout(()=>{if([...states.values()].some(state=>state.deleted) || list().some(dirty))sync();},1200);
    },
    refresh:(wait=0)=>{if(Date.now()-last>=wait)schedule(0);},
    removed:id=>later(()=>{remember({...stateOf(id),base:null,deleted:true});schedule(400);}),
    coverChanged:(id,image)=>later(()=>{
      const state=stateOf(id);
      remember({...state,cover:{version:state.cover?.version||0,dirty:image?'set':'removed',token:crypto.randomUUID()}});
      schedule(400);
    })
  };
}
