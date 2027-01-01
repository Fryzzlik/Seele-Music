// «Мои файлы»: своя музыка с устройства. Файлы хранятся только на этом устройстве (IndexedDB браузера/приложения),
// на сервер не отправляются и играют без интернета. Название, исполнитель и обложка берутся из тегов mp3 (ID3),
// а если тегов нет — из имени файла «Исполнитель - Название.mp3».
const dbName='seele-files', storeName='files';
const audioType=/^audio\/|\.(?:mp3|m4a|aac|flac|ogg|oga|opus|wav|webm)$/i;
let dbPromise=null;
const urls=new Map(); // id -> {audio, cover} — адреса blob: живут, пока открыта страница

function open() {
  if(dbPromise)return dbPromise;
  dbPromise=new Promise((resolve,reject)=>{
    const request=indexedDB.open(dbName,1);
    request.onupgradeneeded=()=>request.result.createObjectStore(storeName,{keyPath:'id'});
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  }).catch(error=>{dbPromise=null;throw error;});
  return dbPromise;
}
function run(mode,work) {
  return open().then(db=>new Promise((resolve,reject)=>{
    const tx=db.transaction(storeName,mode);
    const result=work(tx.objectStore(storeName));
    tx.oncomplete=()=>resolve(result?.result ?? result);
    tx.onerror=()=>reject(tx.error);
    tx.onabort=()=>reject(tx.error);
  }));
}

// ---- ID3v2: TIT2 (название), TPE1 (исполнитель), TALB (альбом), APIC (обложка) ----
function syncsafe(b,i){return (b[i]<<21)|(b[i+1]<<14)|(b[i+2]<<7)|b[i+3];}
function text(bytes) {
  const enc=bytes[0], body=bytes.subarray(1);
  try {
    if(enc===1||enc===2) {
      const le=enc===1 ? !(body[0]===0xfe&&body[1]===0xff) : false;
      const start=enc===1&&((body[0]===0xff&&body[1]===0xfe)||(body[0]===0xfe&&body[1]===0xff))?2:0;
      return new TextDecoder(le?'utf-16le':'utf-16be').decode(body.subarray(start)).replace(/\0.*$/s,'').trim();
    }
    return new TextDecoder(enc===3?'utf-8':'windows-1251').decode(body).replace(/\0.*$/s,'').trim();
  } catch {return '';}
}
async function readTags(file) {
  const tags={};
  try {
    const head=new Uint8Array(await file.slice(0,10).arrayBuffer());
    if(head[0]!==0x49||head[1]!==0x44||head[2]!==0x33)return tags; // «ID3»
    const version=head[3], size=syncsafe(head,6);
    const data=new Uint8Array(await file.slice(10,10+Math.min(size,4*1024*1024)).arrayBuffer());
    for(let i=0;i+10<=data.length;) {
      const id=String.fromCharCode(data[i],data[i+1],data[i+2],data[i+3]);
      if(!/^[A-Z0-9]{4}$/.test(id))break;
      const length=version>=4?syncsafe(data,i+4):(data[i+4]<<24)|(data[i+5]<<16)|(data[i+6]<<8)|data[i+7];
      if(length<=0||i+10+length>data.length)break;
      const body=data.subarray(i+10,i+10+length);
      if(id==='TIT2')tags.title=text(body);
      else if(id==='TPE1')tags.artist=text(body);
      else if(id==='TALB')tags.album=text(body);
      else if(id==='APIC'&&!tags.cover) {
        const enc=body[0];
        let p=1; while(p<body.length&&body[p]!==0)p++;
        const mime=new TextDecoder().decode(body.subarray(1,p))||'image/jpeg';
        p+=2; // нулевой байт + тип картинки
        if(enc===1||enc===2){while(p+1<body.length&&!(body[p]===0&&body[p+1]===0))p+=2;p+=2;}
        else {while(p<body.length&&body[p]!==0)p++;p++;}
        if(p<body.length)tags.cover=new Blob([body.subarray(p)],{type:/image\//.test(mime)?mime:'image/jpeg'});
      }
      i+=10+length;
    }
  } catch {}
  return tags;
}
export function audioFileDuration(file,knownDuration=0) {
  return new Promise(resolve=>{
    const probe=new Audio(), url=URL.createObjectURL(file);
    const done=value=>{
      clearTimeout(timer);
      probe.onloadedmetadata=probe.onerror=null;
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(value) && value>0?Math.max(1,Math.round(value)):0);
    };
    probe.preload='metadata';
    probe.onloadedmetadata=()=>done(Number.isFinite(probe.duration) && probe.duration>0?probe.duration:knownDuration);
    probe.onerror=()=>done(0);
    const timer=setTimeout(()=>done(knownDuration),8000);
    probe.src=url;
  });
}
function fromName(name) {
  const base=name.replace(/\.[^.]+$/,'').replace(/_/g,' ').trim();
  const parts=base.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  return parts?{artist:parts[1].trim(),title:parts[2].trim()}:{artist:'',title:base};
}

export function isAudioFile(file) {return !!file && (audioType.test(file.type||'') || audioType.test(file.name||''));}

export async function addFiles(files,onProgress) {
  const added=[];
  try {await navigator.storage?.persist?.();} catch {}
  const list=[...files].filter(isAudioFile);
  for(const [index,file] of list.entries()) {
    onProgress?.(index+1,list.length,file.name);
    const tags=await readTags(file);
    const named=fromName(file.name);
    const record={
      id:'file:'+crypto.randomUUID(),
      title:(tags.title||named.title||'Без названия').slice(0,200),
      artist:(tags.artist||named.artist||'').slice(0,200),
      album:(tags.album||'').slice(0,200),
      duration:await audioFileDuration(file),
      name:file.name.slice(0,240), size:file.size, added:Date.now(),
      audio:file, cover:tags.cover||null
    };
    await run('readwrite',store=>store.put(record));
    added.push(toTrack(record));
  }
  return added;
}
export async function savedDownload(key) {
  const id='file:download:'+key;
  const record=await run('readonly',store=>store.get(id));
  return record?.id===id?{hasCover:!!record.cover}:null;
}
export async function saveDownloadedCover(key,cover,signal) {
  if(!cover)return false;
  let updated=false;
  await run('readwrite',store=>{
    const request=store.get('file:download:'+key);
    request.onsuccess=()=>{
      const record=request.result;
      if(!record || record.cover || signal.aborted)return;
      store.put({...record,cover});
      updated=true;
    };
    return request;
  });
  return updated;
}
export async function saveDownloadedTrack(track,key,audio,cover,signal,knownDuration=0) {
  const measured=await audioFileDuration(audio,knownDuration);
  signal.throwIfAborted();
  if(!measured || (track.duration>45 && measured<=35 && measured<track.duration-10))return false;
  const record={id:'file:download:'+key,title:String(track.title||'Без названия').slice(0,200),
    artist:String(track.artist||'').slice(0,200),album:String(track.album||'').slice(0,200),
    duration:measured, name:'',size:audio.size,added:Date.now(),audio,cover};
  await run('readwrite',store=>store.put(record));
  return true;
}
function toTrack(record) {
  return {id:record.id,title:record.title,artist:record.artist,album:record.album,duration:record.duration,
    platform:'file',fileName:record.name,size:record.size||0,cover:coverUrl(record)};
}
function coverUrl(record) {
  if(!record.cover)return '';
  const known=urls.get(record.id);
  if(known?.cover)return known.cover;
  const cover=URL.createObjectURL(record.cover);
  urls.set(record.id,{...known,cover});
  return cover;
}
export async function listFiles() {
  const records=await run('readonly',store=>store.getAll()).catch(()=>[]);
  return (records||[]).sort((a,b)=>b.added-a.added).map(toTrack);
}
// Адрес для воспроизведения; null — файла на этом устройстве нет (например, трек из истории с другого устройства).
export const cachedFileAudioUrl=id=>urls.get(id)?.audio;
export async function fileAudioUrl(id) {
  const known=urls.get(id);
  if(known?.audio)return known.audio;
  const record=await run('readonly',store=>store.get(id)).catch(()=>null);
  if(!record?.audio)return null;
  const audio=URL.createObjectURL(record.audio);
  urls.set(id,{...urls.get(id),audio});
  return audio;
}
export async function removeFile(id) {
  const known=urls.get(id);
  if(known?.audio)URL.revokeObjectURL(known.audio);
  if(known?.cover)URL.revokeObjectURL(known.cover);
  urls.delete(id);
  await run('readwrite',store=>store.delete(id));
}
export async function storageUsage() {
  try {const {usage,quota}=await navigator.storage.estimate();return {usage,quota};} catch {return null;}
}
