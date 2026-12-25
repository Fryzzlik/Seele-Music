// «Итоги года»: обложка на главной и в профиле появляется сама с 15 декабря по 31 января, начиная с 2027 года.
// Открыт ли показ, решает сервер; здесь дата проверяется заранее, чтобы весь год не отправлять лишних запросов.
export function reviewYear(date=new Date()) {
  const month=date.getMonth();
  const year=month===11 && date.getDate()>=15?date.getFullYear():month===0?date.getFullYear()-1:0;
  return year>=2027?year:0;
}
// Пример для владельца: пока данных за год нет, видно, как всё будет выглядеть.
function example(year) {
  const cover=index=>'./assets/cover-'+index+'.jpg', hour=3600000;
  const months=[21,18,26,31,29,40,52,47,38,33,30,24];
  return {year,example:true,ms:389*hour,days:287,bestDay:{day:Date.UTC(year,6,18)/86400000,ms:9.4*hour},plays:7164,trackCount:1312,
    artists:[96,51,37,28,19].map((hours,index)=>({name:'Исполнитель'+' '+(index+1),ms:hours*hour,cover:cover(index)})),
    tracks:[14,11,9,8,6].map((hours,index)=>({title:'Трек'+' '+(index+1),artist:'Исполнитель'+' '+(index+1),ms:hours*hour,plays:hours*19,cover:cover((index+3)%5)})),
    genres:[['Hip-hop',142],['Phonk',88],['Rock',54],['Electronic',31],['Pop',12]].map(([name,hours])=>({name,ms:hours*hour})),
    months:months.map((hours,index)=>({month:year*100+index+1,ms:hours*hour,title:'Трек'+' '+(index%5+1),artist:'Исполнитель'+' '+(index%5+1),cover:cover(index%5)}))};
}

export function createYearReview({session,icon,escape,art}) {
  const lang=document.documentElement.lang||undefined;
  const number=value=>new Intl.NumberFormat(lang).format(value);
  const minutes=ms=>number(Math.round(ms/60000))+' мин';
  const monthName=(month,style='long')=>new Intl.DateTimeFormat(lang,{month:style,timeZone:'UTC'}).format(Date.UTC(2027,month%100-1,1));
  const dayName=day=>new Intl.DateTimeFormat(lang,{day:'numeric',month:'long',timeZone:'UTC'}).format(day*86400000);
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
  async function banner(holder) {
    const data=await load();
    if(!holder?.isConnected)return;
    holder.hidden=!data?.ready;
    if(holder.hidden) {holder.replaceChildren();return;}
    if(holder.dataset.year===String(data.year) && holder.firstChild)return;
    holder.dataset.year=data.year;
    holder.innerHTML='<button type="button" class="year-cover"><span class="year-cover-art" aria-hidden="true">'+
      data.artists.slice(0,3).map(item=>'<span>'+picture(item,'person')+'</span>').join('')+'</span>'+
      '<span class="year-cover-text"><small>Итоги года</small><b>Твой <i>'+data.year+'</i> в Seele</b>'+
      '<span>Главные исполнители, треки и жанры за год</span></span><span class="year-cover-go">Смотреть'+icon('chevron-right')+'</span></button>';
    holder.firstChild.addEventListener('click',()=>open(data));
  }
  function picture(item,fallback='music') {
    const url=item?.cover?art(item.cover):'';
    return icon(fallback)+(url?'<img alt="" src="'+escape(url)+'">':'');
  }

  function slides(data) {
    const [artist]=data.artists, [track]=data.tracks, [genre]=data.genres;
    const rest=(items,line)=>items.length>1?'<ol class="year-list">'+items.slice(1,5).map((item,index)=>'<li><b>'+(index+2)+'</b><span>'+line(item)+'</span><time>'+minutes(item.ms)+'</time></li>').join('')+'</ol>':'';
    const back=item=>'<div class="year-back" aria-hidden="true">'+(item?.cover && art(item.cover)?'<img alt="" src="'+escape(art(item.cover))+'">':'')+'</div>';
    const best=data.months.reduce((top,item)=>item.ms>(top?.ms||0)?item:top,null);
    const byMonth=new Map(data.months.map(item=>[item.month%100,item]));
    const list=[
      back(artist)+'<p class="year-kicker">Итоги года</p><h2 class="year-number">'+data.year+'</h2><p class="year-lead">Каким он был в твоей музыке</p>'+
        (data.example?'<p class="year-note">Это пример с придуманными цифрами</p>':''),
      '<p class="year-kicker">Ты слушал музыку</p><h2 class="year-huge">'+number(Math.round(data.ms/60000))+'</h2><p class="year-lead">минут за год</p>'+
        '<dl class="year-facts"><div><dt>Дней с музыкой</dt><dd>'+number(data.days)+'</dd></div><div><dt>Разных треков</dt><dd>'+number(data.trackCount)+'</dd></div>'+
        '<div><dt>Прослушиваний</dt><dd>'+number(data.plays)+'</dd></div>'+(data.bestDay?'<div><dt>Самый музыкальный день</dt><dd>'+escape(dayName(data.bestDay.day))+'</dd></div>':'')+'</dl>'
    ];
    if(artist)list.push(back(artist)+'<p class="year-kicker">Исполнитель года</p><div class="year-art round">'+picture(artist,'person')+'</div><h2>'+escape(artist.name)+'</h2><p class="year-lead">'+minutes(artist.ms)+'</p>'+
      rest(data.artists,item=>escape(item.name)));
    if(track)list.push(back(track)+'<p class="year-kicker">Трек года</p><div class="year-art">'+picture(track)+'</div><h2>'+escape(track.title)+'</h2><p class="year-lead">'+escape(track.artist)+'</p><p class="year-note">'+
      minutes(track.ms)+(track.plays?' · '+'Прослушиваний'+': '+number(track.plays):'')+'</p>'+rest(data.tracks,item=>escape(item.title)+(item.artist?'<small>'+escape(item.artist)+'</small>':'')));
    if(genre)list.push('<p class="year-kicker">Жанр года</p><h2 class="year-number">'+escape(genre.name)+'</h2><div class="year-bars">'+data.genres.map(item=>
      '<div><span>'+escape(item.name)+'</span><time>'+minutes(item.ms)+'</time><i style="--part:'+(item.ms/genre.ms).toFixed(3)+'"></i></div>').join('')+'</div>');
    if(best)list.push('<p class="year-kicker">Самый музыкальный месяц</p><h2 class="year-month">'+escape(monthName(best.month))+'</h2><div class="year-months">'+
      Array.from({length:12},(_,index)=>{const item=byMonth.get(index+1);
        return '<div'+(item===best?' class="best"':'')+'><i style="--part:'+((item?.ms||0)/best.ms).toFixed(3)+'"></i><small>'+escape(monthName(index+1,'narrow'))+'</small></div>';}).join('')+'</div>'+
      '<p class="year-sub">Трек каждого месяца</p><ol class="year-list months">'+data.months.map(item=>'<li><b>'+escape(monthName(item.month,'short'))+'</b><span>'+escape(item.title)+'<small>'+escape(item.artist)+'</small></span></li>').join('')+'</ol>');
    list.push(back(track)+'<p class="year-kicker">Твой <i>'+data.year+'</i> в Seele</p><div class="year-total"><div class="year-total-art">'+data.artists.slice(0,3).map(item=>'<span>'+picture(item,'person')+'</span>').join('')+'</div><dl>'+
      [['Исполнитель года',artist?.name],['Трек года',track?.title],['Жанр года',genre?.name],['Время с музыкой',minutes(data.ms)]].filter(row=>row[1])
        .map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+escape(value)+'</dd></div>').join('')+'</dl></div><p class="year-lead">Спасибо, что был с нами</p>');
    return list;
  }

  function open(data) {
    document.querySelector('dialog.year-review')?.remove();
    const view=document.createElement('dialog'), list=slides(data), before=document.activeElement;
    view.className='year-review';
    view.setAttribute('aria-label','Итоги года');
    view.innerHTML='<div class="year-steps" aria-hidden="true">'+list.map(()=>'<i></i>').join('')+'</div>'+
      '<button type="button" class="year-close" aria-label="Закрыть">'+icon('x')+'</button><div class="year-slide" aria-live="polite"></div>'+
      '<div class="year-nav"><button type="button" class="outline-button" data-step="-1">Назад</button><button type="button" class="primary-button" data-step="1"></button></div>';
    const slide=view.querySelector('.year-slide'), [back,next]=view.querySelectorAll('[data-step]'), steps=view.querySelector('.year-steps').children;
    let at=0;
    function show(index) {
      if(index>=list.length){view.close();return;}
      at=Math.max(0,index);
      const inner=document.createElement('div');
      inner.className='year-inner';
      inner.innerHTML=list[at];
      slide.replaceChildren(inner);
      slide.scrollTop=0;
      for(let i=0;i<steps.length;i++)steps[i].classList.toggle('done',i<=at);
      back.style.visibility=at?'':'hidden';
      next.textContent=at===list.length-1?'Готово':at?'Дальше':'Смотреть';
    }
    back.addEventListener('click',()=>show(at-1));
    next.addEventListener('click',()=>show(at+1));
    view.querySelector('.year-close').addEventListener('click',()=>view.close());
    // Нажатие на правую часть — дальше, на левую — назад; свайп работает так же.
    let start=null;
    slide.addEventListener('pointerdown',event=>{start={x:event.clientX,y:event.clientY};});
    slide.addEventListener('pointerup',event=>{
      if(!start || event.button)return;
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
    view.addEventListener('close',()=>{view.remove();before?.focus?.({preventScroll:true});});
    document.body.append(view);
    show(0);
    view.showModal();
    next.focus({preventScroll:true});
  }
  // Владелец может посмотреть итоги в любой день: свои данные, а если их мало — пример.
  async function preview() {
    const data=await session.yearReview(true).catch(()=>null);
    open(data?.ready?data:example(Math.max(2027,new Date().getFullYear())));
  }
  return {banner,open,preview,isOpenSeason:()=>!!reviewYear()};
}
