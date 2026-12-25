import {badgeIcon,badgeNames} from './premium-ui-199.js';
// «Конфиденциальность» в настройках: кто видит подписчиков, поиск, скрытая аватарка и чёрный список.
async function request(path,body) {
  const options={credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(12000)};
  if(body)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const response=await fetch(path,options);
  const result=await response.json();
  if(!response.ok)throw new Error(result.error||'unavailable');
  return result;
}
// Чат узнаёт, что чёрный список изменился.
export const blocksChanged=()=>document.dispatchEvent(new CustomEvent('seele-blocks-change'));

export function bindPrivacy(box,{esc,icon,toast,openPerson,onChange=()=>{}}) {
  if(!box)return;
  let state=null, busy=false, shown='';
  const face=person=>'<span class="account-face">'+(person.avatar?'<img alt="" loading="lazy" src="'+esc(person.avatar)+'">':icon('person'))+'</span>';
  const toggle=(key,title,note,on)=>'<button type="button" class="privacy-switch" role="switch" data-privacy="'+key+'" aria-checked="'+on+'"><span><b>'+title+'</b><small>'+note+'</small></span>'+
    '<i class="toggle'+(on?' on':'')+'" aria-hidden="true"></i></button>';
  const lists={
    blocked:{title:'Кого я заблокировал',empty:'Ты никого не заблокировал.',add:'Заблокировать',undo:'Разблокировать',
      note:'Они не видят твой профиль и не находят тебя в поиске, не могут подписаться и писать тебе лично.'},
    avatarHidden:{title:'Кому не видна моя аватарка',empty:'Твою аватарку видят все.',add:'Скрыть аватарку',undo:'Показать',
      note:'Вместо твоей аватарки эти люди увидят обычный значок: в профиле, чате, комнатах и таблице лидеров.'}
  };
  function listView(key) {
    const text=lists[key], people=state[key];
    return '<div class="privacy-list" data-list="'+key+'"><p class="studio-note">'+text.note+'</p>'+
      '<form class="people-form" data-privacy-add="'+key+'"><input class="field" name="handle" maxlength="25" placeholder="@юзернейм" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="Юзернейм">'+
      '<button type="submit" class="outline-button">'+text.add+'</button></form>'+
      (people.length?'<div class="account-list">'+people.map(person=>'<div class="account-row"><button type="button" class="privacy-person" data-privacy-open="'+esc(person.key)+'">'+face(person)+
        '<span class="account-text"><b>'+esc(person.nickname)+'</b><small>'+(person.handle?'@'+esc(person.handle):'')+'</small></span></button>'+
        '<button type="button" class="outline-button" data-privacy-undo="'+key+'" data-key="'+esc(person.key)+'">'+text.undo+'</button></div>').join('')+'</div>':
        '<p class="studio-note">'+text.empty+'</p>')+'</div>';
  }
  function render() {
    box.innerHTML=toggle('followers','Мои подписчики видны всем','Если выключить, список подписчиков сможешь открыть только ты.',state.followers==='all')+
      toggle('searchable','Меня можно найти в поиске','Если выключить, другие не найдут тебя по нику и @юзернейму. В чатах и комнатах ты останешься.',state.searchable)+
      toggle('leaderboard','Показывать меня в таблице лидеров','Если выключить, тебя не будет в таблице, а место в профиле пропадёт. Время прослушивания продолжит считаться.',state.leaderboard)+
      (state.badges?.length?'<h3 class="privacy-title">Мои значки</h3><p class="studio-note">Выключенный значок не увидит никто. Включить обратно можно в любой момент.</p>'+
        state.badges.map(({kind,shown:on,year})=>'<button type="button" class="privacy-switch" role="switch" data-badge-kind="'+kind+'" aria-checked="'+on+'"><span><b>'+badgeIcon(kind,year)+badgeNames[kind]+(year?' '+year:'')+'</b></span>'+
          '<i class="toggle'+(on?' on':'')+'" aria-hidden="true"></i></button>').join(''):'')+
      Object.entries(lists).map(([key,text])=>'<button type="button" class="outline-button privacy-more" data-privacy-list="'+key+'" aria-expanded="'+(shown===key)+'">'+
        '<span>'+text.title+'</span> <b>'+state[key].length+'</b></button>'+(shown===key?listView(key):'')).join('');
  }
  async function load() {
    try {
      state=await request('/api/privacy');
      if(box.isConnected)render();
    } catch {
      if(box.isConnected)box.innerHTML='<p class="studio-note">Не удалось загрузить настройки конфиденциальности.</p><button type="button" class="outline-button" data-privacy-retry>Повторить</button>';
    }
  }
  async function change(work,failure) {
    if(busy)return;
    busy=true;
    try {await work();onChange();}
    catch(error) {toast(failure?.(error)||'Не получилось. Попробуй ещё раз.');}
    finally {busy=false;}
  }
  box.addEventListener('click',event=>{
    const target=event.target.closest('button');
    if(!target || target.type==='submit')return;
    const {privacy,privacyList,privacyOpen,privacyUndo,key}=target.dataset;
    if(target.hasAttribute('data-privacy-retry')){load();return;}
    const kind=target.dataset.badgeKind;
    if(kind){
      change(async()=>{
        Object.assign(state,await request('/api/privacy',{badge:kind,shown:!state.badges.find(item=>item.kind===kind).shown}));
        document.dispatchEvent(new CustomEvent('seele-badges-change'));
        if(!box.isConnected)return;
        render();
        box.querySelector('[data-badge-kind="'+kind+'"]')?.focus({preventScroll:true});
      });
      return;
    }
    if(privacyList){shown=shown===privacyList?'':privacyList;render();return;}
    if(privacyOpen){openPerson(privacyOpen);return;}
    if(privacyUndo){
      change(async()=>{
        await request('/api/people/'+encodeURIComponent(key),{[privacyUndo]:false});
        if(privacyUndo==='blocked')blocksChanged();
        await load();
      });
      return;
    }
    if(privacy)change(async()=>{
      const next=privacy==='followers'?{followers:state.followers==='all'?'me':'all'}:{[privacy]:!state[privacy]};
      Object.assign(state,await request('/api/privacy',next));
      if(!box.isConnected)return;
      render();
      box.querySelector('[data-privacy="'+privacy+'"]').focus({preventScroll:true});
    });
  });
  box.addEventListener('submit',event=>{
    event.preventDefault();
    const key=event.target.dataset.privacyAdd, handle=event.target.elements.handle.value.trim().replace(/^@/,'').toLowerCase();
    if(!key || !handle)return;
    change(async()=>{
      await request('/api/people/'+encodeURIComponent(handle),{[key]:true});
      if(key==='blocked')blocksChanged();
      await load();
      toast(key==='blocked'?'Человек заблокирован':'Аватарка скрыта от этого человека');
    },error=>error.message==='not_found'?'Такого пользователя нет.':error.message==='cannot_follow_self'?'Это ты':'');
  });
  box.innerHTML='<p class="studio-note">Загружаем…</p>';
  load();
}
