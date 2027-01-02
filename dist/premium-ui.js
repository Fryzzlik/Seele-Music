import {bindWinterControl} from './winter.js?v=1';
import {bindBulkPremium} from './premium-bulk.js';
import {bindPeopleSearch,peopleTools} from './people-admin.js?v=2';

// Seele Premium on the client: badge, profile look (colours, effects, avatar ring, name style),
// the Premium page with plans and the premium part of the profile editor.

export const colorPresets=[
  ['Блерпл',['#5865f2','#eb459e']],['Закат',['#ff7a59','#a23cff']],['Мята',['#3ee6b0','#1f6feb']],
  ['Сакура',['#ffb3d1','#ff5c8a']],['Океан',['#00b4ff','#0b2f8a']],['Лава',['#ff4d2e','#5a0f1f']],
  ['Золото',['#f7d774','#b8641d']],['Полночь',['#3b3f9e','#0b0b1a']],['Лайм',['#c6ff4d','#0f8a5f']],['Неон',['#00ffe0','#ff00c8']]
];
export const effectNames={none:'Без эффекта',sparkles:'Искры',snow:'Снег',hearts:'Сердечки',stars:'Звёзды',aurora:'Северное сияние',sakura:'Сакура'};
export const ringNames={none:'Без рамки',glow:'Свечение',rainbow:'Радуга',fire:'Огонь',ice:'Лёд',gold:'Золото',neon:'Неон',
  flowers:'Цветочки',sakura:'Сакура',diamonds:'Алмазики',hearts:'Сердечки',stars:'Звёздочки',crown:'Корона',lightning:'Молнии',
  orbit:'Орбита',cat:'Кошачьи ушки',halo:'Нимб',horns:'Рожки'};
// Сезонные наборы: рамка и эффект с одним названием. Покупаются отдельно и работают без Premium.
export const seasons={newyear:{name:'Новый год',colors:['#14907a','#2f55b8']},valentine:{name:'День влюблённых',colors:['#ff5c8a','#a3123f']},halloween:{name:'Хэллоуин',colors:['#ff8a1f','#5b2bb0']}};
const season=id=>Object.hasOwn(seasons,id||'')?id:'';
export const nameStyles={plain:'Обычное',gradient:'Градиент',glow:'Свечение',rainbow:'Радуга'};
export const defaultStyle={colors:['#5865f2','#eb459e'],effect:'sparkles',ring:'glow',name:'gradient',neon:false,ringColors:null};

const hex=value=>typeof value==='string' && /^#[0-9a-f]{6}$/i.test(value)?value.toLowerCase():null;
export function cleanLook(style) {
  if(!style || typeof style!=='object')return null;
  const colors=Array.isArray(style.colors)?style.colors.map(hex):[];
  return {
    colors:[colors[0]||defaultStyle.colors[0],colors[1]||defaultStyle.colors[1]],
    effect:Object.hasOwn(effectNames,style.effect)?style.effect:'none',
    neon:style.neon===true || style.effect==='neon',
    ringColors:Array.isArray(style.ringColors) && style.ringColors.length===2 && style.ringColors.every(hex)?style.ringColors.map(hex):null,
    ring:Object.hasOwn(ringNames,style.ring)?style.ring:'none',
    name:Object.hasOwn(nameStyles,style.name)?style.name:'plain'
  };
}
// Premium-оформление видно, пока действует Premium, а купленный сезонный набор — всегда. bare — набор без Premium.
export function activeLook(person) {
  const base=person?.premium?cleanLook(person.style):null, effect=season(person?.season?.effect), ring=season(person?.season?.ring);
  // С Premium цвета набора выбираются отдельно, без него карточку красит сам эффект.
  const tint=base?season(person?.season?.colors):'';
  if(!effect && !ring && !tint)return base;
  return {...(base||{colors:seasons[effect||ring].colors,effect:'none',ring:'none',name:'plain',neon:false,ringColors:null,bare:true}),
    ...(tint?{colors:seasons[tint].colors}:{}),...(effect?{effect}:{}),...(ring?{ring,ringColors:null}:{})};
}
// Одна только рамка без Premium не красит карточку профиля.
const painted=look=>!!look && !(look.bare && look.effect==='none');
// Значки возле ника: все одного размера и на одной линии. label — «Создатель Seele» словами вместо короны.
const crown='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.2 16.6 4 8.2l4.4 3.1L12 5.6l3.6 5.7L20 8.2l-1.2 8.4Z"/></svg>';
const waveStar='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6c1 5.4 3 7.4 8.4 8.4-5.4 1-7.4 3-8.4 8.4-1-5.4-3-7.4-8.4-8.4 5.4-1 7.4-3 8.4-8.4Z"/></svg>';
const heart='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19.2S4.8 15 4.8 9.9A3.9 3.9 0 0 1 12 7.8a3.9 3.9 0 0 1 7.2 2.1c0 5.1-7.2 9.3-7.2 9.3Z"/></svg>';
const cup='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.6 8.2h11.6v6.1a4.5 4.5 0 0 1-4.5 4.5H9.1a4.5 4.5 0 0 1-4.5-4.5Z"/><path d="M16 9.8h1a2.7 2.7 0 0 1 0 5.4h-1.4" fill="none" stroke="var(--mark-ink)" stroke-width="1.7"/><path d="M10.4 16.2s-2.9-1.7-2.9-3.7a1.6 1.6 0 0 1 2.9-.9 1.6 1.6 0 0 1 2.9.9c0 2-2.9 3.7-2.9 3.7Z" fill="var(--mark-heart)"/><path d="M8.4 6.4c-.9-1 .9-1.5 0-2.6M12.2 6.4c-.9-1 .9-1.5 0-2.6" fill="none" stroke="var(--mark-ink)" stroke-width="1.3" stroke-linecap="round"/></svg>';
// «Итоги года»: логотип Seele и год на ровном синем круге.
// Значок 2026 года зелёный, следующих — синий.
const reviewArt=(year,[main,far,near]=year===2026?['#0e8f4a','#7fdba6','#c2f2d6']:['#3454f5','#8ea0ff','#c3cdff'])=>'<svg viewBox="0 0 48 48" aria-hidden="true"><g fill="'+main+'"><circle cx="30" cy="17.5" r="12" fill="'+far+'"/><circle cx="25.5" cy="17.5" r="12.6"/>'+
  '<circle cx="25.5" cy="17.5" r="12" fill="'+near+'"/><circle cx="21" cy="17.5" r="12.6"/><circle cx="21" cy="17.5" r="12" fill="#fff"/><g transform="translate(13.6 11.6) scale(.69)"><path d="M0 1.6v13.8a1.4 1.4 0 0 0 2.2 1.1l9-6.9a1.4 1.4 0 0 0 0-2.2l-9-6.9A1.4 1.4 0 0 0 0 1.6Z"/><rect x="12.4" y="5" width="2.5" height="7" rx="1.25"/><rect x="16" y="2.4" width="2.5" height="12.2" rx="1.25"/><rect x="19.6" width="2.5" height="17" rx="1.25"/></g></g>'+
  '<text x="24" y="41.5" text-anchor="middle" fill="#fff">'+Number(year)+'</text></svg>';
export const reviewMark=year=>'<span class="mark mark-review" data-year="'+Number(year)+'" role="img" aria-label="Итоги года" title="Итоги года">'+reviewArt(year)+'</span>';
export const badgeNames={premium:'Premium',support:'Поддержал Seele',wave:'На волне',founder:'Создатель Seele',friend:'Друг создателя Seele',review:'Итоги года'};
export const badgeIcon=(kind,year,color='')=>badge(kind==='review'?{reviewBadge:year}:{marks:[kind+color]});
const mark=(kind,label,title,glyph)=>'<span class="mark mark-'+kind+'" role="img" aria-label="'+label+'" title="'+title+'">'+glyph+'</span>';
// Цвет значка поддержки человек выбирает сам. На светлом цвете чашка тёмная, иначе её не видно.
function supportMark(color) {
  const own=hex(color), [r,g,b]=own?[1,3,5].map(at=>parseInt(own.slice(at,at+2),16)):[0,0,0];
  const html=mark('support','Поддержал Seele','Поддержал Seele',cup);
  return own?html.replace('<span ','<span style="--support:'+own+(r*.3+g*.59+b*.11>165?';--mark-ink:#1b2230':'')+'" '):html;
}
export const founderLabel=person=>person?.seeleFounder?'<span class="person-founder">'+crown+'<span>Создатель Seele</span></span>':'';
export function badge(person,{founder='icon'}={}) {
  // В чатах и комнатах цвет приходит вместе с названием: «support#ff5c8a».
  const sent=person?.marks||[], marks=sent.map(name=>name.split('#')[0]);
  const color=person?.supporterColor||sent.find(name=>name.startsWith('support#'))?.slice(7);
  const has=(field,name)=>person?.[field]||marks.includes(name);
  const all={
    premium:has('premium','premium') && !person.premiumHidden?'<span class="premium-badge" role="img" aria-label="Premium" title="Seele Premium"></span>':'',
    support:has('supporter','support')?supportMark(color):'',
    wave:has('popularCreator','wave')?mark('wave','На волне',person.manualCreatorBadge?'На волне · Выдан владельцем Seele':marks.length?'На волне':'На волне · 50 слушателей за месяц',waveStar):'',
    friend:has('seeleFriend','friend')?mark('friend','Друг создателя Seele','Друг создателя Seele',heart):'',
    founder:has('seeleFounder','founder')?founder==='label'?founderLabel(person):founder==='icon'?mark('founder','Создатель Seele','Создатель Seele',crown):'':'',
    review:(person?.reviews||(person?.reviewBadge?[{year:person.reviewBadge}]:[])).map(item=>reviewMark(item.year)).join('')
  };
  // Порядок выбирает сам человек; в чатах и комнатах значки уже приходят в этом порядке.
  const badges=[...new Set([...(person?.badgeOrder||marks),...Object.keys(all)])].map(kind=>all[kind]||'').join('');
  return badges?'<span class="profile-badges">'+badges+'</span>':'';
}
// Старая открытая версия плеера импортирует это имя.
export const creatorBadge=person=>badge(person);
export function colorVars(look) {
  return look?' style="--p1:'+look.colors[0]+';--p2:'+look.colors[1]+'"':'';
}
// Name in lists (leaderboard, search): coloured like on the profile.
export function nameClass(person) {
  const look=activeLook(person);
  return look && look.name!=='plain'?' premium-name name-'+look.name:'';
}

// Decorated avatar frames: small pictures placed around the avatar.
const shapes={
  flower:'<svg viewBox="0 0 24 24"><g fill="var(--petal,#ffb3d1)"><circle cx="12" cy="6" r="4.6"/><circle cx="17.7" cy="10.1" r="4.6"/><circle cx="15.5" cy="16.9" r="4.6"/><circle cx="8.5" cy="16.9" r="4.6"/><circle cx="6.3" cy="10.1" r="4.6"/></g><circle cx="12" cy="12" r="3.4" fill="#ffd54a"/></svg>',
  leaf:'<svg viewBox="0 0 24 24"><path d="M3 21C3 10 10 3 21 3c0 11-7 18-18 18Z" fill="var(--deco2,#5fd17a)"/><path d="M5 19 17 7" stroke="#2f9e50" stroke-width="1.4"/></svg>',
  diamond:'<svg viewBox="0 0 24 24"><polygon points="6,3 18,3 23,9 12,22 1,9" fill="#bff4ff"/><polygon points="1,9 23,9 12,22" fill="var(--deco1,#5fc9ff)"/><polygon points="6,3 9,9 12,3 15,9 18,3" fill="#fff"/><polygon points="9,9 15,9 12,22" fill="var(--deco2,#8fe2ff)"/></svg>',
  heart:'<svg viewBox="0 0 24 24"><path d="M12 21s-8.5-5.3-8.5-11.2A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 8.5 2.8C20.5 15.7 12 21 12 21Z" fill="var(--deco1,#ff4d8d)"/><ellipse cx="8" cy="9.5" rx="1.6" ry="1" fill="#fff" opacity=".7"/></svg>',
  star:'<svg viewBox="0 0 24 24"><polygon points="12,1.5 15,8.6 22.6,9.2 16.8,14.2 18.6,21.6 12,17.6 5.4,21.6 7.2,14.2 1.4,9.2 9,8.6" fill="var(--deco1,#ffd84d)" stroke="var(--deco2,#ff9f1c)" stroke-width=".8"/></svg>',
  crown:'<svg viewBox="0 0 24 24"><path d="M2 19 3.5 6.5 8.5 11 12 3.5 15.5 11l5-4.5L22 19Z" fill="var(--deco1,#f7c948)" stroke="#a86b10" stroke-width="1"/><rect x="2" y="19" width="20" height="2.6" rx="1" fill="var(--deco2,#e0a92e)"/><circle cx="12" cy="14" r="1.8" fill="#ff4d6d"/><circle cx="6.8" cy="15" r="1.2" fill="#5fc9ff"/><circle cx="17.2" cy="15" r="1.2" fill="#5fc9ff"/></svg>',
  bolt:'<svg viewBox="0 0 24 24"><polygon points="13,1 4,14 11,14 9,23 20,9 13,9" fill="var(--deco1,#ffe14d)" stroke="var(--deco2,#ff8a00)" stroke-width="1"/></svg>',
  planet:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6.5" fill="var(--deco1,var(--p2,#ff6ad5))"/><ellipse cx="12" cy="12" rx="11" ry="3.4" fill="none" stroke="#fff" stroke-width="1.5" transform="rotate(-22 12 12)"/></svg>',
  moon:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#e4e9ff"/><circle cx="9" cy="9" r="2" fill="#c3cbef"/><circle cx="15" cy="15" r="1.4" fill="#c3cbef"/></svg>',
  ear:'<svg viewBox="0 0 24 24"><polygon points="1,23 12,1 23,23" fill="#2b2e38" stroke="#ffffff40"/><polygon points="7,21 12,9 17,21" fill="var(--deco1,#ff9ec7)"/></svg>',
  bulb:'<svg viewBox="0 0 24 24"><rect x="9" y="1" width="6" height="6" rx="1.6" fill="#2f5f46"/><path d="M12 6c4 3 6 6.4 6 10a6 6 0 0 1-12 0c0-3.6 2-7 6-10Z" fill="var(--petal,#ffd84d)"/><ellipse cx="9.6" cy="14.5" rx="1.3" ry="2.6" fill="#fff" opacity=".65"/></svg>',
  hat:'<svg viewBox="0 0 24 24"><path d="M3.5 18C4 9 8 3.5 14 3.5c4 0 6.5 2.5 7 7l-2.5.8c-.8-1.6-1.6-2.3-2.7-2.5 1.6 2.6 2.5 5.6 2.7 9.2Z" fill="#e5354b"/><rect x="1.5" y="16.5" width="19" height="5" rx="2.5" fill="#fff"/><circle cx="20" cy="12.5" r="2.7" fill="#fff"/></svg>',
  flake:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round"><path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9.5 3.8 12 6.3l2.5-2.5M9.5 20.2l2.5-2.5 2.5 2.5M4 10.6l3.4-.9-.9-3.4M20 13.4l-3.4.9.9 3.4M20 10.6l-3.4-.9.9-3.4M4 13.4l3.4.9-.9 3.4"/></svg>',
  rose:'<svg viewBox="0 0 24 24"><path d="M3 15c3-1 6 0 8 4-4 1.5-7 0-8-4ZM21 15c-3-1-6 0-8 4 4 1.5 7 0 8-4Z" fill="#3f9e57"/><circle cx="12" cy="10.5" r="8" fill="#e0264f"/><path d="M12 4.5c4 0 6 2.5 6 5.5s-2.5 5-5.5 5S8 13 8 10.8 9.6 7.5 12 7.5s3.4 1.3 3.4 2.9-1.1 2.3-2.5 2.3" fill="none" stroke="#ff8fa8" stroke-width="1.5" stroke-linecap="round"/></svg>',
  letter:'<svg viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14.5" rx="2.5" fill="#fff1f4"/><path d="m3 7 9 7 9-7" fill="none" stroke="#ffb0c4" stroke-width="1.5"/><path d="M12 16.5s-3.6-2.2-3.6-4.6a2 2 0 0 1 3.6-1.2 2 2 0 0 1 3.6 1.2c0 2.4-3.6 4.6-3.6 4.6Z" fill="#ff3d6e"/></svg>',
  pumpkin:'<svg viewBox="0 0 24 24"><path d="M12 6c0-2 .8-3.6 2.6-4.4" fill="none" stroke="#4d8f3b" stroke-width="2" stroke-linecap="round"/><ellipse cx="6.8" cy="13.5" rx="5.3" ry="7.5" fill="#e8720c"/><ellipse cx="17.2" cy="13.5" rx="5.3" ry="7.5" fill="#e8720c"/><ellipse cx="12" cy="13.5" rx="5.5" ry="8" fill="#ff8f24"/><path d="m6 12.5 2-3.5 2.2 3.5ZM13.8 12.5 16 9l2 3.5ZM5.5 15c4 2 9 2 13 0-1 3.6-3.6 5-6.5 5s-5.5-1.4-6.5-5Z" fill="#3a1606"/></svg>',
  bat:'<svg viewBox="0 0 24 24"><path d="M12 9.5c.5 0 .9-.2 1.2-.6L14.2 7l.7 2.6C17 9 19.5 7.5 21 5.5c1.5 3 2 6 1.5 9-1.5-1.2-3-1.3-4.3-.3-1.2-.9-2.5-.7-3.5.7-.6 1.6-1.5 2.8-2.7 3.6-1.2-.8-2.1-2-2.7-3.6-1-1.4-2.3-1.6-3.5-.7-1.3-1-2.8-.9-4.3.3C1 11.5 1.5 8.5 3 5.5 4.5 7.5 7 9 9.1 9.6L9.8 7l1 1.9c.3.4.7.6 1.2.6Z" fill="var(--petal,#2a1747)"/></svg>',
  ghost:'<svg viewBox="0 0 24 24"><path d="M12 2a8 8 0 0 0-8 8v11l2.7-2 2.6 2 2.7-2 2.7 2 2.6-2 2.7 2V10a8 8 0 0 0-8-8Z" fill="#f3f0ff"/><circle cx="9" cy="10" r="1.5" fill="#2a1747"/><circle cx="15" cy="10" r="1.5" fill="#2a1747"/><ellipse cx="12" cy="14" rx="1.6" ry="2" fill="#2a1747"/></svg>',
  horn:'<svg viewBox="0 0 24 24"><path d="M5 23C5 13 11 6 21 1c-3 7-5 13-4 22Z" fill="var(--deco1,#e3303c)"/><path d="M8 21c1-6 4-11 9-15" stroke="#ff8088" stroke-width="1.2" fill="none"/></svg>'
};
const around=(from,to,step,make)=>{const list=[];for(let a=from;a<=to;a+=step)list.push(make(a,list.length));return list;};
const decorations={
  flowers:[...around(120,240,20,(a,i)=>[a,i%2?20:28,i%3===1?'leaf':'flower',a+90,['#ffb3d1','#ffffff','#c9a7ff'][i%3]]),[30,22,'flower',0,'#ffb3d1'],[52,15,'leaf',140]],
  sakura:around(0,315,45,(a,i)=>[a,i%2?15:21,'flower',a,i%2?'#ffd6e7':'#ff9fc4']),
  diamonds:around(0,315,45,(a,i)=>[a,i%2?13:19,'diamond',0]),
  hearts:around(0,300,60,(a,i)=>[a,i%2?16:22,'heart',0]),
  stars:around(0,324,36,(a,i)=>[a,i%2?11:17,'star',a]),
  crown:[[-14,46,'crown',-14]],
  lightning:[[40,26,'bolt',25],[140,22,'bolt',160],[220,26,'bolt',200],[320,22,'bolt',-25]],
  orbit:[[0,22,'planet',0],[180,13,'moon',0]],
  cat:[[-38,40,'ear',-24,null,55],[38,40,'ear',24,null,55]],
  newyear:[...around(60,330,30,(a,i)=>[a,16,'bulb',a+180,['#ffd84d','#ff5468','#5fc9ff','#5fe08a'][i%4]]),[24,50,'hat',24,null,52]],
  valentine:[...around(110,250,28,(a,i)=>[a,i%2?20:27,i%2?'heart':'rose',0]),[38,19,'heart',18],[-38,14,'heart',-18]],
  halloween:[[180,38,'pumpkin',0],[142,21,'pumpkin',-14],[218,21,'pumpkin',14],[48,32,'bat',18,'#8a5bff'],[-48,32,'bat',-18,'#8a5bff'],[0,20,'bat',0,'#b48cff']],
  horns:[[-34,34,'horn',-14,null,56,true],[34,34,'horn',14,null,56]]
};
const behind=new Set(['cat','horns']);
function decoLayer(ring,own) {
  if(ring==='halo')return '<span class="avatar-deco deco-halo" aria-hidden="true"><b></b></span>';
  const items=decorations[ring];
  if(!items)return '';
  return '<span class="avatar-deco deco-'+ring+(behind.has(ring)?' behind':'')+'" aria-hidden="true">'+items.map(([angle,size,shape,turn=0,petal,radius=50,flip],index)=>{
    const rad=angle*Math.PI/180;
    const left=(50+radius*Math.sin(rad)).toFixed(1), top=(50-radius*Math.cos(rad)).toFixed(1);
    const tint=own && petal?own[index%2]:petal;
    return '<i style="left:'+left+'%;top:'+top+'%;width:'+size+'%;--turn:'+turn+'deg;--i:'+index+(tint?';--petal:'+tint:'')+(flip?';--flip:-1':'')+'">'+shapes[shape]+'</i>';
  }).join('')+'</span>';
}
// Avatar with the Premium frame; the inner span is the one that gets the picture.
export function avatarFrame(look,classes='listener-avatar') {
  const ring=look && look.ring!=='none'?look.ring:'';
  const own=ring && look.ringColors?look.ringColors:null;
  const vars=look?' style="--p1:'+look.colors[0]+';--p2:'+look.colors[1]+(own?';--rc1:'+own[0]+';--rc2:'+own[1]+';--deco1:'+own[0]+';--deco2:'+own[1]:'')+'"':'';
  return '<span class="avatar-frame'+(ring?' frame-'+ring:'')+'"'+vars+'><span class="'+classes+(ring?' ring ring-'+ring:'')+(own?' ring-custom':'')+'" aria-hidden="true"></span>'+decoLayer(ring,own)+'</span>';
}
// Leaderboard rows of Premium people get their colours and effect.
export function rowLook(person) {
  const look=activeLook(person);
  return painted(look)?{cls:' premium-row'+(look.neon?' look-neon':''),vars:colorVars(look),fx:effectLayer(look.effect,true)}:{cls:'',vars:'',fx:''};
}

// Particles are placed by index, so the layout is the same on every visit.
const counts={sparkles:16,snow:26,hearts:12,stars:28,sakura:16,newyear:18,valentine:14,halloween:13};
// Сезонные частицы — картинки.
const pictures={newyear:['flake'],valentine:['heart','letter','rose'],halloween:['bat','ghost','bat','pumpkin']};
export function effectLayer(effect,compact=false) {
  if(!effect || effect==='none')return '';
  const count=Math.ceil((counts[effect]||0)*(compact?.5:1));
  let particles='';
  for(let index=0;index<count;index++) {
    const x=(index*37+11)%100, y=(index*53+7)%100;
    const duration=(effect==='snow'?6:effect==='sakura'?8:effect==='hearts'?6.5:pictures[effect]?8:3)+(index*7%5)*.7;
    const delay=-((index*1.37)%duration).toFixed(2);
    const size=.6+(index*13%7)/10;
    particles+='<i style="--x:'+x+'%;--y:'+y+'%;--d:'+duration.toFixed(2)+'s;--delay:'+delay+'s;--s:'+size.toFixed(2)+'"'+(pictures[effect]?' class="p-'+pictures[effect][index%pictures[effect].length]+'">'+shapes[pictures[effect][index%pictures[effect].length]]:'>')+'</i>';
  }
  if(effect==='stars')particles+='<b class="shooting"></b>';
  if(effect==='newyear')particles+='<b></b><b></b><b></b>';
  if(effect==='aurora')particles='<b></b><b></b><b></b>';
  return '<div class="premium-fx fx-'+effect+'" aria-hidden="true">'+particles+'</div>';
}
export function lookClasses(look) {
  return painted(look)?' premium-look'+(look.neon?' look-neon':''):'';
}

// Коробка с бантом: одинаковый значок на всех кнопках подарка.
export const giftIcon='<svg class="gift-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="8" width="17" height="4.2" rx="1.4"/><path d="M5.2 12.2V19a1.8 1.8 0 0 0 1.8 1.8h10a1.8 1.8 0 0 0 1.8-1.8v-6.8M12 8v12.8M12 8S10.9 3.3 8.3 3.3a2.3 2.3 0 0 0 0 4.7ZM12 8s1.1-4.7 3.7-4.7a2.3 2.3 0 0 1 0 4.7Z"/></svg>';
// Разовые покупки одним рядом: в профиле и на странице Premium.
export const shopButtons=icon=>'<div class="shop-row">'+[['gift',giftIcon,'Подарить другу','Premium или набор'],['season',icon('sparkles'),'Сезонные наборы','Рамка и эффект за $1'],['support',cup,'Задонатить','Любая сумма и значок']].map(([id,glyph,title,note])=>
  '<button type="button" data-action="shop" data-id="'+id+'"><span class="shop-row-icon">'+glyph+'</span><span><b>'+title+'</b><small>'+note+'</small></span>'+icon('chevron-right')+'</button>').join('')+'</div>';

const money=(cents,currency='usd')=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:currency.toUpperCase(),minimumFractionDigits:cents%100?2:0}).format(cents/100);
const dateText=time=>new Date(time).toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'});
const checkoutErrors={payments_not_configured:'Оплата ещё не подключена. Загляни чуть позже.',already_subscribed:'У тебя уже есть активная подписка.',
  checkout_failed:'Платёжная система не ответила. Попробуй ещё раз.',no_subscription:'Подписка не найдена.',portal_failed:'Не удалось открыть управление подпиской.'};

export function createPremiumViews({page,session,icon,escape,go,toast,head}) {
  const features=[
    ['gem','Значок Premium','Красивый кристалл возле ника — в профиле, в поиске и в таблице лидеров.'],
    ['palette','Цвета профиля','Градиент из двух цветов, как в Nitro: готовые палитры или свои.'],
    ['sparkles','Эффекты профиля','Искры, снег, сердечки, звёзды, северное сияние и сакура плюс неоновая обводка — в профиле и в таблице лидеров.'],
    ['person','Рамки аватарки','17 рамок: цветочки, алмазики, корона, кошачьи ушки, нимб, рожки, молнии, орбита и другие — видно и в таблице лидеров.'],
    ['activity','Стиль имени','Градиент, свечение или переливающаяся радуга — и в таблице лидеров тоже.'],
    ['settings','Эксклюзивные темы','Темы плеера «Нитро», «Голограмма» и «Чистое золото».'],
    ['palette','Перекрась весь Seele','Свои цвета для фона, панелей, дока, текста и кнопок — 10 готовых палитр или свои.'],
    ['music','Цвет плеера','Покрась сам плеер в любой цвет или градиент, добавь свечение.'],
    ['activity','Статистика автора','Сколько людей слушает твои треки: по дням и по каждой песне.'],
    ['audio','Свои треки','Публикуй свою музыку в Seele. Треки хранятся, пока действует подписка.']
  ];
  const gem='<span class="premium-badge big" aria-hidden="true"></span>';
  let waiting=0;

  async function premiumPage(options={}) {
    page.innerHTML='<p class="page-status" id="premium-load" role="status">Загружаем Premium…</p>';
    let state,profile;
    try {[state,profile]=await Promise.all([session.premium(),session.getProfile()]);}
    catch {const load=page.querySelector('#premium-load');if(load)load.textContent='Не удалось загрузить Premium. Открой страницу ещё раз.';return;}
    if(!page.querySelector('#premium-load'))return;
    const {month,year}=state.prices;
    const monthly=money(Math.round(year.amount/12),year.currency);
    const preview={...profile,premium:true,style:activeLook(profile)||defaultStyle};
    const active=state.active, subscribed=active&&(state.renews||state.ending);
    const status=active?
      '<div class="premium-status">'+icon('heart')+'<div><b>Premium активен</b><span>'+
        (state.source==='admin'?'Подарок до '+dateText(state.until):(state.ending?'Подписка отменена, списаний больше не будет. ':'')+(state.renews?'Продлится ':'Действует до ')+dateText(state.until))+'</span></div>'+
        (state.manageable?'<button class="outline-button" type="button" id="premium-manage">Управлять подпиской</button>':'')+
        '<button class="primary-button" type="button" id="premium-customize">'+icon('sparkles')+'Настроить профиль</button></div>':'';
    const plan=(key,title,price,period,extra)=>'<article class="premium-plan'+(key==='year'?' best':'')+'">'+
      (key==='year'?'<span class="premium-saving">на '+year.saving+'% выгоднее</span>':'')+
      '<h3>'+title+'</h3><p class="premium-price"><b>'+price+'</b><span>'+period+'</span></p>'+extra+
      '<button class="'+(key==='year'?'primary-button':'outline-button')+' premium-buy" type="button" data-plan="'+key+'"'+(state.ready&&!subscribed?'':' disabled')+'>'+
      (subscribed?'Уже оформлено':active?'Продлить':'Оформить')+'</button></article>';
    page.innerHTML='<section class="premium-hero"'+colorVars(preview.style)+'>'+effectLayer('sparkles')+
      '<div class="premium-hero-text">'+gem+'<h1>Seele Premium</h1><p>Сделай профиль заметным: цвета и эффекты как в Nitro, значок возле ника и эксклюзивные темы плеера.</p></div>'+
      '<div class="premium-hero-card">'+miniCard(preview)+'</div></section>'+status+
      '<section class="premium-plans" aria-label="Тарифы">'+
      plan('month','Месяц',money(month.amount,month.currency),'в месяц','<p class="premium-note">Отмена в любой момент</p>')+
      plan('year','Год',money(year.amount,year.currency),'в год','<p class="premium-note">Всего '+monthly+' в месяц</p>')+'</section>'+
      (state.ready?'':'<p class="premium-wait">Оплата скоро появится — подписку пока может выдать только владелец сайта.</p>')+
      '<a class="premium-russia" href="https://t.me/seele_manager" target="_blank" rel="noopener noreferrer">'+
        '<span class="premium-russia-flag" aria-hidden="true"></span><span><b>Ты из России?</b> Stripe не принимает карты российских банков. '+
        'Напиши нашему менеджеру в Telegram — <u>@seele_manager</u>, и он поможет купить подписку.</span>'+icon('chevron-right')+'</a>'+
      '<p class="premium-message listener-status" role="status"></p>'+shopButtons(icon)+
      '<section class="premium-features"><h2>Что входит</h2><div class="premium-feature-grid">'+features.map(([glyph,title,text])=>
        '<article>'+icon(glyph)+'<h3>'+title+'</h3><p>'+text+'</p></article>').join('')+'</div></section>'+
      '<p class="premium-fine">Premium — это оформление, публикация своих треков и их статистика. Слушать музыку, искать и всё остальное можно бесплатно. '+
      'Оплата проходит через Stripe, подписка включается автоматически сразу после оплаты. Из России — через менеджера в Telegram @seele_manager.</p>';
    fillMini(page.querySelector('.premium-hero-card'),preview);
    const message=page.querySelector('.premium-message');
    page.querySelectorAll('.premium-buy').forEach(button=>button.addEventListener('click',async()=>{
      button.disabled=true;message.textContent='Открываем оплату…';message.classList.remove('error');
      try {
        const {url}=await session.checkout(button.dataset.plan);
        if(!/^https:\/\/checkout\.stripe\.com\//.test(url))throw new Error('checkout_failed');
        location.assign(url);
      } catch(error) {
        message.textContent=checkoutErrors[error.message]||'Не удалось открыть оплату. Попробуй ещё раз.';message.classList.add('error');button.disabled=false;
      }
    }));
    page.querySelector('#premium-manage')?.addEventListener('click',async event=>{
      event.currentTarget.disabled=true;
      try {
        const {url}=await session.portal();
        if(!/^https:\/\/billing\.stripe\.com\//.test(url))throw new Error('portal_failed');
        location.assign(url);
      } catch(error) {message.textContent=checkoutErrors[error.message]||checkoutErrors.portal_failed;message.classList.add('error');event.target.disabled=false;}
    });
    page.querySelector('#premium-customize')?.addEventListener('click',()=>{go('profile');setTimeout(()=>document.querySelector('#person-edit')?.click(),400);});
    // Back from Stripe: the payment confirmation can take a few seconds to arrive.
    if(options.returned && !active) {
      const round=++waiting;
      message.textContent='Ждём подтверждение оплаты…';
      for(let attempt=0;attempt<15 && round===waiting;attempt++) {
        await new Promise(done=>setTimeout(done,2000));
        if(round!==waiting || !page.querySelector('.premium-plans'))return;
        const next=await session.premium().catch(()=>null);
        if(next?.active){waiting++;toast?.('Premium включён! Настрой свой профиль ✦');premiumPage();return;}
      }
      if(round===waiting && page.querySelector('.premium-plans'))message.textContent='Оплата ещё обрабатывается. Обнови страницу через минуту.';
    }
  }

  // Small profile card used for previews.
  function miniCard(person) {
    const look=activeLook(person);
    return '<div class="premium-mini'+lookClasses(look)+'"'+colorVars(look)+'>'+effectLayer(look?.effect)+
      '<div class="premium-mini-banner"></div>'+avatarFrame(look)+
      '<span class="premium-mini-row"><b class="premium-mini-name'+(look&&look.name!=='plain'?' premium-name name-'+look.name:'')+'">'+escape(person.nickname||'Ты')+'</b>'+badge(person)+'</span>'+
      (person.handle?'<small>@'+escape(person.handle)+'</small>':'')+'</div>';
  }
  function fillMini(holder,person) {
    const spot=holder?.querySelector('.premium-mini .listener-avatar');
    if(!spot)return;
    const path=person.avatar;
    if(path && (/^\/api\/profile\/avatar\/[0-9a-f-]{36}$/.test(path) || path.startsWith('data:image/jpeg;base64,'))) {
      const image=new Image();image.alt='';image.src=path;spot.replaceChildren(image);
    } else spot.innerHTML=icon('person');
  }

  // Premium block in the profile editor. Returns a getter for the chosen look (undefined = unchanged).
  // Сезонные наборы — внизу Premium-оформления, за линией с названием: купленные можно надеть, остальные серые и ведут в магазин.
  function seasonBox(profile) {
    const owned=new Set(profile.sets||[]), ids=Object.keys(seasons).sort((a,b)=>owned.has(b)-owned.has(a));
    const row=(part,title,none)=>{
      const on=season(profile.season?.[part]);
      const chip=(id,label)=>'<button type="button" class="chip season-part'+(id===on?' active':'')+'" data-season="'+id+'" data-part="'+part+'" aria-pressed="'+(id===on)+'">'+label+'</button>';
      return '<span class="premium-label">'+title+'</span><div class="premium-chips">'+(owned.size && !profile.premium?chip('',none):'')+ids.map(id=>owned.has(id)?
        chip(id,seasons[id].name+'<small>Куплено</small>'):
        '<button type="button" class="chip season-off" data-action="shop" data-id="season">'+seasons[id].name+'<small>Не куплено</small></button>').join('')+'</div>';
    };
    return '<div class="season-box"><h3>Сезонные наборы</h3>'+(profile.premium?row('colors','Цвета профиля',''):'')+row('effect','Эффект профиля',effectNames.none)+row('ring','Рамка аватарки',ringNames.none)+'</div>';
  }
  const chips=(group,names,current)=>'<div class="premium-chips" data-group="'+group+'">'+Object.entries(names).map(([key,label])=>
    '<button type="button" class="chip'+(key===current?' active':'')+'" data-value="'+key+'" aria-pressed="'+(key===current)+'">'+label+'</button>').join('')+'</div>';
  const chosen=(profile,group,own)=>season(profile.season?.[group])?'':own;
  // Цвет значка поддержки — у всех, кто поддержал, Premium не нужен.
  const supportColors=[['Голубой',''],['Розовый','#ff5c9a'],['Красный','#f0364a'],['Оранжевый','#ff8a1f'],['Золотой','#f2c230'],['Зелёный','#22b573'],['Фиолетовый','#8a5bff'],['Чёрный','#23262e'],['Белый','#f4f6fa']];
  const supportEditor=profile=>profile.supporter?'<section class="support-editor"><h3><span data-support-icon>'+badgeIcon('support',0,profile.supporterColor)+'</span>Цвет значка поддержки</h3><div class="premium-swatches">'+
    supportColors.map(([label,color])=>'<button type="button" class="premium-swatch" data-support="'+color+'" title="'+label+'" aria-label="'+label+'" aria-pressed="'+((profile.supporterColor||'')===color)+'" style="--a:'+(color||'#7fd6ff')+';--b:'+(color||'#2f7bff')+'"></button>').join('')+
    '<label class="premium-color" title="Свой цвет"><input type="color" value="'+(profile.supporterColor||'#2f7bff')+'" aria-label="Свой цвет"></label></div></section>':'';
  const editorSection=profile=>supportEditor(profile)+lookSection(profile);
  function lookSection(profile) {
    if(!profile.premium) {
      return '<section class="premium-editor">'+(profile.sets?.length?'<div class="premium-editor-preview"></div>':'')+'<div class="look-locked">'+gem+'<div><b>Цвета, эффекты и рамка профиля</b><span>Доступно с Seele Premium — от $2 в месяц.</span></div>'+
        '<button type="button" class="primary-button" id="premium-open">Открыть Premium</button></div>'+seasonBox(profile)+'</section>';
    }
    const look=cleanLook(profile.style)||defaultStyle;
    return '<section class="premium-editor"><h3>'+gem+'Premium-оформление</h3>'+
      '<div class="premium-editor-preview"></div>'+
      '<span class="premium-label">Цвета профиля</span><div class="premium-swatches">'+colorPresets.map(([label,[a,b]])=>
        '<button type="button" class="premium-swatch" data-colors="'+a+','+b+'" title="'+label+'" aria-label="'+label+'" style="--a:'+a+';--b:'+b+'"></button>').join('')+
      '<label class="premium-color" title="Основной цвет"><input type="color" id="premium-c1" value="'+look.colors[0]+'" aria-label="Основной цвет"></label>'+
      '<label class="premium-color" title="Акцент"><input type="color" id="premium-c2" value="'+look.colors[1]+'" aria-label="Цвет акцента"></label></div>'+
      '<span class="premium-label">Эффект профиля</span>'+chips('effect',effectNames,chosen(profile,'effect',look.effect))+
      '<button type="button" class="premium-neon-switch" id="premium-neon" role="switch" aria-checked="'+look.neon+'"><span class="neon-sample">Неоновая обводка</span>'+
      '<small>Переливающаяся светящаяся рамка вокруг профиля — работает вместе с любым эффектом</small><span class="toggle'+(look.neon?' on':'')+'" aria-hidden="true"></span></button>'+
      '<span class="premium-label">Рамка аватарки</span>'+chips('ring',ringNames,chosen(profile,'ring',look.ring))+
      '<span class="premium-label">Цвет рамки</span><div class="premium-swatches ring-swatches">'+
      '<button type="button" class="ring-default'+(look.ringColors?'':' active')+'" data-ring-colors="">Стандартный</button>'+
      '<button type="button" class="ring-default ring-profile" data-ring-colors="profile">Цвета профиля</button>'+
      colorPresets.map(([label,[a,b]])=>'<button type="button" class="premium-swatch'+(look.ringColors&&look.ringColors[0]===a&&look.ringColors[1]===b?' active':'')+
        '" data-ring-colors="'+a+','+b+'" title="'+label+'" aria-label="Рамка: '+label+'" style="--a:'+a+';--b:'+b+'"></button>').join('')+
      '<label class="premium-color" title="Цвет рамки 1"><input type="color" id="ring-c1" value="'+(look.ringColors?.[0]||look.colors[0])+'" aria-label="Цвет рамки 1"></label>'+
      '<label class="premium-color" title="Цвет рамки 2"><input type="color" id="ring-c2" value="'+(look.ringColors?.[1]||look.colors[1])+'" aria-label="Цвет рамки 2"></label></div>'+
      '<span class="premium-label">Стиль имени</span>'+chips('name',nameStyles,look.name)+
      '<button type="button" class="text-button" id="premium-reset">Сбросить оформление</button>'+seasonBox(profile)+'</section>';
  }
  function bindEditor(form,profile,live) {
    const section=form.querySelector('.support-editor');
    let color;
    if(section) {
      const input=section.querySelector('input'), swatches=[...section.querySelectorAll('[data-support]')];
      const choose=value=>{
        color=value;
        section.querySelector('[data-support-icon]').innerHTML=badgeIcon('support',0,value);
        for(const swatch of swatches)swatch.setAttribute('aria-pressed',String(swatch.dataset.support===value));
      };
      input.addEventListener('input',()=>choose(input.value));
      for(const swatch of swatches)swatch.addEventListener('click',()=>{choose(swatch.dataset.support);form.dispatchEvent(new Event('input'));});
    }
    const chosenLook=bindLook(form,profile,()=>({...live(),...(color===undefined?{}:{supporterColor:color})}));
    return ()=>({...chosenLook(),...(color===undefined?{}:{supporterColor:color})});
  }
  function bindLook(form,profile,live) {
    form.querySelector('#premium-open')?.addEventListener('click',()=>{form.closest('dialog')?.close();go('premium');});
    if(!profile.premium && !profile.sets?.length)return ()=>({});
    let look=cleanLook(profile.style)||{...defaultStyle};
    let touched=false, worn=null;
    const previews=form.querySelectorAll('.premium-editor-preview');
    const draw=()=>{
      const person={...profile,...live(),...(profile.premium?{style:look}:{}),season:worn||profile.season};
      for(const preview of previews){preview.innerHTML=miniCard(person);fillMini(preview,person);}
    };
    // Свой цвет снимает цвета набора: сами они не стираются, их можно вернуть.
    const ownColors=colors=>{worn={...(worn||profile.season),colors:''};set({colors});markChosen();};
    const set=next=>{look={...look,...next};touched=true;draw();};
    // Отмечает выбранное сразу в обоих блоках: сезонное и обычное не бывают включены вместе.
    const markChosen=()=>{
      const on=worn||profile.season||{};
      form.querySelectorAll('.season-part').forEach(button=>{
        const active=season(on[button.dataset.part])===button.dataset.season;
        button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));
      });
      form.querySelectorAll('.premium-chips[data-group]').forEach(group=>group.querySelectorAll('.chip').forEach(chip=>{
        const active=!season(on[group.dataset.group]) && chip.dataset.value===look[group.dataset.group];
        chip.classList.toggle('active',active);chip.setAttribute('aria-pressed',String(active));
      }));
    };
    form.querySelectorAll('.premium-chips[data-group]').forEach(group=>group.addEventListener('click',event=>{
      const chip=event.target.closest('[data-value]');
      if(!chip)return;
      // Сезонное лежит отдельно от Premium-оформления: обычный выбор его снимает, а сам не стирается.
      const part=group.dataset.group;
      if(part!=='name')worn={...(worn||profile.season),[part]:''};
      set({[part]:chip.dataset.value});
      markChosen();
    }));
    form.querySelectorAll('.season-part').forEach(button=>button.addEventListener('click',()=>{
      const {season:id,part}=button.dataset;
      worn={...(worn||profile.season),[part]:button.getAttribute('aria-pressed')==='true'?'':id};
      markChosen();draw();
    }));
    if(!profile.premium) {
      form.addEventListener('input',draw);
      draw();
      return ()=>worn?{season:worn}:{};
    }
    const r1=form.querySelector('#ring-c1'),r2=form.querySelector('#ring-c2');
    const ringButtons=[...form.querySelectorAll('[data-ring-colors]')];
    const markRing=chosen=>ringButtons.forEach(button=>button.classList.toggle('active',button===chosen));
    ringButtons.forEach(button=>button.addEventListener('click',()=>{
      const value=button.dataset.ringColors;
      const colors=value==='profile'?[...look.colors]:value?value.split(','):null;
      if(colors){r1.value=colors[0];r2.value=colors[1];}
      markRing(button);set({ringColors:colors});
    }));
    for(const input of [r1,r2])input.addEventListener('input',()=>{markRing(null);set({ringColors:[r1.value,r2.value]});});
    const c1=form.querySelector('#premium-c1'),c2=form.querySelector('#premium-c2');
    form.querySelectorAll('.premium-swatch[data-colors]').forEach(swatch=>swatch.addEventListener('click',()=>{
      const colors=swatch.dataset.colors.split(',');
      c1.value=colors[0];c2.value=colors[1];ownColors(colors);
    }));
    for(const input of [c1,c2])input.addEventListener('input',()=>ownColors([c1.value,c2.value]));
    const neon=form.querySelector('#premium-neon');
    const showNeon=()=>{neon.setAttribute('aria-checked',String(look.neon));neon.querySelector('.toggle').classList.toggle('on',look.neon);};
    neon.addEventListener('click',()=>{set({neon:!look.neon});showNeon();});
    form.querySelector('#premium-reset').addEventListener('click',()=>{
      look={colors:[...defaultStyle.colors],effect:'none',ring:'none',name:'plain',neon:false,ringColors:null};
      worn={effect:'',ring:'',colors:''};
      markRing(ringButtons[0]);
      showNeon();
      c1.value=look.colors[0];c2.value=look.colors[1];
      markChosen();
      touched=true;draw();
    });
    form.addEventListener('input',event=>{if(!event.target.closest?.('.premium-editor'))draw();});
    draw();
    return ()=>({...(touched?{style:look}:{}),...(worn?{season:worn}:{})});
  }

  // Owner tools on someone's profile.
  function adminBlock(person) {
    return '<section class="listener-card premium-admin"><h2>'+gem+'Управление</h2><p>'+
      (person.premium?'У пользователя есть Premium'+(person.premiumUntil?' до '+dateText(person.premiumUntil):'.'):'У пользователя нет Premium.')+'</p>'+
      '<form class="premium-owner-form premium-admin-form">'+termFields()+'<button class="primary-button" type="submit">Выдать</button></form>'+
      '<p class="listener-status" role="status"></p><h3>Часы и Premium</h3><div data-person-tools></div></section>';
  }
  function bindAdmin(key,reload,person) {
    const block=page.querySelector('.premium-admin');
    if(!block)return;
    const out=block.querySelector('.listener-status'), form=block.querySelector('form');
    bindTerm(form);
    if(person)block.querySelector('[data-person-tools]').append(peopleTools({...person,id:key},{hours:session.grantListening,premium:session.grantPremium},
      {changed:now=>{if(person.premium!==now.premium)setTimeout(reload,1500);}}));
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const term=readTerm(form);
      if(term.error){out.textContent=term.error;out.classList.add('error');return;}
      const button=form.querySelector('[type="submit"]');
      button.disabled=true;out.textContent='Выдаём…';out.classList.remove('error');
      try {
        const result=await session.grantPremium(key,term.days);
        toast?.(term.forever?'Premium выдан'+' навсегда.':'Premium выдан до'+' '+dateText(result.until));
        reload();
      } catch {out.textContent='Не получилось. Попробуй ещё раз.';out.classList.add('error');button.disabled=false;}
    });
  }
  // Поле срока: число + дни/недели/месяцы/годы или «Навсегда» (общее для профиля и панели владельца).
  function termFields() {
    return '<input class="field grant-amount" type="number" min="1" max="3650" step="1" value="30" aria-label="Срок" required>'+
      '<select class="field grant-unit" aria-label="Единица срока"><option value="1" selected>дней</option><option value="7">недель</option>'+
      '<option value="30">месяцев</option><option value="365">лет</option><option value="forever">Навсегда</option></select>';
  }
  function bindTerm(form) {
    const amount=form.querySelector('.grant-amount'), unit=form.querySelector('.grant-unit');
    const sync=()=>{const forever=unit.value==='forever';amount.hidden=forever;amount.required=!forever;};
    unit.addEventListener('change',sync);
    return sync;
  }
  function readTerm(form) {
    const unit=form.querySelector('.grant-unit').value, amount=Number(form.querySelector('.grant-amount').value);
    if(unit==='forever')return {days:3650,forever:true};
    if(!Number.isInteger(amount) || amount<1)return {error:'Впиши срок целым числом, например 2.'};
    const days=amount*Number(unit);
    if(days>3650)return {error:'Максимум — 10 лет. Для бессрочного выбери «Навсегда».'};
    return {days,forever:false};
  }
  // Owner panel in my profile: give Premium by @nickname and see who has it.
  const grantErrors={not_found:'Такого пользователя нет. Проверь @юзернейм.',invalid_days:'Выбери срок.',forbidden:'Выдавать Premium может только владелец.'};
  function ownerPanel() {
    return '<section class="listener-card premium-owner"><h2>'+gem+'Панель владельца</h2>'+
      '<div data-winter-control><h3>Зимняя тема</h3><button class="outline-button" type="button" disabled>Загружаем…</button>'+
      '<p class="listener-status" role="status" hidden></p></div>'+
      '<h3>Пользователи</h3><div class="owner-stats" role="status">Загружаем…</div>'+
      '<h3>Найти человека</h3><p class="owner-stats-note">Здесь можно забрать или выдать часы и забрать Premium.</p><div data-people-admin></div>'+
      '<h3>Выдать Premium</h3>'+
      '<form class="premium-owner-form"><input class="field" id="grant-person" placeholder="@юзернейм" autocomplete="off" spellcheck="false" autocapitalize="none" maxlength="40" aria-label="Никнейм" required>'+
      termFields()+
      '<button class="primary-button" type="submit">Выдать</button></form><p class="listener-status" role="status"></p>'+
      '<h3>Выдать Premium всем</h3><form class="premium-owner-form" data-premium-bulk>'+
      '<input class="field grant-amount" type="number" name="days" min="1" max="3650" step="1" value="30" aria-label="Срок в днях" required><span class="hours-unit">дней</span>'+
      '<button class="primary-button" type="submit">Выдать всем</button><p class="listener-status" role="status"></p></form>'+
      '<h3>Часы прослушивания</h3><form class="premium-owner-form hours-form"><input class="field" id="hours-person" placeholder="@юзернейм" autocomplete="off" spellcheck="false" autocapitalize="none" maxlength="40" aria-label="Никнейм" required>'+
      '<input class="field hours-input" id="hours-amount" type="number" step="0.5" min="0.5" max="100000" value="10" aria-label="Часы" required><span class="hours-unit">ч</span>'+
      '<button class="primary-button" type="submit">Выдать</button><button class="outline-button" type="submit" value="take">Забрать</button>'+
      '<input class="field hours-reason" id="hours-reason" placeholder="Причина (человек её увидит)" autocomplete="off" maxlength="300" aria-label="Причина"></form><p class="listener-status hours-status" role="status">Можно и себе.</p>'+
      '<div class="premium-owner-head"><h3>У кого есть Premium</h3><button type="button" class="text-button" data-owner-list-toggle aria-expanded="'+!ownerListHidden()+'">'+(ownerListHidden()?'Показать':'Скрыть')+'</button></div>'+
      '<div class="premium-owner-list" role="status"'+(ownerListHidden()?' hidden':'')+'>Загружаем…</div></section>';
  }
  // Список «У кого есть Premium» можно скрыть; выбор запоминается на этом устройстве.
  function ownerListHidden() {
    try {return localStorage.getItem('seele-owner-premium-list')==='hidden';} catch {return false;}
  }
  async function fillOwnerList(box) {
    if(ownerListHidden())return;
    try {
      const {people}=await session.premiumList();
      if(!box.isConnected)return;
      box.innerHTML=people.length?'<ul>'+people.map(person=>'<li><button type="button" class="text-button" data-open="'+escape(person.key)+'"><b>'+escape(person.nickname)+'</b>'+
        (person.handle?' <small>@'+escape(person.handle)+'</small>':'')+(person.self?' <small>· Ты</small>':'')+'</button>'+
        '<span>'+(person.source==='bulk'?'Подарок до '+dateText(person.until):person.source==='admin'?(person.until-Date.now()>5*365*86400000?'Подарок навсегда':'Подарок до '+dateText(person.until)):
          (person.plan==='year'?'Год':'Месяц')+(person.renews?' · продлится ':' · до ')+dateText(person.until))+'</span>'+
        '<button type="button" class="text-button" data-remove="'+escape(person.key)+'">Забрать</button></li>').join('')+'</ul>':'Пока ни у кого нет Premium.';
    } catch {if(box.isConnected)box.textContent='Не удалось загрузить список.';}
  }
  // Статистика: сколько всего зарегистрировано и сколько сейчас в Seele (обновляется раз в 30 секунд, пока панель открыта).
  async function fillStats(box) {
    try {
      const s=await session.adminStats();
      if(!box.isConnected)return;
      const tile=(value,label,live=false)=>'<div class="owner-stat'+(live?' live':'')+'"><b>'+Number(value).toLocaleString()+'</b><span>'+label+'</span></div>';
      box.innerHTML=tile(s.total,'Всего зарегистрировано')+tile(s.online,'Сейчас в Seele',true)+tile(s.listening,'Сейчас слушают музыку',true)+
        tile(s.activeDay,'Заходили за сутки')+tile(s.activeWeek,'Заходили за неделю')+tile(s.newDay,'Новых за сутки')+tile(s.newWeek,'Новых за неделю')+
        '<p class="owner-stats-note">Ты сам не считаешься. «Сейчас» — кто был активен в последние 5 минут.</p>';
    } catch {if(box.isConnected)box.textContent='Не удалось загрузить статистику.';}
  }
  function bindOwnerPanel(reload) {
    const panel=page.querySelector('.premium-owner');
    if(!panel)return;
    bindWinterControl(panel);
    const statsBox=panel.querySelector('.owner-stats');
    fillStats(statsBox);
    const timer=setInterval(()=>{if(!statsBox.isConnected)clearInterval(timer);else if(!document.hidden)fillStats(statsBox);},30000);
    const hoursForm=panel.querySelector('.hours-form'), hoursOut=panel.querySelector('.hours-status');
    hoursForm.addEventListener('submit',async event=>{
      event.preventDefault();
      const person=hoursForm.querySelector('#hours-person').value.trim().replace(/^@/,'').toLowerCase();
      const button=event.submitter||hoursForm.querySelector('[type="submit"]'), take=button.value==='take';
      const hours=(take?-1:1)*Number(hoursForm.querySelector('#hours-amount').value);
      if(!person || !hours){hoursOut.textContent='Впиши @юзернейм и количество часов.';hoursOut.classList.add('error');return;}
      button.disabled=true;hoursOut.textContent=take?'Забираем…':'Выдаём…';hoursOut.classList.remove('error');
      try {
        const result=await session.grantListening(person,hours,take?hoursForm.querySelector('#hours-reason').value.trim():'');
        toast?.(result.nickname+': '+(hours>0?'+':'')+hours+' ч · теперь '+Math.floor(result.listeningMs/3600000)+' ч прослушивания');
        reload();
      } catch(error) {hoursOut.textContent=({...grantErrors,invalid_hours:'Впиши число часов, например 10.'})[error.message]||'Не получилось. Попробуй ещё раз.';hoursOut.classList.add('error');}
      finally {button.disabled=false;}
    });
    bindPeopleSearch(panel.querySelector('[data-people-admin]'),{open:person=>go('user',person.handle),changed:()=>fillOwnerList(list)});
    const form=panel.querySelector('#grant-person').form, out=form.nextElementSibling, list=panel.querySelector('.premium-owner-list');
    fillOwnerList(list);
    bindBulkPremium(panel,()=>fillOwnerList(list));
    panel.querySelector('[data-owner-list-toggle]')?.addEventListener('click',event=>{
      const hide=!ownerListHidden();
      try {localStorage.setItem('seele-owner-premium-list',hide?'hidden':'shown');} catch {}
      event.currentTarget.textContent=hide?'Показать':'Скрыть';
      event.currentTarget.setAttribute('aria-expanded',String(!hide));
      list.hidden=hide;
      if(!hide){list.textContent='Загружаем…';fillOwnerList(list);}
    });
    const syncAmount=bindTerm(form);
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const person=form.querySelector('#grant-person').value.trim().replace(/^@/,'').toLowerCase();
      if(!person)return;
      const term=readTerm(form);
      if(term.error){out.textContent=term.error;out.classList.add('error');return;}
      const {days,forever}=term;
      const button=form.querySelector('[type="submit"]');
      button.disabled=true;out.textContent='Выдаём…';out.classList.remove('error');
      try {
        const result=await session.grantPremium(person,days);
        toast?.('Готово: '+result.nickname+(forever?' получил Premium'+' навсегда.':' получил Premium до'+' '+dateText(result.until||Date.now()+days*86400000)));
        out.textContent='';form.reset();syncAmount();
        reload();
      } catch(error) {out.textContent=grantErrors[error.message]||'Не получилось. Попробуй ещё раз.';out.classList.add('error');}
      finally {button.disabled=false;}
    });
    list.addEventListener('click',async event=>{
      const open=event.target.closest('[data-open]');
      if(open){go('user',open.dataset.open);return;}
      const remove=event.target.closest('[data-remove]');
      if(!remove)return;
      if(!remove.dataset.sure){remove.dataset.sure='1';remove.textContent='Точно?';setTimeout(()=>{if(remove.isConnected){delete remove.dataset.sure;remove.textContent='Забрать';}},4000);return;}
      remove.disabled=true;
      try {await session.grantPremium(remove.dataset.remove,0);toast?.('Premium забран');reload();}
      catch {remove.disabled=false;toast?.('Не получилось забрать Premium');}
    });
  }
  return {premiumPage,editorSection,bindEditor,adminBlock,bindAdmin,miniCard,ownerPanel,bindOwnerPanel};
}
