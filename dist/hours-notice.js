// Окно «У тебя забрали часы»: сколько, почему и куда написать, если человек не согласен.
import {hoursText} from './people-admin.js?v=2';
const manager='https://t.me/seele_manager';
export function createHoursNotice({icon,escape,seen}) {
  let shown=0, waiting=false;
  return async function show(profile) {
    const fresh=()=>(profile.hoursNotice||[]).filter(item=>item.at>shown);
    if(waiting || !fresh().length)return;
    // Другое окно не перебиваем: ждём, пока его закроют.
    waiting=true;
    while(document.querySelector('dialog[open]'))await new Promise(done=>setTimeout(done,1000));
    waiting=false;
    const list=fresh();
    if(!list.length)return;
    shown=Math.max(...list.map(item=>item.at));
    const box=document.createElement('dialog');
    box.className='hours-notice';
    box.setAttribute('aria-labelledby','hours-notice-title');
    box.innerHTML='<span class="hours-notice-mark" aria-hidden="true">'+icon('history')+'</span><h2 id="hours-notice-title">У тебя забрали часы</h2>'+
      '<div class="hours-notice-list">'+list.map(item=>'<div class="hours-notice-item"><b>−'+hoursText(item.ms)+'</b><small>Причина</small><p>'+
        (item.reason?escape(item.reason):'Причина не указана.')+'</p></div>').join('')+'</div>'+
      '<p class="hours-notice-left"><span>Осталось</span> '+hoursText(profile.listeningMs)+'</p>'+
      '<a class="hours-notice-appeal" href="'+manager+'" target="_blank" rel="noopener noreferrer"><span><b>Не согласен?</b><small>Обжаловать можно у менеджера в Telegram</small><u>@seele_manager</u></span>'+icon('chevron-right')+'</a>'+
      '<button type="button" class="primary-button" data-close>Понятно</button>';
    const at=shown;
    box.querySelector('[data-close]').addEventListener('click',()=>box.close());
    box.addEventListener('click',event=>{if(event.target===box)box.close();});
    // Не дошло до сервера — окно покажется ещё раз при следующем запуске.
    box.addEventListener('close',()=>{box.remove();seen(at).catch(()=>{});});
    document.body.append(box);
    box.showModal();
  };
}
