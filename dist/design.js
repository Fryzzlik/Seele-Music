import {visualRotations} from './drag.js?v=5';

export const styleChoices = {
  background:{forest:'Зимний парк',gradient:'Градиент',cover:'Обложка трека',solid:'Сплошной фон',custom:'Своя картинка'},
  layout:{dock:'Док снизу',side:'Меню слева'},
  density:{cozy:'Просторно',compact:'Компактно'},
  font:{onest:'Onest',system:'Системный',mono:'Моно'},
  artwork:{halftone:'Растр',dots:'Растр везде',original:'Оригинал',monochrome:'Ч/б'},
  align:{left:'Слева',center:'По центру'},
  scale:{small:'Малая',normal:'Обычная',large:'Большая'},
  player:{glass:'Стекло',solid:'Матовый',line:'Минимальный'},
  clock:{minimal:'Часы',seconds:'С секундами',off:'Без часов'}
};
// Liquid Glass: своя шкала прозрачности дока и плеера. 0% = непрозрачные, 70% = обычное стекло, 100% = ничего нет.
const glassUsual = 70;
export const styleDefaults = {
  background:'forest',wallpaper:'',shade:57,blur:1,saturation:0,transparency:25,visualColor:'',
  accent:'',layout:'dock',density:'cozy',font:'onest',artwork:'halftone',
  align:'left',scale:'normal',player:'glass',clock:'minimal',visualScale:100,dockTransparency:0,playerTransparency:0,glassDock:glassUsual,glassPlayer:glassUsual,glassBlur:22,soundTransparency:3,
  speed:100,animate:true,grain:true,greeting:true,mobileBackdrop:false,mixes:true,history:true,communityTracks:true,communityPlaylists:true,glass:false,presets:[],
  playerColor:'',playerColor2:'',playerGlow:false,nowGlow:true,
  paintOn:false,paintBackdrop:true,paintBg:'#0d0b24',paintPanel:'#1a1640',paintDock:'#221c52',paintText:'#f3f0ff',paintAccent:'#8c7dff',paintAccent2:'#ff6ad5'
};
// dockTransparency / playerTransparency — бесплатные: 0% = как раньше, 100% = полностью прозрачные.
const numeric = {shade:[18,92],blur:[0,22],saturation:[0,135],transparency:[0,90],visualScale:[60,150],speed:[20,180],dockTransparency:[0,100],playerTransparency:[0,100],glassDock:[0,100],glassPlayer:[0,100],glassBlur:[0,40],soundTransparency:[0,100]};
const switches = ['animate','grain','greeting','mobileBackdrop','mixes','history','communityTracks','communityPlaylists','playerGlow','nowGlow','paintOn','paintBackdrop','glass'];
export function checkedStyle(value, includePresets = true) {
  const raw = value && typeof value === 'object' ? value : {};
  const style = {...styleDefaults,visualRotation:visualRotations(raw.visualRotation)};
  for (const [key,choices] of Object.entries(styleChoices)) {
    if (Object.hasOwn(choices,raw[key])) style[key] = raw[key];
  }
  for (const [key,[min,max]] of Object.entries(numeric)) {
    if (Number.isFinite(raw[key])) style[key] = Math.min(max,Math.max(min,Math.round(raw[key])));
  }
  // «Плотность панелей» became «Прозрачность панелей»: older saves keep their look.
  if (!Number.isFinite(raw.transparency) && Number.isFinite(raw.surface)) style.transparency = Math.min(90,Math.max(0,Math.round(100-raw.surface)));
  // Раньше у стекла были общие ползунки, где 0% уже был стеклом: переводим на новую шкалу, вид не меняется.
  for (const [key,old] of [['glassDock','dockTransparency'],['glassPlayer','playerTransparency']])
    if (!Number.isFinite(raw[key])) style[key] = Math.round(glassUsual+(100-glassUsual)*style[old]/100);
  for (const key of switches) if (typeof raw[key] === 'boolean') style[key] = raw[key];
  if (/^#[\da-f]{6}$/i.test(raw.accent || '')) style.accent = raw.accent;
  for (const key of ['playerColor','playerColor2','visualColor',...paintKeys]) if (/^#[\da-f]{6}$/i.test(raw[key] || '')) style[key] = raw[key].toLowerCase();
  if (typeof raw.wallpaper === 'string' && raw.wallpaper.length <= 330000 && /^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(raw.wallpaper)) style.wallpaper = raw.wallpaper;
  if (style.background === 'custom' && !style.wallpaper) style.background = 'forest';
  if (includePresets && Array.isArray(raw.presets)) {
    style.presets = raw.presets.filter(p=>typeof p?.name === 'string' && p.config).slice(0,8).map(p=>({
      name:p.name.trim().slice(0,42),config:checkedStyle(p.config,false),
      theme:typeof p.theme === 'string' ? p.theme : 'frost',visual:typeof p.visual === 'string' ? p.visual : 'dots',
      radius:Number.isFinite(p.radius) ? Math.min(28,Math.max(0,p.radius)) : 15
    }));
  }
  return style;
}
export const looks = {
  snow:{label:'Снежная ночь',theme:'frost',visual:'dots',radius:14,style:{...styleDefaults}},
  ultraviolet:{label:'Фиолетовый эфир',theme:'purple',visual:'sphere',radius:20,style:{...styleDefaults,background:'gradient',saturation:110,transparency:15,artwork:'original'}},
  vinyl:{label:'Тёплый винил',theme:'amber',visual:'waveform',radius:8,style:{...styleDefaults,background:'cover',shade:75,saturation:90,blur:10,player:'solid',grain:true}},
  oled:{label:'Чистый OLED',theme:'oled',visual:'rings',radius:12,style:{...styleDefaults,background:'solid',grain:false,player:'line',density:'compact',artwork:'original'}}
};
// Какие ползунки прозрачности действуют сейчас: у Liquid Glass свои, у матового, минимального и цветного плеера обычный.
export const clearKeys = (style,tinted) => ({dock:style.glass?'glassDock':'dockTransparency',
  player:style.glass && style.player==='glass' && !tinted?'glassPlayer':'playerTransparency'});
// alpha — сколько видно самой панели, fill — насколько плотная подложка под стеклом.
export function clearLook(style,key) {
  const value=style[key];
  if(!key.startsWith('glass'))return {alpha:1-value/100,fill:0};
  return {alpha:Math.min(1,(100-value)/(100-glassUsual)),fill:Math.max(0,1-value/glassUsual)};
}
export const scaleLabels = {shade:'Затемнение фона',blur:'Размытие фона',saturation:'Насыщенность фона',transparency:'Прозрачность панелей',visualScale:'Размер визуализатора',speed:'Скорость движения',
  dockTransparency:'Прозрачность дока',playerTransparency:'Прозрачность плеера',glassDock:'Прозрачность дока',glassPlayer:'Прозрачность плеера',glassBlur:'Размытие стекла',soundTransparency:'Прозрачность панели звука'};
const layoutLabels = {layout:'Навигация',density:'Плотность интерфейса',font:'Шрифт',scale:'Размер текста',align:'Выравнивание обложки волны',artwork:'Обработка картинок',player:'Вид плеера',clock:'Часы в вайб-режиме'};
// Premium: repaint the whole app. [name, background, panels, dock and player, text, accent, second accent]
export const paintKeys=['paintBg','paintPanel','paintDock','paintText','paintAccent','paintAccent2'];
export const paintPresets=[
  ['Нитро','#0d0b24','#1a1640','#221c52','#f3f0ff','#8c7dff','#ff6ad5'],
  ['Сакура','#1f0d16','#33172a','#45203a','#ffeaf3','#ff8fb8','#ffd1e3'],
  ['Океан','#04121f','#0b2236','#0f2e4a','#e6f6ff','#2bb3ff','#7af5ff'],
  ['Лава','#170605','#2a0f0c','#3a1410','#fff0ea','#ff5a2e','#ffb84d'],
  ['Мята','#06150f','#0f271d','#143528','#eafff5','#3ee6b0','#c6ff4d'],
  ['Золото','#120e05','#231b0b','#30250e','#fff6dd','#f3c969','#ff9f43'],
  ['Неон','#05030f','#120a24','#1a0e33','#f0f8ff','#00ffe0','#ff00c8'],
  ['Лёд','#08121a','#12212c','#182c3b','#eefaff','#9fe6ff','#ffffff'],
  ['Вишня','#14040a','#260a14','#350d1c','#ffe9ef','#ff2e63','#ff9bb3'],
  ['Космос','#03040c','#0d1024','#141838','#e9ecff','#6c7bff','#b46bff']
];
const paintLabels={paintBg:'Фон',paintPanel:'Панели и карточки',paintDock:'Док и плеер',paintText:'Текст',paintAccent:'Акцент (кнопки)',paintAccent2:'Второй акцент'};
function paintControls(data,{esc,btn,sw,premium}) {
  if(!premium)return '<p class="studio-note">Свои цвета для фона, панелей, дока, плеера, текста и кнопок — 10 готовых палитр или свои.</p>';
  const style=data.style;
  return sw('paintOn','Свои цвета для всего Seele')+
    '<div class="paint-presets">'+paintPresets.map(([label,...colors],index)=>'<button type="button" class="paint-preset'+(style.paintOn&&paintKeys.every((key,i)=>style[key]===colors[i])?' active':'')+
      '" data-action="paint-preset" data-value="'+index+'"><span class="paint-strip">'+colors.map(color=>'<i style="background:'+color+'"></i>').join('')+'</span><b>'+esc(label)+'</b></button>').join('')+'</div>'+
    '<div class="paint-colors">'+paintKeys.map(key=>'<label class="paint-color"><input type="color" data-paint="'+key+'" value="'+style[key]+'"><span>'+paintLabels[key]+'</span></label>').join('')+'</div>'+
    sw('paintBackdrop','Красить фон (вместо картинки)')+
    '<div class="page-actions">'+btn('Вернуть обычные цвета','paint-reset','rotate')+'</div>';
}

const visualColors=[['Белый','#ffffff'],['Розовый','#ff6ad5'],['Фиолетовый','#8c7dff'],['Голубой','#5fd3ff'],['Бирюзовый','#00ffe0'],
  ['Зелёный','#5ef38c'],['Лайм','#c6ff4d'],['Жёлтый','#ffd84d'],['Оранжевый','#ff8a3d'],['Красный','#ff3b4f']];
// Premium: colour of the player bar itself.
const playerPresets=[['Блерпл','#5865f2','#eb459e'],['Закат','#ff7a59','#a23cff'],['Мята','#3ee6b0','#1f6feb'],['Сакура','#ffb3d1','#ff5c8a'],
  ['Океан','#00b4ff','#0b2f8a'],['Лава','#ff4d2e','#5a0f1f'],['Золото','#f7d774','#b8641d'],['Неон','#00ffe0','#ff00c8'],['Лайм','#c6ff4d','#0f8a5f'],
  ['Красный','#e3303c','#e3303c'],['Синий','#2f6bff','#2f6bff'],['Розовый','#ff6ad5','#ff6ad5'],['Белый','#e9ecf2','#bfc6d4']];
function playerControls(data,{esc,btn,sw,premium}) {
  if(!premium)return '<p class="studio-note">Покрась сам плеер в любой цвет или градиент и добавь свечение.</p>';
  const style=data.style;
  const c1=style.playerColor||'#5865f2', c2=style.playerColor2||style.playerColor||'#eb459e';
  return '<div class="premium-swatches">'+playerPresets.map(([label,a,b])=>'<button type="button" class="premium-swatch'+(style.playerColor===a&&(style.playerColor2||a)===b?' active':'')+
    '" data-action="player-color" data-value="'+a+','+b+'" title="'+esc(label)+'" aria-label="'+esc(label)+'" style="--a:'+a+';--b:'+b+'"></button>').join('')+
    '<label class="premium-color" title="Цвет слева"><input type="color" id="player-c1" value="'+c1+'" aria-label="Цвет плеера слева"></label>'+
    '<label class="premium-color" title="Цвет справа"><input type="color" id="player-c2" value="'+c2+'" aria-label="Цвет плеера справа"></label></div>'+
    sw('playerGlow','Свечение вокруг плеера')+
    '<div class="page-actions">'+btn('Обычный плеер','player-color-reset','rotate')+'</div>';
}
export function designControls(data,{esc,icon,chip,btn,themes,visualNames,premium=false,winterEnabled=true,liteEnabled=false,only=null}) {
  const style = data.style;
  const options = (key,title=layoutLabels[key]) =>
    '<div class="studio-control"><h3>'+esc(title)+'</h3><div class="chips">'+
    Object.entries(styleChoices[key]).map(([value,name])=>chip(esc(name)+(key==='background'&&value==='custom'?'<span class="premium-badge" role="img" aria-label="Premium"></span>':''),'style-option',style[key]===value,'data-group="'+key+'" data-value="'+value+'"')).join('')+'</div></div>';
  const clear = clearKeys(style,premium && style.playerColor);
  const slider = key => {
    const [min,max] = numeric[key];
    const id = 'style-' + key;
    const value = style[key];
    const text = (key === 'blur' || key === 'glassBlur' ? ' px' : '%');
    return '<label class="studio-slider" for="'+id+'"><span>'+scaleLabels[key]+'</span><output>'+value+text+'</output>' +
    '<input id="'+id+'" class="range" type="range" data-style-range="'+key+'" min="'+min+'" max="'+max+'" value="'+value+
    '" style="--range:'+Math.round((value-min)/(max-min)*100)+'%"></label>';
  };
  const sw = (key,label) => '<button class="studio-switch" data-action="style-toggle" data-value="'+key+'" role="switch" aria-checked="'+style[key]+'">' +
    '<span>'+esc(label)+'</span><span class="toggle'+(style[key]?' on':'')+'" aria-hidden="true"></span></button>';
  const panel = (id,title,glyph,body,locked=false) => '<section class="setting studio-panel'+(locked?' premium-locked':'')+'" id="'+id+'"><h2>'+icon(glyph)+esc(title)+'</h2>'+
    (locked?'<button type="button" class="premium-lock-note" data-action="open-premium"><span class="premium-badge" aria-hidden="true"></span>Доступно с Seele Premium — нажми, чтобы открыть</button>':'')+body+'</section>';
  const locked=!premium;
  // free accents first, then the Premium ones
  const palette = Object.entries(themes).sort(([,a],[,b])=>Number(!a.free)-Number(!b.free)).map(([key,theme])=>chip('<i class="swatch'+(theme.premium?' premium-swatch-theme':'')+'" style="background:'+(theme.accent2?'linear-gradient(135deg,'+theme.accent+','+theme.accent2+')':theme.accent)+'"></i>'+esc(theme.label)+
    (theme.premium || !theme.free && !premium?'<span class="premium-badge" role="img" aria-label="Premium"></span>':''),'theme',data.theme===key&&!style.accent,'data-value="'+key+'"')).join('');
  const visuals = Object.entries(visualNames).map(([key,label])=>chip(esc(label),'visual',data.visual===key,'data-value="'+key+'"')).join('');
  const lookButtons = Object.entries(looks).map(([key,look]) => '<button class="look-card look-'+key+'" data-action="look" data-value="'+key+'"><span></span><b>'+esc(look.label)+'</b></button>').join('');
  const deletes = style.presets.map((preset,i)=>'<button class="icon-button saved-delete" aria-label="Удалить пресет '+esc(preset.name)+'" data-action="delete-look" data-value="'+i+'">'+icon('x')+'</button>');
  const saved = style.presets.map((preset,i)=>'<span class="saved-look">'+btn(esc(preset.name),'load-look','folder',false,'data-value="'+i+'"')+deletes[i]+'</span>').join('');
  return orderPanels('<div class="studio-layout">' +
    panel('studio-ui','Интерфейс','settings','<div class="studio-columns">'+['layout','density','font','scale','align','artwork','player'].map(key=>options(key)).join('')+
      '<label class="studio-slider" for="radius"><span>Скругление</span><output id="radius-label">'+data.radius+' px</output><input class="range" id="radius" type="range" min="0" max="28" value="'+data.radius+
      '" style="--range:'+data.radius/28*100+'%"></label></div>'+
      '<button type="button" class="studio-switch" data-action="lite-mode" role="switch" aria-checked="'+liteEnabled+'">'+
      '<span>Облегчённый режим</span><span class="toggle'+(liteEnabled?' on':'')+'" aria-hidden="true"></span></button>'+
      '<p class="studio-note">Если Seele тормозит: убирает размытие и лишние движения на этом устройстве.</p>') +
    // Liquid Glass — отдельный заметный блок первым в «Кастомизации» (бесплатно).
    panel('studio-glass','Liquid Glass','sparkles','<p class="studio-note">Стекло как на iPhone: весь Seele становится полупрозрачным, с размытием и бликами. Бесплатно.</p>'+
      '<button type="button" class="glass-cta'+(style.glass?' on':'')+'" data-action="style-toggle" data-value="glass" role="switch" aria-checked="'+style.glass+'">'+
      '<span class="glass-cta-text"><b>'+(style.glass?'Liquid Glass включён':'Включить Liquid Glass')+'</b><small>'+(style.glass?'Нажми, чтобы выключить':'Нажми, чтобы включить')+'</small></span>'+
      '<span class="toggle'+(style.glass?' on':'')+'" aria-hidden="true"></span></button>'+
      '<div class="studio-columns studio-sliders">'+(style.glass?slider('glassBlur'):'')+slider(clear.dock)+slider(clear.player)+slider('soundTransparency')+'</div>'+
      (style.glass?'<p class="studio-note">0% — док и плеер непрозрачные, 100% — полностью прозрачные. Размытие видно, когда стекло прозрачное.</p><p class="studio-note">Насколько прозрачное стекло — ползунок «Прозрачность панелей» в разделе «Цвета и фон».</p>':'')) +
    panel('studio-winter','Сезонное оформление','sparkles',
      '<button type="button" class="studio-switch" data-action="winter-preference" role="switch" aria-checked="'+winterEnabled+'">'+
      '<span>Зимняя тема</span><span class="toggle'+(winterEnabled?' on':'')+'" aria-hidden="true"></span></button>'+
      '<p class="studio-note">Показывать снег и ёлки на этом устройстве, когда зимняя тема включена на сайте.</p>') +
    panel('studio-home','Главный экран','wave',sw('greeting','Приветствие по времени суток')+sw('mixes','Карточки подборок')+sw('history','Недавнее на главной')+
      sw('communityTracks','Треки сообщества')+sw('communityPlaylists','Плейлисты сообщества')) +
    panel('studio-looks','Готовые стили','sparkles','<div class="look-grid">'+lookButtons+'</div><div class="page-actions studio-actions">'+saved+btn('Сохранить мой стиль','save-look','plus')+'</div>') +
    panel('studio-accent','Акцент','sparkles','<p class="studio-note">'+(premium?'Все акценты открыты.':'Аврора, Лунный лёд, Неоновый фиолетовый и Spotify Green — бесплатно. Остальные и свой цвет — с Premium ✦.')+'</p>'+
      '<div class="chips">'+palette+'</div><label class="color-picker">Свой цвет ✦<input id="custom-accent" type="color" value="'+esc(style.accent || themes[data.theme].accent)+'"></label>') +
    panel('studio-background','Фон приложения','folder',options('background','Выбери фон')+
      '<div class="page-actions">'+btn('Загрузить свою картинку ✦ Premium','wallpaper','folder',premium)+'</div>') +
    // «Цвет и фон» бесплатно; внутри платная только перекраска всего Seele (paintControls сам показывает замок).
    panel('studio-color','Цвет и фон','sliders','<div class="studio-quick">'+btn('Перекрасить весь Seele ✦ Premium','scroll-paint','sparkles',true)+'</div>'+
      '<div class="studio-columns"><div>'+sw('grain','Плёночное зерно')+'</div><div>'+sw('nowGlow','Живой фон в открытом плеере')+'</div><div>'+sw('mobileBackdrop','Зимний фон на телефоне')+'</div></div>' +
      '<div class="studio-columns studio-sliders">'+['shade','blur','saturation','transparency'].map(slider).join('')+'</div>'+
      '<div class="studio-subsection" id="studio-paint-block"><h3 class="studio-subtitle">'+icon('sparkles')+'Перекрасить весь Seele ✦ Premium</h3>'+paintControls(data,{esc,btn,sw,premium})+'</div>') +
    panel('studio-player-color','Цвет плеера ✦ Premium','sparkles',playerControls(data,{esc,btn,sw,premium}),locked) +
    panel('studio-visual','Визуализатор ✦ Premium','audio','<div class="chips">'+visuals+'</div>'+
      '<div class="studio-control visual-colors"><h3>Цвет визуализатора</h3><div class="premium-swatches">'+
      '<button type="button" class="ring-default'+(style.visualColor?'':' active')+'" data-action="visual-color" data-value="">Как акцент</button>'+
      visualColors.map(([label,color])=>'<button type="button" class="premium-swatch'+(style.visualColor===color?' active':'')+'" data-action="visual-color" data-value="'+color+
        '" title="'+esc(label)+'" aria-label="'+esc(label)+'" style="--a:'+color+';--b:'+color+'"></button>').join('')+
      '<label class="premium-color" title="Свой цвет"><input type="color" id="visual-color" value="'+(style.visualColor||themes[data.theme].accent)+'" aria-label="Свой цвет визуализатора"></label></div></div>'+
      '<div class="studio-columns studio-sliders">'+slider('visualScale')+slider('speed')+'</div>'+sw('animate','Движение визуализатора')+btn('Сбросить поворот фигуры','reset-visual','rotate')+options('clock'),locked) +
    panel('studio-storage','Резервная копия','folder','<div class="page-actions">'+btn('Сохранить бэкап','export','download',true)+btn('Загрузить бэкап','restore','folder')+'</div>') +
    '</div>',only);
}
// Order of the customization panels.
const panelOrder=['studio-glass','studio-winter','studio-looks','studio-ui','studio-accent','studio-background','studio-color','studio-player-color','studio-visual','studio-storage','studio-home'];
function orderPanels(html,only) {
  const start='<div class="studio-layout">';
  const body=html.slice(start.length,-'</div>'.length);
  const sections=body.split(/(?=<section class="setting studio-panel)/).filter(Boolean);
  const rank=section=>{const index=panelOrder.indexOf((section.match(/ id="([^"]+)"/)||[])[1]);return index<0?99:index;};
  const id=section=>(section.match(/ id="([^"]+)"/)||[])[1];
  return start+sections.filter(section=>!only || only.includes(id(section))).sort((a,b)=>rank(a)-rank(b)).join('')+'</div>';
}
export async function wallpaperFromFile(file) {
  if (!file || file.size > 18*1024*1024 || !file.type.startsWith('image/')) throw new Error('Image required');
  const photo = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1,1360 / Math.max(photo.width,photo.height));
    canvas.width = Math.max(1,Math.round(photo.width*scale));
    canvas.height = Math.max(1,Math.round(photo.height*scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#111';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(photo,0,0,canvas.width,canvas.height);
    for (const quality of [.82,.68,.53,.40,.25]) {
      const encoded = canvas.toDataURL('image/jpeg',quality);
      if (encoded.length <= 330000) return encoded;
    }
    throw new Error('Image too detailed');
  } finally { photo.close(); }
}

