import {avatarFrame,badgeIcon,effectLayer,giftIcon,seasons} from './premium-ui-209.js';

// Разовые покупки: подарок другу (Premium или набор), сезонные наборы и поддержка Seele. Оплата — на странице Stripe.
const dollars=cents=>'$'+(cents%100?(cents/100).toFixed(2):cents/100);
const errors={not_found:'Такого пользователя нет. Проверь @юзернейм.',gift_self:'Это твой юзернейм. Подарок можно сделать только другому.',
  gift_subscribed:'У этого человека уже есть подписка, которая продлевается сама.',already_owned:'Этот набор у тебя уже есть.',gift_owned:'У этого человека уже есть такой набор.',
  not_on_sale:'Этот набор сейчас не продаётся.',invalid_amount:'Впиши сумму от $1 до $500.',too_many:'Слишком много попыток. Попробуй через час.',
  payments_not_configured:'Оплата ещё не подключена. Загляни чуть позже.',checkout_failed:'Платёжная система не ответила. Попробуй ещё раз.'};
const manager='<p class="shop-note">Карта российского банка не подойдёт. Напиши менеджеру в Telegram: <a href="https://t.me/seele_manager" target="_blank" rel="noopener noreferrer">@seele_manager</a></p>';

export function createShop({session,modal,icon,escape,go,toast}) {
  const box=()=>document.querySelector('#dialog');
  const status=(text,error=false)=>{
    const line=box().querySelector('.shop-status');
    if(!line)return;
    line.textContent=text;line.classList.toggle('error',error);
  };
  // Открывает оплату. Кнопка остаётся выключенной, пока страница меняется.
  async function pay(button,order) {
    button.disabled=true;status('Открываем оплату…');
    try {
      const result=await session.shopCheckout(order);
      if(result.given)return true;
      if(!/^https:\/\/checkout\.stripe\.com\//.test(result.url))throw new Error('checkout_failed');
      location.assign(result.url);
    } catch(error) {
      status(errors[error.message]||'Не удалось открыть оплату. Попробуй ещё раз.',true);button.disabled=false;
    }
    return false;
  }

  // Строка выбора подарка: картинка, название и цена.
  const giftPick=(value,face,name,price,checked)=>'<label><input type="radio" name="what" value="'+value+'" data-price="'+price+'"'+(checked?' checked':'')+'><span>'+face+'<b>'+name+'</b><em>'+price+'</em></span></label>';
  const gem='<i class="pick-face"><span class="premium-badge big" aria-hidden="true"></span></i>';
  const setFace=id=>'<i class="pick-face set" style="--p1:'+seasons[id].colors[0]+';--p2:'+seasons[id].colors[1]+'">'+icon('sparkles')+'</i>';

  // what — что выбрано сразу: month, year или набор.
  function openGift(person='',what='month') {
    modal('Подарок другу','<form class="shop-form gift-form"><p>Друг увидит подарок и твоё имя, когда зайдёт в Seele.</p>'+
      '<b class="shop-label">Кому</b><input class="field" name="person" value="'+escape(person)+'" placeholder="@юзернейм друга" aria-label="Юзернейм друга" maxlength="40" autocomplete="off" autocapitalize="none" spellcheck="false" required>'+
      '<b class="shop-label">Что подарить</b><div class="shop-picks gifts" role="radiogroup" aria-label="Что подарить">'+
      giftPick('month',gem,'Premium на месяц','$2',true)+giftPick('year',gem,'Premium на год','$20',what==='year')+'</div>'+
      '<p class="shop-status listener-status" role="status"></p><button class="gift-button" type="submit">'+giftIcon+'<span>Подарить<span data-sum> · $2</span></span></button>'+
      '<p class="shop-note">Это разовая оплата: ничего не продлевается и не спишется потом.</p>'+manager+'</form>');
    const form=box().querySelector('form');
    // На кнопке всегда видно, сколько спишется.
    const showPrice=()=>{form.querySelector('[data-sum]').textContent=' · '+form.querySelector('[name="what"]:checked').dataset.price;};
    form.querySelector('.gifts').addEventListener('change',showPrice);showPrice();
    // Наборы добавляем, когда сервер ответит, какие сейчас продаются. Без них Premium подарить всё равно можно.
    Promise.all([session.shop(),session.getProfile()]).then(([shop,profile])=>{
      if(!form.isConnected)return;
      form.querySelector('.gifts').insertAdjacentHTML('beforeend',shop.sets.filter(set=>set.onSale || profile.admin).map(set=>
        giftPick(set.id,setFace(set.id),'Набор: '+seasons[set.id].name,profile.admin?'$0':dollars(set.price),set.id===what)).join(''));
      showPrice();
    }).catch(()=>{});
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const chosen=form.what.value, set=Object.hasOwn(seasons,chosen), person=form.person.value.trim();
      if(await pay(form.querySelector('[type="submit"]'),{person,...(set?{kind:'season',item:chosen}:{kind:'gift',plan:chosen})}))giftSent('',true);
    });
  }

  const thanks=(title,glyph,text)=>modal(title,'<div class="shop-hero">'+glyph+'<p>'+text+'</p></div><div class="form-actions"><button type="button" class="primary-button" data-action="close-dialog">Готово</button></div>');
  const giftSent=(friend,set)=>thanks('Подарок отправлен',set?'<span class="gift-glyph" aria-hidden="true">'+icon('sparkles')+'</span>':'<span class="premium-badge big" aria-hidden="true"></span>',(friend?'<b>'+escape(friend)+'</b><br>':'')+
    (set?'Набор уже у друга. Он увидит твой подарок, когда зайдёт в Seele.':'Premium уже включён. Друг увидит твой подарок, когда зайдёт в Seele.'));

  function openSupport() {
    modal('Пожертвование','<form class="shop-form"><div class="shop-hero">'+badgeIcon('support')+'<p>Seele бесплатный. Твой донат помогает платить за сервер, а возле твоего ника навсегда появится этот значок.</p></div><b class="shop-label">Выбери сумму</b>'+
      '<div class="shop-picks sums" role="radiogroup" aria-label="Сумма">'+[1,3,5,10,25].map(sum=>
        '<label><input type="radio" name="sum" value="'+sum+'"'+(sum===5?' checked':'')+'><span><b>$'+sum+'</b></span></label>').join('')+
      '<label><input type="radio" name="sum" value="own"><span><b>Своя</b></span></label></div>'+
      '<label class="shop-own" hidden><span>$</span><input class="field" name="own" inputmode="decimal" placeholder="От 1 до 500" aria-label="Своя сумма в долларах" maxlength="6" autocomplete="off"></label>'+
      '<p class="shop-status listener-status" role="status"></p><button class="primary-button" type="submit">Задонатить<span data-sum> $5</span></button>'+
      '<p class="shop-note">Это разовая оплата, не подписка.</p>'+manager+'</form>');
    const form=box().querySelector('form'), own=form.querySelector('.shop-own');
    // На кнопке всегда видно, сколько спишется.
    form.addEventListener('input',()=>{
      const sum=Number((form.sum.value==='own'?form.own.value:form.sum.value).replace(',','.').trim());
      form.querySelector('[data-sum]').textContent=sum>=1 && sum<=500?' '+dollars(Math.round(sum*100)):'';
    });
    form.querySelector('.sums').addEventListener('change',()=>{own.hidden=form.sum.value!=='own';if(!own.hidden)form.own.focus();});
    form.addEventListener('submit',event=>{
      event.preventDefault();
      const amount=Math.round(100*Number((form.sum.value==='own'?form.own.value:form.sum.value).replace(',','.').trim()));
      if(!(amount>=100 && amount<=50000)){status(errors.invalid_amount,true);return;}
      pay(form.querySelector('[type="submit"]'),{kind:'support',amount});
    });
  }

  const dayText=([month,day])=>new Date(2000,month-1,day).toLocaleDateString('ru-RU',{day:'numeric',month:'long'});
  async function openSeason() {
    modal('Сезонные наборы','<p>Рамка и эффект профиля. Не входят в Premium и работают без него: платишь один раз, и набор остаётся навсегда.</p>'+
      '<div class="shop-sets" role="status">Загружаем…</div><p class="shop-status listener-status" role="status"></p>'+manager);
    const list=box().querySelector('.shop-sets');
    let shop,profile;
    try {[shop,profile]=await Promise.all([session.shop(),session.getProfile()]);}
    catch {if(list.isConnected)list.textContent='Не удалось загрузить наборы. Открой окно ещё раз.';return;}
    if(!list.isConnected)return;
    // Сначала то, что можно купить сейчас.
    list.innerHTML=[...shop.sets].sort((a,b)=>b.onSale-a.onSale).map(set=>{
      const look={colors:seasons[set.id].colors,ring:set.id,effect:set.id,ringColors:null};
      const open=set.onSale || profile.admin, on=profile.season||{};
      const worn=on.effect===set.id && on.ring===set.id && (!profile.premium || on.colors===set.id);
      return '<article class="shop-set" style="--p1:'+look.colors[0]+';--p2:'+look.colors[1]+'">'+effectLayer(set.id,true)+avatarFrame(look)+
        '<div><b>'+seasons[set.id].name+'</b><small>'+(set.owned?'Уже твой':set.onSale?'Продаётся до '+dayText(set.to):'Появится '+dayText(set.from))+'</small>'+'</div><div class="set-buttons">'+
        (set.owned?'<button type="button" class="outline-button" data-wear="'+set.id+'"'+(worn?' disabled>Надето':'>Надеть')+'</button>':
          '<button type="button" class="primary-button" data-set="'+set.id+'"'+(open?'':' disabled')+'>'+(profile.admin?'Взять':open?'Купить за '+dollars(set.price):'Скоро')+'</button>')+
        (open?'<button type="button" class="set-gift" data-gift="'+set.id+'">'+giftIcon+'Подарить другу</button>':'')+'</div></article>';
    }).join('');
    for(const face of list.querySelectorAll('.listener-avatar')) {
      if(/^\/api\/profile\/avatar\/[0-9a-f-]{36}$/.test(profile.avatar||'')){const image=new Image();image.alt='';image.src=profile.avatar;face.replaceChildren(image);}
      else face.innerHTML=icon('person');
    }
    list.addEventListener('click',async event=>{
      const gift=event.target.closest('[data-gift]');
      if(gift){openGift('',gift.dataset.gift);return;}
      const buy=event.target.closest('[data-set]');
      if(buy && await pay(buy,{kind:'season',item:buy.dataset.set})) {toast('Набор уже на твоём профиле');openProfile();}
      const wear=event.target.closest('[data-wear]');
      if(wear) {
        wear.disabled=true;
        if(await wearSet(profile,wear.dataset.wear))openProfile();else wear.disabled=false;
      }
    });
  }
  // Надевает набор целиком: цвета, эффект и рамку. По отдельности они меняются в «Редактировать».
  async function wearSet(profile,id) {
    try {
      await session.saveProfile({nickname:profile.nickname,season:{effect:id,ring:id,colors:id}});
      toast('Набор уже на твоём профиле');
      return true;
    } catch {toast('Не удалось надеть набор. Попробуй в «Редактировать».');return false;}
  }
  function openProfile() {
    if(box().open)box().close();
    go('profile');
  }

  // Вернулись со страницы оплаты: сервер спрашивает Stripe, прошла ли она.
  async function returned(id) {
    let result=null;
    for(let attempt=0;attempt<6 && !result?.paid;attempt++) {
      if(attempt)await new Promise(done=>setTimeout(done,2500));
      try {await session.getProfile();result=await session.shopConfirm(id);} catch {}
    }
    if(!result?.paid) {
      modal('Оплата обрабатывается','<p>Если деньги списались, покупка появится сама в течение часа.</p>');
      return;
    }
    if(result.gift)giftSent(result.friend,result.kind==='season');
    else {
      go('profile');
      if(result.kind==='support')thanks('Спасибо!',badgeIcon('support'),'Ты помогаешь Seele работать. Значок уже возле твоего ника.');
      else toast('Набор уже на твоём профиле');
    }
  }

  // Окно о подарке: показывается один раз.
  let shown=0, waiting=false;
  async function giftNotice(profile) {
    const fresh=()=>(profile.giftNotice||[]).filter(item=>item.at>shown);
    if(waiting || !fresh().length)return;
    waiting=true;
    while(document.querySelector('dialog[open]'))await new Promise(done=>setTimeout(done,1000));
    waiting=false;
    const list=fresh();
    if(!list.length)return;
    const at=shown=Math.max(...list.map(item=>item.at));
    const sets=list.filter(item=>Object.hasOwn(seasons,item.set||'')), set=sets.at(-1)?.set;
    const notice=document.createElement('dialog');
    notice.className='hours-notice gift-notice';
    notice.setAttribute('aria-labelledby','gift-notice-title');
    notice.innerHTML=(set?'<span class="gift-glyph" aria-hidden="true">'+icon('sparkles')+'</span>':'<span class="premium-badge big" aria-hidden="true"></span>')+
      '<h2 id="gift-notice-title">'+(sets.length?'Тебе сделали подарок':'Тебе подарили Premium')+'</h2>'+
      '<div class="hours-notice-list">'+list.map(item=>'<div class="hours-notice-item"><b>'+escape(item.from)+'</b><small>'+(sets.includes(item)?'Сезонный набор: '+seasons[item.set].name:item.plan==='year'?'Premium на год':'Premium на месяц')+'</small></div>').join('')+'</div>'+
      '<button type="button" class="primary-button" data-look>'+(set?'Надеть':'Настроить профиль')+'</button><button type="button" class="text-button" data-close>Потом</button>';
    notice.querySelector('[data-look]').addEventListener('click',async event=>{
      if(set) {
        event.currentTarget.disabled=true;
        await wearSet(profile,set);
        notice.close();openProfile();
        return;
      }
      notice.close();openProfile();setTimeout(()=>document.querySelector('#person-edit')?.click(),500);
    });
    notice.querySelector('[data-close]').addEventListener('click',()=>notice.close());
    notice.addEventListener('click',event=>{if(event.target===notice)notice.close();});
    notice.addEventListener('close',()=>{notice.remove();session.giftSeen(at).catch(()=>{});});
    document.body.append(notice);
    notice.showModal();
  }
  return {open:(kind,person)=>kind==='gift'?openGift(person):kind==='season'?openSeason():openSupport(),returned,giftNotice};
}

// Статистика автора над списком «Мои публикации».
export async function authorStats(box,load,{icon,escape}) {
  if(!box)return;
  let stats;
  try {stats=await load();}
  catch(error) {
    if(!box.isConnected)return;
    if(error.message==='premium_required')box.innerHTML='<button type="button" class="stats-locked" data-view="premium"><span class="premium-badge big" aria-hidden="true"></span>'+
      '<span><b>Статистика треков</b><small>Кто и сколько тебя слушает. Доступно с Seele Premium</small></span>'+icon('chevron-right')+'</button>';
    else box.remove();
    return;
  }
  if(!box.isConnected)return;
  const number=value=>Number(value).toLocaleString('ru-RU'), top=Math.max(1,...stats.days.map(day=>day.plays));
  const date=at=>new Date(at).toLocaleDateString('ru-RU',{day:'numeric',month:'long',timeZone:'UTC'});
  const tile=(value,label)=>'<div><b>'+number(value)+'</b><span>'+label+'</span></div>';
  box.innerHTML='<h2>Статистика</h2><div class="stats-tiles">'+tile(stats.recent.plays,'Прослушиваний за 30 дней')+tile(stats.recent.listeners,'Слушателей за 30 дней')+
    tile(stats.total.plays,'Прослушиваний всего')+tile(stats.total.listeners,'Слушателей всего')+'</div>'+
    '<div class="stats-days" role="img" aria-label="Прослушивания по дням за 30 дней">'+stats.days.map(day=>
      '<i title="'+date(day.at)+': '+number(day.plays)+'" style="--h:'+(day.plays/top).toFixed(3)+'"'+(day.plays?'':' class="quiet"')+'></i>').join('')+'</div>'+
    '<div class="stats-axis" aria-hidden="true"><span>'+date(stats.days[0].at)+'</span><span>'+date(stats.days.at(-1).at)+'</span></div>'+
    '<table class="stats-tracks"><thead><tr><th>Трек</th><th>За 30 дней</th><th>За всё время</th><th>Людей</th></tr></thead><tbody>'+stats.tracks.map(track=>
      '<tr><td>'+escape(track.title)+'</td><td>'+number(track.recent)+'</td><td>'+number(track.plays)+'</td><td>'+number(track.listeners)+'</td></tr>').join('')+'</tbody></table>'+
    '<p class="shop-note">Считаются прослушивания от 40 секунд. Твои собственные не считаются.</p>';
}
