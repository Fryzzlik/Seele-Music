// Чьи-то итоги года по ссылке seele-music.cc/recap/…: работает без входа в аккаунт.
import {icon,escape} from './ui.js?v=50';
import {createYearReview} from './year-review.js?v=12';

const data=JSON.parse(document.querySelector('#recap-data').textContent), box=document.querySelector('#recap');
const review=createYearReview({icon,escape,art:cover=>/^(?:https:\/\/|\/api\/community\/)/.test(cover||'')?cover:'',onClose:()=>land()});
function land() {
  box.innerHTML='<div class="recap-end">'+(data?review.mark(data.year)+'<h1>'+escape(data.owner)+' · '+data.year+'</h1><p>Итоги года в Seele</p>':'<h1>Итоги недоступны</h1><p>Ссылка неверная, или человек закрыл свои итоги</p>')+
    '<div class="year-nav">'+(data?'<button type="button" class="outline-button">Смотреть ещё раз</button>':'')+'<a class="primary-button" href="/">Открыть Seele</a></div></div>';
  box.querySelector('button')?.addEventListener('click',()=>review.open(data));
}
land();
if(data)review.open(data);
