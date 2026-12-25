// Тексты песен — база lrclib.net (через сервер Seele: /api/lrclib).
const catalog = new Map();
const normalize = value => String(value || '').normalize('NFKC').toLowerCase()
  .replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const cleanTitle = value => String(value || '')
  .replace(/\s*[[(][^\])]*(?:official (?:music )?(?:video|audio)|lyric video|ncs release|official lyrics)[^\])]*[\])]/gi,'')
  .replace(/\s*\|\s*(?:official (?:music )?(?:video|audio)|lyrics?)\s*$/i,'').trim();
const artists = value => String(value || '').split(/\s*(?:,|\bfeat\.?\s+|\bft\.?\s+)\s*/i).map(normalize).filter(Boolean);
const lyricsKey = track => JSON.stringify([track.id,track.title,track.artist,track.album,track.duration]);

function signatures(track) {
  const title=cleanTitle(track.title);
  const embedded=title.match(/^(.*?)\s+[-–—]\s+(.+)$/);
  const entries=[{title,artist:String(track.artist || '').replace(/\s+-\s+Topic$/i,'')}];
  if(embedded)entries.push({artist:embedded[1],title:embedded[2]});
  return entries.filter(entry=>normalize(entry.title) && normalize(entry.artist));
}

export function chooseRecord(items,queries,track) {
  const ranked=[];
  for(const item of items) {
    if(!(item?.plainLyrics || item?.syncedLyrics || item?.instrumental))continue;
    const recordTitle=normalize(cleanTitle(item.trackName));
    const recordArtists=artists(item.artistName);
    const match=queries.find(query=>normalize(query.title)===recordTitle &&
      (normalize(item.artistName)===normalize(query.artist) ||
      artists(query.artist).some(artist=>recordArtists.includes(artist))));
    if(!match)continue;
    const difference=track.duration>0 && item.duration>0 ? Math.abs(track.duration-item.duration) : null;
    const sameAlbum=track.album && normalize(track.album)===normalize(item.albumName);
    if(item.instrumental && difference!==null && difference>12)continue;
    // Главное — длина: у другой версии песни (клип, концерт, ремикс) строки сдвинуты.
    const score=(sameAlbum?1:0)-(difference===null?15:Math.min(60,difference))+(item.syncedLyrics?20:0);
    ranked.push({item,score,difference});
  }
  ranked.sort((a,b)=>b.score-a.score);
  const best=ranked[0];
  if(!best?.item.syncedLyrics)return best?.item || null;
  // У одной версии бывает несколько разметок, и часть сделана с ошибкой: берём ту, с которой согласно большинство.
  const similar=ranked.filter(({item,score})=>item.syncedLyrics && best.score-score<=2).slice(0,9)
    .map(({item})=>({item,starts:lineStarts(item.syncedLyrics)}));
  if(similar.length<3)return best.item;
  const distance=(a,b)=>{
    const gaps=[...a].filter(([text])=>b.has(text)).map(([text,time])=>Math.abs(time-b.get(text))).sort((x,y)=>x-y);
    return gaps.length>2?Math.min(10,gaps[gaps.length>>1]):10;
  };
  for(const one of similar) {
    const gaps=similar.filter(other=>other!==one).map(other=>distance(one.starts,other.starts)).sort((x,y)=>x-y);
    one.away=gaps[(gaps.length-1)>>1];
  }
  const nearest=Math.min(...similar.map(one=>one.away));
  return similar.find(one=>one.away<=nearest+.3).item;
}
function lineStarts(value) {
  const starts=new Map();
  for(const {text,time} of timedLyrics(value)) {
    const key=normalize(text);
    if(key && !starts.has(key))starts.set(key,time);
  }
  return starts;
}

// Тексты берём через сервер Seele: у части людей провайдер блокирует lrclib.net, и тексты не грузились.
async function fromLibrary(path,params,signal) {
  const query=new URLSearchParams({...params,path});
  const response=await fetch('./api/lrclib?'+query,{credentials:'same-origin',signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])});
  if(response.status===404)return null;
  if(!response.ok)throw new Error('База текстов недоступна');
  return response.json();
}

export async function findLyrics(track,signal) {
  const key=lyricsKey(track);
  if(catalog.has(key))return catalog.get(key);
  const entries=signatures(track);
  if(!entries.length)return null;
  const fields=({title,artist})=>({track_name:title,artist_name:artist});
  const requests=entries.map(entry=>fromLibrary('search',fields(entry),signal));
  if(track.album && track.duration>0)
    requests.push(fromLibrary('get-cached',{...fields(entries[0]),album_name:track.album,duration:Math.round(track.duration)},signal).then(item=>item?[item]:[]));
  const answers=await Promise.allSettled(requests);
  if(signal.aborted)throw signal.reason;
  const found=answers.flatMap(answer=>answer.status==='fulfilled' && Array.isArray(answer.value)?answer.value:[]);
  const result=chooseRecord([...new Map(found.map(item=>[item?.id ?? item,item])).values()],entries,track);
  if(!result && answers.some(answer=>answer.status==='rejected'))throw new Error('База текстов недоступна');
  if(signal.aborted)throw signal.reason;
  catalog.set(key,result);
  if(catalog.size>80)catalog.delete(catalog.keys().next().value);
  return result;
}

export function timedLyrics(value) {
  const lines=[];
  let offset=0;
  for(const line of String(value || '').split(/\r?\n/)) {
    const shift=line.match(/^\[offset:\s*([+-]?\d+)\]/i);
    if(shift)offset=Number(shift[1])/1000;
    const prefix=line.match(/^(?:\[\d{1,3}:[0-5]\d(?:[.:]\d{1,3})?\])+/)?.[0];
    if(!prefix)continue;
    const marked=line.slice(prefix.length).trim();
    const marks=[...marked.matchAll(/<(\d{1,3}):([0-5]\d(?:[.:]\d{1,3})?)>([^<]*)/g)];
    const text=marks.length?marked.replace(/<\d{1,3}:[\d.:]+>/g,' ').replace(/\s+/g,' ').trim():marked;
    // Точное время каждого слова есть только у части песен.
    const words=marks.flatMap(([,minutes,seconds,part])=>part.split(/\s+/).filter(Boolean)
      .map(()=>Number(minutes)*60+Number(seconds.replace(':','.'))));
    for(const [,minutes,seconds] of prefix.matchAll(/\[(\d{1,3}):([^\]]+)\]/g)) {
      lines.push({time:Number(minutes)*60+Number(seconds.replace(':','.')),text,...(words.length?{words}:{})});
    }
  }
  const shifted=time=>Math.max(0,Math.round((time-offset)*1000)/1000);
  return lines.map(line=>({...line,time:shifted(line.time),...(line.words?{words:line.words.map(shifted)}:{})})).sort((a,b)=>a.time-b.time);
}

// Когда загорается каждое слово строки. Если точного времени нет, делим строку по длине слов
// с обычной скоростью пения (измерена по распознанным песням): в паузу после строки слова не растягиваем.
export function wordTimes(line,next) {
  const words=line.text.split(/\s+/).filter(Boolean);
  if(line.words?.length===words.length)return line.words;
  const weights=words.map(word=>word.length+1.5), total=weights.reduce((sum,weight)=>sum+weight,0);
  const span=Math.min(next?Math.max(.2,(next.time-line.time)*.92):Infinity,total*.08);
  let passed=0;
  return weights.map(weight=>{
    const time=line.time+span*passed/total;
    passed+=weight;
    return time;
  });
}
// Обычно загорается вся строка. По словам — только если человек включил это в настройках: время слов примерное.
const wordsKey='seele.lyrics-words';
export const lyricsByWords={
  enabled() {try{return localStorage.getItem(wordsKey)==='1';}catch{return false;}},
  setEnabled(on) {
    try{if(on)localStorage.setItem(wordsKey,'1');else localStorage.removeItem(wordsKey);}catch{}
    document.documentElement.toggleAttribute('data-lyric-words',on);
  }
};
globalThis.document?.documentElement?.toggleAttribute('data-lyric-words',lyricsByWords.enabled());

const offsets=(()=>{try{return JSON.parse(localStorage.getItem('ongaku-lyrics-offsets')||'{}');}catch{return {};}})();
function saveOffset(key,value) {
  if(Math.abs(value)<0.01)delete offsets[key];else offsets[key]=Math.round(value*10)/10;
  const keys=Object.keys(offsets);
  if(keys.length>300)delete offsets[keys[0]];
  try{localStorage.setItem('ongaku-lyrics-offsets',JSON.stringify(offsets));}catch{}
}
async function aiLyrics(track,signal) {
  const params=new URLSearchParams({title:track.title||'',artist:track.artist||'',duration:String(Math.round(track.duration||0))});
  const sc=/^https:\/\/soundcloud\.com\//.test(track.soundcloud||'')?track.soundcloud:track.platform==='soundcloud'?track.url:'';
  if(sc)params.set('soundcloud',sc);
  const response=await fetch('./api/lyrics/ai?'+params,{signal:AbortSignal.any([signal,AbortSignal.timeout(120000)]),credentials:'same-origin'});
  if(!response.ok)return null;
  return response.json();
}
const LEAD=0.18; // show a line a moment before it is sung

export function createLyricsView(dialog,sameTrack,{seek}={}) {
  let current, frame=0;
  function active() {
    return current && dialog.open && current.root.isConnected;
  }
  function close() {
    current?.controller?.abort();
    current=null;
    cancelAnimationFrame(frame);
  }
  dialog.addEventListener('close',()=>{if(!active())close();});

  function syncBar(view) {
    let bar=view.root.querySelector('.lyrics-sync');
    if(!bar) {
      bar=document.createElement('div');
      bar.className='lyrics-sync';
      bar.innerHTML='<span class="lyrics-source"></span><span class="lyrics-offset"><button type="button" data-shift="-0.5" aria-label="Текст раньше">−0,5 с</button>'+
        '<output></output><button type="button" data-shift="0.5" aria-label="Текст позже">+0,5 с</button></span>';
      bar.addEventListener('click',event=>{
        const shift=Number(event.target.closest('[data-shift]')?.dataset.shift);
        if(!shift || !current)return;
        current.offset=(current.offset||0)+shift;
        saveOffset(current.key,current.offset);
        showOffset(current);
        current.highlight=-2;
        tick();
      });
      view.list.before(bar);
    }
    view.bar=bar;
    bar.hidden=true;
  }
  function showOffset(view) {
    const value=view.offset||0;
    view.bar.querySelector('output').textContent=value?(value>0?'+':'')+value.toFixed(1).replace('.',',')+' с':'сдвиг 0';
  }
  function render(view,lines,plain,source) {
    view.status.textContent='';
    view.bar.hidden=!lines.length;
    view.source=source;
    // Звук заметно длиннее или короче версии, для которой размечен текст: точно совпасть он не может.
    const other=source==='library' && lines.length && view.duration>0 && view.recordDuration>0 && Math.abs(view.duration-view.recordDuration)>4;
    view.bar.querySelector('.lyrics-source').textContent=source==='ai'?'Текст распознан ИИ — может быть неточным':
      other?'Текст от другой версии песни — подвинь его кнопками':'';
    if(lines.some(line=>line.text)) {
      view.lines=lines.map((line,index)=>{
        const el=document.createElement('p');
        const spans=line.text.split(/\s+/).filter(Boolean).map(word=>{
          const span=document.createElement('span');
          span.className='lyric-word';
          span.textContent=word;
          return span;
        });
        spans.forEach((span,at)=>el.append(at?' ':'',span));
        if(!line.text)el.className='lyric-pause';
        else if(seek) {
          el.tabIndex=0;
          el.addEventListener('click',()=>seek(Math.max(0,line.time-(view.offset||0))));
        }
        view.list.append(el);
        return {...line,el,spans,times:line.text?wordTimes(line,lines[index+1]):[],sung:0};
      });
    } else if(plain) {
      const el=document.createElement('p');
      el.className='lyrics-plain';
      el.textContent=plain;
      view.list.append(el);
    }
    showOffset(view);
    update(view.playbackTrack,view.state);
  }
  // Сколько на самом деле длится звук, который сейчас играет: в каталоге бывает длина другой версии.
  function playingLength(track,state) {
    return state?.mode && state.mode!=='preview' && state.total>40 && sameTrack(track,current?.playbackTrack)?state.total:0;
  }
  async function load(track) {
    const view=current;
    view.controller?.abort();
    const controller=view.controller=new AbortController();
    view.key=lyricsKey(track);
    view.track=track;
    view.duration=playingLength(track,view.state)||track.duration||0;
    view.source='';
    view.lines=[];
    view.highlight=-1;
    view.offset=offsets[view.key]||0;
    if(view.auto)view.auto.checked=true;
    if(view.followControl)view.followControl.hidden=true;
    view.list.replaceChildren();
    view.list.scrollTop=0;
    if(view.title)view.title.textContent=track.title;
    if(view.artist)view.artist.textContent=track.artist || '';
    syncBar(view);
    view.status.textContent='Ищем текст…';
    try {
      const record=await findLyrics({...track,duration:view.duration},controller.signal).catch(error=>{if(controller.signal.aborted)throw error;return null;});
      if(!active() || controller.signal.aborted)return;
      if(record?.instrumental) {view.status.textContent='Инструментальный трек';return;}
      const lines=timedLyrics(record?.syncedLyrics);
      const plain=record?.plainLyrics?.trim();
      if(lines.some(line=>line.text)) {view.recordDuration=record.duration;render(view,lines,'', 'library');return;}
      // No synced text in the library: let the AI listen to the song (plain text stays as a backup).
      view.status.textContent='Синхронного текста нет — ИИ слушает песню и записывает слова… Это до минуты.';
      const ai=await aiLyrics(track,controller.signal).catch(()=>null);
      if(!active() || controller.signal.aborted)return;
      if(ai?.lines?.length>=3) {view.recordDuration=ai.duration||0;render(view,ai.lines,'','ai');return;}
      if(plain){render(view,[],plain,'library');return;}
      view.status.textContent=ai?.reason==='no_audio'?'Текст не найден, а аудио для распознавания недоступно.':'Текст для этого трека пока не найден.';
    } catch {
      if(active() && !controller.signal.aborted)view.status.textContent='База текстов недоступна. Попробуй ещё раз.';
    }
  }
  function open(root,track,follow,playbackTrack,state) {
    close();
    current={root,follow,playbackTrack,state,title:root.querySelector('strong'),artist:root.querySelector('small'),
      status:root.querySelector('[role="status"]'),list:root.querySelector('.lyrics-list'),
      followControl:root.querySelector('.lyrics-follow'),auto:root.querySelector('.lyrics-follow input')};
    // Pausing auto-scroll while the person scrolls by hand.
    current.list.addEventListener('wheel',()=>{if(current)current.manualUntil=performance.now()+4000;},{passive:true});
    current.list.addEventListener('touchmove',()=>{if(current)current.manualUntil=performance.now()+4000;},{passive:true});
    load(track);
  }
  // Estimate the playing position between player updates so lines switch exactly on time.
  function position(view) {
    const state=view.state;
    if(!state)return 0;
    const elapsed=state.isPlaying?(performance.now()-view.stamp)/1000:0;
    return state.time+Math.min(elapsed,1.5);
  }
  function tick() {
    cancelAnimationFrame(frame);
    const view=current;
    if(!view || !active() || !view.canSync)return;
    const time=position(view)+LEAD+(view.offset||0);
    let index=view.lines.findLastIndex(line=>line.time<=time);
    if(index!==view.highlight) {
      const old=view.lines[view.highlight];
      if(old) {
        old.el.removeAttribute('aria-current');
        old.spans.forEach(span=>span.classList.remove('sung'));
        old.sung=0;
      }
      view.highlight=index;
      const line=view.lines[index]?.el;
      if(line) {
        line.setAttribute('aria-current','true');
        if((!view.auto || view.auto.checked) && !(view.manualUntil>performance.now()))
          view.list.scrollTo({top:line.offsetTop-view.list.clientHeight*.38,behavior:'smooth'});
      }
    }
    const now=view.lines[index];
    if(now) {
      const sung=now.times.filter(at=>at<=time).length;
      if(sung!==now.sung) {
        now.sung=sung;
        now.spans.forEach((span,at)=>span.classList.toggle('sung',at<sung));
      }
    }
    if(view.state?.isPlaying)frame=requestAnimationFrame(tick);
  }
  function update(track,state) {
    if(!active())return;
    const view=current;
    view.playbackTrack=track;
    if(state && (view.state?.time!==state.time || view.state?.isPlaying!==state.isPlaying))view.stamp=performance.now();
    view.state=state?{...state}:state;
    if(view.follow && track && lyricsKey(track)!==view.key){load(track);return;}
    // Звук загрузился, и его длина не та, что в каталоге: подбираем текст заново.
    const length=view.source==='library' && track?playingLength(view.track,state):0;
    if(length && Math.abs(length-view.duration)>2){load(view.track);return;}
    view.canSync=view.lines.length>0 && sameTrack(view.track,track) && !!state?.mode && state.mode!=='preview';
    if(view.followControl)view.followControl.hidden=!view.canSync;
    if(view.bar)view.bar.hidden=!view.canSync;
    tick();
  }
  return {open,update};
}
