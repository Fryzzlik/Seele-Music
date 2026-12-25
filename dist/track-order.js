// Перетаскивание треков в «Моих лайках», «Моих файлах» и своих плейлистах. Мышью — нажать и вести, пальцем — зажать и вести
// (обычная прокрутка пальцем работает как раньше). С клавиатуры — Alt + стрелка вверх или вниз.
const holdTime=360, edge=90;
let sorting=null, later=null;

export const sortingTracks=()=>!!sorting;
export function cancelSorting() {
  if(!sorting)return false;
  sorting.finish(false);
  return true;
}
// Пока трек держат, список не перерисовываем: нужная перерисовка выполнится, когда его отпустят.
export function afterSorting(render) {later=render;}

function moveRow(container,row,from,to) {
  const rows=[...container.children];
  container.insertBefore(row,to>from?rows[to].nextSibling:rows[to]);
}
export function bindTrackOrder(container,onMove) {
  if(!container || container.children.length<2)return;
  container.classList.add('sortable');
  let press=null;

  function release() {
    if(!press)return;
    clearTimeout(press.timer);
    press=null;
    for(const [name,listener] of tracking)window.removeEventListener(name,listener,trackingOptions);
  }
  function begin() {
    const {row,y,type}=press;
    clearTimeout(press.timer);
    if(sorting || !row.isConnected || row.parentElement!==container){release();return;}
    const rows=[...container.children], from=rows.indexOf(row);
    const tops=rows.map(item=>item.offsetTop), heights=rows.map(item=>item.offsetHeight);
    const step=from+1<rows.length?tops[from+1]-tops[from]:tops[from]-tops[from-1];
    const origin=y+window.scrollY, last=rows.length-1;
    let pointerY=y, to=from, frame=0;

    function place() {
      const lowest=tops[0]-tops[from], highest=tops[last]+heights[last]-heights[from]-tops[from];
      const shift=Math.max(lowest,Math.min(highest,pointerY+window.scrollY-origin));
      row.style.transform='translateY('+shift+'px) scale(1.015)';
      const center=tops[from]+heights[from]/2+shift;
      let next=from;
      while(next<last && shift>0 && center>tops[next+1]+heights[next+1]/2-1)next++;
      while(next>0 && shift<0 && center<tops[next-1]+heights[next-1]/2+1)next--;
      if(next===to)return;
      for(let i=Math.min(from,to,next);i<=Math.max(from,to,next);i++) {
        if(i===from)continue;
        const offset=i>from&&i<=next?-step:i<from&&i>=next?step:0;
        rows[i].style.transform=offset?'translateY('+offset+'px)':'';
      }
      to=next;
    }
    // У верхнего и нижнего края экрана список сам прокручивается.
    function scroll() {
      if(!row.isConnected){finish(false);return;}
      const bottom=innerHeight-edge*1.7;
      const led=pointerY-y; // только если палец сам повели к краю: зажать трек внизу экрана ещё не повод прокручивать
      const speed=pointerY<edge&&led<-14?(pointerY-edge)/6:pointerY>bottom&&led>14?(pointerY-bottom)/8:0;
      if(speed)window.scrollBy({top:Math.max(-18,Math.min(18,speed)),behavior:'instant'});
      frame=requestAnimationFrame(scroll);
    }
    function finish(done) {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll',place);
      release();
      const seen=row.getBoundingClientRect().top;
      for(const item of rows)item.style.transform='';
      const moved=done && to!==from && row.isConnected;
      if(moved)moveRow(container,row,from,to);
      container.classList.remove('sorting');
      row.classList.remove('sorting-row');
      document.documentElement.removeAttribute('data-sorting');
      sorting=null;
      if(row.isConnected && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        row.animate([{transform:'translateY('+(seen-row.getBoundingClientRect().top)+'px)'},{transform:'none'}],{duration:170,easing:'ease-out'});
      }
      // После перетаскивания браузер присылает ещё и клик: он не должен включать трек.
      const swallow=event=>{event.preventDefault();event.stopImmediatePropagation();};
      window.addEventListener('click',swallow,{capture:true,once:true});
      setTimeout(()=>window.removeEventListener('click',swallow,true),80);
      const render=later;
      later=null;
      if(moved)onMove(from,to);
      render?.();
    }
    sorting={finish,move(value){pointerY=value;place();},drop:()=>finish(true)};
    container.classList.add('sorting','sorted');
    row.classList.add('sorting-row');
    document.documentElement.setAttribute('data-sorting','');
    getSelection()?.removeAllRanges();
    if(type!=='mouse')try {navigator.vibrate?.(12);} catch {}
    window.addEventListener('scroll',place,{passive:true});
    place();
    frame=requestAnimationFrame(scroll);
  }
  // Палец ведём по событиям touch: часть телефонов (Huawei и другие) посреди переноса присылает pointercancel,
  // хотя палец ещё на экране, и трек возвращался на место.
  const finger=event=>[...event.changedTouches].find(touch=>touch.identifier===press?.touch);
  const ownPointer=event=>event.pointerId===press?.id && press.touch===undefined;
  const trackingOptions={capture:true,passive:false};
  const tracking=[
    ['touchmove',event=>{
      const touch=finger(event);
      if(!touch)return;
      if(sorting) {
        if(event.cancelable)event.preventDefault();
        sorting.move(touch.clientY);
      } else if(Math.hypot(touch.clientX-press.x,touch.clientY-press.y)>14)release();
    }],
    ['touchend',event=>{
      if(!finger(event))return;
      if(sorting) {
        if(event.cancelable)event.preventDefault();
        sorting.drop();
      } else release();
    }],
    // Система отобрала касание: трек остаётся там, куда его уже довели.
    ['touchcancel',event=>{
      if(!finger(event))return;
      if(sorting)sorting.drop(); else release();
    }],
    ['pointermove',event=>{
      if(!ownPointer(event))return;
      if(sorting){sorting.move(event.clientY);return;}
      const distance=Math.hypot(event.clientX-press.x,event.clientY-press.y);
      if(press.type==='mouse') {
        if(!event.buttons)release();
        else if(distance>6){begin();sorting?.move(event.clientY);}
      } else if(distance>10)release();
    }],
    ['pointerup',event=>{
      if(!ownPointer(event))return;
      if(sorting)sorting.drop(); else release();
    }],
    ['pointercancel',event=>{
      if(!ownPointer(event))return;
      if(sorting)sorting.finish(false); else release();
    }]
  ];
  container.addEventListener('pointerdown',event=>{
    if(!event.isPrimary || event.button!==0 || sorting || event.target.closest('.track-controls,a,input'))return;
    const row=event.target.closest('.track');
    if(row?.parentElement!==container)return;
    release();
    press={id:event.pointerId,type:event.pointerType,x:event.clientX,y:event.clientY,row};
    if(press.type!=='mouse')press.timer=setTimeout(begin,holdTime);
    for(const [name,listener] of tracking)window.addEventListener(name,listener,trackingOptions);
  });
  container.addEventListener('touchstart',event=>{
    if(event.touches.length>1){if(!sorting)release();return;}
    if(press && press.type!=='mouse')press.touch=event.changedTouches[0].identifier;
  },{passive:true});
  // Без этого телефон во время переноса прокручивал бы страницу или открывал меню картинки.
  container.addEventListener('touchmove',event=>{if(sorting && event.cancelable)event.preventDefault();},{passive:false});
  container.addEventListener('contextmenu',event=>{if(sorting || press && press.type!=='mouse')event.preventDefault();});
  container.addEventListener('dragstart',event=>event.preventDefault());
  container.addEventListener('keydown',event=>{
    if(!event.altKey || event.ctrlKey || event.metaKey || !['ArrowUp','ArrowDown'].includes(event.key) || sorting)return;
    const row=event.target.closest('.track'), rows=[...container.children], from=rows.indexOf(row);
    const to=from+(event.key==='ArrowUp'?-1:1);
    if(from<0)return;
    event.preventDefault();
    if(to<0 || to>=rows.length)return;
    const focused=document.activeElement;
    container.classList.add('sorted');
    moveRow(container,row,from,to);
    focused?.focus();
    row.scrollIntoView({block:'nearest'});
    onMove(from,to);
  });
}

// Новый порядок полного списка после переноса в показанном: показанный может быть отфильтрован или обрезан,
// поэтому ставим трек рядом с его новым соседом. shown меняется на месте.
export function moveTrack(shown,full,from,to,keyOf) {
  const [track]=shown.splice(from,1);
  shown.splice(to,0,track);
  const key=keyOf(track), old=full.findIndex(item=>keyOf(item)===key);
  if(old<0)return null;
  const next=[...full], [moved]=next.splice(old,1);
  const beside=keyOf(shown[to>from?to-1:to+1]);
  const at=next.findIndex(item=>keyOf(item)===beside);
  if(at<0)return null;
  next.splice(to>from?at+1:at,0,moved);
  return next;
}

// Порядок файлов хранится на этом же устройстве. Новые файлы, которых в нём ещё нет, идут сверху.
const filesKey='seele.files-order';
export function orderFiles(files) {
  let saved=[];
  try {saved=JSON.parse(localStorage.getItem(filesKey))||[];} catch {}
  if(!Array.isArray(saved) || !saved.length)return files;
  const place=new Map(saved.map((id,index)=>[id,index]));
  return [...files].sort((a,b)=>(place.get(a.id)??-1)-(place.get(b.id)??-1));
}
export function saveFilesOrder(files) {
  try {localStorage.setItem(filesKey,JSON.stringify(files.map(file=>file.id)));return true;} catch {return false;}
}
