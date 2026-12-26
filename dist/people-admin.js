// Управление людьми для владельца: поиск, часы прослушивания и Premium.
// Один и тот же блок стоит в админ-панели (/admin), в панели владельца и в чужом профиле.
const failures={not_found:'Такого пользователя нет. Проверь @юзернейм.',invalid_hours:'Впиши число часов, например 10.',forbidden:'Это может только владелец.'};
const failText=error=>failures[error?.message]||'Не получилось. Попробуй ещё раз.';
async function send(path,body) {
  const response=await fetch(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(result.error||'unavailable');
  return result;
}
export function hoursText(milliseconds) {
  const minutes=Math.floor((milliseconds||0)/60000), hours=Math.floor(minutes/60);
  return hours?hours+' ч '+minutes%60+' мин':minutes+' мин';
}
function element(tag,className,text) {
  const node=document.createElement(tag);
  if(className)node.className=className;
  if(text!==undefined)node.textContent=text;
  return node;
}
function button(label,handler,extra='') {
  const node=element('button','people-button '+extra,label);
  node.type='button';
  node.addEventListener('click',()=>handler(node));
  return node;
}
// Опасное действие: первое нажатие спрашивает, второе выполняет.
function sureButton(label,question,handler) {
  let timer;
  return button(label,node=>{
    if(!node.dataset.sure) {
      node.dataset.sure='1';node.textContent=question;
      timer=setTimeout(()=>{delete node.dataset.sure;node.textContent=label;},4000);
      return;
    }
    clearTimeout(timer);
    delete node.dataset.sure;node.textContent=label;
    handler();
  },'danger');
}
// person: {id, listeningMs, premium, premiumUntil, paying}. api: {hours(id,число,причина), premium(id,дни)}.
export function peopleTools(person,api,{changed}={}) {
  const box=element('div','people-tools'), status=element('p','people-status');
  status.setAttribute('role','status');
  let busy=false;
  async function run(work) {
    if(busy)return;
    busy=true;status.classList.remove('error');status.textContent='Сохраняем…';
    try {status.textContent=await work();changed?.(person);draw();}
    catch(error) {status.textContent=failText(error);status.classList.add('error');}
    finally {busy=false;}
  }
  const row=element('div','people-row'), amount=element('input','field people-hours');
  Object.assign(amount,{type:'number',min:'0.5',max:'100000',step:'0.5',value:'10'});
  amount.setAttribute('aria-label','Часы');
  const reason=element('input','field people-reason');
  Object.assign(reason,{type:'text',maxLength:300,autocomplete:'off',placeholder:'Причина (человек её увидит)'});
  reason.setAttribute('aria-label','Причина');
  const take=async value=>{person.listeningMs=(await api.hours(person.id,-value,reason.value.trim())).listeningMs;reason.value='';};
  const hours=sign=>{
    const value=amount.valueAsNumber;
    if(!(value>0)) {status.textContent=failures.invalid_hours;status.classList.add('error');return;}
    run(async()=>{if(sign<0)await take(value);else person.listeningMs=(await api.hours(person.id,value)).listeningMs;return 'Теперь'+' '+hoursText(person.listeningMs);});
  };
  const all=sureButton('Забрать все часы','Точно забрать все?',()=>run(async()=>{await take(100000);return 'Все часы забраны';}));
  row.append(amount,element('span','people-unit','ч'),button('Выдать часы',()=>hours(1)),button('Забрать часы',()=>hours(-1)),all);
  const premium=sureButton('Забрать Premium','Точно забрать?',()=>run(async()=>{
    await api.premium(person.id,0);
    Object.assign(person,{premium:false,premiumUntil:0});
    return person.paying?'Premium забран. У человека оплачена подписка: отмени её и в Stripe, иначе после следующей оплаты Premium вернётся.':'Premium забран';
  }));
  row.append(premium);
  const draw=()=>{premium.hidden=!person.premium;all.hidden=reason.hidden=!(person.listeningMs>0);};
  draw();
  box.append(row,reason,status);
  return box;
}
// Поиск по никнейму, @юзернейму и почте. extra(человек) добавляет свои кнопки, open(человек) открывает профиль.
export function bindPeopleSearch(root,{open,extra,changed,showLatest=false}={}) {
  const form=element('form','people-search'), input=element('input','field'), list=element('div','people-results-list'), note=element('p','people-status');
  Object.assign(input,{type:'search',maxLength:100,autocomplete:'off',spellcheck:false,placeholder:'Никнейм, @юзернейм или почта'});
  input.setAttribute('aria-label','Никнейм, @юзернейм или почта');
  input.setAttribute('autocapitalize','none');
  note.setAttribute('role','status');
  const submit=element('button','people-button solid','Найти');
  submit.type='submit';
  form.setAttribute('role','search');
  form.append(input,submit);
  root.replaceChildren(form,note,list);
  let accountId='', attempt=0, timer;
  const api={hours:(person,hours,reason)=>send('/api/listening/grant',{accountId,person,hours,reason}),premium:(person,days)=>send('/api/premium/grant',{accountId,person,days})};
  function card(person) {
    const node=element('article','people-card'), top=element('div','people-top'), name=element('b','',person.nickname||person.name), facts=element('p','people-facts');
    top.append(name);
    if(person.handle)top.append(element('span','people-handle','@'+person.handle));
    const premium=element('span','people-tag');
    top.append(premium);
    if(person.disabledAt)top.append(element('span','people-tag off','Доступ отключён'));
    const draw=()=>{
      premium.hidden=!person.premium;
      premium.textContent=person.premiumUntil-Date.now()>5*365*86400000?'Premium навсегда':'Premium до'+' '+new Date(person.premiumUntil).toLocaleDateString();
      facts.textContent=[person.email||'без почты','Слушал'+' '+hoursText(person.listeningMs)].join(' · ');
    };
    draw();
    node.append(top,facts);
    if(!person.disabledAt)node.append(peopleTools(person,api,{changed:()=>{draw();changed?.();}}));
    const more=[...(open && person.handle?[button('Открыть профиль',()=>open(person))]:[]),...(extra?.(person)||[])];
    if(more.length) {
      const row=element('div','people-row');
      row.append(...more);
      node.append(row);
    }
    return node;
  }
  async function search() {
    clearTimeout(timer);
    const query=input.value.trim(), current=++attempt;
    if(!query && !showLatest){list.replaceChildren();note.textContent='';return;}
    note.classList.remove('error');
    if(!list.childElementCount)note.textContent='Ищем…';
    try {
      const result=await send('/api/admin/members?q='+encodeURIComponent(query));
      if(current!==attempt || !root.isConnected)return;
      accountId=result.accountId;
      list.replaceChildren(...result.members.map(card));
      note.textContent=!result.members.length?'Никого не нашли. Проверь никнейм или почту.':!query?'Последние зарегистрированные':
        result.found>result.members.length?'Показаны первые 50. Напиши точнее, чтобы найти нужного.':'Нашли'+': '+result.found;
    } catch(error) {
      if(current!==attempt)return;
      note.textContent=failText(error);note.classList.add('error');
    }
  }
  form.addEventListener('submit',event=>{event.preventDefault();search();});
  input.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(search,400);});
  if(showLatest)search();
  return {refresh:search};
}
