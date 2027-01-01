// Разделы настроек: главный экран со списком и отдельная страница у каждого раздела (/settings/<раздел>).
const globe='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9s1.3-6.4 3.9-9Z"/></svg>';
const groups=[
  {title:'Внешний вид',items:[
    {id:'styles',title:'Готовые стили',note:'Стили, Liquid Glass и зимняя тема',glyph:'sparkles',panels:['studio-glass','studio-looks','studio-winter']},
    {id:'colors',title:'Цвета и фон',note:'Акцент, фон, прозрачность и перекраска',glyph:'palette',panels:['studio-accent','studio-background','studio-color']},
    {id:'interface',title:'Интерфейс',note:'Расположение, шрифт, размер и главный экран',glyph:'sliders',panels:['studio-ui','studio-home']},
    {id:'player',title:'Плеер и визуализатор',note:'Цвет плеера, фигура и её движение',glyph:'audio',panels:['studio-player-color','studio-visual']}
  ]},
  {title:'Приложение',items:[
    {id:'import',title:'Перенести музыку',note:'Из Яндекс Музыки, Spotify, SoundCloud и YouTube',glyph:'download',action:'import'},
    {id:'dns',title:'DNS для России',note:'Если музыка или сайт плохо открываются',glyph:'link'},
    {id:'support',title:'Пожертвовать на Seele',note:'Донат на любую сумму и значок возле ника',glyph:'heart',action:'shop',online:true},
    {id:'backup',title:'Резервная копия',note:'Сохранить или вернуть лайки и настройки',glyph:'folder',panels:['studio-storage']}
  ]},
  // Аккаунт — в самом низу.
  {title:'Аккаунт',items:[
    {id:'2026',title:'Итоги 2026 года',note:'Главные исполнители, треки и жанры за год',glyph:'history',action:'year-review',online:true},
    {id:'privacy',title:'Конфиденциальность',note:'Кто тебя видит, находит и кого ты заблокировал',glyph:'shield',online:true},
    {id:'account',title:'Аккаунт и вход',note:'Профиль, почта, пароль и другие аккаунты',glyph:'person',online:true}
  ]}
];
const allowed=(item,{offline})=>!(item.online && offline);

export function settingsSection(id,state) {
  const item=groups.flatMap(group=>group.items).find(entry=>entry.id===id);
  return item && !item.action && allowed(item,state)?item:null;
}
export function settingsIndex(state,{icon,language}) {
  // Язык и Discord меняются прямо в списке, без захода внутрь.
  const quick='<div class="settings-rows settings-quick"><div class="settings-row"><span class="settings-glyph">'+globe+'</span>'+language+'</div>'+
    (state.desktop?'<label class="settings-row"><span class="settings-glyph">'+icon('activity')+'</span><span class="settings-text"><b>Активность в Discord</b></span>'+
      '<input id="discord-activity" class="settings-check" type="checkbox" role="switch" disabled></label>':'')+
    '<label class="settings-row"><span class="settings-glyph">'+icon('history')+'</span><span class="settings-text"><b>Запоминать последнюю песню</b><small>При входе песня ждёт на том же месте</small></span>'+
      '<input id="resume-session" class="settings-check" type="checkbox" role="switch"></label>'+
    '<label class="settings-row"><span class="settings-glyph">'+icon('activity')+'</span><span class="settings-text"><b>Облегчённый режим</b><small>Если Seele тормозит: меньше размытия и движения</small></span>'+
      '<input id="lite-mode" class="settings-check" type="checkbox" role="switch"></label>'+
    '<label class="settings-row"><span class="settings-glyph">'+icon('lyrics')+'</span><span class="settings-text"><b>Текст песни по словам</b><small>Вместо целой строчки (очень баговано)</small></span>'+
      '<input id="lyrics-words" class="settings-check" type="checkbox" role="switch"></label></div>';
  return '<div class="settings-menu">'+quick+groups.map(group=>{
    const items=group.items.filter(item=>allowed(item,state));
    return items.length?'<section class="settings-group"><h2>'+group.title+'</h2><div class="settings-rows">'+items.map(item=>
      '<button type="button" class="settings-row" '+(item.action?'data-action="'+item.action+'" data-id="'+item.id+'"':'data-view="settings" data-id="'+item.id+'"')+'><span class="settings-glyph">'+icon(item.glyph)+'</span>'+
      '<span class="settings-text"><b>'+item.title+'</b><small>'+item.note+'</small></span>'+icon('chevron-right')+'</button>').join('')+'</div></section>':'';
  }).join('')+'<p class="settings-legal"><button type="button" class="text-button" data-action="legal" data-id="terms">Условия использования</button>'+
    '<button type="button" class="text-button" data-action="legal" data-id="privacy">Политика конфиденциальности</button></p></div>';
}
