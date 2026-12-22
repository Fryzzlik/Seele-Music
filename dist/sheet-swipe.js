// Окно на телефоне закрывается свайпом вниз, как комментарии в TikTok: едет за пальцем, а если отпустить рано — возвращается.
// За верхний край и шапку (bar) можно тянуть всегда, за содержимое — только когда оно пролистано до самого верха.
const phone=()=>innerWidth<=760;
const start=7, far=.22, flick=.45; // пиксели до начала жеста, доля высоты и скорость (px/мс), после которых окно закрывается
const ease='cubic-bezier(.2,.75,.3,1)';
const fields='input[type=range],textarea,select,[contenteditable]'; // у них своё движение пальцем

export function bindSheetSwipe(sheet,{close,scrim=null,bar='',ready=()=>true,settled=()=>{}}) {
  let touch=null, dragging=false, timer=0, follow=null;

  const scrolled=target=>{
    for(let node=target;node && node!==sheet.parentElement;node=node.parentElement) {
      if(node.scrollTop>0 && /auto|scroll/.test(getComputedStyle(node).overflowY))return true;
    }
    return false;
  };
  const clean=()=>{
    clearTimeout(timer);
    for(const name of ['transition','translate','transition-timing-function'])sheet.style.removeProperty(name);
    for(const name of ['transition','opacity'])scrim?.style.removeProperty(name);
  };
  function begin(y) {
    clean();
    dragging=true;
    touch.y=y;
    touch.height=sheet.offsetHeight || innerHeight;
    for(const item of [sheet,scrim])item?.getAnimations?.().forEach(animation=>{try {animation.finish();} catch {}});
    sheet.style.transition='none';
    if(scrim)scrim.style.transition='none';
  }
  function finish(cancelled) {
    const now=touch;
    touch=null;
    if(!dragging || !now)return;
    const old=now.points[0], last=now.points.at(-1);
    const speed=last.at>old.at && now.at-last.at<90?(last.y-old.y)/(last.at-old.at):0;
    const away=!cancelled && now.shift>24 && speed>-.1 && (now.shift>now.height*far || speed>flick);
    if(away) {
      dragging=false;
      // Дальше едет обычный переход закрытия, но с того места, где окно отпустили.
      sheet.style.removeProperty('transition');
      scrim?.style.removeProperty('transition');
      sheet.style.transitionTimingFunction=ease;
      getComputedStyle(sheet).translate;
      if(scrim)getComputedStyle(scrim).opacity;
      sheet.style.removeProperty('translate');
      scrim?.style.removeProperty('opacity');
      close();
      timer=setTimeout(clean,320);
      return;
    }
    sheet.style.transition='translate 240ms '+ease;
    sheet.style.translate='0 0px';
    if(scrim){scrim.style.transition='opacity 240ms ease';scrim.style.opacity='1';}
    timer=setTimeout(()=>{clean();dragging=false;settled();},250);
  }
  sheet.addEventListener('touchstart',event=>{
    if(event.touches.length!==1){finish(true);return;}
    touch=null;
    follow?.abort();
    follow=new AbortController();
    if(dragging || !phone() || !ready() || event.target.closest(fields) || event.target===document.activeElement && event.target.matches('input'))return;
    const point=event.touches[0], held=point.clientY-sheet.getBoundingClientRect().top<44 || !!bar && !!event.target.closest(bar);
    if(!held && scrolled(event.target))return;
    touch={x:point.clientX,y:point.clientY,shift:0,at:0,points:[]};
    // Если то, за что взялись, перерисуют (сменился трек), касания до окна уже не дойдут: слушаем их и на самом элементе.
    const target=event.target;
    for(const [name,listener] of listeners)target.addEventListener(name,event=>{if(!sheet.contains(target))listener(event);},{passive:false,signal:follow.signal});
  },{passive:true});
  function move(event) {
    if(!touch)return;
    const {clientX:x,clientY:y}=event.touches[0];
    if(!dragging) {
      // Этот палец уже занят: тянут архив или убирают переписку вбок.
      if(event.defaultPrevented){touch=null;return;}
      const dx=x-touch.x, dy=y-touch.y;
      if(Math.hypot(dx,dy)<start)return;
      if(dy<=0 || dy<Math.abs(dx)*1.2 || !event.cancelable){touch=null;return;}
      begin(y);
    }
    if(event.cancelable)event.preventDefault();
    touch.shift=Math.max(0,y-touch.y);
    touch.points=[...touch.points.filter(point=>event.timeStamp-point.at<90),{y,at:event.timeStamp}];
    sheet.style.translate='0 '+touch.shift+'px';
    if(scrim)scrim.style.opacity=String(Math.max(0,1-touch.shift/touch.height));
  }
  const listeners=[['touchmove',move],['touchend',event=>{if(touch)touch.at=event.timeStamp;finish(false);}],['touchcancel',()=>finish(true)]];
  for(const [name,listener] of listeners)sheet.addEventListener(name,listener,{passive:false});
  return {active:()=>dragging};
}
