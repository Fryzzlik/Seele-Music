// Перенос из Spotify файлом: архив «Данные аккаунта» (ZIP или файлы из него) и таблицы CSV.
// Всё читается прямо в браузере: файлы никуда не отправляются.
const entryLimit=60*1024*1024, totalLimit=200*1024*1024;
const clip=(value,most=300)=>String(value??'').replace(/\s+/g,' ').trim().slice(0,most);
const trackId=value=>/^(?:spotify:track:|https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/)?([0-9A-Za-z]{22})(?:[?#].*)?$/.exec(String(value||'').trim())?.[1]||'';

function track(uri,title,artist,album,more={}) {
  const id=trackId(uri);
  title=clip(title);
  if(!id || !title)return null;
  return {id:'spotify:'+id,title,artist:clip(artist),...(clip(album)?{album:clip(album)}:{}),platform:'spotify',url:'https://open.spotify.com/track/'+id,...more};
}
function collect(name,likes,items) {
  const seen=new Set(), tracks=[];
  let skipped=0;
  for(const item of items) {
    if(!item)skipped++;
    else if(!seen.has(item.id)){seen.add(item.id);tracks.push(item);}
  }
  return {name:clip(name,60),likes,tracks,skipped};
}

function fromJson(text) {
  let data;
  try {data=JSON.parse(text.replace(/^\uFEFF/,''));} catch {return [];}
  const lists=[];
  if(Array.isArray(data?.tracks) && data.tracks.some(item=>item?.uri))
    lists.push(collect('',true,data.tracks.map(item=>track(item?.uri,item?.track,item?.artist,item?.album))));
  if(Array.isArray(data?.playlists))for(const playlist of data.playlists) {
    if(!Array.isArray(playlist?.items))continue;
    // Подкасты и аудиокниги не считаем пропущенными: это не музыка.
    const songs=playlist.items.filter(item=>item?.track || item?.localTrack);
    lists.push(collect(playlist.name,false,songs.map(item=>item.track?
      track(item.track.trackUri,item.track.trackName,item.track.artistName,item.track.albumName):null)));
  }
  return lists;
}

export function csvRows(text) {
  text=text.replace(/^\uFEFF/,'');
  const head=text.split('\n',1)[0], comma=head.split(';').length>head.split(',').length?';':',';
  const rows=[];
  let row=[], cell='', quoted=false;
  for(let i=0;i<text.length;i++) {
    const char=text[i];
    if(quoted) {
      if(char!=='"')cell+=char;
      else if(text[i+1]==='"'){cell+='"';i++;}
      else quoted=false;
    } else if(char==='"' && !cell)quoted=true;
    else if(char===comma){row.push(cell);cell='';}
    else if(char==='\n'){row.push(cell.replace(/\r$/,''));rows.push(row);row=[];cell='';}
    else cell+=char;
  }
  if(cell || row.length){row.push(cell);rows.push(row);}
  return rows.filter(item=>item.some(value=>value.trim()));
}
function fromCsv(text,fileName) {
  const [head,...rows]=csvRows(text);
  const names=(head||[]).map(value=>value.trim().toLowerCase());
  const column=pattern=>names.findIndex(name=>pattern.test(name));
  const uri=column(/^(?:track|spotify)(?: track)? (?:uri|id|url)$|^spotify ?- ?id$|^uri$/), title=column(/^(?:track name|track|title|name|song)$/);
  if(uri<0 || title<0)return [];
  const artist=column(/^artist(?: name)?(?:\(s\)|s)?$/), album=column(/^album(?: name)?$/), length=column(/duration.*ms/), cover=column(/^album image url/), list=column(/^playlist ?name$/);
  const fallback=fileName.replace(/^.*[\\/]/,'').replace(/\.csv$/i,'').replace(/_+/g,' ');
  const groups=new Map();
  for(const row of rows) {
    const name=clip(list>=0 && row[list] || fallback,60);
    if(!groups.has(name))groups.set(name,[]);
    const duration=Number(row[length])/1000;
    groups.get(name).push(track(row[uri],row[title],(row[artist]||'').replace(/\s*;\s*/g,', '),row[album],
      {...(duration>0?{duration}:{}),...(/^https:\/\//.test(row[cover]||'')?{cover:row[cover]}:{})}));
  }
  return [...groups].map(([name,items])=>collect(name,/^(?:liked(?: songs)?|любимые треки)$/i.test(name),items));
}

async function unpack(stream,most) {
  const reader=stream.getReader(), parts=[];
  let size=0;
  for(;;) {
    const {done,value}=await reader.read();
    if(done)break;
    size+=value.length;
    if(size>most){await reader.cancel();throw new Error('too_large');}
    parts.push(value);
  }
  return new Blob(parts).text();
}
// Оглавление ZIP лежит в конце файла. Читаем только нужные файлы, остальной архив (история, платежи) не трогаем.
async function zipFiles(file,wanted) {
  const tail=new DataView(await file.slice(Math.max(0,file.size-65557)).arrayBuffer());
  let end=tail.byteLength-22;
  while(end>=0 && tail.getUint32(end,true)!==0x06054b50)end--;
  if(end<0)throw new Error('broken_zip');
  const count=tail.getUint16(end+10,true), size=tail.getUint32(end+12,true), start=tail.getUint32(end+16,true);
  const list=new DataView(await file.slice(start,start+size).arrayBuffer());
  const found=[];
  for(let at=0,i=0;i<count && at+46<=list.byteLength && list.getUint32(at,true)===0x02014b50;i++) {
    const nameSize=list.getUint16(at+28,true);
    const name=new TextDecoder().decode(new Uint8Array(list.buffer,at+46,nameSize));
    if(wanted(name))found.push({name,method:list.getUint16(at+10,true),packed:list.getUint32(at+20,true),offset:list.getUint32(at+42,true)});
    at+=46+nameSize+list.getUint16(at+30,true)+list.getUint16(at+32,true);
  }
  const result=[];
  let left=totalLimit;
  for(const item of found) {
    const local=new DataView(await file.slice(item.offset,item.offset+30).arrayBuffer());
    if(local.byteLength<30 || local.getUint32(0,true)!==0x04034b50 || ![0,8].includes(item.method))throw new Error('broken_zip');
    const from=item.offset+30+local.getUint16(26,true)+local.getUint16(28,true);
    const body=file.slice(from,from+item.packed).stream();
    const text=await unpack(item.method?body.pipeThrough(new DecompressionStream('deflate-raw')):body,Math.min(entryLimit,left));
    left-=text.length;
    result.push({name:item.name,text});
  }
  return result;
}
const musicFile=name=>!/(?:^|\/)(?:__MACOSX\/|\._)/.test(name) && (/(?:^|\/)(?:YourLibrary|Playlist\d*)\.json$/i.test(name) || /\.csv$/i.test(name));

// Лайки и плейлисты из выбранных файлов. Пустой ответ — это не файлы Spotify.
export async function readSpotifyFiles(files) {
  const lists=[];
  for(const file of files) {
    const zipped=new DataView(await file.slice(0,4).arrayBuffer());
    const zip=zipped.byteLength===4 && zipped.getUint32(0,true)===0x04034b50;
    if(!zip && file.size>entryLimit)throw new Error('too_large');
    const texts=zip?await zipFiles(file,musicFile):[{name:file.name,text:await file.text()}];
    for(const {name,text} of texts)lists.push(...(/^\s*[{[]/.test(text.slice(0,50).replace(/^\uFEFF/,''))?fromJson(text):fromCsv(text,name)));
  }
  // Лайки могли прийти из двух файлов: складываем в один список.
  const liked=lists.filter(list=>list.likes), own=lists.filter(list=>!list.likes && list.tracks.length);
  const likes=liked.length?collect('',true,liked.flatMap(list=>list.tracks)):null;
  if(likes)likes.skipped=liked.reduce((sum,list)=>sum+list.skipped,0);
  return [...(likes?.tracks.length?[likes]:[]),...own];
}
