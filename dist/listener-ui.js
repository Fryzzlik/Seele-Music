import {prepareAvatar,prepareBanner} from './listener.js?v=21';
import {cropImage} from './crop.js?v=2';
import {createPremiumViews,shopButtons,activeLook,badge,founderLabel,colorVars,effectLayer,lookClasses,nameClass,avatarFrame,rowLook} from './premium-ui-205.js';
import {blocksChanged,bindPrivacy} from './privacy-10.js';

function periodText(milliseconds) {
  const minutes=Math.floor(milliseconds/60000), hours=Math.floor(minutes/60);
  return hours?hours+' ч '+minutes%60+' мин':minutes+' мин';
}
function durationText(milliseconds) {
  const seconds=Math.floor(milliseconds/1000);
  const hours=Math.floor(seconds/3600), minutes=Math.floor(seconds%3600/60);
  return hours ? hours+' ч '+minutes+' мин' : minutes ? minutes+' мин '+seconds%60+' с' : seconds+' с';
}
const avatarPath=/^\/api\/profile\/avatar\/[0-9a-f-]{36}$/;
const followerNumber=count=>new Intl.NumberFormat(document.documentElement.lang||undefined).format(count??0);

export function createListenerViews({page,session,head,icon,escape,signOut,syncLikes,rows,go,toast,onOwnProfile,yearReview,art=url=>url}) {
  function avatar(holder,path) {
    if(!holder)return;
    if(!path || !(avatarPath.test(path) || path.startsWith('data:image/jpeg;base64,'))) {
      holder.innerHTML=icon('person');
      return;
    }
    const image=new Image();
    image.alt='';
    image.onerror=()=>{if(holder.firstChild===image)holder.innerHTML=icon('person');};
    holder.replaceChildren(image);
    image.src=path;
  }
  function status(node,text,error=false) {
    node.textContent=text;
    node.classList.toggle('error',error);
  }
  const premiumViews=createPremiumViews({page,session,icon,escape,go,toast,head});
  const navigate=(view,label)=>'<button type="button" class="outline-button" data-view="'+view+'">'+label+'</button>';
  const refresh='<button type="button" class="outline-button" id="refresh-leaders">'+icon('repeat')+'Обновить</button>';
  let leadersPeriod='week';
  try {leadersPeriod=localStorage.getItem('seele-leaders-period')==='all'?'all':'week';} catch {}

  const bannerPath=/^\/api\/profile\/banner\/[0-9a-f-]{36}$/;
  function banner(holder,path) {
    if(!holder)return;
    const ok=path && (bannerPath.test(path) || path.startsWith('data:image/jpeg;base64,'));
    holder.style.backgroundImage=ok?'url("'+path+'")':'';
    holder.classList.toggle('empty',!ok);
  }
  // Дата регистрации: дд/мм/гггг.
  const joinedText=at=>{const day=new Date(at);return [day.getDate(),day.getMonth()+1,day.getFullYear()].map(part=>String(part).padStart(2,'0')).join('/');};
  // Shared layout for my profile and other people's profiles.
  function profileShell(person,self) {
    const look=activeLook(person);
    return '<section class="person'+lookClasses(look)+'"'+colorVars(look)+'>'+effectLayer(look?.effect)+'<div class="person-banner" aria-hidden="true"></div>'+
      '<div class="person-head">'+avatarFrame(look,'person-avatar listener-avatar')+
      '<div class="person-names"><h1><span class="'+(look&&look.name!=='plain'?'premium-name name-'+look.name:'')+'">'+escape(person.nickname||'Без имени')+'</span>'+badge(person,{founder:'none'})+'</h1>'+
      (person.handle||person.seeleFounder?'<div class="person-line">'+(person.handle?'<span class="person-handle">@'+escape(person.handle)+'</span>':'')+founderLabel(person)+'</div>':'')+
      (person.bio?'<p class="person-bio">'+escape(person.bio)+'</p>':'')+
      (self || person.followersVisible?'<button type="button" class="person-followers" title="Посмотреть подписчиков"><span>Подписчики</span> <b>'+followerNumber(person.followerCount)+'</b></button>':
        '<p class="person-followers"><span>Подписчики</span> <b>'+followerNumber(person.followerCount)+'</b></p>')+
      '<small class="person-time">Слушает Seele · '+durationText(person.listeningMs||0)+'</small>'+
      (person.joinedAt?'<small class="person-time">С нами с '+joinedText(person.joinedAt)+'</small>':'')+
      '<button type="button" class="person-rank'+(person.rank&&person.rank<=3?' top':'')+'" data-view="leaders">'+icon('activity')+
      (person.rank?'<b>#'+person.rank+'</b><span>место из '+person.ranked+' в таблице лидеров</span>':'<span>'+(self?person.rankHidden?'Ты скрыт из таблицы лидеров':'Включи музыку, чтобы попасть в таблицу лидеров':'Пока нет в таблице лидеров')+'</span>')+
      '</button></div>'+
      (self?'<div class="person-actions"><button type="button" class="outline-button person-edit" id="person-edit">'+icon('settings')+'Редактировать</button>'+
        '<button type="button" class="outline-button" id="profile-privacy">'+icon('shield')+'Конфиденциальность</button></div>':
        person.blocked?'<button type="button" class="outline-button" data-person-block>Разблокировать</button>':
        '<button type="button" class="person-follow '+(person.following?'outline-button':'primary-button')+'">'+
        (person.following?'Отписаться':'Подписаться')+'</button>')+'</div>'+
      (self?'':person.blocked?'<p class="person-tools person-empty">Ты заблокировал этого человека</p>':
        '<div class="person-tools">'+(person.handle?'<button type="button" class="outline-button" data-action="shop" data-id="gift" data-person="@'+escape(person.handle)+'">Подарить Premium</button>':'')+
        '<button type="button" class="outline-button" data-person-avatar aria-pressed="'+!!person.avatarHidden+'">'+
        (person.avatarHidden?'Показывать мою аватарку':'Скрыть мою аватарку от этого человека')+'</button>'+
        '<button type="button" class="outline-button danger" data-person-block>Заблокировать</button></div>')+
      (person.releases?.length?'<div class="person-section-head"><h2 class="person-section">Выпущенные треки</h2>'+
        (self?'<button type="button" class="text-button" data-view="uploads">Мои публикации</button>':'')+'</div><div class="person-music person-releases"></div>':'')+
      '<h2 class="person-section">Музыка в профиле</h2><div class="person-music person-pinned"></div></section>';
  }
  function fillShell(person,self) {
    avatar(page.querySelector('.person-avatar'),person.avatar);
    banner(page.querySelector('.person-banner'),person.banner);
    // По значку итогов открываются сами итоги: свои — всегда, чужие — если человек их не закрыл.
    for(const review of page.querySelectorAll('h1 .mark-review')) {
      const year=Number(review.dataset.year);
      if(!self && !person.reviews?.find(item=>item.year===year)?.open)continue;
      const show=()=>yearReview.openBadge({key:person.key,self,year}).catch(()=>toast('Не удалось открыть итоги. Попробуй ещё раз.'));
      review.title='Посмотреть итоги года';
      review.setAttribute('role','button');
      review.setAttribute('aria-label','Посмотреть итоги года');
      review.tabIndex=0;
      review.addEventListener('click',show);
      review.addEventListener('keydown',event=>{if(event.key==='Enter')show();});
    }
    const releases=page.querySelector('.person-releases');
    if(releases)releases.innerHTML=rows(person.releases,'released');
    const music=page.querySelector('.person-pinned');
    if(!music)return;
    music.innerHTML=person.pinned?.length?rows(person.pinned,'page'):
      '<p class="person-empty">'+(self?'Закрепи треки через ⋮ → «Закрепить в профиле», и они появятся здесь.':'Пока ничего не закреплено.')+'</p>';
  }
  async function changePerson(key,body) {
    const response=await fetch('/api/people/'+encodeURIComponent(key),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!response.ok)throw new Error('person_update_failed');
    return response.json();
  }
  function bindPersonTools(person,reload) {
    page.querySelector('[data-person-block]')?.addEventListener('click',async event=>{
      const button=event.currentTarget, blocked=!person.blocked;
      if(blocked && !window.confirm('Заблокировать? Этот человек не увидит твой профиль, не сможет подписаться и писать тебе лично.'))return;
      button.disabled=true;
      try {
        await changePerson(person.key,{blocked});
        blocksChanged();
        toast(blocked?'Человек заблокирован':'Человек разблокирован');
        if(button.isConnected)await reload();
      } catch {toast('Не получилось. Попробуй ещё раз.');button.disabled=false;}
    });
    page.querySelector('[data-person-avatar]')?.addEventListener('click',async event=>{
      const button=event.currentTarget;
      button.disabled=true;
      try {
        person.avatarHidden=(await changePerson(person.key,{avatarHidden:!person.avatarHidden})).avatarHidden;
        button.textContent=person.avatarHidden?'Показывать мою аватарку':'Скрыть мою аватарку от этого человека';
        button.setAttribute('aria-pressed',String(person.avatarHidden));
        toast(person.avatarHidden?'Аватарка скрыта от этого человека':'Аватарка снова видна этому человеку');
      } catch {toast('Не получилось. Попробуй ещё раз.');}
      finally {button.disabled=false;}
    });
  }
  // Список подписчиков: свой или чужой, если человек его не закрыл.
  function bindFollowers(person,self) {
    const opener=page.querySelector('button.person-followers');
    opener?.addEventListener('click',()=>{
      const dialog=document.querySelector('#dialog');
      if(dialog.open)dialog.close();
      dialog.innerHTML='<div class="dialog-top"><h2>Подписчики</h2><button class="icon-button soft" type="button" data-action="close-dialog" aria-label="Закрыть">'+icon('x')+'</button></div>'+
        '<div class="followers-list"></div><p class="page-status" role="status">Загружаем…</p><button type="button" class="outline-button followers-more" hidden>Показать ещё</button>';
      const list=dialog.querySelector('.followers-list'), message=dialog.querySelector('[role="status"]'), more=dialog.querySelector('.followers-more');
      let offset=0, count=0;
      async function load() {
        more.disabled=true;
        try {
          const response=await fetch('/api/people/'+(self?'me':encodeURIComponent(person.key))+'/followers?offset='+offset,{credentials:'same-origin',cache:'no-store'});
          const result=await response.json();
          if(!list.isConnected)return;
          if(!response.ok)throw new Error(result.error);
          for(const item of result.people) {
            const row=document.createElement('button');
            row.type='button';
            row.className='person-chip';
            row.innerHTML=avatarFrame(activeLook(item))+'<span><b'+colorVars(activeLook(item))+'><span class="'+nameClass(item)+'">'+escape(item.nickname)+'</span>'+badge(item)+'</b>'+(item.handle?'<small>@'+escape(item.handle)+'</small>':'')+'</span>';
            avatar(row.querySelector('.listener-avatar'),item.avatar);
            row.addEventListener('click',()=>{dialog.close();go('user',item.key);});
            list.append(row);
          }
          count+=result.people.length;
          offset=result.next||0;
          more.hidden=!result.next;
          message.textContent=result.next?'':!count && !person.followerCount?'Подписчиков пока нет.':count<person.followerCount?'Некоторые подписчики скрыли себя от других.':'';
          message.hidden=!message.textContent;
        } catch(error) {
          if(!list.isConnected)return;
          message.hidden=false;
          message.textContent=error.message==='followers_hidden'?'Этот человек скрыл своих подписчиков.':'Не удалось загрузить список.';
          more.hidden=error.message==='followers_hidden';
        } finally {more.disabled=false;}
      }
      more.addEventListener('click',load);
      dialog.showModal();
      load();
    });
  }
  function bindFollow(person) {
    const button=page.querySelector('.person-follow');
    if(!button)return;
    const count=page.querySelector('.person-followers b');
    button.addEventListener('click',async()=>{
      button.disabled=true;
      try {
        const updated=await session.followPerson(person.key,!person.following);
        if(!button.isConnected)return;
        Object.assign(person,updated);
        button.textContent=person.following?'Отписаться':'Подписаться';
        button.classList.toggle('outline-button',person.following);
        button.classList.toggle('primary-button',!person.following);
        count.textContent=followerNumber(person.followerCount);
      } catch {
        if(button.isConnected)toast('Не удалось изменить подписку. Попробуй ещё раз.');
      } finally {button.disabled=false;}
    });
  }
  const handleError={invalid_handle:'Юзернейм: 3–24 символа, латиница, цифры, «_» и «.».',handle_taken:'Этот юзернейм уже занят.',handle_required:'Придумай @юзернейм — без него нельзя продолжить.',
    invalid_nickname:'Введи имя длиной до 40 символов.',invalid_bio:'Описание — до 160 символов.',
    invalid_avatar:'Не удалось обработать аватарку.',premium_required:'Оформление профиля доступно с Premium.',invalid_style:'Не удалось сохранить оформление.',invalid_banner:'Не удалось обработать баннер. Попробуй картинку поменьше.'};

  // Значок поддержки и сезонные наборы владелец может выдать сам, например после оплаты через менеджера.
  const shopItems=[['support','значок поддержки'],['newyear','набор «Новый год»'],['valentine','набор «День влюблённых»'],['halloween','набор «Хэллоуин»']];
  const hasItem=(person,id)=>id==='support'?!!person.granted?.support:!!person.granted?.sets?.includes(id);
  function badgeAdmin(person) {
    const granted=person.granted||{};
    return '<section class="listener-card creator-badge-admin"><h2>Значки</h2><div class="badge-grants"><button type="button" class="outline-button" data-badge="wave">'+
      (granted.wave?'Забрать значок «На волне»':'Выдать значок «На волне»')+'</button>'+
      (person.self===false?'<button type="button" class="outline-button" data-badge="friend">'+(granted.friend?'Забрать значок друга':'Выдать значок друга')+'</button>':'')+
      shopItems.map(([id,name])=>'<button type="button" class="outline-button" data-shop-item="'+id+'" aria-pressed="'+hasItem(person,id)+'">'+(hasItem(person,id)?'Забрать: ':'Выдать: ')+name+'</button>').join('')+'</div>'+
      '<p class="page-status" role="status" id="creator-badge-status" hidden></p></section>';
  }
  function bindBadgeAdmin(person,key,reload) {
    const message=page.querySelector('#creator-badge-status');
    for(const button of page.querySelectorAll('[data-shop-item]'))button.addEventListener('click',async()=>{
      const granted=!hasItem(person,button.dataset.shopItem);
      button.disabled=true;
      try {
        await session.shopGrant(key||person.handle,button.dataset.shopItem,granted);
        if(button.isConnected)await reload();
        toast(granted?'Выдано':'Забрано');
      } catch {
        message.textContent='Не получилось. Попробуй ещё раз.';
        message.hidden=false;
        button.disabled=false;
      }
    });
    for(const button of page.querySelectorAll('[data-badge]'))button.addEventListener('click',async()=>{
      const friend=button.dataset.badge==='friend', granted=!(friend?person.granted?.friend:person.granted?.wave);
      button.disabled=true;
      try {
        const response=await fetch('/api/admin/creator-badge',{method:'POST',
          headers:{'Content-Type':'application/json'},body:JSON.stringify({person:key,granted,...(friend?{badge:'friend'}:{})})});
        if(!response.ok)throw new Error('Badge update failed');
        if(button.isConnected)await reload();
        toast(granted?'Значок выдан':'Значок убран');
      } catch {
        message.textContent='Не удалось изменить значок.';
        message.hidden=false;
      } finally {button.disabled=false;}
    });
  }

  async function showPeriods() {
    const box=page.querySelector('.listening-periods');
    const times=await session.listeningPeriods().catch(()=>null);
    if(!times || !box.isConnected)return;
    box.innerHTML='<h2>Ты слушал</h2><dl>'+[['Сегодня',times.day],['Неделя',times.week],['Месяц',times.month],['Год',times.year]]
      .map(([label,time])=>'<div><dt>'+label+'</dt><dd>'+periodText(time)+'</dd></div>').join('')+'</dl>';
    box.hidden=false;
  }
  // Кого, какой жанр и какие треки ты слушаешь дольше всего.
  async function showTop(accountId) {
    const box=page.querySelector('.listening-top');
    const top=await session.listeningTop().catch(()=>null);
    if(!top || !box.isConnected)return;
    const picture=item=>item.cover && art(item.cover)?'<img alt="" loading="lazy" src="'+escape(art(item.cover))+'">':'';
    const text=item=>'<span class="top-name"><b>'+escape(item.name||item.title)+'</b>'+(item.title && item.artist?'<small>'+escape(item.artist)+'</small>':'')+'</span>'+
      '<span class="top-time">'+(item.ms<60000?durationText(item.ms):periodText(item.ms))+'</span>';
    // Первое место — большая карточка с обложкой, остальные — строки под ней.
    const card=(kind,title,items)=>'<section class="top-card top-'+kind+'"><div class="top-title"><h3>'+title+'</h3>'+(items.length>5?'<button type="button" class="text-button top-less" hidden>Свернуть</button>':'')+'</div>'+(items.length?'<ol>'+items.map((item,index)=>
      index?'<li'+(index>4?' hidden':'')+'><span class="top-place">'+(index+1)+'</span>'+text(item)+'</li>':
      '<li class="top-first"><span class="top-art" aria-hidden="true">'+picture(item)+(kind==='artists' || kind==='genres'?'<span class="top-round">'+(picture(item)||icon(kind==='genres'?'audio':'person'))+'</span>':picture(item)?'':icon('music'))+'</span>'+
      '<span class="top-place">1</span>'+text(item)+'</li>').join('')+'</ol>':'<p>Пока пусто</p>')+
      (items.length>5?'<button type="button" class="outline-button top-more" aria-expanded="false">Показать ещё</button>':'')+'</section>';
    box.innerHTML='<div class="top-head"><h2>Ты слушаешь больше всего</h2><button type="button" class="outline-button top-hide"></button></div><div class="top-body">'+(top.tracks.length?'<div class="top-cards">'+
      card('artists','Исполнители',top.artists)+card('tracks','Треки',top.tracks)+card('genres','Жанры',top.genres)+'</div>':
      '<p class="top-empty">Включи музыку, и здесь появятся твои главные исполнители, жанры и треки.</p>')+'</div>';
    // Скрытый блок остаётся скрытым и после перезапуска, на этом устройстве и для этого аккаунта.
    const key='seele.top-hidden.'+accountId, hide=box.querySelector('.top-hide'), body=box.querySelector('.top-body');
    const draw=hidden=>{body.hidden=hidden;hide.textContent=hidden?'Показать':'Скрыть';hide.setAttribute('aria-expanded',String(!hidden));};
    let hidden=false;
    try {hidden=localStorage.getItem(key)==='1';} catch {}
    draw(hidden);
    hide.addEventListener('click',()=>{
      hidden=!hidden;
      draw(hidden);
      try {if(hidden)localStorage.setItem(key,'1');else localStorage.removeItem(key);} catch {}
    });
    for(const button of box.querySelectorAll('.top-more')) {
      const section=button.closest('.top-card'), less=section.querySelector('.top-less');
      const unfold=open=>{
        [...section.querySelector('ol').children].forEach((item,index)=>{item.hidden=!open && index>4;});
        button.textContent=open?'Свернуть':'Показать ещё';
        button.setAttribute('aria-expanded',String(open));
        less.hidden=!open;
        // Список стал короче: возвращаем к началу карточки, а не бросаем посреди страницы.
        if(!open && section.getBoundingClientRect().top<0)section.scrollIntoView({block:'start'});
      };
      button.addEventListener('click',()=>unfold(less.hidden));
      less.addEventListener('click',()=>{unfold(false);button.focus({preventScroll:true});});
    }
    box.hidden=false;
  }
  async function profilePage() {
    page.innerHTML='<p class="page-status" id="profile-load" role="status">Загружаем профиль…</p>';
    const loading=page.querySelector('#profile-load');
    const active=()=>loading.isConnected && document.documentElement.dataset.view==='profile';
    let profile;
    try {profile=await session.getProfile();}
    catch {if(active())loading.textContent='Не удалось загрузить профиль. Открой его ещё раз.';return;}
    if(!active())return;
    onOwnProfile?.(profile.handle);
    page.innerHTML=profileShell(profile,true)+
      '<section class="listening-periods" aria-label="Сколько ты слушал" hidden></section>'+
      '<div class="year-holder" hidden></div>'+
      '<section class="listening-top" hidden></section>'+
      (profile.premium?'<button type="button" class="premium-strip on" data-view="premium"><span class="premium-badge" aria-hidden="true"></span><b>Premium активен</b><span>Цвета, эффекты и рамка — в «Редактировать»</span></button>':
        '<button type="button" class="premium-strip" data-view="premium"><span class="premium-badge" aria-hidden="true"></span><b>Seele Premium</b><span>Эффекты профиля, цвета как в Nitro и значок возле ника — от $2/мес</span>'+icon('chevron-right')+'</button>')+
      shopButtons(icon)+
      (profile.admin?badgeAdmin(profile)+premiumViews.ownerPanel():'')+
      '<section class="listener-card leaders-mini"><div class="leaders-mini-head"><h2>Таблица лидеров</h2>'+
      '<button type="button" class="text-button" data-view="leaders">Вся таблица</button></div><div class="leaders-mini-list" role="status">Загружаем…</div></section>'+
      '<section class="listener-card people-card"><h2>Найти людей</h2><form class="people-form" role="search">'+
      '<input class="field" id="people-query" type="search" placeholder="@юзернейм или никнейм" autocomplete="off" maxlength="40" aria-label="Юзернейм или никнейм">'+
      '<button class="primary-button" type="submit">'+icon('search')+'Найти</button></form><div class="people-results" role="status"></div></section>'+
      '<section class="listener-card listener-settings"><h2>Аккаунт</h2>'+
      '<div class="listener-private-actions">'+
      '<button class="outline-button" type="button" data-action="sheet-devices">Устройства</button>'+
      '<button class="outline-button" type="button" id="profile-likes">Лайки и синхронизация</button>'+
      '<a class="outline-button" href="/admin"'+(profile.admin?'':' hidden')+'>Админ-панель</a>'+
      '<button class="outline-button" type="button" id="profile-exit">Выйти</button></div></section>';
    fillShell(profile,true);
    page.querySelector('#profile-exit').addEventListener('click',event=>signOut(event.currentTarget));
    page.querySelector('#profile-likes').addEventListener('click',syncLikes);
    page.querySelector('#person-edit').addEventListener('click',()=>editProfile(profile));
    page.querySelector('#profile-privacy').addEventListener('click',openPrivacy);
    bindFollowers(profile,true);
    bindPeopleSearch();
    const yearHolder=page.querySelector('.year-holder');
    if(yearReview.isOpenSeason())yearReview.banner(yearHolder);
    showPeriods().then(()=>showTop(profile.accountId));
    miniLeaders(profile);
    premiumViews.bindOwnerPanel(()=>profilePage());
    bindBadgeAdmin(profile,null,profilePage);
    if(!profile.handle)editProfile(profile,true);
  }

  // Настройки конфиденциальности прямо в профиле. Если что-то поменяли, после закрытия обновляем профиль.
  function openPrivacy() {
    const dialog=document.querySelector('#dialog');
    if(dialog.open)dialog.close();
    dialog.innerHTML='<div class="dialog-top"><h2>Конфиденциальность</h2><button class="icon-button soft" type="button" data-action="close-dialog" aria-label="Закрыть">'+icon('x')+'</button></div><div id="privacy-settings"></div>';
    let changed=false;
    bindPrivacy(dialog.querySelector('#privacy-settings'),{esc:escape,icon,toast,onChange:()=>{changed=true;},openPerson:key=>{dialog.close();go('user',key);}});
    dialog.addEventListener('close',()=>{
      if(changed && document.documentElement.dataset.view==='profile')profilePage();
    },{once:true});
    dialog.showModal();
  }

  // Top 5 plus your own line, right in the profile.
  async function miniLeaders(profile) {
    const box=page.querySelector('.leaders-mini-list');
    try {
      const {leaders}=await session.leaderboard();
      if(!box.isConnected)return;
      if(!leaders.length){box.textContent='Пока пусто. Включи музыку, чтобы стать первым.';return;}
      const top=leaders.slice(0,5);
      const own=leaders.find(person=>person.self);
      const list=own && !top.includes(own)?[...top,null,own]:top;
      box.innerHTML='<ol class="leaders-mini-rows">'+list.map(person=>person?(row=>'<li data-person="'+escape(person.key||'')+'" class="'+(person.self?'self':'')+row.cls+'"'+row.vars+'>'+row.fx+'<span class="leaders-pos">'+person.position+'</span>'+
        avatarFrame(activeLook(person))+'<b class="leaders-name"'+colorVars(activeLook(person))+'><span class="leaders-nickname '+nameClass(person)+'">'+escape(person.nickname)+'</span>'+badge(person,{founder:'label'})+(person.self?'<span class="ranking-you">· Ты</span>':'')+'</b><small>'+durationText(person.listeningMs)+'</small></li>')(rowLook(person))
        :'<li class="gap" aria-hidden="true">…</li>').join('')+'</ol>'+
        (!own&&profile.rank?'<p class="leaders-mini-own">Твоё место: #'+profile.rank+' из '+profile.ranked+'.</p>':'');
      const holders=[...box.querySelectorAll('li:not(.gap) .listener-avatar')];
      list.filter(Boolean).forEach((person,index)=>avatar(holders[index],person.avatar));
      box.addEventListener('click',event=>{
        const row=event.target.closest('[data-person]');
        if(row?.dataset.person)go('user',row.dataset.person);
      });
    } catch {if(box.isConnected)box.textContent='Не удалось загрузить таблицу.';}
  }

  function bindPeopleSearch() {
    const form=page.querySelector('.people-form');
    const out=page.querySelector('.people-results');
    let attempt=0;
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const query=form.querySelector('input').value.trim();
      if(!query){out.textContent='';return;}
      const current=++attempt;
      out.textContent='Ищем…';
      try {
        const {people}=await session.searchPeople(query);
        if(current!==attempt)return;
        out.innerHTML=people.length?'<div class="people-list">'+people.map(person=>'<button type="button" class="person-chip" data-person="'+escape(person.key)+'">'+
          avatarFrame(activeLook(person))+'<span><b'+colorVars(activeLook(person))+'><span class="'+nameClass(person)+'">'+escape(person.nickname)+'</span>'+badge(person)+'</b>'+(person.handle?'<small>@'+escape(person.handle)+'</small>':'')+'</span></button>').join('')+'</div>'
          :'Никого не нашли. Проверь никнейм или @юзернейм.';
        out.querySelectorAll('.listener-avatar').forEach((holder,index)=>avatar(holder,people[index].avatar));
      } catch {if(current===attempt)out.textContent='Не получилось найти. Попробуй ещё раз.';}
    });
    out.addEventListener('click',event=>{
      const target=event.target.closest('[data-person]');
      if(target)go('user',target.dataset.person);
    });
  }

  // Лайки человека видит только владелец сайта. Загружаются по нажатию, частями.
  const likesAdmin=()=>'<section class="listener-card person-likes"><div class="person-likes-head"><div><h2>Лайки</h2><p class="page-copy">Видишь только ты.</p></div>'+
    '<button type="button" class="outline-button" aria-expanded="false">Показать</button></div><div class="person-likes-list" hidden></div>'+
    '<p class="page-status" role="status" hidden></p><div class="more-results"><button type="button" class="outline-button person-likes-more" hidden>Показать ещё</button></div></section>';
  function bindLikesAdmin(key) {
    const box=page.querySelector('.person-likes'), toggle=box.querySelector('[aria-expanded]'), list=box.querySelector('.person-likes-list');
    const message=box.querySelector('[role="status"]'), more=box.querySelector('.person-likes-more');
    let tracks=[], next=0, loaded=false, open=false;
    const draw=()=>{
      toggle.textContent=open?'Скрыть':'Показать';
      toggle.setAttribute('aria-expanded',String(open));
      list.hidden=!open || !tracks.length;
      more.hidden=!open || !next;
      message.hidden=!open || !message.textContent;
    };
    async function load() {
      toggle.disabled=more.disabled=true;
      message.textContent=loaded?'':'Загружаем…';draw();
      try {
        const result=await session.personLikes(key,next);
        if(!box.isConnected)return;
        // Пока листали, человек мог поставить новый лайк: повторы не показываем.
        const seen=new Set(tracks.map(track=>track.id));
        tracks=[...tracks,...result.tracks.filter(track=>!seen.has(track.id))];
        next=result.next;loaded=true;
        list.innerHTML=rows(tracks,'person-likes');
        box.querySelector('h2').textContent='Лайки'+' · '+result.total;
        message.textContent=tracks.length?'':'Лайков пока нет.';
      } catch {if(box.isConnected)message.textContent='Не удалось загрузить лайки. Попробуй ещё раз.';}
      finally {toggle.disabled=more.disabled=false;draw();}
    }
    toggle.addEventListener('click',()=>{open=!open;if(open && !loaded)load();else draw();});
    more.addEventListener('click',load);
  }

  async function userPage(handle) {
    page.innerHTML='<p class="page-status" id="user-load" role="status">Загружаем профиль…</p>';
    const loading=page.querySelector('#user-load');
    const active=()=>loading.isConnected && document.documentElement.dataset.view==='user';
    try {
      const person=await session.person(handle);
      if(!active())return;
      if(person.self) {
        go('profile','',false,null);
        return;
      }
      const viewer=await session.getProfile().catch(()=>null);
      if(!active())return;
      page.innerHTML='<button type="button" class="text-button person-back" data-view="profile">'+icon('chevron')+'Мой профиль</button>'+profileShell(person,person.self)+
        (viewer?.admin?likesAdmin()+badgeAdmin(person)+premiumViews.adminBlock(person):'');
      fillShell(person,person.self);
      bindFollow(person);
      bindFollowers(person,false);
      bindPersonTools(person,()=>userPage(handle));
      premiumViews.bindAdmin(person.key||handle,()=>userPage(handle),person);
      bindBadgeAdmin(person,person.key,()=>userPage(handle));
      if(viewer?.admin)bindLikesAdmin(person.key||handle);
      page.querySelector('#person-edit')?.addEventListener('click',()=>go('profile'));
    } catch(error) {
      if(active())loading.textContent=error.message==='not_found'?'Такого пользователя нет.':'Не удалось загрузить профиль.';
    }
  }

  // Without a @nickname the profile dialog cannot be closed: the nickname is required for every account.
  function editProfile(profile,first=false) {
    const dialog=document.querySelector('#dialog');
    const required=!profile.handle;
    delete dialog.dataset.locked;
    if(dialog.open)dialog.close();
    if(required)dialog.dataset.locked='1';
    dialog.innerHTML='<div class="dialog-top"><h2>'+(first||required?'Создай профиль':'Профиль')+'</h2>'+
      (required?'':'<button class="icon-button soft" type="button" data-action="close-dialog" aria-label="Закрыть">'+icon('x')+'</button>')+'</div>'+
      (required?'<p class="profile-required">Придумай @юзернейм — по нему тебя найдут друзья. Без него продолжить нельзя.</p>':'')+
      '<form class="profile-form"><div class="profile-images"><button type="button" class="person-banner edit" id="edit-banner" aria-label="Выбрать баннер"><span>Баннер</span></button>'+
      '<button type="button" class="person-avatar listener-avatar edit" id="edit-avatar" aria-label="Выбрать аватарку"></button></div>'+
      '<div class="profile-image-actions"><button type="button" class="text-button" id="drop-banner">Убрать баннер</button><button type="button" class="text-button" id="drop-avatar">Убрать аватарку</button></div>'+
      '<input type="file" id="pick-avatar" accept="image/*" hidden><input type="file" id="pick-banner" accept="image/*" hidden>'+
      '<label>Никнейм<input class="field" id="edit-name" maxlength="40" required autocomplete="nickname"></label>'+
      '<label>Юзернейм — по нему тебя найдут<span class="handle-field"><span>@</span><input class="field" id="edit-handle" maxlength="24" autocomplete="off" '+
      'pattern="[A-Za-z0-9_][A-Za-z0-9_.]{2,23}" placeholder="username" spellcheck="false" autocapitalize="none"></span></label>'+
      '<label>О себе<textarea class="field" id="edit-bio" maxlength="160" rows="2" placeholder="Что слушаешь?"></textarea></label>'+
      (required?'':premiumViews.editorSection(profile))+
      '<p class="listener-status" role="status"></p><div class="form-actions">'+(required?'':'<button type="button" class="outline-button" data-action="close-dialog">Отмена</button>')+
      '<button class="primary-button" type="submit">Сохранить</button></div></form>';
    const form=dialog.querySelector('form');
    const $=selector=>form.querySelector(selector);
    const message=$('.listener-status');
    const changes={};
    $('#edit-name').value=profile.nickname||'';
    $('#edit-handle').value=profile.handle||'';
    $('#edit-bio').value=profile.bio||'';
    if(required)$('#edit-handle').required=true;
    avatar($('#edit-avatar'),profile.avatar);
    banner($('#edit-banner'),profile.banner);
    let busy=0;
    const chosenLook=premiumViews.bindEditor(form,profile,()=>({nickname:$('#edit-name').value,handle:$('#edit-handle').value.replace(/^@/,''),
      avatar:changes.avatar===null?null:changes.avatar?'data:image/jpeg;base64,'+changes.avatar:profile.avatar}));
    const pick=(input,prepare,apply,key)=>input.addEventListener('change',async()=>{
      const file=input.files?.[0];input.value='';
      if(!file)return;
      busy++;status(message,'Обрабатываем картинку…');
      try {
        const result=await prepare(file);
        if(result){changes[key]=result.encoded;apply(result.preview);}
        status(message,'');
      }
      catch {status(message,'Выбери картинку до 12 МБ, которую поддерживает браузер.',true);}
      finally {busy--;}
    });
    $('#edit-avatar').addEventListener('click',()=>$('#pick-avatar').click());
    $('#edit-banner').addEventListener('click',()=>$('#pick-banner').click());
    const chooseAvatar=image=>cropImage(dialog,image,{ratio:1,round:true,title:'Выбери часть фото',
      note:'Двигай фото и приближай. В аватарке останется то, что в круге.'});
    pick($('#pick-avatar'),file=>prepareAvatar(file,chooseAvatar),preview=>avatar($('#edit-avatar'),preview),'avatar');
    // На широком экране баннер ниже, чем на телефоне: там видна только средняя полоса.
    const chooseBanner=image=>cropImage(dialog,image,{ratio:3,band:.55,title:'Выбери часть фото',
      note:'Двигай фото и приближай. На компьютере видно то, что между линиями.'});
    pick($('#pick-banner'),file=>prepareBanner(file,chooseBanner),preview=>banner($('#edit-banner'),preview),'banner');
    $('#drop-avatar').addEventListener('click',()=>{changes.avatar=null;avatar($('#edit-avatar'),null);});
    $('#drop-banner').addEventListener('click',()=>{changes.banner=null;banner($('#edit-banner'),null);});
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(busy)return;
      if(required && !$('#edit-handle').value.trim().replace(/^@/,'')) {status(message,'Придумай @никнейм — без него нельзя продолжить.',true);$('#edit-handle').focus();return;}
      const save=form.querySelector('[type="submit"]');
      save.disabled=true;status(message,'Сохраняем…');
      try {
        const result=await session.saveProfile({...changes,...chosenLook(),nickname:$('#edit-name').value,handle:$('#edit-handle').value,bio:$('#edit-bio').value});
        delete dialog.dataset.locked;
        dialog.close();
        toast?.(required?'Профиль создан!':'Профиль сохранён');
        Object.assign(profile,result);
        if(document.documentElement.dataset.view==='profile')profilePage();
      } catch(error) {
        status(message,handleError[error.message]||'Не удалось сохранить профиль. Попробуй ещё раз.',true);
      } finally {save.disabled=false;}
    });
    if(required) {
      const hold=event=>{if(dialog.dataset.locked)event.preventDefault();};
      dialog.addEventListener('cancel',hold);
      // Something else closed the dialog while the nickname is still missing: show it again.
      dialog.addEventListener('close',()=>{
        dialog.removeEventListener('cancel',hold);
        if(dialog.dataset.locked && !profile.handle)setTimeout(()=>{if(!dialog.open)editProfile(profile,true);},0);
      },{once:true});
    }
    dialog.showModal();
    $('#edit-handle').focus();
  }
  let asked=false;
  function requireHandle(profile) {
    if(profile.handle || asked)return;
    asked=true;
    editProfile(profile,true);
  }

  async function pinTrack(track) {
    const profile=await session.getProfile();
    const key=item=>(item.title||'').toLowerCase()+'|'+(item.artist||'').toLowerCase();
    const pinned=profile.pinned||[];
    const exists=pinned.some(item=>key(item)===key(track));
    const next=exists?pinned.filter(item=>key(item)!==key(track)):[track,...pinned].slice(0,12);
    const result=await session.saveProfile({nickname:profile.nickname,pinned:next});
    Object.assign(profile,result);
    return !exists;
  }
  async function isPinned(track) {
    try {
      const profile=await session.getProfile();
      const key=item=>(item.title||'').toLowerCase()+'|'+(item.artist||'').toLowerCase();
      return (profile.pinned||[]).some(item=>key(item)===key(track));
    } catch {return false;}
  }

  async function leadersPage() {
    const weekly=leadersPeriod==='week';
    page.innerHTML=head('Таблица лидеров',weekly?'По времени прослушивания в Seele за эту неделю (с понедельника).':'По времени прослушивания в Seele за всё время.',navigate('profile','Мой профиль')+refresh)+
      '<div class="ranking-period" role="group" aria-label="Период">'+
      '<button type="button" data-period="week" aria-pressed="'+weekly+'">За неделю</button>'+
      '<button type="button" data-period="all" aria-pressed="'+!weekly+'">За всё время</button></div>'+
      '<p class="page-copy ranking-rule">Одна и та же песня идёт в таблицу не больше часа в день.</p>'+
      '<section class="listener-card ranking-card" aria-label="Рейтинг слушателей"><p class="listener-status" role="status">Загружаем рейтинг…</p></section>';
    const card=page.querySelector('.ranking-card');
    page.querySelector('#refresh-leaders').addEventListener('click',leadersPage);
    page.querySelectorAll('[data-period]').forEach(button=>button.addEventListener('click',()=>{
      leadersPeriod=button.dataset.period;
      try {localStorage.setItem('seele-leaders-period',leadersPeriod);} catch {}
      leadersPage();
    }));
    try {
      const {leaders,own,hidden}=await session.leaderboard(leadersPeriod);
      if(!card.isConnected)return;
      if(!leaders.length) {
        card.querySelector('p').textContent=weekly?'На этой неделе пока никто не слушал. Включи музыку и стань первым.':'Пока нет результатов. Включи музыку, чтобы появиться в рейтинге.';
        return;
      }
      card.innerHTML=(hidden?'<p class="ranking-summary">Ты скрыт из таблицы лидеров</p>':'')+(own>50?'<p class="ranking-summary">Твоё место · '+own+'</p>':'')+
        '<table class="ranking-table"><caption class="sr-only">Самые активные слушатели</caption><thead><tr>'+
        '<th scope="col">#</th><th scope="col">Слушатель</th><th scope="col">Время</th></tr></thead><tbody>'+
        leaders.map(person=>{const row=rowLook(person);return '<tr'+(person.self?' data-self':'')+(row.cls?' class="'+row.cls.trim()+'"'+row.vars:'')+'><td>'+row.fx+person.position+'</td><td>'+row.fx+'<div class="ranking-user">'+
          avatarFrame(activeLook(person))+'<span><button type="button" class="ranking-name" data-person="'+escape(person.key||'')+'" '+
          'title="Открыть профиль"'+colorVars(activeLook(person))+'><strong class="'+nameClass(person)+'">'+escape(person.nickname)+'</strong>'+badge(person,{founder:'label'})+'</button>'+
          (person.self?' <span class="ranking-you">· Ты</span>':'')+'</span></div></td><td>'+row.fx+durationText(person.listeningMs)+'</td></tr>';}).join('')+
        '</tbody></table>';
      card.querySelectorAll('.listener-avatar').forEach((holder,index)=>avatar(holder,leaders[index].avatar));
      card.querySelectorAll('tbody tr').forEach((row,index)=>{
        row.addEventListener('click',()=>{if(leaders[index].key)go('user',leaders[index].key);});
      });
    } catch {
      if(card.isConnected)card.querySelector('p').textContent='Не удалось загрузить рейтинг. Нажми «Обновить».';
    }
  }
  // Сколько ты слушал этот трек — для меню трека.
  async function trackTime(track) {
    const milliseconds=await session.trackTime(track).catch(()=>0);
    return milliseconds>=1000?'Ты слушал этот трек: '+durationText(milliseconds):'';
  }
  return {
    trackTime,profilePage,leadersPage,userPage,pinTrack,isPinned,requireHandle,premiumPage:premiumViews.premiumPage,
    updateAvatar:profile=>avatar(document.querySelector('#top-avatar'),profile.avatar)
  };
}
