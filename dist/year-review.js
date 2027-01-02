import {reviewMark} from './premium-ui-209.js';
// «Итоги года»: обложка на главной появляется сама с 15 декабря по 1 января (2 января её уже нет), начиная с 2026 года.
// Открыт ли показ, решает сервер; здесь дата проверяется заранее, чтобы весь год не отправлять лишних запросов.
export function reviewYear(date=new Date()) {
  const day=date.getDate(), newYear=date.getMonth()===0 && day===1;
  const year=newYear?date.getFullYear()-1:date.getMonth()===11 && day>=15?date.getFullYear():0;
  return year>=2026?year:0;
}
// В приложении для Windows буфер обмена браузера закрыт, поэтому есть запасной способ. Поле кладём внутрь окна: снаружи оно недоступно.
async function copy(text,holder) {
  try {await navigator.clipboard.writeText(text);return true;} catch {}
  const field=document.createElement('textarea');
  field.value=text;
  field.readOnly=true;
  field.style.cssText='position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  holder.append(field);
  field.select();
  let done=false;
  try {done=document.execCommand('copy');} catch {}
  field.remove();
  return done;
}

export function createYearReview({session,icon,escape,art,toast,onBadge,onClose}) {
  const lang=document.documentElement.lang||undefined;
  const number=value=>new Intl.NumberFormat(lang).format(value);
  const minutes=ms=>number(Math.round(ms/60000))+' мин';
  const monthName=(month,style='long')=>new Intl.DateTimeFormat(lang,{month:style,timeZone:'UTC'}).format(Date.UTC(2027,month%100-1,1));
  const dayName=day=>new Intl.DateTimeFormat(lang,{day:'numeric',month:'long',timeZone:'UTC'}).format(day*86400000);
  // За 2026 год исполнители и жанры посчитаны по лайкам, за остальные — по времени.
  const amount=(item,data)=>data.byLikes?'<span class="year-likes">'+icon('heart')+number(item.ms)+'</span>':minutes(item.ms);
  const weekName=day=>new Intl.DateTimeFormat(lang,{day:'numeric',month:'long',timeZone:'UTC'}).formatRange(day*86400000,(day+6)*86400000);
  let loaded=null, loading=null;

  // Итоги загружаются один раз за показ; при ошибке попробуем при следующем открытии страницы.
  function load() {
    const year=reviewYear();
    if(!year)return Promise.resolve(null);
    if(loaded?.year===year)return Promise.resolve(loaded);
    loading ||= session.yearReview().then(data=>{
      if(data.year!==year)return null;
      loaded=data;
      return data;
    }).catch(()=>null).finally(()=>{loading=null;});
    return loading;
  }
  // Итоги по значку в профиле: свои или чужие, в любое время.
  async function openBadge(person) {
    const data=await (person.self===false?session.personReview(person.key,person.year):session.yearReview(person.year));
    if(data.year)open(data);
  }
  // Свои итоги прошедшего года из настроек.
  async function openYear(year) {
    const data=await session.yearReview(year);
    if(data.ready)open(data);
    else toast?.('Для итогов не хватило прослушиваний');
  }
  // Первый запуск после начала показа: один раз спрашиваем, хочет ли человек посмотреть итоги.
  let offered=false, account='';
  // Обложку на главной можно закрыть крестиком: на этом устройстве она в этом году больше не появится, итоги останутся в настройках.
  const closedKey=()=>'seele.year-closed.'+account;
  const isClosed=year=>{try {return localStorage.getItem(closedKey())===String(year);} catch {return false;}};
  async function offer(profile) {
    account=profile.accountId;
    const year=reviewYear(), key='seele.year-asked.'+profile.accountId;
    if(offered || !year || !profile.handle)return;
    offered=true;
    try {if(localStorage.getItem(key)===String(year))return;} catch {}
    const data=await load();
    if(!data) {offered=false;return;}
    if(!data.ready || data.seen)return;
    while(document.querySelector('dialog[open]'))await new Promise(done=>setTimeout(done,1000));
    if(data.seen)return;
    try {localStorage.setItem(key,String(year));} catch {}
    const ask=document.createElement('dialog');
    ask.className='year-ask';
    ask.dataset.review=year;
    ask.setAttribute('aria-labelledby','year-ask-title');
    ask.innerHTML=reviewMark(year)+'<h2 id="year-ask-title">Хочешь посмотреть свои итоги года?</h2><p>Главные исполнители, треки и жанры за год</p>'+
      '<div class="year-nav"><button type="button" class="outline-button" data-later>Не сейчас</button><button type="button" class="primary-button" data-watch>Смотреть</button></div>';
    ask.querySelector('[data-later]').addEventListener('click',()=>ask.close());
    ask.querySelector('[data-watch]').addEventListener('click',()=>{ask.close();open(data);});
    ask.addEventListener('click',event=>{if(event.target===ask)ask.close();});
    ask.addEventListener('close',()=>ask.remove());
    document.body.append(ask);
    ask.showModal();
  }
  async function banner(holder,{closable=false}={}) {
    if(closable && !account)return; // профиль ещё загружается, после него обложку вызовут снова
    const data=await load();
    if(!holder?.isConnected)return;
    holder.hidden=!data?.ready || (closable && isClosed(data.year));
    if(holder.hidden) {holder.replaceChildren();return;}
    if(holder.dataset.year===String(data.year) && holder.firstChild)return;
    holder.dataset.year=data.year;
    holder.innerHTML='<button type="button" class="year-cover" data-review="'+data.year+'"><span class="year-cover-art" aria-hidden="true">'+
      data.artists.slice(0,3).map(item=>'<span>'+picture(item,'person')+'</span>').join('')+'</span>'+
      '<span class="year-cover-text"><small>Итоги года</small><b>Твой <i>'+data.year+'</i> в Seele</b>'+
      '<span>Главные исполнители, треки и жанры за год</span></span><span class="year-cover-go">Смотреть'+icon('chevron-right')+'</span></button>'+
      (closable?'<button type="button" class="year-hide" data-review="'+data.year+'" title="Убрать с главной" aria-label="Убрать с главной">'+icon('x')+'</button>':'');
    holder.firstChild.addEventListener('click',()=>open(data));
    holder.querySelector('.year-hide')?.addEventListener('click',()=>{
      try {localStorage.setItem(closedKey(),String(data.year));} catch {}
      holder.hidden=true;
      holder.replaceChildren();
      delete holder.dataset.year;
      toast?.('Итоги года остались в настройках');
    });
  }
  function picture(item,fallback='music') {
    const url=item?.cover?art(item.cover):'';
    return icon(fallback)+(url?'<img alt="" src="'+escape(url)+'">':'');
  }

  function slides(data) {
    const own=!data.owner, name=own?'':escape(data.owner);
    const [artist]=data.artists, [track]=data.tracks, [genre]=data.genres;
    const rest=(items,line,value=item=>minutes(item.ms))=>items.length>1?'<ol class="year-list">'+items.slice(1,5).map((item,index)=>'<li><b>'+(index+2)+'</b><span>'+line(item)+'</span><time>'+value(item)+'</time></li>').join('')+'</ol>':'';
    const back=item=>'<div class="year-back" aria-hidden="true"></div>';
    const best=data.months.reduce((top,item)=>item.ms>(top?.ms||0)?item:top,null);
    const byMonth=new Map(data.months.map(item=>[item.month%100,item]));
    const list=[
      back(artist)+'<p class="year-kicker">Итоги года</p><h2 class="year-number">'+data.year+'</h2>'+(own?'<p class="year-lead">Каким он был в твоей музыке</p>':'<p class="year-lead">'+name+'</p>'),
      (own?'<p class="year-kicker">Ты слушал музыку</p>':'<p class="year-kicker">Время с музыкой</p>')+'<h2 class="year-huge">'+number(Math.round(data.ms/60000))+'</h2><p class="year-lead">минут за год</p>'+
        (data.byLikes?'<dl class="year-facts"><div><dt>Лайков за год</dt><dd>'+number(data.likes)+'</dd></div>'+(data.bestWeek?'<div><dt>Самая музыкальная неделя</dt><dd>'+escape(weekName(data.bestWeek))+'</dd></div>':'')+'</dl>':
        '<dl class="year-facts"><div><dt>Дней с музыкой</dt><dd>'+number(data.days)+'</dd></div><div><dt>Разных треков</dt><dd>'+number(data.trackCount)+'</dd></div>'+
        '<div><dt>Прослушиваний</dt><dd>'+number(data.plays)+'</dd></div>'+(data.bestDay?'<div><dt>Самый музыкальный день</dt><dd>'+escape(dayName(data.bestDay.day))+'</dd></div>':'')+'</dl>')
    ];
    if(artist)list.push(back(artist)+'<p class="year-kicker">Исполнитель года</p><div class="year-art round">'+picture(artist,'person')+'</div><h2>'+escape(artist.name)+'</h2><p class="year-lead">'+(data.byLikes?'<span>Больше всего лайков</span> · ':'')+amount(artist,data)+'</p>'+
      rest(data.artists,item=>escape(item.name),item=>amount(item,data)));
    if(track)list.push(back(track)+(data.byLikes?'<p class="year-kicker">Трек конца года</p>':'<p class="year-kicker">Трек года</p>')+'<div class="year-art">'+picture(track)+'</div><h2>'+escape(track.title)+'</h2><p class="year-lead">'+escape(track.artist)+'</p><p class="year-note">'+
      minutes(track.ms)+(track.plays?' · '+'Прослушиваний'+': '+number(track.plays):'')+'</p>'+rest(data.tracks,item=>escape(item.title)+(item.artist?'<small>'+escape(item.artist)+'</small>':''))+(data.byLikes?'<p class="year-note">Время по трекам Seele считает с 25 декабря</p>':''));
    if(genre)list.push('<p class="year-kicker">Жанр года</p><h2 class="year-number">'+escape(genre.name)+'</h2><div class="year-bars">'+data.genres.map(item=>
      '<div><span>'+escape(item.name)+'</span><time>'+amount(item,data)+'</time><i style="--part:'+(item.ms/genre.ms).toFixed(3)+'"></i></div>').join('')+'</div>');
    if(best)list.push('<p class="year-kicker">Самый музыкальный месяц</p><h2 class="year-month">'+escape(monthName(best.month))+'</h2><div class="year-months">'+
      Array.from({length:12},(_,index)=>{const item=byMonth.get(index+1);
        return '<div'+(item===best?' class="best"':'')+'><i style="--part:'+((item?.ms||0)/best.ms).toFixed(3)+'"></i><small>'+escape(monthName(index+1,'narrow'))+'</small></div>';}).join('')+'</div>'+
      '<p class="year-sub">Трек каждого месяца</p><ol class="year-list months">'+data.months.map(item=>'<li><b>'+escape(monthName(item.month,'short'))+'</b><span>'+escape(item.title)+'<small>'+escape(item.artist)+'</small></span></li>').join('')+'</ol>');
    list.push(back(track)+(own?'<p class="year-kicker">Твой <i>'+data.year+'</i> в Seele</p>':'<p class="year-kicker">'+name+' · '+data.year+'</p>')+'<div class="year-total"><div class="year-total-art">'+data.artists.slice(0,3).map(item=>'<span>'+picture(item,'person')+'</span>').join('')+'</div><dl>'+
      [['Исполнитель года',artist?.name],[data.byLikes?'Трек конца года':'Трек года',track?.title],['Жанр года',genre?.name],['Время с музыкой',minutes(data.ms)]].filter(row=>row[1])
        .map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+escape(value)+'</dd></div>').join('')+'</dl></div>'+(own?'<p class="year-thanks">Спасибо, что весь год с нами!</p><div class="year-share"><p>'+reviewMark(data.year)+'<span>Этот значок уже в твоём профиле</span></p>'+
      '<button type="button" class="privacy-switch" role="switch" data-review-shown><span><b>Мои итоги видят другие</b><small>По значку в профиле и по ссылке</small></span><i class="toggle" aria-hidden="true"></i></button>'+
      '<button type="button" class="year-send" data-review-share>'+icon('link')+'<span>Поделиться ссылкой</span></button></div>':''));
    return list;
  }

  function open(data) {
    document.querySelector('dialog.year-review')?.remove();
    const view=document.createElement('dialog'), list=slides(data), before=document.activeElement;
    view.className='year-review';
    view.dataset.review=data.year;
    view.setAttribute('aria-label','Итоги года');
    view.innerHTML='<div class="year-steps" aria-hidden="true">'+list.map(()=>'<i></i>').join('')+'</div>'+
      '<button type="button" class="year-close" aria-label="Закрыть">'+icon('x')+'</button><div class="year-slide" aria-live="polite"></div>'+
      '<div class="year-nav"><button type="button" class="outline-button" data-step="-1">Назад</button><button type="button" class="primary-button" data-step="1"></button></div>';
    const slide=view.querySelector('.year-slide'), [back,next]=view.querySelectorAll('[data-step]'), steps=view.querySelector('.year-steps').children;
    const own=!data.owner;
    let at=0;
    // Значок появляется сразу, как только человек открыл свои итоги. Остальные действия ждут, пока он сохранится.
    let saving=own?(data.seen?Promise.resolve():change({review:'open'})):null;
    saving?.catch(()=>{});
    async function change(changes) {
      const state=await session.changeReview({...changes,year:data.year});
      Object.assign(data,{seen:state.seen,shown:state.shown,link:state.link});
    }
    const act=work=>saving=saving.catch(()=>data.seen?null:change({review:'open'})).then(work);
    // Последний экран: итоги досмотрены, дальше можно открыть их другим или закрыть.
    function finish() {
      const toggle=slide.querySelector('[data-review-shown]'), send=slide.querySelector('[data-review-share]'), label=send.querySelector('span');
      const paint=()=>{toggle.setAttribute('aria-checked',String(data.shown));toggle.querySelector('i').classList.toggle('on',data.shown);};
      const failed=()=>{label.textContent='Не получилось. Попробуй ещё раз.';};
      paint();
      act(()=>change({review:'finish'})).catch(()=>{});
      toggle.addEventListener('click',()=>act(()=>change({review:'shown',shown:!data.shown})).then(()=>{label.textContent='Поделиться ссылкой';paint();},failed));
      send.addEventListener('click',()=>act(async()=>{
        if(!data.link)await change({review:'share'});
        paint();
        const url=new URL(data.link,location.origin).href;
        if(navigator.share && matchMedia('(pointer: coarse)').matches) {
          try {await navigator.share({title:'Seele',url});return;} catch(error) {if(error?.name==='AbortError')return;}
        }
        label.textContent=await copy(url,view)?'Ссылка скопирована':url;
      }).catch(failed));
    }
    function show(index) {
      if(index>=list.length){view.close();return;}
      at=Math.max(0,index);
      const inner=document.createElement('div');
      inner.className='year-inner';
      inner.innerHTML=list[at];
      slide.replaceChildren(inner);
      slide.scrollTop=0;
      for(let i=0;i<steps.length;i++)steps[i].classList.toggle('done',i<=at);
      back.hidden=!at;
      if(own && at===list.length-1)finish();
      next.textContent=at===list.length-1?'Готово':at?'Дальше':'Смотреть';
    }
    back.addEventListener('click',()=>show(at-1));
    next.addEventListener('click',()=>show(at+1));
    view.querySelector('.year-close').addEventListener('click',()=>view.close());
    // Нажатие на правую часть — дальше, на левую — назад; свайп работает так же.
    let start=null;
    slide.addEventListener('pointerdown',event=>{start={x:event.clientX,y:event.clientY};});
    slide.addEventListener('pointerup',event=>{
      if(!start || event.button || event.target.closest('button')){start=null;return;}
      const dx=event.clientX-start.x, dy=event.clientY-start.y;
      start=null;
      if(Math.abs(dx)>45 && Math.abs(dx)>Math.abs(dy))show(dx<0?Math.min(at+1,list.length-1):at-1);
      else if(Math.hypot(dx,dy)<10)show(event.clientX<slide.getBoundingClientRect().left+slide.clientWidth*.35?at-1:Math.min(at+1,list.length-1));
    });
    slide.addEventListener('pointercancel',()=>{start=null;});
    view.addEventListener('keydown',event=>{
      if(event.key!=='ArrowRight' && event.key!=='ArrowLeft')return;
      event.preventDefault();event.stopPropagation();
      show(event.key==='ArrowLeft'?at-1:Math.min(at+1,list.length-1));
    });
    view.addEventListener('close',()=>{view.remove();if(own)onBadge?.();onClose?.();before?.focus?.({preventScroll:true});});
    document.body.append(view);
    show(0);
    view.showModal();
    next.focus({preventScroll:true});
  }
  return {banner,open,openBadge,openYear,offer,mark:reviewMark};
}
