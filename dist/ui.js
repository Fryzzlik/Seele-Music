import {checkedStyle} from './design.js?v=30';

export const iconPaths = {
  'shield':'<path d="M12 3 5 6v5c0 4.4 3 8.3 7 10 4-1.7 7-5.6 7-10V6Z"/><path d="m9 12 2 2 4-4"/>',
  'person':'<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  'home':'<path d="m3 10 9-7 9 7v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3Zm6 6h6"/>',
  'link':'<path d="m10 13 4-4m-6 8-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m4-2 2-2a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0" transform="translate(1 0)"/>',
  'rotate':'<path d="M3 11a9 9 0 1 1 2.7 7M3 5v6h6"/><path d="M12 8v4l3 2"/>',
  'sort':'<path d="M4 6h15M4 11h11M4 16h7m5 2 3 3 3-3m-3-7v10"/>',
  'wave':'<path d="M2 12h4l2-5 3 10 3-14 3 13 2-4h3"/>',
  'activity':'<path d="M2 12h4l3-8 4 16 3-8h6"/>',
  'search':'<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  'heart':'<path d="M20.8 4.9a5.4 5.4 0 0 0-7.6 0L12 6.1l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6L12 21l8.8-8.5a5.4 5.4 0 0 0 0-7.6Z"/>',
  'history':'<path d="M3 12a9 9 0 1 1 2.4 6.1M3 4v8h8m1-5v5l3 2"/>',
  'plus':'<path d="M12 5v14M5 12h14"/>',
  'minus':'<path d="M5 12h14"/>',
  'download':'<path d="M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  'settings':'<path d="m10 3-.6 2.3-2 .9L5.2 5l-2.1 3.6L5 10.2v2.7l-1.9 1.6 2.1 3.6 2.2-1.2 2 .9.6 2.2h4l.6-2.2 2-.9 2.2 1.2 2.1-3.6-1.9-1.6v-2.7l1.9-1.6L18.8 5l-2.2 1.2-2-.9L14 3Z"/><circle cx="12" cy="11.6" r="3"/>',
  'maximize':'<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/>',
  'chevron':'<path d="m6 9 6 6 6-6"/>',
  'chevron-right':'<path d="m9 6 6 6-6 6"/>',
  'keyboard':'<rect width="20" height="14" x="2" y="5" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M10 13h.01M14 13h.01M18 13h.01M8 16h8"/>',
  'play':'<path d="M8 5.5v13a.7.7 0 0 0 1.1.6l10-6.5a.7.7 0 0 0 0-1.2l-10-6.5a.7.7 0 0 0-1.1.6Z" fill="currentColor" stroke="none"/>',
  'pause':'<path d="M8 5v14m8-14v14" stroke-width="3.4"/>',
  'sliders':'<path d="M4 7h7m4 0h5M4 17h3m4 0h9"/><circle cx="13" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  'x':'<path d="m6 6 12 12M18 6 6 18"/>',
  'sparkles':'<path d="M10 3 8.3 8.3 3 10l5.3 1.7L10 17l1.7-5.3L17 10l-5.3-1.7L10 3Zm8 10 1 3 3 1-3 1-1 3-1-3-3-1 3-1 1-3Z"/>',
  'thumb-down':'<path d="M7 13v7H3v-7Zm0-1 4-8c.6-1.1 2-1.1 2.5 0 .3.6.3 1.5.1 2.2l-.7 3.4H19a2 2 0 0 1 2 2.4l-1.4 6a2.5 2.5 0 0 1-2.4 2H7" transform="rotate(180 12 12)"/>',
  'shuffle':'<path d="M3 6h3c4 0 6 12 11 12h4m-4-4 4 4-4 4M3 18h3c1.5 0 2.6-1.6 3.7-3.6M14 9c1-1.8 2-3 3-3h4m-4-4 4 4-4 4"/>',
  'previous':'<path d="M5 5v14" stroke-width="2.5"/><path d="m18 5-11 7 11 7Z" fill="currentColor" stroke="none"/>',
  'next':'<path d="M19 5v14" stroke-width="2.5"/><path d="m6 5 11 7-11 7Z" fill="currentColor" stroke="none"/>',
  'repeat':'<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3"/>',
  'volume':'<path d="M3 9h4l5-4v14l-5-4H3Zm13 0a4 4 0 0 1 0 6m2.6-8.6a8 8 0 0 1 0 11.2"/>',
  'mute':'<path d="M3 9h4l5-4v14l-5-4H3Zm13 1 5 5m0-5-5 5"/>',
  'list-music':'<path d="M3 5h12M3 10h12M3 15h7m9-7v10m0-10 3 2"/><circle cx="16.5" cy="18" r="2.5"/>',
  'audio':'<path d="M3 10v4m4-7v10m5-14v18m5-14v10m4-7v4"/>',
  'music':'<path d="M9 17V5l11-2v12"/><ellipse cx="6" cy="17.5" rx="3" ry="2.5"/><ellipse cx="17" cy="15.5" rx="3" ry="2.5"/>',
  'lyrics':'<path d="M9 17v-9a3 3 0 0 1 6 0v9m-6-4h6M3 6v12h3M21 6v12h-3"/>',
  'rain':'<path d="M5 15a4 4 0 0 1 0-8h1a6 6 0 0 1 11.2 1.9H18a3 3 0 0 1 0 6h-2m-8 2-1 3m5-3-1 3m5-3-1 3"/>',
  'vinyl':'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M7 9a6 6 0 0 1 2-2m6 10a6 6 0 0 0 2-2"/>',
  'smile':'<circle cx="12" cy="12" r="9"/><path d="M8 14a4 4 0 0 0 8 0M9 9h.01M15 9h.01"/>',
  'compass':'<circle cx="12" cy="12" r="9"/><path d="m16 8-2.2 5.8L8 16l2.2-5.8Z"/>',
  'timer':'<circle cx="12" cy="13" r="8"/><path d="M9 2h6m-3 7v4l2 2"/>',
  'folder':'<path d="M3 6h7l2 3h9v11H3Z"/>',
  'more':'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  'check':'<path d="m5 12 4 4L19 6"/>',
  'gem':'<path d="M6 3h12l4 6-10 12L2 9Z"/><path d="M2 9h20M12 21 8 9l4-6 4 6-4 12"/>',
  'palette':'<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.8 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8Z"/><circle cx="7.5" cy="10.5" r="1"/><circle cx="10.5" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>'
};
export function icon(name) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (iconPaths[name] || '') + '</svg>';
}
export function setIcon(el,name) {
  if (!el || (el.dataset.i === name && el.firstChild)) return;
  el.dataset.i = name;
  el.innerHTML = icon(name);
}
export const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[character]);
export const timeText = seconds => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2,'0');
};
export const frequencyLabels = ['60','250','1K','4K','12K'];
export const presets = {'Flat':[0,0,0,0,0],'Bass Boost':[7,4,0,-1,1],'Night Vibe':[3,1,-2,-1,1],'Vocal':[-2,-1,4,3,1]};
export const legends = {
  mood:{label:'Настроение',icon:'smile',choices:{up:'Бодрое',chill:'Чилл / Ночь',sad:'Грустное / Вайб',phonk:'Агрессивное / Фонк'}},
  taste:{label:'Характер',icon:'compass',choices:{fresh:'Незнакомое',liked:'Любимое',popular:'Популярное'}},
  tempo:{label:'Темп',icon:'timer',choices:{slow:'Медленно',medium:'Средне',fast:'Быстро'}},
  language:{label:'Язык треков',icon:'music',choices:{auto:'По библиотеке',ru:'Русский',all:'Любой язык'}},
  // Откуда волна берёт звук. «Авто» — самый быстрый рабочий источник. Spotify нет: без входа он даёт только 30 секунд.
  source:{label:'Источник звука',icon:'audio',choices:{auto:'Авто',youtube:'YouTube',soundcloud:'SoundCloud'}}
};
// В этих блоках волны можно выбрать сразу несколько вариантов (например, «Любимое» + «Незнакомое»).
export const multiWave = ['mood','taste','tempo'];
const waveDefaults = {mood:'chill',taste:'fresh',tempo:'medium'};
// picks[группа] — все выбранные варианты; старые сохранения (один вариант) превращаются в список из одного.
function wavePicks(wave) {
  const picks = {};
  for (const key of multiWave) {
    const saved = Array.isArray(wave?.picks?.[key]) ? wave.picks[key] : [];
    const clean = [...new Set(saved.filter(id => Object.hasOwn(legends[key].choices,id)))];
    const single = Object.hasOwn(legends[key].choices,wave?.[key]) ? wave[key] : waveDefaults[key];
    picks[key] = clean.length ? clean : [single];
  }
  return picks;
}
export const themes = {
  aurora:{free:true,label:"Аврора",accent:"#a78bff",bright:"#d9ceff",rgb:"167,139,255",hue:"0deg",accent2:"#5fe3ff",bg:"#09080f",side:"#100e19",panel:"#13111d",surface:"#1b1828"},
  frost:{free:true,label:"Лунный лёд",accent:"#ddedf0",bright:"#ecf7f8",rgb:"221,237,240",hue:"0deg"},
  amber:{label:"Янтарь",accent:"#efb681",bright:"#ffe0bd",rgb:"239,182,129",hue:"92deg"},
  lime:{label:"Кислотный лайм",accent:"#c5ed78",bright:"#def9b3",rgb:"197,237,120",hue:"-138deg"},
  rose:{label:"Розовый кварц",accent:"#eca7bc",bright:"#ffe0ec",rgb:"236,167,188",hue:"54deg"},
  purple:{free:true,label:'Неоновый фиолетовый',accent:'#a875ff',bright:'#c5a7ff',rgb:'168,117,255',hue:'0deg'},
  green:{free:true,label:'Spotify Green',accent:'#39d887',bright:'#8ff0b8',rgb:'57,216,135',hue:'-121deg'},
  orange:{label:'SoundCloud Orange',accent:'#ff8548',bright:'#ffc096',rgb:'255,133,72',hue:'102deg'},
  cyber:{label:'Киберпанк',accent:'#ff56bf',bright:'#ffa2e2',rgb:'255,86,191',hue:'57deg',bg:'#0b0918',side:'#141026',panel:'#17112c'},
  oled:{label:'OLED-чёрный',accent:'#c5b8e1',bright:'#ece2ff',rgb:'197,184,225',hue:'0deg',bg:'#000',side:'#060606',panel:'#0a0a0a',surface:'#101010'},
  // Premium-only looks
  nitro:{label:'Нитро',premium:true,accent:'#8c7dff',bright:'#d6cfff',rgb:'140,125,255',hue:'0deg',accent2:'#ff6ad5',bg:'#0b0a1a',side:'#120f27',panel:'#161230',surface:'#1e1940'},
  holo:{label:'Голограмма',premium:true,accent:'#7af5ff',bright:'#d4fcff',rgb:'122,245,255',hue:'-160deg',accent2:'#ff9bf0',bg:'#070d14',side:'#0c1520',panel:'#0f1a27',surface:'#152335'},
  gold:{label:'Чистое золото',premium:true,accent:'#f3c969',bright:'#ffe9b0',rgb:'243,201,105',hue:'80deg',accent2:'#ff9f43',bg:'#0e0b06',side:'#16110a',panel:'#1b150c',surface:'#251c10'}
};
export const visualNames = {dots:'Точечная сфера',sphere:'Сфера',bars:'Столбики',particles:'Частицы',rings:'Кольца',waveform:'Линия',none:'Без визуализатора'};
export const browserProfile = document.querySelector('meta[name="volna-profile"]')?.content || '';
const storageKey = browserProfile ? 'volna.fm.v1.' + browserProfile : 'volna.fm.v1';
export const playlistLimit=80,trackLimit=4000;
const within = (v,a,b,d) => typeof v === 'number' && Number.isFinite(v) ? Math.min(b,Math.max(a,v)) : d;
function safeTracks(arr) {
  return (Array.isArray(arr) ? arr : []).filter(t => t && typeof t.id === 'string' && typeof t.title === 'string')
    .slice(0,trackLimit).map(t => ({
      ...Object.fromEntries(['id','title','artist','album','genre','tags','platform','playPlatform','cover','url','video','preview','apple','spotify','soundcloud','type'].flatMap(key =>
        typeof t[key] === 'string' ? [[key,t[key].slice(0,1200)]] : [])),
      duration:within(t.duration,0,18000,0),
      bpm:within(t.bpm,0,260,0)
    }));
}
function bool(v, fallback = false) { return typeof v === 'boolean' ? v : fallback; }
// One-time move to the new default look for people who never changed the original defaults.
// Back to the original black-and-white look by default. Version 2 had switched untouched setups to «Аврора»;
// version 3 undoes exactly that automatic change and leaves anything the person picked themselves alone.
function autoAurora(safe) {
  return safe.designVersion===2 && safe.theme==='aurora' && safe.style?.background==='gradient' &&
    safe.style?.saturation===100 && safe.style?.blur>=14;
}
function refreshedStyle(safe) {
  const style=checkedStyle(safe.style);
  if(autoAurora(safe)) {
    style.background='forest';
    style.saturation=0;
    style.blur=1;
  }
  return style;
}
export function checkedData(raw = {}) {
  const safe = raw && typeof raw === 'object' ? raw : {};
  return {
    recentSearches:(Array.isArray(safe.recentSearches) ? safe.recentSearches : []).filter(q=>typeof q==='string'&&q.trim()).slice(0,16).map(q=>q.slice(0,180)),
    likes:safeTracks(safe.likes),history:safeTracks(safe.history).slice(0,150),
    rejected:(Array.isArray(safe.rejected) ? safe.rejected : []).filter(t => typeof t === 'string').slice(0,500),
    rejectedTracks:safeTracks(safe.rejectedTracks).slice(0,500),
    playlists:(Array.isArray(safe.playlists) ? safe.playlists : []).filter(p => typeof p?.name === 'string' && typeof p?.id === 'string').slice(0,playlistLimit)
      .map(p => ({id:p.id.slice(0,100),name:p.name.slice(0,60),tracks:safeTracks(p.tracks),
        ...(typeof p.publicId==='string' && /^[a-f0-9-]{36}$/.test(p.publicId)?{publicId:p.publicId,published:p.published===true}:{}),
        // Версия плейлиста в аккаунте: по ней видно, поменяли ли его на другом устройстве.
        ...(Number.isSafeInteger(p.rev) && p.rev>0?{rev:p.rev}:{})})),
    likedPlaylists:(Array.isArray(safe.likedPlaylists)?safe.likedPlaylists:[]).filter(p=>
      typeof p?.url==='string' && p.url.length<=1400 && typeof p.name==='string').slice(0,150)
      .map(p=>({url:p.url,name:p.name.slice(0,120)})),
    communityCollapsed:{tracks:bool(safe.communityCollapsed?.tracks),playlists:bool(safe.communityCollapsed?.playlists),history:bool(safe.communityCollapsed?.history)},
    wave:{
      mood:Object.hasOwn(legends.mood.choices,safe.wave?.mood) ? safe.wave.mood : 'chill',
      taste:Object.hasOwn(legends.taste.choices,safe.wave?.taste) ? safe.wave.taste : 'fresh',
      tempo:Object.hasOwn(legends.tempo.choices,safe.wave?.tempo) ? safe.wave.tempo : 'medium',
      language:Object.hasOwn(legends.language.choices,safe.wave?.language) ? safe.wave.language : 'auto',
      source:Object.hasOwn(legends.source.choices,safe.wave?.source) ? safe.wave.source : 'auto',
      affinity:within(safe.wave?.affinity,0,100,75),
      picks:wavePicks(safe.wave)
    },
    style:refreshedStyle(safe),
    theme:autoAurora(safe) ? 'frost' :
      Object.hasOwn(themes,safe.theme) && (safe.style || safe.theme !== 'purple') ? safe.theme : 'frost',
    designVersion:3,
    visual:Object.hasOwn(visualNames,safe.visual) && (safe.style || safe.visual !== 'sphere') ? safe.visual : 'dots',
    radius:within(safe.radius,0,28,15),volume:within(safe.volume,0,100,72),
    crossfade:Math.round(within(safe.crossfade,0,12,0)),
    source:['all','youtube','soundcloud','spotify','seele'].includes(safe.source) ? safe.source : 'all',
    eqEnabled:bool(safe.eqEnabled,true),
    bands:frequencyLabels.map((_,i) => within(safe.bands?.[i],-12,12,0)),
    mixer:Object.fromEntries(['rain','vinyl'].map(key => [key,{on:bool(safe.mixer?.[key]?.on), level:within(safe.mixer?.[key]?.level,0,100,key === 'rain' ? 35 : 22)}])),
    shuffle:bool(safe.shuffle),repeat:bool(safe.repeat)
  };
}
export function load() {
  try { return checkedData(JSON.parse(localStorage.getItem(storageKey))); } catch { return checkedData(); }
}
// Отложенное сохранение: раньше весь профиль (лайки, история, обои) переписывался при каждом действии,
// иногда десятки раз в секунду (ползунок громкости) — на телефонах это давало лаги. Теперь не чаще раза
// в 0,4 секунды, а при уходе со страницы или сворачивании — сразу.
let pendingSave = null, saveTimer = 0;
function flushSave() {
  clearTimeout(saveTimer); saveTimer = 0;
  if (!pendingSave) return;
  const data = pendingSave; pendingSave = null;
  try { localStorage.setItem(storageKey,JSON.stringify(data)); } catch {}
}
export function save(data) {
  pendingSave = data;
  if (!saveTimer) saveTimer = setTimeout(flushSave,400);
}
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('pagehide',flushSave);
  document.addEventListener('visibilitychange',() => { if (document.hidden) flushSave(); });
}

