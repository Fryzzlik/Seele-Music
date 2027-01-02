import catalog from './catalog.js?v=2';
import {createLikesSync} from './likes-sync.js?v=30';
import {tasteProfile,wavePlan,orderWave,waveModes,waveLanguage,trackLanguage,artistOf,matchesWave,waveMoodEvidence} from './taste.js?v=11';
import {previewBpm} from './wave-tempo.js';
import {styleChoices,checkedStyle,looks,designControls,wallpaperFromFile,paintKeys,paintPresets,clearKeys,clearLook} from './design-32.js';
import {startVisualizer} from './visual.js?v=12';
import {createNowGlow} from './now-glow.js?v=2';
import {liteMode,setLiteMode,watchSpeed} from './lite.js?v=1';
import {bindVisualRotation,phoneViewport} from './drag.js?v=7';
import {searchTypes,groupedTracks,recentQuery} from './phone.js?v=9';
import {blankCatalog,entityLabels,combineSearch,searchCatalog,searchCatalogGroup,searchPlan,searchQuery} from './catalog-search.js?v=19';
import {platforms, normalize, trackKey, sameTrack, trackQuery, rank, bestMatch, urlValue, readLink, json, supportedTrack, providerSearch,
  youtubeSearch, directAudio, soundCloudStream, metadata, collectionDetails, alternateAudioTrack, creditedSoundtrack, sameRecording} from './music-214.js';
import {createAudio} from './audio-225.js';
import {communityAudioUrl,communityRequest,isCommunityCover,isGif,prepareCommunityCover,prepareGifCover,uploadCommunityTrack} from './community.js?v=3';
import {cropImage} from './crop.js?v=2';
import {createAndroidAudio} from './android-audio.js?v=4';
import {watchWinterTheme,winterPreference,setWinterPreference} from './winter.js?v=3';
import {playWinterChime} from './winter-sound.js?v=1';
import {bindCredentialSettings} from './credentials.js';
import {bindAccountSwitcher} from './accounts.js';
import {bindPrivacy} from './privacy-14.js';
import {settingsIndex,settingsSection} from './settings-menu-9.js';
import {createLastSession} from './last-session.js?v=2';
import {createEffects} from './effects.js?v=4';
import {createDevices} from './devices.js?v=2';
import {createRooms} from './rooms-38.js';
import {bindSheetSwipe} from './sheet-swipe.js';
import {loadBiography} from './artist-bio.js?v=1';
import {readSpotifyFiles} from './spotify-import.js?v=1';
import {createSpotifyCovers} from './spotify-covers.js?v=1';
import {languagePicker,languageReturnView} from './language.js';
import {playerPath,playerRoute,profileAddress} from './routes-5.js';
import {bindTrackSwipe,createPlayedHistory,placeNext,shuffleCycle,shuffleOrder} from './transport.js?v=4';
import {createLyricsView,lyricsByWords} from './lyrics.js?v=6';
import {createYearReview} from './year-review.js?v=15';
import {authorStats,createShop} from './shop.js?v=6';
import {createHoursNotice} from './hours-notice.js?v=1';
import {audible,createListenerSession} from './listener.js?v=21';
import {createListenerViews} from './listener-ui-223.js';
import {badge as personBadges} from './premium-ui-209.js';
import {addFiles, audioFileDuration, listFiles, cachedFileAudioUrl, fileAudioUrl, removeFile, storageUsage} from './local-files.js?v=8';
import {canDownload,createAutoDownloads,downloadTrack,fetchSoundCloudAudio} from './downloads-210.js';
import {afterSorting,bindTrackOrder,cancelSorting,moveTrack,orderFiles,saveFilesOrder,sortingTracks} from './track-order.js?v=2';
import {playlistCoverStorage} from './playlist-covers.js?v=1';
import {icon, setIcon, escape as esc, timeText, frequencyLabels, presets, legends, multiWave, themes, visualNames, checkedData, load, save as storeData, browserProfile, playlistLimit, trackLimit} from './ui.js?v=50';
import {createPlaylistSync} from './playlist-sync.js?v=2';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
$$('[data-i]').forEach(el => setIcon(el,el.dataset.i));
const data = load();
if(window.SeeleNative)document.documentElement.dataset.androidApp='yes';
const playlistCovers=playlistCoverStorage(browserProfile);
const playlistCoverUrls=new Map(), playlistCoverImages=new Map();
// Обложки публичных плейлистов, которые поставили их авторы: адрес плейлиста → картинка.
const publicPlaylistCovers=new Map();
const rememberPublicCover=playlist=>{if(playlist?.url)publicPlaylistCovers.set(playlist.url,playlist.cover||'');};
// Своя обложка своего плейлиста лежит в том же хранилище под ключом own:<номер плейлиста>.
const ownCoverKey=playlist=>'own:'+playlist.id;
const offlineMode=!!document.querySelector('meta[name="seele-offline"]');
const useSectionUrls=!offlineMode && /^https?:$/.test(location.protocol);
let ownHandle='';
let playlistSync=null;
// Любое сохранение плеера заодно сверяет плейлисты с аккаунтом.
function save(value) {
  storeData(value);
  playlistSync?.observe();
}
const visibleTracks = list => list.map(supportedTrack).filter(Boolean);
let accountState={status:'syncing',account:null};
let settleInitialLikes;
const initialLikes=new Promise(resolve=>{settleInitialLikes=resolve;});
const view = {name:'wave',playlist:'',localQuery:'',localSource:'all',libraryTab:phoneViewport.matches?'all':'playlists',libraryFilter:false,librarySort:false,groupBack:'library'};
const search = {tracks:[],results:blankCatalog(),status:'',query:'',controller:null,timer:null,linkOpen:'',collection:null,type:'all',shown:30,returnToResults:false};
const playback = {current:null,queue:[],index:0,controller:null,epoch:0,loading:false,wave:false,waveMode:'personal',waveSeed:null,batch:null,played:[],waveBatchIndex:0,exhausted:0,tried:new Set(),likedShuffle:false,automatic:false,prepared:null,randomNext:null,upNext:[]};
const lastSession=createLastSession(browserProfile);
const playedHistory=createPlayedHistory(trackKey);
for(const track of visibleTracks(data.history).reverse())playedHistory.remember(track);
const waveSeen = new Set();
let librarySelection = [];
let bulkResult = null;
let mobileActive = false;
const visibleSearchEntities = new Map();
const phoneFeed={key:'',albums:[],similar:[],pending:null};
let communityFeedRetry=0;
const viewedCommunityPlaylists=new Set();
let toastTimer, volumeBeforeMute = data.volume || 72;
let artKey, timeFrame, bufferFrame, lastFlags, vibeTimer, playbackStartTimer, seekGesture;
const rendered = new Map();
const pretty = new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'});
const page = $('#page-view');
const searchInput = $('#search-input');
const dialog = $('#dialog');
const lyricsView = createLyricsView(dialog,sameTrack,{seek:time=>audio.seek(time)});
const nowView=$('#now-view');
const nowLyrics=createLyricsView({get open(){return !nowView.hidden;},addEventListener(){}},sameTrack,{seek:time=>audio.seek(time)});
let nowKey='';
// Телефон: размытая обложка за плеером. Размываем один раз на крошечной картинке и растягиваем её,
// иначе видеокарта заново размывает весь экран на каждом кадре, пока плеер выезжает.
function softBackdrop(art) {
  const box=$('#now-backdrop');
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  const soft=matchMedia('(max-width:820px)').matches && !!ctx && 'filter' in ctx;
  box.classList.toggle('soft',soft);
  box.replaceChildren();
  box.style.backgroundImage=art && !soft?'url("'+art.replace(/"/g,'%22')+'")':'';
  if(!art || !soft)return;
  canvas.width=canvas.height=48;
  box.append(canvas);
  const image=new Image();
  image.onload=()=>{
    const side=Math.min(image.naturalWidth,image.naturalHeight);
    if(!side || !canvas.isConnected)return;
    ctx.filter='blur(4px) saturate(1.25) brightness(.42)';
    ctx.drawImage(image,(image.naturalWidth-side)/2,(image.naturalHeight-side)/2,side,side,-8,-8,64,64);
  };
  image.src=art;
}
const nowGlow=createNowGlow({box:$('#now-glow'),accent:()=>accentRGB(),active:()=>!nowView.hidden && nowView.dataset.glow==='on'});
function liveBackdrop(art) {
  const on=data.style.nowGlow;
  nowView.dataset.glow=on?'on':'off';
  if(on)nowGlow.show(art);else nowGlow.hide();
  return on;
}
function openNow() {
  if(!playback.current)return;
  nowView.hidden=false;
  document.documentElement.dataset.nowOpen='yes';
  nowKey='';
  nowLyrics.open(nowView.querySelector('.now-lyrics'),playback.current,true,playback.current,audio.state);
  refreshNow();
}
function nextUp() {
  if(placeUpNext())return playback.upNext[0];
  if(data.shuffle && !playback.likedShuffle)return null;
  return playback.queue[playback.index+1] || (loopsQueue()?playback.queue[0]:null);
}
// На телефоне полноэкранный плеер и меню трека тоже закрываются свайпом вниз.
bindSheetSwipe(nowView,{close:()=>closeNow(),bar:'.now-top'});
bindSheetSwipe(dialog,{close:()=>dialog.close(),ready:()=>dialog.open && dialog.classList.contains('sheet-dialog') && !dialog.dataset.locked});
function closeNow() {
  nowView.hidden=true;
  document.documentElement.dataset.nowOpen='no';
}
function refreshNow(state=audio.state) {
  if(nowView.hidden)return;
  const track=playback.current;
  const key=(track?.id||'')+'|'+(track?.cover||'');
  if(key!==nowKey) {
    nowKey=key;
    $('#now-cover').innerHTML=cover(track);
    const art=artUrl(track?.cover);
    softBackdrop(liveBackdrop(art||'')?'':art);
    $('#now-title').textContent=track?.title||'';
    $('#now-artist').innerHTML=artistText(track);
  }
  const engaged=state.isPlaying || (state.buffering && audio.awaitingPlayback());
  setIcon($('#now-play span'),engaged?'pause':'play');
  $('#now-play').setAttribute('aria-label',engaged?'Пауза':'Воспроизвести');
  nowView.dataset.playing=engaged?'yes':'no';
  $('#now-like').classList.toggle('active',likeIndex(track)>=0);
  $('#now-dislike').hidden=!playback.wave;
  $('#now-shuffle').classList.toggle('active',data.shuffle||playback.likedShuffle);
  $('#now-repeat').classList.toggle('active',data.repeat&&!playback.likedShuffle);
  const total=state.total||track?.duration||0;
  $('#now-time').textContent=$('#now-time-phone').textContent=timeText(state.time);
  $('#now-total').textContent=$('#now-total-phone').textContent=timeText(total);
  const liked=likeIndex(track)>=0;
  $('#now-like-tool').classList.toggle('active',liked);
  $('#now-dislike-tool').hidden=!playback.wave;
  const context=playback.likedShuffle?'Любимые':playback.wave?'Моя волна':playback.context||'Сейчас играет';
  $('#now-context').textContent=context;
  setIcon($('.now-context-icon'),context==='Любимые'?'heart':playback.wave?'wave':'music');
  $('#now-shuffle-badge').hidden=!(data.shuffle||playback.likedShuffle);
  if(key!==nowView.dataset.miniKey) {
    nowView.dataset.miniKey=key;
    $('#now-mini').innerHTML=cover(track);
    $('#now-mini-title').textContent=track?.title||'';
    $('#now-mini-artist').textContent=track?.artist||'';
  }
  const next=nextUp();
  $('#now-next').hidden=!next;
  if(next && $('#now-next').dataset.key!==trackKey(next)) {
    $('#now-next').dataset.key=trackKey(next);
    $('#now-next-art').innerHTML=cover(next);
    $('#now-next-title').textContent=next.title;
  }
  const seek=$('#now-seek');
  if(seekGesture?.input!==seek)seek.value=total?Math.min(1000,state.time/total*1000):0;
  seek.disabled=!seekableDuration(state);
  range(seek,seek.value/10);
  seek.style.setProperty('--buffered',Math.max(Number(seek.value)/10,state.buffered*100)+'%');
  nowLyrics.update(track,state);
}
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let trackReveal;
const mediaSession=navigator.mediaSession;
let mediaPosition='';
function seekableDuration(state=audio.state) {
  if(!state.mode || playback.loading)return 0;
  const duration=state.total || Number(playback.current?.duration);
  return Number.isFinite(duration) && duration>0 ? duration : 0;
}

function seekCurrent(time) {
  if(rooms.onSeek(time))return;
  const duration=seekableDuration();
  if(duration && Number.isFinite(time))audio.seek(Math.min(duration,Math.max(0,time)));
}
let androidMirrorKey='';
const appliedAndroidFeedback=new Set();
const visualRotation = bindVisualRotation($('#visual-stage'),$('#visual-grab'),()=>data.style,()=>save(data));
const androidAudio=createAndroidAudio();
const appleMobile=/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
const mobileWeb=appleMobile || /Android|Mobile/i.test(navigator.userAgent);
const primaryAudio=$('#audio');
const videoAudioFormats={preferMp4:appleMobile,requireMp4:appleMobile && !primaryAudio.canPlayType('audio/webm; codecs="opus"')};
const browserVideo={panel:$('#browser-youtube'),frame:$('#browser-youtube-frame'),
  title:$('#browser-youtube-title'),link:$('#browser-youtube-link')};
if(browserVideo.panel && browserVideo.title)enableBrowserVideoDrag(browserVideo.panel,browserVideo.title);
const youtubePopOut=$('#browser-youtube-popout');
if(youtubePopOut && window.documentPictureInPicture)youtubePopOut.hidden=false;
const audio = createAudio({audio:primaryAudio,standby:$('#audio-next'),frame:$('#provider-playback'),android:androidAudio,browserVideo},
  {update:refreshPlayer,ended:onEnd,error:onPlaybackError,message:toast,androidTrack:adoptAndroidTrack});
// «Комнаты»: общая очередь с другими людьми. Комната говорит, что играет, а плеер включает это обычным способом.
const rooms=createRooms({
  toast,artUrl,cleanTrack:cleanRemoteTrack,
  play:(track,list)=>{cancelWave();setQueue(track,list.length?list:[track]);playback.context='Комната';startTrack(track);},
  pause:()=>{if(playback.loading)stopPlayback({keepControls:true});else audio.pause();},
  resume:()=>{if(audio.state.mode){if(!audio.state.isPlaying)audio.resume();}else if(playback.current)startTrack(playback.current);},
  seek:time=>audio.seek(time),
  time:()=>audio.state.time||0,
  total:()=>audio.state.total||Number(playback.current?.duration)||0,
  isPlaying:()=>!!audio.state.isPlaying,
  loading:()=>!!playback.loading,
  seekable:()=>seekableDuration()>0,
  currentTrack:()=>playback.current||null,
  unlock:()=>audio.unlock(),
  likes:()=>visibleTracks(data.likes||[]),
  playlists:()=>data.playlists.map(item=>({name:item.name,tracks:visibleTracks(item.tracks||[])})).filter(item=>item.tracks.length),
  // Вошёл в комнату или вышел: на странице появляется или пропадает «Всё в комнату».
  changed:()=>{if(['likes','playlist','published-playlist','search'].includes(view.name))renderPage();},
});
function enableBrowserVideoDrag(panel,handle) {
  let drag;
  const place=(left,top)=>{
    const clamp=(value,space)=>Math.max(0,Math.min(value,space));
    const x=clamp(left,innerWidth-panel.offsetWidth);
    const y=clamp(top,innerHeight-panel.offsetHeight);
    panel.style.inset=`${y}px auto auto ${x}px`;
  };
  handle.addEventListener('pointerdown',event=>{
    if(!event.isPrimary || event.button!==0)return;
    const {left,top}=panel.getBoundingClientRect();
    drag={id:event.pointerId,x:event.clientX-left,y:event.clientY-top};
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove',event=>{
    if(drag?.id===event.pointerId)place(event.clientX-drag.x,event.clientY-drag.y);
  });
  handle.addEventListener('lostpointercapture',()=>{drag=null;});
  const directions={ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]};
  handle.addEventListener('keydown',event=>{
    const offset=directions[event.key];
    if(!offset && event.key!=='Home')return;
    event.preventDefault();
    event.stopPropagation();
    if(offset) {
      const {left,top}=panel.getBoundingClientRect();
      place(left+offset[0],top+offset[1]);
    } else panel.style.inset='';
  });
  window.addEventListener('resize',()=>{
    if(!panel.style.inset)return;
    if(panel.hidden)panel.style.inset='';
    else {
      const {left,top}=panel.getBoundingClientRect();
      place(left,top);
    }
  });
}
// Last known Premium state, so Premium looks don't flicker before the profile loads.
let premiumActive=(()=>{try {return localStorage.getItem('ongaku.premium.'+(browserProfile||'default'))==='1';} catch {return false;}})();
const premiumOnly=message=>{toast(message+' — доступно с Seele Premium');go('premium');};
const premiumActions=new Set(['visual','reset-visual','wallpaper','visual-color']);
const premiumGroups=new Set(['clock']); // background is free, except «Своя картинка» (checked separately)
// «Цвет и фон» (зерно, зимний фон на телефоне, затемнение, размытие, насыщенность, прозрачность панелей) теперь бесплатно.
// Платными остаются визуализатор (движение, размер, скорость) и перекраска всего Seele.
const premiumSwitches=new Set(['animate']);
const premiumRanges=new Set(['visualScale','speed']);
let shownProfile=null;
const listener=createListenerSession({
  browserProfile,
  onProfile:profile=>{
    const shown=[profile.nickname,profile.avatar,profile.handle].join('|');
    if(shownProfile!==null && shownProfile!==shown)rooms.profileChanged();
    shownProfile=shown;
    listenerViews.updateAvatar(profile);
    listenerViews.requireHandle(profile);
    yearReview.offer(profile);
    if(view.name==='wave')yearReview.banner($('#year-holder'),{closable:true});
    premiumActive=!!profile.premium;
    try {localStorage.setItem('ongaku.premium.'+(browserProfile||'default'),premiumActive?'1':'0');} catch {}
    document.documentElement.dataset.premium=premiumActive?'on':'off';
    // Premium ended: go back from a premium-only theme.
    if(!premiumActive && themes[data.theme]?.premium){data.theme='aurora';data.style.accent='';save(data);}
    theme();
    if(view.name==='settings' && page.querySelector('.studio-layout') && page.querySelector('.settings-stack').dataset.premium!==String(premiumActive))renderSettings();
  },
  onNotice:profile=>{hoursNotice(profile);shop.giftNotice(profile);},
  onExpired:()=>lockPlayer(useSectionUrls && playerRoute(location.pathname)?
    '/login?next='+encodeURIComponent(location.pathname+location.search):'/login')
});
// Человек скрыл или показал свой значок: чат и комната обновляют его сразу.
document.addEventListener('seele-badges-change',()=>rooms.profileChanged());
const shop=createShop({session:listener,modal,icon,escape:esc,go,toast:message=>toast(message)});
const hoursNotice=createHoursNotice({icon,escape:esc,seen:at=>listener.noticeSeen(at)});
const yearReview=createYearReview({session:listener,icon,escape:esc,art:artUrl,toast:message=>toast(message),onBadge:()=>{if(view.name==='profile')listenerViews.profilePage();}});
const listenerViews=createListenerViews({yearReview,page,session:listener,art:artUrl,head,icon,escape:esc,signOut:signOutMember,syncLikes:openAccount,
  rows:(list,scope)=>{playScopes[scope]=list;return rows(list,scope);},go,toast:message=>toast(message),onOwnProfile:handle=>{
    ownHandle=handle||'';
    if(view.name==='profile')updateSectionUrl('profile','','replaceState');
  }});
audio.settings(data);
const soundFx=createEffects({
  apply:fx=>{audio.effects(fx);soundButtons().forEach(button=>button.classList.toggle('fx-on',!!soundFx?.active()));},
  currentKey:()=>playback.current?trackKey(playback.current):'',
  toast:message=>toast(message),
});
soundFx.mount($('#fx-panel'));
audio.effects(soundFx.get());
soundButtons().forEach(button=>button.classList.toggle('fx-on',!!soundFx.active()));

const providerBadges = {youtube:'YT',soundcloud:'SC',spotify:'Spotify',seele:'Seele'};
const playScopes = {wave:[],page:[]};
// Ключ трека (нормализованные название и артист) считаем один раз на объект: likeIndex вызывается
// несколько раз в секунду, и раньше при тысячах лайков каждый вызов заново нормализовал все строки.
const trackKeys = new WeakMap();
const cachedKey = item => { let key = trackKeys.get(item); if (key === undefined) { key = trackKey(item); trackKeys.set(item,key); } return key; };
const likeIndex = track => {
  if (!track) return -1;
  const id = track.id, key = trackKey(track);
  return data.likes.findIndex(item => (item.id === id || cachedKey(item) === key) && supportedTrack(item));
};
const isRejected = track => data.rejected.includes(trackKey(track));
function toast(message,link) {
  const el = $('#toast');
  el.textContent = message;
  if(link) {
    const action=document.createElement('a');
    action.href=link.url;
    action.textContent=link.label;
    action.target='_blank';
    action.rel='noopener noreferrer';
    el.append(' ',action);
  }
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.hidden = true,link?10000:4100);
}
function range(el, percent = el.value) { el.style.setProperty('--range',Math.min(100,Math.max(0,Number(percent))) + '%'); }
// Обложки. Если сайт с картинками (YouTube, Spotify, SoundCloud…) у человека заблокирован или очень медленный,
// грузим их через сервер Seele (/api/cover). Каждый сайт проверяем один раз; результат помним сутки.
const proxiedCovers=new Set();
function proxyCover(url) {return './api/cover?u='+encodeURIComponent(url);}
function artUrl(cover) {
  if(isCommunityCover(cover))return cover;
  if(/^\.\/assets\/cover-[0-4]\.jpg$/.test(cover || ''))return cover;
  if(/^blob:/.test(cover || ''))return cover; // обложка своего файла («Мои файлы»)
  const link=urlValue(cover);
  if(!link)return '';
  if(proxiedCovers.has(link.href))return proxyCover(link.href);
  return link.href;
}
// Обложка нашлась: запоминаем её у песни и обновляем плеер, если эта песня сейчас в нём.
let coverSave=0;
const spotifyCovers=createSpotifyCovers((id,url)=>{
  const key='spotify:'+id, stored=rendered.get(key);
  if(stored && !stored.cover)stored.cover=url;
  for(const list of [data.likes,...data.playlists.map(playlist=>playlist.tracks)])for(const track of list)if(track.id===key && !track.cover)track.cover=url;
  if(playback.current?.id===key){playback.current.cover||=url;refreshPlayer();}
  clearTimeout(coverSave);
  coverSave=setTimeout(()=>storeData(data),2500);
});
function cover(track,play = false) {
  const wanted=spotifyCovers.mark(track);
  const url = artUrl(track?.cover);
  return '<span class="cover"'+wanted+'>' + icon('music') +
    (url ? '<img alt="" loading="lazy" src="' + esc(url) + '">' : '') +
    (play ? '<span class="cover-action">' + icon('play') + '</span>' : '') + '</span>';
}
document.addEventListener('error',event => {
  const img=event.target;
  if (!img.matches?.('.cover img,.top-art img,.year-review img,.year-cover img')) return;
  // Картинка не загрузилась напрямую — пробуем через сервер Seele и только потом прячем.
  let link=null;
  try {link=new URL(img.src);} catch {}
  if (!img.dataset.viaSeele && link?.protocol==='https:' && link.host!==location.host) {
    img.dataset.viaSeele='1';
    if(proxiedCovers.size>=300)proxiedCovers.delete(proxiedCovers.values().next().value);
    proxiedCovers.add(link.href);
    img.src=proxyCover(link.href);
    if(link.href===playback.current?.cover)updateCoverBackdrop();
    return;
  }
  img.remove();
},true);
const playedDurations=new Map();
function storeTrack(track) {
  rendered.set(track.id,track);
  return esc(track.id);
}
function getTrack(id) {
  return supportedTrack(rendered.get(id) || data.likes.find(t => t.id === id) || data.history.find(t => t.id === id) || playback.queue.find(t => t.id === id));
}
function classActive(flag) { return flag ? ' active' : ''; }
function chip(text,action,selected,attrs = '') {
  return '<button class="chip' + classActive(selected) + '" data-action="' + action + '" aria-pressed="' + !!selected + '" ' + attrs + '>' + text + '</button>';
}
// «Всё в комнату»: кнопка видна, только когда ты в комнате.
const roomAllButton=()=>rooms.active()?btn('Всё в комнату','room-add-all','room'):'';
function btn(text,action,glyph,primary = false,attrs = '') {
  return '<button class="' + (primary ? 'primary-button' : 'outline-button') + '" data-action="' + action + '" ' + attrs + '>' +
    (glyph ? icon(glyph) : '') + text + '</button>';
}
function blank(title,description,glyph='music') {
  return '<div class="empty"><span>' + icon(glyph) + '</span><strong>' + esc(title) + '</strong><div>' + esc(description) + '</div></div>';
}
function badge(platform) {
  if (!Object.hasOwn(providerBadges,platform)) return '';
  return '<span class="source-badge ' + platform + '" title="' + esc(platforms[platform]) + '">' + providerBadges[platform] + '</span>';
}
function refreshControls() {
  // В «Настроении», «Характере» и «Темпе» можно отметить несколько вариантов — волна смешает их.
  $('#wave-controls').innerHTML = Object.entries(legends).map(([key,entry]) => {
    const multi = multiWave.includes(key);
    const active = id => multi ? (data.wave.picks?.[key] || [data.wave[key]]).includes(id) : data.wave[key] === id;
    return '<div class="filter-card"><h3>' + icon(entry.icon) + esc(entry.label) +
      (multi ? '<small class="filter-multi">можно несколько</small>' : '') + '</h3><div class="chips"' + (multi ? ' role="group"' : '') + '>' +
      Object.entries(entry.choices).map(([id,label]) => chip(esc(label),'wave-filter',active(id),'data-group="' + key + '" data-value="' + id + '"')).join('') + '</div></div>';
  }).join('');
  renderTaste();
}
function renderTaste() {
  const likes = visibleTracks(data.likes);
  const profile = tasteProfile(likes);
  const top = profile.artists.slice(0,3).map(artist=>artist.label).join(', ');
  const desc = likes.length ?
    '<b>'+likes.length+' в лайках</b>'+(top ? ' · '+esc(top) : '') : 'Лайкни треки, чтобы волна учла твой вкус.';
  $('#taste-panel').innerHTML = '<div class="taste-line"><div><p>'+desc+'</p><p id="taste-affinity-note">Доля треков, похожих на твои лайки и плейлисты. Модель учитывает и дизлайки.</p></div><label class="studio-slider" for="taste-affinity"><span>Влияние лайков</span><output>'+data.wave.affinity+'%</output>' +
    '<input id="taste-affinity" type="range" class="range" min="0" max="100" value="'+data.wave.affinity+'" aria-describedby="taste-affinity-note" style="--range:'+data.wave.affinity+'%"></label></div>';
  $('#wave-intro').textContent = top && data.wave.affinity ? 'Любимые артисты и новые треки рядом с ними.' : 'Отмечай любимое, чтобы волна звучала ближе к тебе.';
  $('#phone-wave-intro').textContent = top && data.wave.affinity ? 'Знакомый звук и новые открытия.' : 'Что послушаем сегодня?';
}
function renderMixes() {
  const likes = visibleTracks(data.likes);
  const profile = tasteProfile(likes);
  const featured = uniqueTracks([...likes.slice(0,18),...visibleTracks(data.history).slice(0,5),...catalog]).filter(track=>artUrl(track.cover));
  const labels = [profile.artists.slice(0,2).map(item=>item.label).join(' · '),'Похожий звук, новые песни',profile.artists[0]?.label || 'Глубже в знакомую музыку',playback.current?.title || 'Подборка от выбранной песни'];
  const colors = ['#507886','#9c7858','#765669','#52626f'];
  $('#mixes').innerHTML = Object.entries(waveModes).map(([mode,entry],i) => {
    const covers = Array.from({length:4},(_,offset)=>{
      if(mode === 'track' && offset===1 && artUrl(playback.current?.cover)) return cover(playback.current);
      return cover(featured[(i*2+offset)%Math.max(1,featured.length)]);
    }).join('');
    return '<button class="mix-card" data-action="wave-mode" data-value="'+mode+'" aria-pressed="'+(playback.wave&&playback.waveMode===mode)+'">' +
      '<span class="mix-art" style="--mix:'+colors[i]+'">'+covers+'<span class="mix-mark">'+icon(entry.icon)+'</span><span class="mix-preview">'+icon('play')+'</span></span>' +
      '<b>'+esc(entry.title)+'</b><small>'+esc(labels[i] || entry.description)+'</small></button>';
  }).join('');
}
function recents() {
  const recent = visibleTracks(data.history).slice(0,5);
  const list = recent.length ? [...recent,...catalog.filter(item=>!recent.some(t=>sameTrack(item,t)))].slice(0,5) : catalog;
  playScopes.wave = list;
  $('#selection-title').textContent = recent.length ? 'Недавнее' : 'С чего начать';
  $('#selection-subtitle').hidden = true;
  // Нажатие на заголовок сворачивает раздел, как у «Треков сообщества».
  $('#history-toggle').setAttribute('aria-expanded',String(!data.communityCollapsed.history));
  $('#home-history-cards').hidden = data.communityCollapsed.history;
  const link = $('#history-link');
  link.dataset.view = recent.length ? 'history' : 'search';
  link.firstChild.textContent = recent.length ? 'Вся история ' : 'Найти треки ';
  $('#cards').innerHTML = list.map(track =>
    '<button class="music-card'+(sameTrack(track,playback.current) && (audio.state.mode || playback.loading) ? ' current' : '')+
    '" data-action="track" data-id="'+storeTrack(track)+'" data-scope="wave" aria-label="Воспроизвести '+esc(track.title)+'">'+
    cover(track,true)+'<span><strong>'+esc(track.title)+'</strong><small>'+artistText(track,track.album)+'</small></span></button>').join('');
  $('#phone-recent').innerHTML=list.slice(0,4).map(track=>'<article class="phone-song"><button class="track-play" data-action="track" data-id="'+storeTrack(track)+'" data-scope="wave" aria-label="Воспроизвести '+esc(track.title)+'">'+
    cover(track,true)+'<span><strong>'+esc(track.title)+'</strong><small>'+artistText(track)+'</small></span></button>'+
    (track.duration ? '<span class="phone-song-time">'+timeText(track.duration)+'</span>' : '<span></span>')+
    '<button class="icon-button" data-action="track-menu" data-id="'+storeTrack(track)+'" aria-label="Действия с треком">'+icon('more')+'</button></article>').join('');
  renderMixes();
  loadPhoneFeed();
}
async function loadCommunityFeed() {
  if(offlineMode || navigator.onLine===false || Date.now()<communityFeedRetry ||
    !data.style.communityTracks && !data.style.communityPlaylists)return;
  communityFeedRetry=Date.now()+5*60000;
  try {
    const seenKey='seele.community-seen.'+(browserProfile||'default');
    let seen='';
    try {seen=localStorage.getItem(seenKey)||'';} catch {}
    const {tracks,playlists}=await communityRequest('discovery?seen='+encodeURIComponent(seen),{signal:AbortSignal.timeout(8000)});
    // Набор меняется при каждом запуске, а пока приложение открыто, стоит на месте.
    communityFeedRetry=Date.now()+6*3600000;
    try {localStorage.setItem(seenKey,[...tracks,...playlists].map(item=>item.id.split(':')[1]).join());} catch {}
    playScopes.communityHome=tracks;
    const sections=[
      ['Треки сообщества','tracks',tracks.map(track=>libraryCard(track.title,'','music',track,
        'data-action="track" data-scope="communityHome" data-id="'+storeTrack(track)+'"',artistText(track)))],
      ['Плейлисты сообщества','playlists',playlists.map(playlist=>libraryCard(playlist.title,playlist.count+' треков','folder',playlist,
        'data-view="published-playlist" data-id="'+esc(playerRoute(playlist.url).id)+'"',authorText(playlist)))]
    ];
    $('#community-home').innerHTML=sections.filter(([, ,cards])=>cards.length).map(([title,type,cards])=>{
      const collapsed=data.communityCollapsed[type], id='community-cards-'+type;
      return '<section class="catalog-section" data-community-section="'+type+'"><header><h2>'+
        '<button type="button" class="community-heading" data-action="toggle-community-section" data-value="'+type+
        '" aria-expanded="'+!collapsed+'" aria-controls="'+id+'">'+title+icon('chevron-right')+'</button></h2>'+
        '<button class="text-button" data-action="browse-community" data-value="'+type+'">Смотреть все</button></header>'+
        '<div class="library-grid community-grid" id="'+id+'"'+(collapsed?' hidden':'')+'>'+cards.join('')+'</div></section>';
    }).join('');
    updateCommunityVisibility();
  } catch {
    communityFeedRetry=Date.now()+30000;
  }
}
function updateCommunityVisibility() {
  for(const section of $('#community-home').children) {
    section.hidden=section.dataset.communitySection==='tracks'?!data.style.communityTracks:!data.style.communityPlaylists;
  }
}
function drawPhoneFeed() {
  const albumCards=phoneFeed.albums.map((album,i)=>libraryCard(album.title,album.artist,'music',album,'data-action="phone-album" data-value="'+i+'"'));
  const trackCards=phoneFeed.similar.map(track=>libraryCard(track.title,track.artist || '','music',track,
    'data-action="track" data-scope="similar" data-id="'+storeTrack(track)+'"'));
  playScopes.similar=phoneFeed.similar;
  const rail=(name,cards)=>cards.length ? '<section><h2>'+name+'</h2><div class="phone-rail">'+cards.join('')+'</div></section>' : '';
  $('#phone-discovery').innerHTML=rail('Релизы',albumCards)+rail('Похожее',trackCards);
}
function loadPhoneFeed() {
  if(!phoneViewport.matches || view.name !== 'wave')return;
  const profile=tasteProfile(visibleTracks(data.likes));
  const first=profile.artists[0]?.label || catalog[0].artist;
  const second=profile.artists[1]?.label || catalog[1].artist;
  const key=first+'|'+second;
  if(key===phoneFeed.key)return;
  phoneFeed.key=key;
  const artistAlbums=async artist=>{
    const {albums}=await searchCatalog('spotify','albums',artist,AbortSignal.timeout(8000));
    return albums.filter(album=>normalize(album.artist)===normalize(artist) && readLink(album.url)?.type==='album');
  };
  const requests=[artistAlbums(first),artistAlbums(second),providerSearch('soundcloud',first,AbortSignal.timeout(8000))];
  phoneFeed.pending=Promise.allSettled(requests).then(results=>{
    if(key!==phoneFeed.key)return;
    const value=i=>results[i].status==='fulfilled' ? results[i].value : [];
    phoneFeed.albums=[...new Map([...value(0),...value(1)].map(album=>[album.id,album])).values()].slice(0,10);
    phoneFeed.similar=uniqueTracks([...visibleTracks(value(2)),...catalog]).filter(track=>likeIndex(track)<0 && !isRejected(track)).slice(0,10);
    drawPhoneFeed();
  });
}

function refreshNav() {
  const count = $('#likes-count');
  const liked = visibleTracks(data.likes).length;
  count.textContent = liked;
  count.hidden = !liked;
  $('#side-playlists').innerHTML = data.playlists.map(p => '<button class="nav-button' + classActive(view.name === 'playlist' && view.playlist === p.id) +
    '" data-view="playlist" data-id="' + esc(p.id) + '" title="' + esc(p.name) + '" aria-label="' + esc(p.name) + '">' + (playlistCoverUrls.has(ownCoverKey(p))?'<img class="nav-cover" alt="" src="'+esc(playlistCoverUrls.get(ownCoverKey(p)))+'">':icon('folder')) +
    '<span class="ellipsis">' + esc(p.name) + '</span></button>').join('');
  $$('.nav-button[data-view]').forEach(el => {
    // On phones «Мои лайки» and playlists live inside «Медиатека», so that tab lights up for them; on wider screens
    // they have their own buttons, and lighting both looked like two sections were open at once.
    const insideLibrary=view.name==='group' || (phoneViewport.matches && ['playlist','likes'].includes(view.name));
    const active = el.dataset.view === view.name && (view.name !== 'playlist' || view.playlist === el.dataset.id) || el.dataset.view === 'library' && insideLibrary && view.groupBack!=='search';
    el.classList.toggle('active',active);
    if (active) el.setAttribute('aria-current','page'); else el.removeAttribute('aria-current');
    if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label',el.textContent.trim().replace(/\s+\d+$/,''));
  });
}
function updateSectionUrl(name,id='',method='pushState') {
  if(!useSectionUrls || !method)return;
  const path=playerPath(name,name==='profile'?ownHandle:id);
  if(!path)return;
  const params=new URLSearchParams();
  if(name==='search') {
    if(search.query)params.set('q',search.query);
    if(search.type!=='all')params.set('type',search.type);
    if(data.source==='seele')params.set('source','seele');
    if(readLink(search.collection?.url||'') && search.collection.url!==search.query)params.set('collection',search.collection.url);
  }
  const target=params.size?path+'?'+params:path;
  if(target!==location.pathname+location.search)history[method](null,'',target);
}
function go(name,id = '',focus = false,method='pushState') {
  cancelSorting();
  const changed = view.name !== name || view.playlist !== id;
  updateSectionUrl(name,id,method);
  if (changed) {
    view.name = name;
    view.playlist = id;
    view.localQuery = '';
    view.localSource = 'all';
    window.scrollTo(0,0);
  }
  document.documentElement.dataset.view=name;
  if(changed && ['library','playlist'].includes(name))playlistSync?.refresh(10000);
  $('#wave-view').hidden = name !== 'wave';
  page.hidden = name === 'wave';
  refreshNav();
  if (name === 'wave') recents(); else renderPage();
  if(name==='wave'){loadCommunityFeed();yearReview.banner($('#year-holder'),{closable:true});}
  if (name === 'search' && focus) searchInput.focus();
}
function openSectionFromUrl() {
  const route=playerRoute(location.pathname);
  if(!route)return;
  if(route.name==='group') {
    openLibraryGroup(route.group,route.id,null);
    return;
  }
  if(route.name==='release') {
    const url=new URLSearchParams(location.search).get('url')||'';
    const link=readLink(url);
    if(link?.type==='album')openLibraryRelease(link,null,null);
    else go('library','',false,'replaceState');
    return;
  }
  if(route.name==='search') {
    const params=new URLSearchParams(location.search);
    const type=params.get('type');
    const query=searchQuery(params.get('q')||'');
    if(params.get('source')==='seele' || data.source==='seele') {
      data.source=params.get('source')==='seele'?'seele':'all';
      $('#source').value=data.source;
      phoneSource();
    }
    search.type=Object.hasOwn(searchTypes,type)?type:'all';
    searchInput.value=query;
    clearTimeout(search.timer);
    resetSearch(query);
    go('search','',false,null);
    const link=readLink(params.get('collection')||'');
    if(link && ['playlist','album','profile','artist','user'].includes(link.type)) {
      showSearchEntity({...link,type:link.type==='profile'?'artist':link.type},!!query,null);
    } else runSearch(query,false,false);
    return;
  }
  // Старая ссылка вида /ник: показываем в адресной строке новый адрес.
  if(route.name==='user') {
    const path=playerPath('user',route.id);
    if(path!==location.pathname)history.replaceState(history.state,'',path+location.search+location.hash);
  }
  if(route.name==='user' && route.id===ownHandle)go('profile','',false,null);
  else go(route.name,route.id || '',false,null);
}
function rows(list, scope='page', playlist='') {
  if (scope === 'page') playScopes.page = list;
  // Лайки проверяем через готовые наборы, а не перебором всех лайков для каждой строки:
  // при тысячах лайков старый способ давал миллионы сравнений на каждую перерисовку — отсюда лаги и вылеты.
  const likedIds = new Set(), likedKeys = new Set();
  for (const item of visibleTracks(data.likes)) { likedIds.add(item.id); likedKeys.add(cachedKey(item)); }
  return '<div class="tracks">' + list.map(track => {
    const id = storeTrack(track);
    const liked = likedIds.has(track.id) || likedKeys.has(trackKey(track));
    const current = sameTrack(track,playback.current) && (audio.state.mode || playback.loading);
    const source = track.playPlatform || track.platform;
    return '<article class="track' + classActive(current) + (current ? ' current' : '') + '">' +
      '<button class="track-play" data-action="track" data-scope="' + scope + '" data-id="' + id + '" aria-label="Воспроизвести ' + esc(track.title) + '">' +
      cover(track,true) + '<span><strong title="' + esc(track.title) + '">' + esc(track.title) + '</strong><small>' + artistText(track) + '</small></span></button>' +
      '<div class="track-album" title="' + esc([track.album,track.genre].filter(Boolean).join(' · ')) + '">' + esc(track.album || track.genre || '—') + '</div>' +
      '<div>' + badge(source) + '</div><div class="track-time"'+(track.platform==='seele'?' data-track-duration="'+id+'"':'')+'>' +
      ((track.duration || playedDurations.get(track.id)) ? timeText(track.duration || playedDurations.get(track.id)) : '—') + '</div>' +
      '<div class="track-controls"><button type="button" class="icon-button track-playlist" data-action="sheet-playlists" data-id="'+id+
      '" aria-haspopup="dialog" aria-label="Добавить в плейлист" title="Добавить в плейлист">'+icon('list-music')+
      '<span>В плейлист</span></button><button class="icon-button' + classActive(liked) + '" data-action="like" data-id="' + id +
      '" aria-pressed="' + liked + '" aria-label="Лайк" title="Лайк">' + icon('heart') + '</button>' +
      '<button class="icon-button" data-action="track-menu" data-id="' + id + '" data-playlist="' + esc(playlist) + '" aria-label="Действия с треком" title="Действия с треком">' + icon('more') + '</button></div></article>';
  }).join('') + '</div>';
}
function head(title,copy='',actions='',art='') {
  const text='<div><h1>'+esc(title)+'</h1>'+(copy?'<p class="page-copy">'+esc(copy)+'</p>':'')+'</div>';
  return '<header class="page-top">'+(art?'<div class="playlist-heading">'+art+text+'</div>':text)+
    (actions?'<div class="page-actions">'+actions+'</div>':'')+'</header>';
}
// «42 треков · 2 ч 31 мин». Если у части песен длительность неизвестна, честно пишем «больше».
function listSummary(list) {
  const lengths=list.map(track=>Number(track.duration || playedDurations.get(track.id)) || 0);
  const minutes=Math.round(lengths.reduce((sum,seconds)=>sum+seconds,0)/60), hours=Math.floor(minutes/60);
  // Когда неизвестна длина половины песен, сумма ничего не говорит: её не показываем.
  const unknown=lengths.filter(seconds=>!seconds).length*2>lengths.length;
  const time=minutes && !unknown?(lengths.includes(0)?'больше'+' ':'')+(hours?hours+' ч ':'')+minutes%60+' мин':'';
  return [list.length?list.length+' треков':'',time].filter(Boolean).join(' · ');
}
function librarySummary() {
  if(view.name==='likes')return listSummary(visibleTracks(data.likes)) || 'Твоя музыкальная библиотека';
  if(view.name==='group')return listSummary(visibleTracks(librarySelection));
  return view.name==='playlist'?listSummary(visibleTracks(data.playlists.find(item=>item.id===view.playlist)?.tracks||[])):'';
}
// Треки добавили или убрали: число и время в шапке меняются без перерисовки всей страницы.
function refreshSummary() {
  const text=librarySummary(), title=page.querySelector('.page-top h1');
  let copy=page.querySelector('.page-top .page-copy');
  if(!copy && text && title) {
    copy=document.createElement('p');
    copy.className='page-copy';
    title.after(copy);
  }
  if(copy)copy.textContent=text;
}
function libraryTracks() {
  const list = view.name === 'history' ? data.history : view.name === 'group' ? librarySelection : view.name === 'playlist' ? data.playlists.find(p => p.id === view.playlist)?.tracks || [] : data.likes;
  const query = normalize(view.localQuery);
  return visibleTracks(list).filter(t => (!query || normalize([t.title,t.artist,t.album].join(' ')).includes(query)) &&
    (view.localSource === 'all' || t.platform === view.localSource || t.playPlatform === view.localSource));
}
// Длинные списки показываем порциями: тысячи строк сразу подвешивают телефон.
let libraryLimit = 200, libraryLimitFor = '';
// Под длинным списком: показать следующую часть и свернуть обратно.
const moreButtons=(label,action,unfolded)=>label || unfolded?'<div class="more-results">'+(label?btn(label,action,'plus'):'')+(unfolded?btn('Свернуть','fold-list'):'')+'</div>':'';
function libraryResults() {
  if(sortingTracks()){afterSorting(renderCurrentPage);return;}
  refreshSummary();
  const list = libraryTracks();
  const containers = {history:['История пока пуста','Здесь появятся треки, которые ты слушал.'],playlist:['Плейлист пуст','Добавь трек через меню рядом с его названием.'],group:['Здесь пока пусто','Треки появятся после добавления лайков.'],likes:['Пока без лайков','Нажми сердечко рядом с треком или импортируй свою музыку.']};
  const [title,copy] = view.localQuery || view.localSource !== 'all' ? ['Ничего не найдено','Попробуй изменить запрос или фильтр.'] : containers[view.name];
  const listKey = view.name + '|' + view.playlist + '|' + view.localQuery + '|' + view.localSource;
  if (listKey !== libraryLimitFor) { libraryLimitFor = listKey; libraryLimit = 200; }
  if (!list.length) { $('#library-results').innerHTML = blank(title,copy,view.name === 'likes' ? 'heart' : 'music'); return; }
  const html = rows(list.slice(0,libraryLimit),'page',view.name === 'playlist' ? view.playlist : '');
  playScopes.page = list; // играть по порядку можно весь список, даже ещё не показанную часть
  $('#library-results').innerHTML = (['likes','playlist'].includes(view.name) && list.length>1?'<p class="page-status sort-hint">'+'Зажми трек и перетащи, чтобы поменять порядок.'+'</p>':'') + html + moreButtons(list.length>libraryLimit?'Показать ещё (' + (list.length - libraryLimit) + ')':'','library-more',libraryLimit>200);
  if(['likes','playlist'].includes(view.name))bindTrackOrder($('#library-results .tracks'),(from,to)=>{
    if(!moveInLibrary(list,from,to))renderCurrentPage();
  });
}
// Новое место трека в лайках или в открытом плейлисте. shown — показанный список, он меняется на месте.
function moveInLibrary(shown,from,to) {
  if(view.name==='likes') {
    const likes=moveTrack(shown,data.likes,from,to,cachedKey);
    if(!likes)return false;
    data.likes=likes;
    save(data);
    likesSync.reorder();
    return true;
  }
  const playlist=data.playlists.find(item=>item.id===view.playlist);
  if(!playlist)return false;
  // Один трек может стоять в плейлисте дважды, а у старых треков показана копия записи,
  // поэтому каждому показанному треку по порядку находим его собственную запись.
  const originals=new Map();
  let next=0;
  for(const track of shown) {
    const at=playlist.tracks.findIndex((item,index)=>index>=next && cachedKey(item)===cachedKey(track));
    if(at<0)return false;
    originals.set(track,playlist.tracks[at]);
    next=at+1;
  }
  const tracks=moveTrack(shown,playlist.tracks,from,to,item=>originals.get(item)||item);
  if(!tracks)return false;
  playlist.tracks=tracks;
  save(data);
  return true;
}
const libraryTabs = {all:'Все',playlists:'Плейлисты',albums:'Альбомы',artists:'Исполнители'};
function libraryGroups(key) {return groupedTracks(visibleTracks(data.likes),key);}
function openLibraryGroup(group,id,method='pushState') {
  const item=libraryGroups(group).find(candidate=>candidate.id===id);
  view.groupBack='library';
  librarySelection=item?.tracks||[];
  updateSectionUrl(group,id,method);
  go('group',item?.title||id.split('|')[0],false,null);
}
let releaseRequest;
async function openLibraryRelease(link,title,method='pushState') {
  const load=releaseRequest=Symbol();
  const label=title||'Альбом';
  view.groupBack='wave';
  librarySelection=[];
  updateSectionUrl('release',link.url,method);
  go('group',label,false,null);
  $('#library-results').innerHTML='<p class="page-status" role="status">Загружаем треки…</p>';
  const result=await resolveCollection(link,AbortSignal.timeout(10000));
  if(releaseRequest!==load || view.name!=='group' || view.playlist!==label || view.groupBack!=='wave')return;
  librarySelection=result.tracks;
  if(!title && result.name){view.playlist=result.name;renderPage();}
  else libraryResults();
  if(!result.tracks.length)toast('Треки релиза сейчас недоступны');
}

// Имя автора у треков сообщества ведёт в профиль того, кто трек выложил.
function artistText(track,fallback='') {
  const text=esc(track?.artist||fallback);
  if(!text || !track.artist)return text;
  return '<span class="author-link" '+(communityAudioUrl(track)?'data-author="'+esc(track.id.slice(6)):'data-artist="'+storeTrack(track))+'">'+text+'</span>';
}
const authorText=item=>item?.author?'<span class="author-link" data-author-key="'+esc(item.own?'':item.author.key)+'">'+esc(item.author.nickname)+'</span>':'';
const trackAuthors=new Map();
async function openTrackAuthor(id) {
  if(!trackAuthors.has(id)) {
    // На мобильной сети ответ идёт дольше: сразу видно, что нажатие сработало.
    const slow=setTimeout(()=>toast('Открываем профиль…'),250);
    try {
      const {track,author}=await communityRequest('tracks/'+id);
      if(!author){toast('Автор скрыл свой профиль');return;}
      trackAuthors.set(id,track.own?'':author.key);
    } catch(error) {toast(error.message==='not_found'?'Публикация недоступна':'Не удалось открыть профиль автора');return;}
    finally {clearTimeout(slow);}
  }
  openAuthor(trackAuthors.get(id));
}
function openAuthor(key) {
  if(dialog.open)dialog.close();
  if(!nowView.hidden)closeNow();
  if(key)go('user',key);else go('profile');
}
// Страница артиста: у SoundCloud адрес уже есть в ссылке на трек, у остальных ищем артиста по имени.
// «Кино» и «Kino» — один артист: сравниваем имена латиницей.
const latin=Object.fromEntries('а:a,б:b,в:v,г:g,д:d,е:e,ё:e,ж:zh,з:z,и:i,й:y,к:k,л:l,м:m,н:n,о:o,п:p,р:r,с:s,т:t,у:u,ф:f,х:kh,ц:ts,ч:ch,ш:sh,щ:shch,ъ:,ы:y,ь:,э:e,ю:yu,я:ya'.split(',').map(pair=>pair.split(':')));
const artistKey=name=>normalize(String(name||'').replace(/\s+-\s+Topic$/i,'')).replace(/[а-яё]/g,letter=>latin[letter]).replace(/i(?=[aeiou])|kh/g,part=>part==='kh'?'h':'y');
let artistOpening;
async function openArtist(track) {
  if(!track?.artist)return;
  const token=artistOpening=Symbol(), from=view.name+'|'+view.playlist;
  const name=track.artist.replace(/\s+-\s+Topic$/i,'').trim();
  let entity=null;
  const link=track.platform==='soundcloud'?readLink(track.url||''):null;
  if(link?.type==='track')entity={title:name,platform:'soundcloud',type:'artist',url:'https://soundcloud.com/'+new URL(link.url).pathname.split('/')[1]};
  else {
    const slow=setTimeout(()=>toast('Открываем артиста…'),250);
    const first=name.split(/\s*,\s*|\s+(?:feat\.?|ft\.?|&|x|и)\s+/i)[0];
    const plan=track.platform==='youtube'?['youtube','spotify']:['spotify','youtube'];
    for(const wanted of new Set([name,first])) {
      for(const platform of plan) {
        if(entity)break;
        const {artists=[]}=await searchCatalog(platform,'artists',wanted).catch(blankCatalog);
        if(artistOpening!==token){clearTimeout(slow);return;}
        const item=artists.find(row=>normalize(row.title)===normalize(wanted))||artists.find(row=>artistKey(row.title)===artistKey(wanted));
        if(item)entity={...item,title:wanted,platform,type:'artist'};
      }
    }
    clearTimeout(slow);
    if(view.name+'|'+view.playlist!==from)return;
    entity||={title:first,platform:track.platform==='youtube'?'youtube':'spotify',type:'artist',url:''};
  }
  if(dialog.open)dialog.close();
  if(!nowView.hidden)closeNow();
  showSearchEntity(entity,view.name==='search' && !search.collection && !!search.query);
  window.scrollTo(0,0);
}
// Биография под именем артиста. Страница перерисовывается целиком, поэтому состояние живёт в самой подборке.
function artistAbout(collection) {
  const {bio,about}=collection, open=!!collection.bioOpen;
  const link=url=>'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">';
  const own=about?'<p class="artist-own">'+esc(about)+'</p>':'';
  if(bio===undefined)return '<section class="artist-about" id="artist-about"><h2>Биография</h2><p class="page-copy" role="status">Загружаем биографию…</p></section>';
  if(!bio && !own)return '<section class="artist-about" id="artist-about"><h2>Биография</h2><p class="page-copy">'+
    (bio===false?'Не удалось загрузить биографию.':'Биографии этого артиста пока нет.')+'</p></section>';
  const text=bio?bio.sections.map(part=>(part.title?'<h3>'+esc(part.title)+'</h3>':'')+part.paragraphs.map(line=>'<p>'+esc(line)+'</p>').join('')).join(''):'';
  const long=(bio?bio.sections.reduce((sum,part)=>sum+part.paragraphs.join('').length,0):about.length)>420;
  return '<section class="artist-about" id="artist-about"><h2>Биография</h2>'+
    '<div class="artist-text'+(long && !open?' short':'')+'"'+(bio?' lang="'+bio.language+'"':'')+'>'+(text||own)+'</div>'+
    '<div class="artist-foot">'+(long?'<button type="button" class="text-button" data-action="artist-bio" aria-expanded="'+open+'">'+(open?'Свернуть биографию':'Читать полностью')+'</button>':'')+
    (bio?'<small>'+link(bio.url)+'Википедия</a> · '+link('https://creativecommons.org/licenses/by-sa/4.0/')+'CC BY-SA</a></small>':'<small>'+esc(platforms[collection.platform]||'')+'</small>')+'</div></section>';
}
function showArtistAbout(collection) {
  const box=$('#artist-about');
  if(box && view.name==='search' && search.collection===collection)box.outerHTML=artistAbout(collection);
}
async function loadArtistAbout(collection) {
  const link=readLink(collection.url||'');
  const soundcloud=collection.platform==='soundcloud';
  // Википедия иногда просит подождать: пробуем ещё раз.
  for(const pause of [0,2500]) try {
    if(pause)await new Promise(done=>setTimeout(done,pause));
    collection.bio=await loadBiography({name:(collection.name||'').replace(/\s+-\s+Topic$/i,''),
      soundcloud:soundcloud && link?new URL(link.url).pathname.split('/')[1].toLowerCase():'',
      spotify:link?.spotifyId||'',
      // На SoundCloud назваться можно кем угодно: по одному имени верим только большим и подтверждённым профилям.
      byName:!soundcloud || collection.verified || collection.followers>=20000},document.documentElement.lang.slice(0,2)||'ru');
    break;
  } catch {if(pause)collection.bio=false;}
  showArtistAbout(collection);
}
// Имя автора мелкое, пальцем по нему трудно попасть: на телефоне засчитываем и касание рядом с ним.
function nearAuthor(event) {
  if(!phoneViewport.matches || !event.detail)return null;
  const link=event.target.closest?.('button,.now-meta,.sheet-title')?.querySelector('.author-link');
  if(!link)return null;
  const box=link.getBoundingClientRect(),x=event.clientX,y=event.clientY;
  return x>=box.left-12 && x<=box.right+24 && y>=box.top-3 && y<=box.bottom+16 &&
    // В списках обычных песен рядом с именем по-прежнему включается трек.
    (!link.dataset.artist || link.closest('.now-meta,.sheet-title'))?link:null;
}
document.addEventListener('click',event=>{
  const link=event.target.closest?.('.author-link')||nearAuthor(event);
  // В маленьком плеере на телефоне нажатие открывает сам плеер: имя там слишком мелкое, легко промахнуться.
  if(!link || event.defaultPrevented || phoneViewport.matches && link.closest('.player'))return;
  event.preventDefault();event.stopPropagation();
  if(link.dataset.artist)openArtist(getTrack(link.dataset.artist));else if(link.dataset.author)openTrackAuthor(link.dataset.author);else openAuthor(link.dataset.authorKey);
},true);
function libraryCard(title,copy,glyph,image,attrs,author='') {
  const art=image?.playlistUrl?playlistArtwork(image.playlistUrl,true):
    image?.cover?cover(image):'<span class="cover">'+icon(glyph)+'</span>';
  return '<button class="library-card" '+attrs+'>'+art+
    '<strong>'+esc(title)+'</strong><small>'+[esc(copy),author].filter(Boolean).join(' · ')+'</small></button>';
}
function iconAction(glyph,label,action,attrs='') {
  return '<button class="icon-button" data-action="'+action+'" aria-label="'+esc(label)+'" title="'+esc(label)+'" '+attrs+'>'+icon(glyph)+'</button>';
}
function playlistLikeButton(url) {
  const liked=data.likedPlaylists.some(item=>item.url===url);
  return iconAction('heart',liked?'Снять лайк с плейлиста':'Лайкнуть плейлист','toggle-playlist-like','aria-pressed="'+liked+'"');
}
function playlistCoverButton(url) {
  return data.likedPlaylists.some(item=>item.url===url)?
    btn('Изменить обложку','edit-liked-playlist-cover','',false,'data-value="'+esc(url)+'"'):'';
}
function playlistArtwork(url,card=false) {
  const image=playlistCoverUrls.get(url)||artUrl(publicPlaylistCovers.get(url));
  return '<span class="cover'+(card?'':' playlist-heading-cover')+'" data-playlist-art="'+esc(url)+'"'+
    (!card && !image?' hidden':'')+'>'+(card?icon('heart'):'')+
    (image?'<img alt="" src="'+esc(image)+'">':'')+'</span>';
}
function showPlaylistCover(url,image) {
  const previous=playlistCoverUrls.get(url);
  if(previous)URL.revokeObjectURL(previous);
  if(image) {
    playlistCoverUrls.set(url,URL.createObjectURL(image));
    playlistCoverImages.set(url,image);
  } else {
    playlistCoverUrls.delete(url);
    playlistCoverImages.delete(url);
  }
  for(const art of page.querySelectorAll('[data-playlist-art]')) {
    if(art.dataset.playlistArt===url)art.outerHTML=playlistArtwork(url,!art.classList.contains('playlist-heading-cover'));
  }
}
const loadedPlaylistCovers=data.likedPlaylists.length || data.playlists.length?playlistCovers.list().then(records=>{
  let own=false;
  for(const {url,image} of records) {
    const mine=data.playlists.some(item=>ownCoverKey(item)===url);
    own||=mine;
    if(mine || data.likedPlaylists.some(item=>item.url===url))showPlaylistCover(url,image);
  }
  if(!own)return;
  refreshNav();
  if(view.name==='library')renderLibraryCards();
  if(view.name==='playlist')showOwnArtwork();
}).catch(()=>{}):Promise.resolve();
function removePlaylistCover(url) {
  showPlaylistCover(url,null);
  return playlistCovers.set(url,null);
}
// Обложка своего плейлиста: поставленная человеком, а если её нет — от первого трека.
function ownPlaylistCover(playlist) {
  return playlistCoverUrls.get(ownCoverKey(playlist))||artUrl(visibleTracks(playlist.tracks).find(track=>artUrl(track.cover))?.cover);
}
function ownPlaylistArtwork(playlist) {
  const image=ownPlaylistCover(playlist);
  return '<button type="button" class="cover playlist-heading-cover own-cover" data-action="edit-playlist-cover" data-playlist="'+esc(playlist.id)+'" title="Изменить обложку" aria-label="Изменить обложку">'+
    icon('music')+(image?'<img alt="" src="'+esc(image)+'">':'')+'<span class="own-cover-edit">'+icon('palette')+'</span></button>';
}
function showOwnArtwork() {
  const playlist=data.playlists.find(item=>item.id===view.playlist), art=page.querySelector('.own-cover');
  if(playlist && art)art.outerHTML=ownPlaylistArtwork(playlist);
}
function collectionLikeRow(list) {
  const tracks=visibleTracks(list);
  if(!tracks.length)return '';
  const likes=new Set(visibleTracks(data.likes).map(trackKey));
  const allLiked=tracks.every(track=>likes.has(trackKey(track)));
  return sheetRow('heart',allLiked?'Убрать лайки с треков':'Лайкнуть все','','toggle-collection-likes','aria-pressed="'+allLiked+'"');
}
// Меню публикации и найденной коллекции: всё, что раньше стояло рядом кнопок и налезало на название.
function collectionMenuRows() {
  const found=view.name==='search', collection=found?search.collection:communityPagePlaylist;
  const list=found?search.tracks:communityPageTracks, track=view.name==='published-track'?list[0]:null;
  const ownList=!found && collection?.own?data.playlists.find(item=>item.publicId===view.playlist):null;
  const cover=!ownList && collection?.url && data.likedPlaylists.some(item=>item.url===collection.url);
  return (collection?collectionLikeRow(list):'')+
    (collection && list.length?sheetRow('plus','Добавить треки в плейлист','','add-collection-to-playlist'):'')+
    (list.length && rooms.active()?sheetRow('room','Всё в комнату','','room-add-all'):'')+
    (!found && list.length?sheetRow('download','Скачать треки','','download-public-tracks'):'')+
    (cover?sheetRow('folder','Изменить обложку','','edit-liked-playlist-cover','data-value="'+esc(collection.url)+'"'):'')+
    (ownList?sheetRow('palette','Изменить обложку','','edit-playlist-cover','data-playlist="'+esc(ownList.id)+'"'):'')+
    (track?.own?sheetRow('folder','Изменить обложку','','edit-community-cover','data-id="'+storeTrack(track)+'"'):'')+
    (!found && (collection?.own || track?.own)?sheetRow('shield','Снять с публикации','','unpublish-community'):'')+
    (!found && collection?.own?sheetRow('x','Удалить плейлист','','delete-playlist'):'');
}
function renderLibraryCards() {
  const key=view.libraryTab;
  const filter=normalize(view.localQuery);
  const matches=value=>!filter || normalize(value).includes(filter);
  const sorted=list=>view.librarySort ? [...list].sort((a,b)=>(a.name || a.title).localeCompare(b.name || b.title,'ru')) : list;
  const playlists=key==='all'||key==='playlists' ? [
    ...(matches('Мои лайки Любимые') ? [libraryCard('Мои лайки',visibleTracks(data.likes).length+' треков','heart',null,'data-view="likes"')] : []),
    ...(matches('Мои файлы Своя музыка') ? [libraryCard('Мои файлы','Своя музыка с устройства','folder',null,'data-view="files"')] : []),
    ...sorted(data.playlists.filter(p=>matches(p.name))).map(p=>{
      const tracks=visibleTracks(p.tracks);
      return libraryCard(p.name,tracks.length+' треков','folder',{cover:ownPlaylistCover(p)},'data-view="playlist" data-id="'+esc(p.id)+'"');
    }),
    ...(filter ? [] : [libraryCard('Плейлист по ссылке','Найти и лайкнуть треки','plus',null,'data-action="bulk"')])
  ] : [];
  const groups=key==='all' ? ['albums','artists'] : key==='playlists' ? [] : [key];
  const cards=[...playlists,...groups.flatMap(group=>{
    const list=libraryGroups(group);
    const filtered=sorted(list.filter(x=>matches(x.title+' '+x.detail)));
    return filtered.map(({title,detail,tracks,id})=>libraryCard(title,[detail,tracks.length+' треков'].filter(Boolean).join(' · '),
      group==='artists' ? 'audio' : 'music',tracks.find(t=>artUrl(t.cover)),'data-action="library-group" data-group="'+group+'" data-value="'+esc(id)+'"'));
  })];
  if(!offlineMode && !filter && ['all','playlists'].includes(key))
    cards.unshift(libraryCard('Мои публикации','Треки, которые ты опубликовал','audio',null,'data-view="uploads"'));
  const saved=!offlineMode && ['all','playlists'].includes(key)?data.likedPlaylists.filter(p=>matches(p.name)).map(p=>
    libraryCard(p.name,'Плейлист в лайках','heart',{playlistUrl:p.url},'data-action="open-liked-playlist" data-value="'+esc(p.url)+'"')):[];
  $('#library-cards').innerHTML=cards.length || saved.length ? '<div class="library-grid">'+cards.join('')+'</div>'+
    (saved.length?'<section class="catalog-section"><header><h2>Плейлисты в лайках</h2></header><div class="library-grid">'+saved.join('')+'</div></section>':'') :
    blank(filter?'Ничего не найдено':'Пока пусто',filter?'Попробуй изменить запрос.':'Отметь треки, чтобы они появились в медиатеке.','folder');
}
let localFiles=[];
const downloadedPrefix='file:download:';
const isDownloaded=file=>file.id.startsWith(downloadedPrefix);
let downloadBatch=null;
const autoDownloads=createAutoDownloads({
  getLikes:()=>data.likes,
  storageKey:'seele.auto-download.'+(browserProfile||'default'),
  ready:()=>!offlineMode && navigator.onLine!==false && !downloadBatch,
  onSaved:()=>{if(view.name==='files')renderFiles();}
});
let downloadReport=null;
async function downloadToDevice(tracks) {
  if(downloadBatch){go('files');return;}
  if(!tracks.length)return;
  const controller=new AbortController();
  navigator.storage?.persist?.().catch(()=>{});
  downloadBatch={controller,total:tracks.length,current:0};
  downloadReport=null;
  go('files');
  const report={downloaded:0,saved:0,failed:[],pending:[]};
  let index=0;
  try {
    await autoDownloads.pause();
    for(;index<tracks.length;index++) {
      if(controller.signal.aborted)break;
      downloadBatch.current=index+1;
      renderDownloadProgress();
      const track=tracks[index];
      const current=sameTrack(track,playback.current)?playback.current:null;
      try {
        const result=await downloadTrack(current?{...track,...current}:track,controller.signal);
        if(result==='downloaded')report.downloaded++;
        else if(result==='unavailable')report.failed.push({track,reason:'Полная запись не найдена'});
        else report.saved++;
      } catch {
        if(controller.signal.aborted)break;
        report.failed.push({track,reason:'Ошибка скачивания или сохранения'});
      }
    }
  } finally {
    report.pending=tracks.slice(index);
    downloadReport=report;
    downloadBatch=null;
    if(controller.signal.aborted)toast('Скачивание отменено');
    if(view.name==='files')renderFiles();
    autoDownloads.sync();
  }
}
// Удаляет только скачанное из Seele. Свои добавленные файлы, лайки и плейлисты остаются.
const megabytes=files=>{
  const size=files.reduce((sum,file)=>sum+(file.size||0),0)/1048576;
  return (size<10?Math.max(.1,size).toFixed(1):size.toFixed(0))+' '+'МБ';
};
async function pickDownloads() {
  if(downloadBatch)return;
  const list=orderFiles(await listFiles()).filter(isDownloaded);
  if(!list.length){toast('Скачанных треков нет.');return;}
  pickTracks({title:'Удалить скачанные',note:'Отметь треки, которые больше не нужны на этом устройстве. Из лайков и плейлистов они не пропадут.',
    list,searchLabel:'Поиск в скачанных',allLabel:'Выбрать все скачанные:',glyph:'x',
    detail:file=>[file.artist,megabytes([file])].filter(Boolean).join(' · '),
    submitLabel:picked=>picked.size?'Удалить:'+' '+picked.size+' · '+megabytes([...picked]):'Удалить',
    onSubmit:picked=>removeDownloads([...picked],picked.size===list.length)});
}
async function removeDownloads(files,everything) {
  if(downloadBatch){toast('Сначала дождись конца скачивания или отмени его.');return;}
  dialog.close();
  toast('Удаляем…');
  try {
    // Чтобы автозагрузка не скачала удалённое снова. Удалили всё — сама она больше ничего не скачивает, как и раньше.
    const keys=files.map(file=>file.id.slice(downloadedPrefix.length));
    if(everything)await autoDownloads.skipAll(keys);else autoDownloads.skip(...keys);
    for(const file of files)await removeFile(file.id);
    downloadReport=null;
    toast('Удалено:'+' '+files.length+' · '+'Освободилось:'+' '+megabytes(files));
  } catch {toast('Не удалось удалить файл');}
  if(view.name==='files')renderFiles();
}
function renderDownloadReport() {
  const report=downloadReport;
  if(!report)return '';
  const count=(label,n)=>esc(label)+' '+n;
  const summary=[
    count('Скачано:',report.downloaded),count('Уже на устройстве:',report.saved),
    count('Не скачалось:',report.failed.length),count('Не обработано:',report.pending.length)
  ].join(' · ');
  const problems=report.failed.map(({track,reason})=>'<li>'+esc(trackQuery(track)||track.id)+' · '+esc(reason)+'</li>');
  if(report.pending.length)problems.push(...report.pending.map(track=>'<li>'+esc(trackQuery(track)||track.id)+' · '+'Скачивание не завершено'+'</li>'));
  const details=problems.length?'<details><summary>Посмотреть пропущенные треки</summary><ul>'+problems.join('')+'</ul></details>':'';
  const retry=problems.length && !offlineMode && [...report.failed.map(item=>item.track),...report.pending].some(canDownload)
    ? btn('Повторить пропущенные','retry-downloads','download'):'';
  return '<section class="setting" aria-label="Результат скачивания"><p role="status">'+summary+'</p>'+details+retry+'</section>';
}
function renderDownloadProgress() {
  const progress=$('#download-progress');
  if(progress && downloadBatch)progress.textContent='Скачиваем трек:'+' '+downloadBatch.current+' / '+downloadBatch.total;
}
async function renderFiles() {
  const files=orderFiles(await listFiles());
  if(view.name!=='files')return;
  const usage=await storageUsage();
  const size=usage?'Занято на устройстве:'+' '+(usage.usage/1048576).toFixed(0)+' '+'МБ':'';
  if(view.name!=='files')return;
  if(sortingTracks()){afterSorting(()=>{if(view.name==='files')renderFiles();});return;}
  localFiles=files;
  const notes=[size,localFiles.length>1?'Зажми трек и перетащи, чтобы поменять порядок.':''].filter(Boolean);
  const note=notes.length?'<p class="page-status sort-hint">'+notes.join(' · ')+'</p>':'';
  const actions=btn('Добавить музыку','add-files','plus',true)+(localFiles.length?iconAction('play','Слушать','play-files'):'')+
    (offlineMode && (window.seeleDesktop || window.SeeleNative?.retry)?btn('Подключиться к сайту','retry-online','link'):'')+
    (downloadBatch?btn('Отменить скачивание','cancel-download','x'):localFiles.some(isDownloaded)?btn('Удалить скачанные','remove-downloads','x'):'');
  page.innerHTML=head('Мои файлы','Своя музыка с этого устройства — играет без интернета. Файлы никуда не отправляются.',pageTools(actions))+note+
    (downloadBatch?'<p id="download-progress" class="page-status" role="status"></p>':'')+
    renderDownloadReport()+
    '<input id="files-input" type="file" multiple hidden accept="audio/*,.mp3,.m4a,.aac,.flac,.ogg,.oga,.opus,.wav,.webm">'+
    (localFiles.length?rows(localFiles):blank('Пока пусто','Нажми «Добавить музыку» и выбери mp3 или другие аудиофайлы с устройства.','folder'));
  bindTrackOrder(page.querySelector('.tracks'),(from,to)=>{
    localFiles.splice(to,0,...localFiles.splice(from,1));
    if(!saveFilesOrder(localFiles))toast('Не удалось сохранить порядок: на устройстве мало места');
  });
  renderDownloadProgress();
  $('#files-input').addEventListener('change',async event=>{
    const picked=[...event.target.files];
    event.target.value='';
    if(!picked.length)return;
    try {
      toast('Добавляем файлы…');
      const added=await addFiles(picked);
      toast(added.length?'Добавлено:'+' '+added.length:'Это не аудиофайлы');
    } catch {
      toast('Не удалось сохранить файлы: на устройстве мало места или браузер запретил хранение');
    }
    if(view.name==='files')renderFiles();
  });
}
// Шапка лайков, файлов, плейлиста и медиатеки: на виду главное, остальное — за тремя точками.
const menuPlaylist=control=>data.playlists.find(item=>item.id===(control.dataset.playlist||view.playlist));
function pageTools(actions) {
  return '<div class="page-tools">'+actions+iconAction('more','Ещё','page-menu','aria-haspopup="dialog"')+'</div>';
}
// Строки меню плейлиста. data-playlist — чей это плейлист: меню открывают и с других страниц.
function playlistMenuRows(playlist) {
  const id='data-playlist="'+esc(playlist.id)+'"';
  const tracks=visibleTracks(playlist.tracks), likes=new Set(visibleTracks(data.likes).map(trackKey));
  const allLiked=tracks.length>0 && tracks.every(track=>likes.has(trackKey(track)));
  // Публикацию ставим первой: среди остальных строк её не замечали.
  return (offlineMode || playlist.published?'':sheetRow('link','Сделать публичным','Появится в поиске у всех','publish-playlist',id))+
    sheetRow('plus','Добавить из лайков','','playlist-from-likes',id)+
    (tracks.length?sheetRow('heart',allLiked?'Убрать лайки с треков':'Лайкнуть все','','toggle-collection-likes',id+' aria-pressed="'+allLiked+'"'):'')+
    (!offlineMode && playlist.tracks.some(canDownload)?sheetRow('download','Скачать треки','Сохранить в «Мои файлы»','download-collection',id):'')+
    (tracks.length?sheetRow('list-music','Скопировать список','','copy-playlist',id):'')+
    sheetRow('palette','Изменить обложку','','edit-playlist-cover',id)+
    (!offlineMode && playlist.published?
      sheetRow('folder','Открыть публикацию','','view-published-playlist',id)+sheetRow('link','Обновить публикацию','','publish-playlist',id)+
        sheetRow('shield','Сделать приватным','Пропадёт из поиска и по ссылке','unpublish-playlist',id):'')+
    sheetRow('x','Удалить плейлист','','delete-playlist',id);
}
// Меню плейлиста по правой кнопке мыши (рядом с курсором) или по долгому нажатию пальцем (по центру).
function playlistMenu(id,point) {
  const playlist=data.playlists.find(item=>item.id===id);
  if(!playlist)return;
  const tracks=visibleTracks(playlist.tracks).length;
  modal(playlist.name,'<div class="sheet-list page-menu">'+
    (tracks?sheetRow('play','Слушать плейлист','','play-local-collection','data-playlist="'+esc(id)+'"'):'')+playlistMenuRows(playlist)+'</div>');
  dialog.querySelector('.page-menu').addEventListener('click',event=>{if(event.target.closest('.sheet-row'))dialog.close();});
  if(point)placeMenu(point);
}
// Открытое меню — рядом с курсором, но целиком на экране.
function placeMenu(point) {
  dialog.classList.add('menu-dialog');
  dialog.style.setProperty('--menu-x',Math.max(8,Math.min(point.x,innerWidth-dialog.offsetWidth-8))+'px');
  dialog.style.setProperty('--menu-y',Math.max(8,Math.min(point.y,innerHeight-dialog.offsetHeight-8))+'px');
}
async function unpublishPlaylist(playlist) {
  if(!playlist?.published || offlineMode || changingPlaylists.has(playlist.id))return;
  changingPlaylists.add(playlist.id);
  try {
    await communityRequest('playlists/'+playlist.publicId,{method:'DELETE'});
    playlist.published=false; // publicId остаётся: если снова сделать публичным, старая ссылка заработает
    save(data);
    if(view.name==='published-playlist' && view.playlist===playlist.publicId)go('playlist',playlist.id);
    toast('Плейлист теперь приватный');
  } catch {toast('Не удалось сделать плейлист приватным.');}
  finally {changingPlaylists.delete(playlist.id);}
}
function bindPlaylistMenu() {
  let hold=null;
  const find=event=>event.target.closest?.('[data-view="playlist"][data-id]');
  const cancel=()=>{clearTimeout(hold?.timer);hold=null;};
  const openByTouch=item=>{
    cancel();
    playlistMenu(item.dataset.id);
    // Палец ещё на экране: когда его отпустят, клик не должен открыть плейлист или закрыть меню.
    const swallow=event=>{event.preventDefault();event.stopImmediatePropagation();};
    const finish=()=>{
      for(const name of ['pointerup','pointercancel','touchend'])window.removeEventListener(name,finish,true);
      setTimeout(()=>window.removeEventListener('click',swallow,true),80);
    };
    window.addEventListener('click',swallow,true);
    for(const name of ['pointerup','pointercancel','touchend'])window.addEventListener(name,finish,true);
  };
  document.addEventListener('pointerdown',event=>{
    cancel();
    const item=event.pointerType!=='mouse' && event.isPrimary && find(event);
    if(item)hold={item,x:event.clientX,y:event.clientY,timer:setTimeout(()=>{if(item.isConnected)openByTouch(item);},450)};
  });
  document.addEventListener('pointermove',event=>{if(hold && Math.hypot(event.clientX-hold.x,event.clientY-hold.y)>10)cancel();});
  for(const name of ['pointerup','pointercancel'])document.addEventListener(name,cancel);
  document.addEventListener('contextmenu',event=>{
    if(dialog.open && dialog.querySelector('.page-menu')) {
      event.preventDefault();
      if(event.target===dialog && dialog.classList.contains('menu-dialog'))dialog.close();
      return;
    }
    const item=find(event);
    if(!item)return;
    event.preventDefault();
    if(hold)openByTouch(item); // телефон сообщил о долгом нажатии раньше таймера
    else playlistMenu(item.dataset.id,{x:event.clientX,y:event.clientY});
  });
}
bindPlaylistMenu();
// Правая кнопка мыши по треку — короткое меню. На телефоне долгое нажатие занято перестановкой треков.
let lastPointer='';
document.addEventListener('pointerdown',event=>{lastPointer=event.pointerType;},true);
document.addEventListener('contextmenu',event=>{
  if(event.defaultPrevented || lastPointer!=='mouse')return;
  if(event.target.closest?.('input,textarea,a[href]'))return;
  const row=event.target.closest?.('article.track,.phone-song,[data-action="track"][data-id],.now-playing');
  if(!row)return;
  const button=row.matches('[data-id]')?row:row.querySelector('[data-action="track-menu"][data-id],[data-action="track"][data-id]');
  const track=row.matches('.now-playing')?playback.current:getTrack(button?.dataset.id);
  if(!track)return;
  event.preventDefault();
  quickMenu(track,{x:event.clientX,y:event.clientY});
});
function pageMenuRows() {
  const auto=autoDownloads.enabled();
  const autoRow=offlineMode?'':sheetRow('download','Автозагрузка лайков',auto?'Включена':'Выключена','toggle-auto-download',
    'role="switch" aria-checked="'+auto+'"').replace('</button>','<i class="menu-switch"></i></button>');
  if(view.name==='files')return (localFiles.length?sheetRow('shuffle','Перемешать','','shuffle-files'):'')+
    (offlineMode?'':sheetRow('audio','Опубликовать трек','','upload-own-track'))+autoRow+
    (!downloadBatch && localFiles.some(isDownloaded)?sheetRow('x','Удалить скачанные','Можно выбрать какие','remove-downloads'):'');
  if(view.name==='library')return sheetRow('plus','Новый плейлист','','new-playlist')+sheetRow('download','Перенести музыку','','import')+
    (offlineMode?'':sheetRow('audio','Опубликовать трек','','upload-own-track')+sheetRow('folder','Мои публикации','','my-uploads'));
  const playlist=view.name==='playlist' && data.playlists.find(item=>item.id===view.playlist);
  if(playlist)return playlistMenuRows(playlist);
  if(['search','published-playlist','published-track'].includes(view.name))return collectionMenuRows();
  return sheetRow('shuffle','Перемешать список','','reorder-likes')+
    (!offlineMode && data.likes.some(canDownload)?sheetRow('download','Скачать треки','Сохранить в «Мои файлы»','download-collection'):'')+autoRow+
    sheetRow('plus','Новый плейлист','','new-playlist')+sheetRow('heart','Лайкнуть по ссылке','','bulk')+
    sheetRow('download','Перенести музыку','','import')+sheetRow('person','Аккаунт','','account');
}
function pageMenu() {
  const title={search:search.collection?.name||'Коллекция','published-playlist':communityPagePlaylist?.title,'published-track':communityPageTracks[0]?.title,files:'Мои файлы',library:'Медиатека',playlist:data.playlists.find(item=>item.id===view.playlist)?.name}[view.name]||'Мои лайки';
  modal(title,'<div class="sheet-list page-menu">'+pageMenuRows()+'</div>');
  dialog.querySelector('.page-menu').addEventListener('click',event=>{
    const row=event.target.closest('.sheet-row');
    if(row && row.dataset.action!=='toggle-auto-download')dialog.close();
  });
}
// Перенос из других сервисов на виду: в меню «Ещё» его не находили.
function transferBanner() {
  return '<button type="button" class="transfer-banner" data-action="import"><span class="transfer-glyph">'+icon('download')+'</span>'+
    '<span class="pick-text"><b>Перенести музыку</b><small>Из Яндекс Музыки, Spotify, SoundCloud и YouTube</small></span>'+icon('chevron-right')+'</button>';
}
function renderLibrary() {
  librarySelection=[];
  const key=view.libraryTab;
  const tabs=Object.entries(libraryTabs).map(([value,label])=>chip(esc(label),'library-tab',key===value,'data-value="'+value+'"')).join('');
  const desktop='<div class="library-title">'+head('Медиатека','Плейлисты, любимые треки и исполнители.',
    pageTools(btn('Лайкнуть по ссылке','bulk','heart',true)+iconAction('plus','Новый плейлист','new-playlist')))+'</div>';
  const phone='<div class="phone-library-toolbar"><h1>Медиатека</h1>'+
    iconAction('sort','По алфавиту','library-sort','aria-pressed="'+view.librarySort+'"')+
    iconAction('search','Поиск в медиатеке','library-query','aria-expanded="'+view.libraryFilter+'"')+
    iconAction('plus','Добавить в медиатеку','library-add')+'</div>';
  page.innerHTML=desktop+phone+transferBanner()+'<div class="chips library-tabs">'+tabs+'</div>'+
    (view.libraryFilter ? '<input id="phone-library-query" class="field phone-library-query" type="search" placeholder="Плейлист, альбом или артист" aria-label="Поиск в медиатеке" value="'+esc(view.localQuery)+'">' : '')+'<div id="library-cards"></div>';
  $('#phone-library-query')?.addEventListener('input',event=>{view.localQuery=event.target.value;renderLibraryCards();});
  renderLibraryCards();
}
function rememberQuery(query=search.query) {
  if(!query.trim())return;
  data.recentSearches=recentQuery(data.recentSearches,query);
  save(data);
}
function catalogTabs() {
  return '<div class="phone-search-tabs catalog-tabs" aria-label="Тип результатов">'+Object.entries(searchTypes).map(([id,label])=>
    chip(label,'search-type',search.type===id,'data-value="'+id+'"')).join('')+'</div>';
}
function searchHistory() {
  const entries=data.recentSearches;
  return '<section class="search-recents"><header><h2>Недавние запросы</h2>'+
    (entries.length ? '<button class="text-button" data-action="search-clear">Очистить</button>' : '')+
    '</header>'+entries.map((query,i)=>'<div class="search-recent-row"><button class="recent-query" data-action="search-recall" data-value="'+i+'">'+icon('history')+'<span>'+esc(query)+'</span></button>'+
    iconAction('x','Удалить запрос '+query,'search-remove','data-value="'+i+'"')+'</div>').join('')+
    (entries.length ? '' : '<p class="page-status">Здесь появятся запросы, которые ты открывал.</p>')+'</section>';
}
function catalogCards(list) {
  return '<div class="library-grid catalog-grid">'+list.map(item=>{
    visibleSearchEntities.set(item.id,item);
    const name=item.platform==='local'?'Медиатека':platforms[item.platform]||'';
    const details=[item.artist,name,item.count?item.count+' треков':''].filter(Boolean).join(' · ');
    const glyph=item.type==='artist'?'audio':item.type==='album'?'music':'folder';
    return libraryCard(item.title,details,glyph,item,'data-action="search-entity" data-value="'+esc(item.id)+'"',authorText(item));
  }).join('')+'</div>';
}
function matchingPlaylists() {
  if(data.source==='spotify' || data.source==='seele')return [];
  const match=normalize(search.query);
  return data.playlists.filter(p=>normalize(p.name).includes(match)).map(p=>{
    const tracks=visibleTracks(p.tracks);
    return {id:'local:'+p.id,localId:p.id,title:p.name,count:tracks.length,cover:ownPlaylistCover(p),platform:'local',type:'playlist'};
  });
}
function catalogSection(key,list,body) {
  if(!list.length)return '';
  const label=key==='tracks'?'Треки':entityLabels[key];
  return '<section class="catalog-section"><header><h2>'+label+'</h2>'+
    (list.length>(key==='tracks'?8:6) ? '<button class="text-button" data-action="search-type" data-value="'+key+'">Показать все</button>' : '')+
    '</header>'+body+'</section>';
}
function searchResultBody() {
  const {type,results,query,status}=search;
  visibleSearchEntities.clear();
  const playlists=[...matchingPlaylists(),...results.playlists];
  if(type==='all' && (query || data.source==='seele')) {
    const tracks=results.tracks;
    const section=catalogSection('tracks',tracks,tracks.length?rows(tracks.slice(0,8)):'')+
      catalogSection('artists',results.artists,results.artists.length?catalogCards(results.artists.slice(0,6)):'')+
      catalogSection('playlists',playlists,playlists.length?catalogCards(playlists.slice(0,6)):'')+
      catalogSection('albums',results.albums,results.albums.length?catalogCards(results.albums.slice(0,6)):'');
    if(tracks.length)playScopes.page=tracks;
    if(section)return section;
  }
  if(type==='tracks' && results.tracks.length) {
    const list=results.tracks;
    const first=rows(list.slice(0,search.shown));
    playScopes.page=list;
    return first+moreButtons(list.length>search.shown?'Показать ещё':'','search-more',search.shown>30);
  }
  const list=type==='playlists'?playlists:results[type]||[];
  if(list.length && type!=='tracks') {
    const first=catalogCards(list.slice(0,search.shown));
    return first+moreButtons(list.length>search.shown?'Показать ещё':'','search-more',search.shown>30);
  }
  if(status && (searchBusy || searchFailed))return '';
  if(type==='playlists' && !query)return '<div class="library-grid">'+
    libraryCard('Плейлист по ссылке','Spotify, SoundCloud или YouTube','link',null,'data-action="bulk"')+'</div>';
  return blank(query ? 'Ничего не найдено' : 'Что будем слушать?',
    query ? 'Попробуй имя исполнителя, название без дополнительных слов или другой источник.' : 'Найди трек, исполнителя или плейлист. Можно вставить ссылку.','search');
}
// Аватарку могли скрыть от нас (или она удалена): вместо сломанной картинки показываем значок — в чате, комнатах и списках.
document.addEventListener('error',event=>{
  const image=event.target;
  if(image instanceof HTMLImageElement && image.isConnected && image.getAttribute('src')?.startsWith('/api/profile/avatar/'))image.outerHTML=icon('person');
},true);
// People found by @nickname or name, shown above music results.
const peopleCache=new Map();
async function peopleInSearch(query) {
  query=(query||'').trim();
  if(query.length<2 || readLink(query) || search.collection || query!==search.peopleQuery)return;
  let pending=peopleCache.get(query);
  if(!pending) {
    pending=listener.searchPeople(query).then(result=>result.people||[],()=>{
      // Сбой не запоминаем: следующая попытка спросит заново.
      peopleCache.delete(query);
      return [];
    });
    peopleCache.set(query,pending);
    if(peopleCache.size>40)peopleCache.delete(peopleCache.keys().next().value);
  }
  const people=await pending;
  if(view.name!=='search' || search.query.trim()!==query || !people.length || page.querySelector('.people-in-search'))return;
  const block=document.createElement('section');
  block.className='people-in-search';
  block.innerHTML='<h2>Люди</h2><div class="people-list">'+people.slice(0,8).map(person=>'<button type="button" class="person-chip" data-view="user" data-id="'+esc(person.key)+'">'+
    '<span class="listener-avatar">'+(person.avatar?'<img alt="" src="'+esc(person.avatar)+'">':icon('person'))+'</span><span><b><span>'+esc(person.nickname)+'</span>'+personBadges(person)+'</b>'+(person.handle?'<small>@'+esc(person.handle)+'</small>':'')+'</span></button>').join('')+'</div>';
  const anchor=page.querySelector('.catalog-tabs')||page.firstElementChild;
  if(anchor)anchor.after(block); else page.prepend(block);
}
function searchHeader() {
  const title=head('Поиск музыки',search.query && !readLink(search.query) ? 'Результаты для «'+search.query+'»' : 'Треки, исполнители и плейлисты');
  const phone=phoneViewport.matches;
  const spotify=data.source==='spotify' && search.query && !readLink(search.query) && !searchBusy ?
    '<a class="text-button spotify-search-link" href="https://open.spotify.com/search/'+encodeURIComponent(search.query)+
      '" target="_blank" rel="noopener noreferrer">'+icon('link')+'Открыть поиск в Spotify</a>' : '';
  const community=!offlineMode && data.source!=='seele'?btn('Музыка сообщества','browse-community','music'):'';
  return (phone?'':title)+'<div class="search-tools">'+catalogTabs()+community+'</div>'+spotify;
}

function renderPage() {
  if(['uploads','published-track','published-playlist'].includes(view.name)){renderCommunityPage();return;}
  if(view.name==='profile'){listenerViews.profilePage();return;}
  if(view.name==='leaders'){listenerViews.leadersPage();return;}
  if(view.name==='user'){listenerViews.userPage(view.playlist);return;}
  if(view.name==='premium'){listenerViews.premiumPage({returned:view.playlist==='returned'});return;}
  if (view.name === 'library') {renderLibrary();return;}
  if (view.name === 'files') {renderFiles();return;}
  if(view.name==='search') {
    if(search.collection) {
      const list=search.tracks,collection=search.collection;
      const back=search.returnToResults?btn('К результатам','search-back','chevron'):'';
      const original=urlValue(collection.url) ? '<a class="outline-button" href="'+esc(collection.url)+'" target="_blank" rel="noopener noreferrer">Открыть источник</a>' : '';
      const playlistUrl=collection.type==='playlist'?collection.url:'';
      const artist=collection.type==='artist';
      const actions=(list.length?btn('Слушать','play-search-collection','play',true):'')+(playlistUrl?playlistLikeButton(playlistUrl):'');
      page.innerHTML=head(collection.name||'Коллекция',[platforms[collection.platform],listSummary(list)].filter(Boolean).join(' · '),
        list.length || playlistUrl?pageTools(back+actions+original):back+original,playlistUrl?playlistArtwork(playlistUrl):artist?cover(collection).replace('class="cover"','class="cover playlist-heading-cover artist-photo"'):'')+
        (artist?artistAbout(collection)+(list.length?'<h2 class="artist-tracks">Треки</h2>':''):'')+
        (collection.partial ? '<p class="page-status">Показаны доступные треки с этой страницы источника.</p>' : '')+
        (list.length?rows(list):searchBusy?'<p class="page-status" role="status">Загружаем треки…</p>':
          blank('Треки недоступны',search.status||'Попробуй поискать отдельную песню или открыть источник.','folder'));
      return;
    }
    const status=search.status;
    page.innerHTML=searchHeader()+
      (phoneViewport.matches && !search.query && search.type!=='playlists' && data.source!=='seele' ? searchHistory() : '')+
      (status ? '<p class="page-status" role="status">'+esc(status)+(searchFailed ? ' '+btn('Повторить','search-retry','history'):'')+'</p>' : '')+
      (phoneViewport.matches && !search.query && search.type!=='playlists' && data.source!=='seele' ? '' : searchResultBody());
    peopleInSearch(search.query);
    return;
  }
  if (view.name === 'settings') { renderSettings(); return; }
  const playlist = data.playlists.find(p => p.id === view.playlist);
  const title = view.name === 'group' ? view.playlist : view.name === 'playlist' ? playlist?.name || 'Плейлист' : view.name === 'likes' ? 'Мои лайки' : 'История';
  const actions = view.name === 'likes' ? btn('Случайные из лайков','shuffle-likes','shuffle',true)+btn('Добавить из файлов','like-files','folder')+roomAllButton() :
    view.name === 'playlist' && playlist ? btn('Слушать плейлист','play-local-collection','play',true)+btn('Добавить из лайков','playlist-from-likes','heart',false,'data-playlist="'+esc(playlist.id)+'"')+
      (offlineMode || playlist.published?'':btn('Сделать публичным','publish-playlist','link',false,'data-accent data-playlist="'+esc(playlist.id)+'"'))+roomAllButton() :
    view.name === 'group' ? btn('Назад','back-library','folder') : '';
  const selector = Object.entries(platforms).map(([key,label]) => chip(esc(label),'library-filter',view.localSource === key,'data-value="' + key + '"')).join('');
  const short = data.playlists.map(p => '<button class="chip' + classActive(p.id === view.playlist) + '" data-view="playlist" data-id="' + esc(p.id) + '">' + esc(p.name) + '</button>').join('');
  const downloadable=view.name==='likes'?data.likes:view.name==='playlist'?playlist?.tracks:[];
  const downloadAction=!offlineMode && (view.name==='likes' || downloadable?.some(canDownload))
    ? iconAction('download','Скачать треки','download-collection') : '';
  page.innerHTML = head(title,librarySummary(),view.name==='likes' || playlist?pageTools(actions+downloadAction):actions,view.name==='playlist' && playlist?ownPlaylistArtwork(playlist):'') +
    (view.name==='likes' && data.likes.length<30?transferBanner():'') +
    ((view.name === 'likes' || view.name === 'playlist' && data.playlists.length>1) && short ? '<div class="page-filters playlist-strip">' + short + '</div>' : '') +
    '<div class="page-filters library-bar"><input class="field" id="library-input" type="search" placeholder="Поиск в библиотеке" aria-label="Поиск в библиотеке" value="' +
    esc(view.localQuery) + '"><div class="source-filter">' + selector + '</div></div>'+'<div id="library-results"></div>';
  libraryResults();
  $('#library-input').addEventListener('input',event => {view.localQuery = event.target.value;libraryResults();});
}
function renderCurrentPage() {
  if (view.name === 'wave') recents();
  else if (['likes','playlist','history','group'].includes(view.name)) libraryResults();
  else if (view.name === 'library') renderLibrary();
  else if (view.name === 'search') renderPage();
}
function renderSettings() {
  const state={offline:offlineMode,desktop:!!window.seeleDesktop?.discordSettings};
  const section=settingsSection(view.playlist,state);
  if(!section) {
    page.innerHTML=head('Настройки','',btn('Вайб-режим','vibe','maximize',true))+settingsIndex(state,{icon,language:languagePicker('Язык интерфейса')});
    bindResumeSetting();
    if(state.desktop)bindDiscordSettings();
    return;
  }
  const bodies={
    account:()=>'<section class="setting account-setting"><div class="listener-nav">'+
    '<button class="outline-button" data-view="profile">'+icon('person')+'Мой профиль</button></div>'+
    (offlineMode?'':'<h3>Аккаунты на этом устройстве</h3><div class="account-switcher" id="account-switcher"></div>')+
    (offlineMode?'':'<div id="account-credentials"><h3>Почта и пароль</h3><p class="studio-note" data-current-email></p>'+
      '<div class="listener-nav"><button type="button" class="outline-button" data-change-email disabled>Изменить почту</button>'+
      '<button type="button" class="outline-button" data-change-password disabled>Изменить пароль</button></div>'+
      '<p class="studio-note">После сохранения на других устройствах нужно будет войти заново.</p><p class="page-status" role="status"></p></div>'+
      '<div id="email-two-step" hidden><h3>Двухэтапный вход</h3>'+
      '<p class="studio-note">При входе Seele будет запрашивать код из письма.</p><button class="outline-button" type="button"></button>'+
      '<p class="page-status" role="status" hidden></p></div>')+'</section>',
    privacy:()=>'<section class="setting privacy-setting"><div id="privacy-settings"></div></section>',
    dns:dnsSection
  };
  page.innerHTML='<button type="button" class="text-button settings-back" data-view="settings">'+icon('chevron')+'Настройки</button>'+head(section.title,section.note)+
    '<div class="settings-stack" data-section="'+section.id+'" data-premium="'+premiumActive+'">'+(bodies[section.id]?.()??
    designControls(data,{esc,icon,chip,btn,themes,visualNames,premium:premiumActive,winterEnabled:winterPreference(),liteEnabled:liteMode(),only:section.panels}))+'</div>';
  // Одна карточка на странице: её заголовок повторял бы заголовок раздела.
  const cards=page.querySelectorAll('.settings-stack .setting');
  if(cards.length===1)cards[0].querySelector(':scope>h2')?.remove();
  if(section.id==='privacy')bindPrivacy($('#privacy-settings'),{esc,icon,toast,openPerson:key=>go('user',key)});
  if(section.id==='account') {
    bindEmailTwoStep();
    bindCredentialSettings($('#account-credentials'),{modal,dialog,toast});
    bindAccountSwitcher($('#account-switcher'),{esc,icon,toast,beforeLeave:()=>listener.flush()});
  }
}
async function twoStepRequest(body) {
  const options=body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{};
  const response=await fetch('/api/auth/two-step',{...options,cache:'no-store',signal:AbortSignal.timeout(12000)});
  const result=await response.json();
  if(response.ok)return result;
  const errors={
    invalid_code:'Код неверный или больше не действует.',
    code_send_wait:'Подожди минуту перед повторной отправкой кода.',
    try_later:'Слишком много попыток. Попробуй позже.'
  };
  throw new Error(errors[result.error]||'Не удалось обновить настройки входа.');
}
async function bindEmailTwoStep() {
  const box=$('#email-two-step'),button=box.querySelector('button'),status=box.querySelector('[role="status"]');
  let state;
  const update=()=>{
    box.hidden=false;
    button.textContent=state.enabled?'Выключить двухэтапный вход':'Включить двухэтапный вход';
    button.disabled=!state.available;
    status.hidden=state.available;
    status.textContent=state.available?'':'Двухэтапный вход сейчас недоступен для этого аккаунта.';
  };
  try {state=await twoStepRequest();}
  catch {state={enabled:false,available:false};}
  if(!box.isConnected)return;
  update();
  button.addEventListener('click',async()=>{
    const enabled=!state.enabled;
    button.disabled=true;
    status.hidden=true;
    try {
      const start=await twoStepRequest({enabled});
      if(!box.isConnected)return;
      if(!start.challenge){state=start;update();return;}
      modal(button.textContent,'<form id="two-step-form" class="dialog-list">'+
        '<p>Проверь почту. Код действует 10 минут.</p>'+
        '<label>Код из письма<input class="field" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>'+
        '<p class="page-status" role="status" hidden></p><button class="primary-button">Подтвердить</button></form>');
      const form=$('#two-step-form'),field=form.elements.code,confirm=form.querySelector('button'),error=form.querySelector('[role="status"]');
      field.focus();
      form.addEventListener('submit',async event=>{
        event.preventDefault();
        if(confirm.disabled)return;
        confirm.disabled=true;
        error.hidden=true;
        try {
          state=await twoStepRequest({enabled,challenge:start.challenge,code:field.value});
          update();
          if(form.isConnected && dialog.open)dialog.close();
          toast(state.enabled?'Двухэтапный вход включён.':'Двухэтапный вход выключен.');
        } catch(failure) {
          error.textContent=failure.message;
          error.hidden=false;
        } finally {confirm.disabled=false;}
      });
    } catch(error) {
      status.textContent=error.message;
      status.hidden=false;
    } finally {button.disabled=!state.available;}
  });
}
function bindResumeSetting() {
  const toggle=$('#resume-session');
  toggle.checked=lastSession.enabled();
  toggle.addEventListener('change',()=>{
    lastSession.setEnabled(toggle.checked);
    if(toggle.checked)rememberSession(audio.state,true);
  });
  const lite=$('#lite-mode');
  lite.checked=liteMode();
  lite.addEventListener('change',()=>setLiteMode(lite.checked));
  const words=$('#lyrics-words');
  words.checked=lyricsByWords.enabled();
  words.addEventListener('change',()=>lyricsByWords.setEnabled(words.checked));
}
async function bindDiscordSettings() {
  const toggle=$('#discord-activity');
  const bridge=window.seeleDesktop;
  let current;
  try {current=await bridge.discordSettings();} catch {return;}
  if(!toggle.isConnected || !current)return;
  toggle.checked=current.enabled;
  toggle.disabled=false;
  toggle.addEventListener('change',async()=>{
    toggle.disabled=true;
    try {
      // Seele 5.2.0 expects the application's public ID with a settings update.
      const saved=await bridge.discordSettings({enabled:toggle.checked,appId:'1578118832348991519'});
      if(!saved)throw new Error('Discord settings unavailable');
      current=saved;
    } catch {toast('Не удалось сохранить настройки Discord.');}
    finally {
      toggle.checked=current.enabled;
      toggle.disabled=false;
    }
  });
}
// DNS для России: бесплатный Comss.one DNS помогает, если сервисы или сайт плохо открываются.
// Windows-приложение умеет включать его само, Android открывает нужный раздел настроек,
// в браузере сайт настройки менять не может — даём адрес и короткую инструкцию.
const DNS_DOH='https://dns.comss.one/dns-query', DNS_HOST='dns.comss.one';
if(new URLSearchParams(location.search).get('app')==='windows') {
  try {localStorage.setItem('seele.app','windows');} catch {}
  const params=new URLSearchParams(location.search);
  params.delete('app');
  history.replaceState(history.state,'',location.pathname+(params.size?'?'+params:'')+location.hash);
}
const windowsApp=(()=>{try {return localStorage.getItem('seele.app')==='windows';} catch {return false;}})();
const androidDns=()=>typeof window.SeeleNative?.openDnsSettings==='function';
function dnsSection() {
  const intro='<p class="studio-note">Если музыка или сайт плохо открываются из России, включи бесплатный DNS Comss.one. Он помогает обходить блокировки некоторых сервисов.</p>';
  let body;
  if(windowsApp) {
    body='<div class="page-actions">'+btn('Включить DNS','dns-win-on','shield',true)+btn('Выключить DNS','dns-win-off','rotate')+'</div>'+
      '<p class="studio-note">Seele перезапустится, и DNS будет работать в окне плеера.</p>';
  } else if(androidDns()) {
    body='<div class="page-actions">'+btn('Включить DNS','dns-android','shield',true)+'</div>'+
      '<p class="studio-note">Откроются настройки телефона: «Частный DNS» → «Имя хоста» → вставь '+DNS_HOST+' (адрес уже скопирован). Работает для всего телефона.</p>';
  } else {
    body='<div class="page-actions">'+btn('Скопировать адрес DNS','dns-copy','download',true)+'</div>'+
      '<p class="studio-note"><b>Chrome / Edge:</b> Настройки → Конфиденциальность → «Безопасный DNS» → «Свой поставщик» → вставь адрес.<br>'+
      '<b>Android:</b> Настройки → Сеть → «Частный DNS» → «Имя хоста» → '+DNS_HOST+'.<br>'+
      '<b>Приложения Seele</b> для Android и Windows включают DNS кнопкой прямо здесь.</p>';
  }
  return '<section class="setting dns-setting"><h2>'+icon('shield')+'DNS для России</h2>'+intro+body+'</section>';
}
function accentRGB() {
  if (!data.style.accent) return themes[data.theme].rgb;
  return data.style.accent.slice(1).match(/../g).map(hex=>parseInt(hex,16)).join(',');
}
function updateCoverBackdrop() {
  if (data.style.background !== 'cover') return;
  const art = artUrl(playback.current?.cover);
  document.documentElement.style.setProperty('--scene-image',art ? 'url('+JSON.stringify(art)+')' : 'url("./assets/winter-park.jpg")');
}
matchMedia('(max-width:640px)').addEventListener?.('change',()=>theme());
function theme() {
  const current = themes[data.theme];
  const style = data.style;
  const root = document.documentElement;
  const accent = style.accent || current.accent;
  // Own wallpaper is a Premium look; without Premium the default winter park shows (the picture itself is kept).
  const background = style.background === 'custom' && !premiumActive ? 'forest' : style.background;
  const clear=clearKeys(style,premiumActive && style.playerColor);
  const dockLook=clearLook(style,clear.dock),playerLook=clearLook(style,clear.player);
  const props = {
    accent,bright:style.accent ? 'color-mix(in srgb, '+accent+', white 38%)' : current.bright,'accent-rgb':accentRGB(),hue:current.hue,
    accent2:style.accent ? undefined : current.accent2,
    bg:current.bg,side:current.side,panel:current.panel,surface:current.surface,radius:data.radius+'px',round:data.radius/15,
    'scene-shade':style.shade/100,'scene-blur':style.blur+'px','scene-saturation':style.saturation+'%',
    'surface-opacity':(100-style.transparency)/100,'orb-size':style.visualScale/100,'orb-speed':(600/style.speed)+'s',
    'text-scale':{small:.91,normal:1,large:1.13}[style.scale],
    // Бесплатно: прозрачность дока (снизу или слева) и плеера. 1 = как раньше, 0 = полностью прозрачные.
    'dock-alpha':dockLook.alpha,'dock-fill':dockLook.fill,'player-alpha':playerLook.alpha,'player-fill':playerLook.fill,
    'scene-image':background === 'custom' ? 'url('+JSON.stringify(style.wallpaper)+')' : 'url("./assets/winter-park.jpg")'
  };
  for (const [property,value] of Object.entries(props)) {
    if (value !== undefined) root.style.setProperty('--'+property,String(value));else root.style.removeProperty('--'+property);
  }
  root.style.setProperty('--sound-alpha',String((100-style.soundTransparency)/100));
  // Один и тот же ползунок стоит в настройках и в самой панели звука: держим их одинаковыми.
  for (const input of document.querySelectorAll('[data-style-range="soundTransparency"]')) {
    input.value=style.soundTransparency;
    range(input,style.soundTransparency);
    input.previousElementSibling.textContent=style.soundTransparency+'%';
  }
  for (const key of ['layout','density','font','artwork','align','player']) root.dataset[key]=style[key];
  // На телефоне всегда док снизу: «Меню слева» там не помещается (сохранённый выбор не трогаем).
  if (matchMedia('(max-width:640px)').matches) root.dataset.layout='dock';
  root.dataset.bg = background;
  // Premium: the whole app in the person's colours
  const paint=premiumActive && style.paintOn;
  root.dataset.paint=paint?'on':'off';
  root.dataset.paintBackdrop=paint && style.paintBackdrop?'on':'off';
  if(paint) {
    const rgb=hex=>hex.slice(1).match(/../g).map(part=>parseInt(part,16)).join(',');
    const painted={bg:style.paintBg,side:style.paintDock,panel:style.paintPanel,
      surface:'color-mix(in srgb, '+style.paintPanel+', '+style.paintText+' 6%)',raised:'color-mix(in srgb, '+style.paintPanel+', '+style.paintText+' 11%)',
      line:'color-mix(in srgb, '+style.paintPanel+', '+style.paintText+' 16%)',text:style.paintText,
      muted:'color-mix(in srgb, '+style.paintText+' 66%, '+style.paintBg+')',dim:'color-mix(in srgb, '+style.paintText+' 50%, '+style.paintBg+')',
      accent:style.paintAccent,bright:'color-mix(in srgb, '+style.paintAccent+', white 38%)','accent-rgb':rgb(style.paintAccent),accent2:style.paintAccent2,
      'paint-dock':style.paintDock};
    for(const [property,value] of Object.entries(painted))root.style.setProperty('--'+property,value);
  } else {
    for(const property of ['text','muted','dim','raised','line','paint-dock'])root.style.removeProperty('--'+property);
  }
  // Premium player colour
  const tint=premiumActive && style.playerColor;
  root.dataset.playerTint=tint?'on':'off';
  root.dataset.playerGlow=tint && style.playerGlow?'on':'off';
  if(tint){root.style.setProperty('--player-c1',style.playerColor);root.style.setProperty('--player-c2',style.playerColor2||style.playerColor);}
  root.dataset.glass = style.glass ? 'on' : 'off'; // бесплатно: Liquid Glass
  root.style.setProperty('--glass-blur-user',style.glassBlur+'px');
  root.dataset.animate = style.animate ? 'on' : 'off';
  root.dataset.grain = style.grain ? 'on' : 'off';
  root.dataset.mobileBackdrop = style.mobileBackdrop ? 'on' : 'off';
  const grab = $('#visual-grab');
  grab.hidden = data.visual==='none';
  $('.hero').dataset.visual = data.visual;
  $('#home-greeting').hidden = !style.greeting;
  const time = new Date().getHours();
  $('#home-greeting').textContent = time < 6 ? 'Доброй ночи' : time < 12 ? 'Доброе утро' : time < 18 ? 'Добрый день' : 'Добрый вечер';
  $('#mix-section').hidden = !style.mixes;
  $('#home-history').hidden = !style.history;
  updateCommunityVisibility();
  $('#vibe-clock').hidden = style.clock === 'off';
  updateCoverBackdrop();
}

function crossfadeUI() {
  const crossfade=$('#crossfade');
  crossfade.value=data.crossfade;
  crossfade.disabled=!audio.canCrossfade();
  const label=data.crossfade?data.crossfade+' '+'с':'Выкл.';
  $('#crossfade-value').textContent=crossfade.disabled?'Недоступно':label;
  crossfade.setAttribute('aria-valuetext',label);
  range(crossfade,data.crossfade/12*100);
}
function soundUI() {
  crossfadeUI();
  const eq = $('#eq-toggle');
  if (!eq) { mixerUI(); return; }
  eq.classList.toggle('on',data.eqEnabled);
  eq.setAttribute('aria-checked',data.eqEnabled);
  $('#eq-bands').classList.toggle('disabled',!data.eqEnabled);
  $('#eq-presets').innerHTML = Object.entries(presets).map(([key,values]) => {
    const active = values.every((n,i) => n === data.bands[i]);
    return '<button class="preset' + classActive(active) + '" data-action="eq-preset" data-value="' + key +
      '" aria-pressed="' + active + '">' + key + '</button>';
  }).join('');
  if (!$('#eq-bands').children.length) {
    $('#eq-bands').innerHTML = frequencyLabels.map((value,index) => '<label class="eq-band"><output></output><input class="range" type="range" min="-12" max="12" data-band="' +
      index + '" aria-label="' + value + ' Гц"><span>' + value + '</span></label>').join('');
  }
  $$('[data-band]').forEach((el,i) => {
    const value = data.bands[i];
    el.value = value;
    el.disabled = !data.eqEnabled;
    el.previousElementSibling.textContent = (value > 0 ? '+' : '') + value;
    range(el,(value+12)/24*100);
  });
  mixerUI();
}
function mixerUI() {
  if (!$('#mixer').children.length) {
    $('#mixer').innerHTML = [['rain','Дождь'],['vinyl','Винил']].map(([key,label]) => '<div class="mixer-row"><div class="mixer-head">' +
      icon(key) + '<span>' + label + '</span><button class="toggle" data-action="mix-toggle" data-value="' + key + '" role="switch" aria-label="' + label +
      '"></button></div><input type="range" class="range" min="0" max="100" data-mix="' + key + '" aria-label="Громкость: ' + label + '"></div>').join('');
  }
  $$('[data-mix]').forEach(el => {
    const {on, level} = data.mixer[el.dataset.mix];
    el.value = level;
    range(el);
    const toggle = el.previousElementSibling.querySelector('button');
    toggle.classList.toggle('on',on);
    toggle.setAttribute('aria-checked',on);
  });
}
const seekBars = Array.from({length:81},(_,i) => {
  const bar = document.createElement('i');
  const wave = Math.abs(Math.sin(i*1.57+.4)*Math.cos(i*.27) + .2*Math.sin(i*2.7));
  bar.style.height = 4 + Math.floor(wave*13) + 'px';
  return bar;
});
$('#seek-wave').append(...seekBars);
let desktopKey='';
let creatorPlay;
function observeCreatorPlay(track,state) {
  if(track?.platform!=='seele' || !communityAudioUrl(track) || track.own) {creatorPlay=null;return;}
  if(creatorPlay?.id!==track.id || creatorPlay.sent && creatorPlay.epoch!==state.epoch)
    creatorPlay={id:track.id,epoch:state.epoch,seconds:0};
  const sample=creatorPlay;
  if(sample.sent)return;
  if(!state.isPlaying || playback.loading || state.mode!=='direct' || !audible(state)) {sample.position=null;return;}
  const listen=stage=>communityRequest('tracks/'+track.id.slice(6)+'/listen',{method:'POST',body:{stage}});
  // Сначала сообщаем серверу о начале: 40 секунд он отсчитывает сам.
  if(sample.start!=='ready') {
    if(sample.start)return;
    sample.start='sent';
    listen('start').then(()=>{sample.start='ready';},()=>setTimeout(()=>{sample.start='';},10000));
    return;
  }
  const now=performance.now();
  const elapsed=(now-sample.at)/1000;
  const advance=state.time-sample.position;
  if(sample.position!=null && sample.generation===state.generation && advance>0 &&
    advance<=elapsed*Math.max(1,primaryAudio.playbackRate)+.35)sample.seconds+=Math.min(advance,elapsed);
  Object.assign(sample,{at:now,position:state.time,generation:state.generation});
  if(sample.seconds<40)return;
  sample.sent=true;
  listen('finish').catch(error=>{
    if(error.message==='listen_restart')Object.assign(sample,{sent:false,start:'',seconds:0,position:null});
    else if(error instanceof TypeError && creatorPlay===sample)setTimeout(()=>{sample.sent=false;},10000);
  });
}
function playbackSource(track,state=audio.state) {
  if(track?.platform==='seele')return 'seele';
  return ({direct:'youtube','sc-direct':'soundcloud'}[state.mode] || state.mode || track?.playPlatform || track?.platform);
}
// Запоминаем песню и секунду. В комнате музыку выбирают вместе, её не запоминаем.
function rememberSession(state=audio.state,force=false) {
  if(playback.resume || !playback.current || !state.mode && !playback.loading || rooms.active())return;
  lastSession.save({track:playback.current,queue:playback.queue,index:playback.index,
    time:playback.loading?0:state.time||0,total:state.total||0,
    wave:playback.wave,waveMode:playback.waveMode,likedShuffle:playback.likedShuffle,loop:!!playback.loop,context:playback.context||''},{force});
}
// При запуске показываем песню, на которой человек остановился. Сама она не включается: ждёт ▶.
function savedQueue(saved) {
  const part=visibleTracks(saved.queue);
  if(!part.length || !(saved.size>part.length))return part;
  // Длинный список целиком берём из лайков или плейлиста, если он с тех пор не менялся.
  for(const tracks of [data.likes,...data.playlists.map(item=>item.tracks)]) {
    if(tracks.length<saved.size)continue;
    const list=uniqueTracks(visibleTracks(tracks));
    if(list.length===saved.size && part.every((track,index)=>sameTrack(track,list[saved.start+index])))return list;
  }
  return part;
}
function restoreSession() {
  const saved=playback.current?null:lastSession.load();
  const track=saved && supportedTrack(saved.track);
  if(!track)return;
  playback.queue=savedQueue(saved);
  // От длинного списка сохранилась только часть: по кругу её не гоняем.
  playback.loop=!!saved.loop && playback.queue.length>=(saved.size||0);
  const at=playback.queue.findIndex(item=>sameTrack(item,track));
  if(at<0)playback.queue.unshift(track);
  playback.index=Math.max(0,at);
  playback.current={...track};
  playback.context=typeof saved.context==='string'?saved.context:'';
  playback.likedShuffle=!!saved.likedShuffle;
  playback.resume={track,time:saved.time,total:saved.total,wave:!!saved.wave,waveMode:saved.waveMode,started:false};
  mobileActive=true;
  refreshPlayer();
}
function resumeSession() {
  const saved=playback.resume;
  saved.started=true;
  if(saved.wave && !playback.wave && Object.hasOwn(waveModes,saved.waveMode)) {
    playback.wave=true;
    playback.waveMode=saved.waveMode;
    playback.waveSeed=saved.waveMode==='track'?playback.current:null;
    playback.waveBatchIndex=0;
    renderMixes();
  }
  return startTrack(playback.current,{personal:playback.wave});
}
// Песня заиграла — один раз перематываем на запомненную секунду. До этого в плеере видно сохранённое место.
function sessionPlace(state) {
  const saved=playback.resume;
  if(!saved)return state;
  if(!sameTrack(saved.track,playback.current)){playback.resume=null;return state;}
  if(saved.started && !playback.loading && state.mode && state.isPlaying) {
    playback.resume=null;
    if(saved.time)audio.seek(saved.time);
    return audio.state;
  }
  return {...state,time:saved.time,total:state.total||saved.total};
}
function refreshPlayer(state = audio.state) {
  const shown=sessionPlace(state);
  if(!playback.resume)state=shown;
  try {reportDeviceState(shown);} catch {}
  const track=playback.current;
  rememberSession(state);
  observeCreatorPlay(track,state);
  const source=playbackSource(track,state);
  // Приложение Seele для Windows: что играет — в подсказке и меню значка в трее.
  if(window.seeleDesktop) {
    const now=track;
    const playing=state.isPlaying && !playback.loading;
    const key=JSON.stringify([now?.title,now?.artist,now?.cover,source,playing]);
    if(key!==desktopKey) {
      desktopKey=key;
      try {window.seeleDesktop.setState({title:now?.title||'',artist:now?.artist||'',cover:now?.cover||'',source,playing});} catch {}
    }
  }
  listener.observe(state,playback.current);
  syncAndroidControls(track,state);
  if(state.mode || playback.loading || state.isPlaying) mobileActive=true;
  if (document.documentElement.dataset.hasPlayback !== (mobileActive?'yes':'no')) document.documentElement.dataset.hasPlayback=mobileActive?'yes':'no';
  if (artKey !== track?.id + '|' + track?.cover) {
    const hadArtwork = artKey !== undefined;
    artKey = track?.id + '|' + track?.cover;
    $('#player-art').innerHTML = cover(track);
    $('#player-title').textContent = track?.title || 'Выбери трек';
    $('#vibe-track').textContent = track ? trackQuery(track) : 'Моя волна';
    if(hadArtwork && data.style.animate && !reducedMotion.matches) {
      const offset=-9*(playback.swipeDirection || 1);
      trackReveal?.cancel();
      trackReveal = $('.now-playing').animate([
        {opacity:.55,transform:'translateX('+offset+'px)'},
        {opacity:1,transform:'none'}
      ],{duration:245,easing:'cubic-bezier(.2,.75,.2,1)'});
    }
    playback.swipeDirection=0;
    updateCoverBackdrop();
    if(mediaSession && typeof MediaMetadata==='function' && track) {
      const img=artUrl(track.cover);
      try {
        mediaSession.metadata=new MediaMetadata({title:track.title,artist:track.artist||'',album:track.album||'',
          artwork:img?[{src:new URL(img,location.href).href}]:[]});
      } catch {}
    }
  }
  const shuffling=data.shuffle || playback.likedShuffle;
  const repeating=data.repeat && !playback.likedShuffle;
  const searching=playback.loading && !state.isPlaying;
  const transitioning=!state.isPlaying && (state.buffering || (searching && playback.automatic));
  const engaged=state.isPlaying || transitioning;
  const flags = [track?.id,state.mode,state.blocked,engaged,transitioning,searching,playback.loading,playback.wave,likeIndex(track),shuffling,repeating,data.volume,source];
  if (String(flags) !== lastFlags) {
    lastFlags = String(flags);
    $('#player-artist').textContent = searching ? 'Ищем источник…' : transitioning ? 'Загружаем трек…' :
      state.blocked && state.mode!=='youtube' ? 'Нажми ▶, чтобы продолжить воспроизведение.' :
      (track?.artist || track?.album || 'Моя волна');
    if(track && $('#player-artist').textContent===track.artist)$('#player-artist').innerHTML=artistText(track);
    const sourceEl = $('#player-source');
    sourceEl.hidden = !source || source === 'soundcloud';
    sourceEl.innerHTML = badge(source);
    const play = $('#play-main');
    setIcon(play.querySelector('span'),engaged ? 'pause' : 'play');
    play.setAttribute('aria-label',engaged ? 'Пауза' : 'Воспроизвести');
    play.setAttribute('aria-busy',String(transitioning));
    play.disabled = false; // во время загрузки ▶ отменяет её (см. togglePlay)
    const wave = $('#wave-play');
    setIcon(wave.firstElementChild,playback.wave && state.isPlaying ? 'pause' : 'play');
    wave.lastElementChild.textContent = playback.wave ? playback.loading ? 'Подбираем треки…' : state.isPlaying ? 'Пауза' : 'Продолжить волну' : 'Запустить волну';
    wave.disabled = false;
    const mark = likeIndex(track) >= 0;
    $('#player-like').classList.toggle('active',mark);
    $('#player-like').setAttribute('aria-pressed',mark);
    $('#player-like').disabled = !track;
    $('#player-dislike').hidden = !playback.wave || !track;
    $('#shuffle').classList.toggle('active',shuffling);
    $('#repeat').classList.toggle('active',repeating);
    $('#shuffle').setAttribute('aria-pressed',shuffling);
    $('#repeat').setAttribute('aria-pressed',repeating);
    // Громкость есть внизу и в большом плеере: оба ползунка показывают одно и то же.
    for(const slider of [$('#volume'),$('#now-volume')]){slider.value=data.volume;range(slider);}
    for(const mute of [$('#mute'),$('#now-mute')]) {
      setIcon(mute.querySelector('span'),data.volume ? 'volume' : 'mute');
      mute.setAttribute('aria-label',data.volume ? 'Выключить звук' : 'Включить звук');
    }
    setIcon($('#vibe-view .play-main span'),engaged ? 'pause' : 'play');
  }
  $('#played-time').textContent = timeText(shown.time);
  lyricsView.update(track,shown);
  if(seekGesture && (seekGesture.epoch!==state.epoch || seekGesture.track!==track?.id))seekGesture=null;
  refreshNow(shown);
  $('#duration-time').textContent = timeText(shown.total || (playback.loading ? 0 : track?.duration));
  const seekDuration=seekableDuration(state);
  const progress = seekDuration ? Math.min(1,state.time/seekDuration) : playback.resume && shown.total ? Math.min(1,shown.time/shown.total) : 0;
  if(mediaSession) {
    const status=(appleMobile ? audio.systemPlaying() : engaged) ? 'playing' :
      state.mode || (appleMobile && playback.loading) ? 'paused' : 'none';
    try {if(mediaSession.playbackState!==status)mediaSession.playbackState=status;} catch {}
    const duration=appleMobile ? seekDuration : state.mode && state.total;
    const position=Math.min(duration||0,Math.max(0,state.time));
    const playbackRate=appleMobile && state.mode!=='youtube' ? primaryAudio.playbackRate : 1;
    const positionKey=duration ? [state.epoch,state.generation,duration,Math.floor(position),status,playbackRate].join('|') :
      appleMobile && playback.loading ? mediaPosition : '';
    if(positionKey!==mediaPosition) {
      try {
        mediaSession.setPositionState(duration?{duration,playbackRate,position}:{});
        mediaPosition=positionKey;
      } catch {}
    }
  }
  const seek=$('#seek');
  if(seekGesture?.input!==seek)seek.value=progress*1000;
  seek.disabled = !seekDuration;
  const position = Math.floor(Number(seek.value)/1000*seekBars.length);
  const buffered = Math.floor(state.buffered*seekBars.length);
  if (timeFrame !== position) { timeFrame = position; seekBars.forEach((bar,i) => bar.classList.toggle('played',i < position)); }
  if (bufferFrame !== buffered) { bufferFrame = buffered; seekBars.forEach((bar,i) => bar.classList.toggle('buffered',i < buffered)); }
  const active=state.isPlaying && !playback.loading;
  if(track?.platform==='seele' && !track.duration && state.mode==='direct' && !playback.loading &&
    Number.isFinite(state.total) && state.total>0 && state.total<=18000) {
    track.duration=state.total;
    playedDurations.set(track.id,state.total);
    for(const time of document.querySelectorAll('.track-time[data-track-duration]')) {
      if(time.dataset.trackDuration===track.id)time.textContent=timeText(state.total);
    }
  }
  if(active && track) {
    playedHistory.remember(track);
    const warmup=state.android?state.time>=10 && state.time<12:state.time<2;
    if(warmup || (state.total && state.total-state.time<35))prepareNextTrack();
    if(data.crossfade && !state.android && state.total-state.time<20)tryCrossfade();
  }
  const playing=active && state.time>=1;
  if (playing && track) {
    clearTimeout(playbackStartTimer);
    if(!window.SeeleNative || Date.now()-playback.startedAt>=10000 && state.time>=10)playback.exhausted=0;
  }
  if (playing && track && !playback.played.some(item => sameTrack(item,track))) {
    const history = {...track,playPlatform:source};
    playback.played.push(history);
    if (playback.played.length > 150) playback.played.shift();
    data.history = [history,...data.history.filter(item => !sameTrack(track,item))].slice(0,150);
    const liked = likeIndex(track);
    if (liked >= 0) data.likes[liked] = {...data.likes[liked],playPlatform:source,
      ...(track.soundcloud?{soundcloud:track.soundcloud}:{}),...(track.video?{video:track.video}:{})};
    if (playback.wave) waveSeen.add(trackKey(track));
    save(data);
    renderCurrentPage();
  } else if (playing && track && data.history[0] && !sameTrack(track,data.history[0])) {
    data.history = [{...track,playPlatform:source},...data.history.filter(item => !sameTrack(track,item))].slice(0,150);
    save(data);
    renderCurrentPage();
  }
}
function syncAndroidControls(track,state) {
  if(!androidAudio.supportsControls() || !track || (!state.mode && !playback.loading)) {
    androidMirrorKey='';
    return;
  }
  const liked=likeIndex(track)>=0, wave=playback.wave;
  const position=Math.round(state.time*1000), duration=Math.round((state.total||track.duration||0)*1000);
  const buffering=state.buffering || (!state.mode && playback.loading);
  const key=state.android
    ? JSON.stringify(['native',track.id,liked,wave])
    : JSON.stringify([track.id,state.mode,state.isPlaying,buffering,Math.floor(position/5000),state.generation,duration,liked,wave]);
  if(androidMirrorKey===key)return;
  const sent=state.android
    ? androidAudio.send('liked',{id:track.id,value:liked,wave})
    : androidAudio.send('web-state',{item:{...androidMetadata(track),liked},
      playing:state.isPlaying,buffering,position,duration});
  if(sent)androidMirrorKey=key;
}
function liked(track, announce = true) {
  track=supportedTrack(track);
  if (!track) return;
  const index = likeIndex(track);
  if (index >= 0) {
    data.likes.splice(index,1);
    if (announce) toast('Лайк снят');
  } else {
    const fromPlayer = sameTrack(track,playback.current);
    const source = fromPlayer ? playbackSource(track) : '';
    const likedTrack=track.platform==='file' ? {...track,cover:''} : fromPlayer ? {...track,...playback.current} : track;
    addLike(source && source!=='local' ? {...likedTrack,playPlatform:source} : likedTrack);
    data.rejected = data.rejected.filter(key => key !== trackKey(track));
    if (announce) toast('Добавлено в «Мои лайки»');
  }
  if (playback.wave) refreshWaveQueue();
  saveLikes();refreshNav();renderTaste();renderCurrentPage();refreshPlayer();
}
function addLike(track) {
  const key=trackKey(track);
  const old=data.likes.findIndex(item=>cachedKey(item)===key && !supportedTrack(item));
  if(old>=0)data.likes.splice(old,1);
  data.likes.unshift(track);
}



function uniqueTracks(list) {
  const keys = new Set();
  return list.filter(track => {
    const key = trackKey(track);
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  });
}
// "Моя волна" v2: real recommendations (similar artists / artist radio from Deezer), soft mood & tempo.
// Подходит ли трек под выбранные темп и настроение. У Deezer темп (BPM) известен редко, поэтому смотрим на всё сразу:
// темп, громкость (gain: около -13…-16 — спокойное, -9 и громче — энергичное), откуда трек (плейлисты Deezer,
// собранные под «грустное», «медленное» и т. п.), слова в названии и «рэп с матом на половинном темпе».
// good — признаки «подходит», bad — явное «не подходит».
function waveFit(track,preferences) {
  const bpm=track.bpm||0, gain=Number.isFinite(track.gain)?track.gain:null;
  const calm=gain!==null && gain<=-11.5, quiet=gain!==null && gain<=-10.5, loud=gain!==null && gain>=-8.5;
  const words=mood=>waveMoodEvidence(track,mood)>0;
  // Рэп/трэп часто записан в Deezer «половинным» темпом (70 вместо 140): громкий трек с матом и BPM < 85 на деле быстрый.
  const halfTime=bpm>0 && bpm<85 && loud && track.explicit;
  let good=0, bad=0;
  const tempo=preferences.tempo, mood=preferences.mood;
  if(tempo==='slow') {
    if(track.via==='tempo' || (bpm && bpm<=92 && !halfTime) || calm)good++;
    if((bpm && bpm>=115) || halfTime || (loud && track.via!=='tempo') || /\b(?:sped up|nightcore|speed up)\b/i.test(track.title||''))bad++;
  } else if(tempo==='fast') {
    if(track.via==='tempo' || bpm>=120 || halfTime)good++;
    if(calm || (bpm && bpm<100 && !halfTime && !loud))bad++;
  }
  if(mood==='sad') {
    if(track.via==='mood' || words('sad'))good++;
    if(words('up') || words('phonk') || (bpm>=130 && !halfTime) || (gain!==null && gain>=-7.5 && track.via!=='mood'))bad++;
  } else if(mood==='chill') {
    if(track.via==='mood' || words('chill') || quiet)good++;
    if(words('phonk') || (gain!==null && gain>=-7) || (bpm>=135 && !halfTime))bad++;
  } else if(mood==='up') {
    if(track.via==='mood' || words('up') || (bpm>=112 && !quiet))good++;
    if(words('sad') || (gain!==null && gain<=-13) || (bpm && bpm<88 && !halfTime))bad++;
  } else if(mood==='phonk') {
    if(track.via==='mood' || words('phonk'))good++;
    if(words('sad') || words('chill') || calm)bad++;
  }
  return {good,bad};
}
const tempoRange={slow:[0,98],medium:[90,128],fast:[122,999]};
const moodRange={up:[112,999],chill:[0,112],sad:[0,108]};
function waveScore(track,{profileWeights,topWeight,preferences,mode,likeKeys}) {
  const artist=normalize(artistOf(track));
  let points=Math.random()*1.5;
  const affinity=(preferences.affinity??75)/100;
  points+=(profileWeights.get(artist)||0)/topWeight*(mode==='discovery'?0:mode==='artists'?6:3)*affinity;
  if(track.via==='radio')points+=2;
  if(track.via==='related')points+=mode==='discovery'?3:1.2;
  if(preferences.taste==='popular')points+=Math.log10(1+(track.popularity||0))*0.9;
  if(preferences.taste==='liked' && likeKeys.has(trackKey(track)))points+=3;
  const fit=waveFit(track,preferences);
  points+=fit.good*3-fit.bad*8;
  // Порядок по энергии: в «Бодром»/«Быстром» выше громкие треки, в «Грустном»/«Медленном»/«Чилле» — тихие.
  if(Number.isFinite(track.gain)) {
    const energetic=preferences.mood==='up' || preferences.mood==='phonk' || preferences.tempo==='fast';
    const calm=preferences.mood==='sad' || preferences.mood==='chill' || preferences.tempo==='slow';
    if(energetic!==calm)points+=(track.gain+11)*(energetic?0.6:-0.6);
  }
  return points;
}
function spreadArtists(list,cap) {
  const counts=new Map(), out=[], rest=[...list];
  while(rest.length && out.length<22) {
    const last=normalize(artistOf(out.at(-1)||{}));
    const index=rest.findIndex(track=>{
      const artist=normalize(artistOf(track));
      return artist!==last && (counts.get(artist)||0)<cap;
    });
    if(index<0)break;
    const [track]=rest.splice(index,1);
    const artist=normalize(artistOf(track));
    counts.set(artist,(counts.get(artist)||0)+1);
    out.push(track);
  }
  return out;
}
// Все сочетания выбранных вариантов (например, «Любимое» и «Незнакомое» × «Чилл»). За одну подборку берём
// до 3 сочетаний, со следующей подборкой — следующие, чтобы при многих галочках звучали все.
function waveCombos(offset=0) {
  let combos=[{}];
  for(const key of multiWave) {
    const picks=data.wave.picks?.[key]?.length?data.wave.picks[key]:[data.wave[key]];
    combos=combos.flatMap(combo=>picks.map(value=>({...combo,[key]:value})));
  }
  if(combos.length<=3)return combos;
  const start=(offset*3)%combos.length;
  return [...combos.slice(start),...combos.slice(0,start)].slice(0,3);
}
// Подборки разных сочетаний перемешиваем через одну, без повторов.
function interleaveWave(lists) {
  const out=[], seen=new Set();
  for(let i=0;lists.some(list=>i<list.length);i++) {
    for(const list of lists) {
      const track=list[i];
      if(!track)continue;
      const key=trackKey(track);
      if(seen.has(key))continue;
      seen.add(key);out.push(track);
    }
  }
  return out;
}
async function waveBatch(cycle=playback.batch,selection={mode:playback.waveMode,seed:playback.waveSeed,offset:playback.waveBatchIndex}) {
  if(!cycle)return [];
  const combos=waveCombos(selection.offset||0);
  const lists=await Promise.all(combos.map(combo=>smartWaveBatch(cycle,selection,combo).catch(error=>{
    if(!cycle.signal.aborted)console.warn('Smart wave failed, using legacy wave',error);
    return [];
  })));
  const list=interleaveWave(lists);
  if(list.length || cycle.signal.aborted)return list;
  return legacyWaveBatch(cycle,selection,combos[0]);
}
async function smartWaveBatch(cycle,selection,combo={}) {
  const {signal}=cycle;
  if(!data.likes.length && accountState.status==='syncing')await Promise.race([initialLikes,new Promise(resolve=>setTimeout(resolve,4000))]);
  if(signal.aborted)return [];
  const rejected=new Set(data.rejected);
  const likes=visibleTracks(data.likes).filter(track=>!rejected.has(trackKey(track)));
  const playlistTracks=uniqueTracks(data.playlists.flatMap(playlist=>visibleTracks(playlist.tracks).slice(0,24))).filter(track=>!rejected.has(trackKey(track)));
  const library=uniqueTracks([...likes,...playlistTracks]);
  const profile=tasteProfile(library);
  const preferences={...data.wave,...combo};
  const mode=selection.mode||'personal';
  const blockedArtists=new Map();
  data.rejected.slice(0,40).forEach((key,index)=>{
    const artist=key.split('|')[1];
    if(!artist)return;
    const mark=blockedArtists.get(artist)||{count:0,recent:false};
    mark.count++;mark.recent||=index<5;
    blockedArtists.set(artist,mark);
  });
  const seedArtists=profile.artists.filter(item=>!blockedArtists.get(item.key)?.recent).map(item=>item.label).slice(0,6);
  const language=waveLanguage(likes,playlistTracks,preferences.language,document.documentElement.lang);
  const params=new URLSearchParams({mode,taste:preferences.taste,mood:preferences.mood,tempo:preferences.tempo,
    lang:language==='ru'?'ru':'all',offset:String(selection.offset||0),artists:seedArtists.join('|')});
  if(mode==='track' && selection.seed) {
    params.set('seedArtist',artistOf(selection.seed)||'');
    params.set('seedTitle',selection.seed.title||'');
  }
  const result=await json('./api/wave/mix?'+params,signal,15000);
  if(signal.aborted)return [];
  const likeKeys=new Set(likes.map(trackKey));
  const libraryKeys=new Set(library.map(trackKey));
  const recent=new Set(data.history.slice(0,80).map(trackKey));
  const fresh=mode==='discovery' || preferences.taste==='fresh';
  const currentKey=trackKey(playback.current||{});
  let candidates=visibleTracks(result.tracks||[]).filter(track=>{
    const key=trackKey(track), artist=normalize(artistOf(track)), mark=blockedArtists.get(artist);
    if(!track.title || rejected.has(key) || waveSeen.has(key) || key===currentKey || recent.has(key))return false;
    if(mark && (mark.recent || mark.count>=2))return false;
    if(fresh && libraryKeys.has(key))return false;
    if(language==='ru' && trackLanguage(track)!=='ru' && !profile.artists.some(item=>item.key===artist))return false;
    return true;
  });
  if(preferences.taste==='liked' && mode!=='discovery' && library.length) {
    const start=((selection.offset||0)*5)%library.length;
    const familiar=[...library.slice(start),...library.slice(0,start)].filter(track=>!waveSeen.has(trackKey(track)) &&
      trackKey(track)!==currentKey).slice(0,8);
    candidates=[...familiar,...candidates];
  }
  const profileWeights=new Map(profile.artists.map(item=>[item.key,item.weight]));
  const topWeight=profile.artists[0]?.weight||1;
  const context={profileWeights,topWeight,preferences,mode,likeKeys};
  const scored=candidates.map(track=>({track,points:waveScore(track,context),fit:waveFit(track,preferences)}))
    .sort((a,b)=>b.points-a.points);
  // Явно неподходящие (быстрый рэп в «медленном», весёлое в «грустном») не берём совсем; сначала — те,
  // у кого есть признаки «подходит». Неподходящие идут, только если подходящих совсем мало.
  const matching=scored.filter(item=>!item.fit.bad && item.fit.good);
  const neutral=scored.filter(item=>!item.fit.bad && !item.fit.good);
  const unfit=scored.filter(item=>item.fit.bad);
  // «Чилл» и «Средне» стоят по умолчанию — там только убираем явно неподходящее и не трогаем любимых артистов.
  const strict=preferences.tempo!=='medium' || ['sad','up','phonk'].includes(preferences.mood);
  let ordered=strict && matching.length>=10?matching:[...matching,...neutral,...(matching.length+neutral.length<5?unfit:[])];
  // Свои подходящие треки (радио любимых артистов, похожие) — первыми; общие подборки Deezer под настроение
  // только дополняют, не больше трети, — иначе любителю рэпа в «Бодром» включался шансон из чужого плейлиста.
  const general=item=>item.track.via==='mood' || item.track.via==='tempo';
  const own=ordered.filter(item=>!general(item)), extra=ordered.filter(general);
  if(own.length && extra.length) {
    const mixed=[];
    while(own.length || extra.length) {
      if(own.length)mixed.push(own.shift());
      if(own.length)mixed.push(own.shift());
      if(extra.length)mixed.push(extra.shift());
    }
    ordered=mixed;
  }
  return spreadArtists(ordered.map(item=>item.track),mode==='artists'||mode==='track'?4:2);
}
async function legacyWaveBatch(cycle=playback.batch,selection={mode:playback.waveMode,seed:playback.waveSeed,offset:playback.waveBatchIndex},combo={}) {
  if (!cycle) return [];
  const {signal} = cycle;
  if(!data.likes.length && accountState.status==='syncing') {
    const waiting=sourceSignal(signal,5500);
    let finish;
    await Promise.race([initialLikes,new Promise(resolve=>{
      finish=resolve;
      if(waiting.aborted)resolve();
      else waiting.addEventListener('abort',finish,{once:true});
    })]);
    waiting.removeEventListener('abort',finish);
    if(signal.aborted)return [];
  }
  const rejected = new Set(data.rejected);
  const likes = visibleTracks(data.likes).filter(track=>!rejected.has(trackKey(track)));
  const playlistTracks=uniqueTracks(data.playlists.flatMap(playlist=>visibleTracks(playlist.tracks).slice(0,24)))
    .filter(track=>!rejected.has(trackKey(track))).slice(0,96);
  const profile = tasteProfile(likes.length?likes:playlistTracks);
  const params = {preferences:{...data.wave,...combo},profile,likes,playlistTracks,
    language:waveLanguage(likes,playlistTracks,data.wave.language,document.documentElement.lang),rejected:data.rejected,
    rejectedTracks:data.rejectedTracks,history:data.history,...selection};
  const plan = wavePlan(params);
  const lookupSignal=sourceSignal(signal,4200);
  const blockedArtists=new Set(data.rejected.slice(0,5).map(key=>key.split('|')[1]));
  const graphArtists=profile.artists.filter(item=>!blockedArtists.has(item.key));
  const graphSeed=(params.mode==='track'?artistOf(params.seed):'') || graphArtists[params.offset%graphArtists.length]?.label;
  const graph=graphSeed && (params.preferences.affinity>0 || params.preferences.taste==='popular')
    ? json('./api/wave/related?'+new URLSearchParams({artist:graphSeed,taste:params.preferences.taste}),signal,6200).then(result=>result.tracks||[])
    : Promise.resolve([]);
  const results = await Promise.allSettled([graph,...plan.map(({query,platform}) => platform === 'youtube' ? youtubeSearch(query,lookupSignal) :
    providerSearch(platform||'spotify',query,lookupSignal))]);
  if (signal.aborted) return [];
  const includeLikes=params.preferences.taste==='liked' && params.mode!=='discovery';
  const library=uniqueTracks([...likes,...playlistTracks]);
  const start = (params.offset * 7) % Math.max(1,library.length);
  const rotated = [...library.slice(start),...library.slice(0,start)].slice(0,96);
  const familiar = includeLikes?rotated:[];
  const foundByKey=new Map();
  for(const track of visibleTracks(results.flatMap(item=>item.status==='fulfilled'?item.value:[]))) {
    const key=trackKey(track), previous=foundByKey.get(key);
    foundByKey.set(key,previous?{...previous,...track,
      tags:[previous.tags,track.tags].filter(Boolean).join(' '),genre:previous.genre||track.genre,
      preview:track.preview||previous.preview,bpm:track.bpm||previous.bpm,
      related:previous.related||track.related,popularity:Math.max(previous.popularity||0,track.popularity||0)
    }:track);
  }
  const found=[...foundByKey.values()];
  const context = {...params,seen:waveSeen,history:data.history,rejected:data.rejected,current:playback.current};
  const ranked = orderWave([...familiar,...found],context);
  if(ranked.length)return ranked;
  const measured=await measureWaveTempo([...found,...familiar],context,signal);
  if(signal.aborted)return [];
  const measuredByKey=new Map(measured.map(track=>[trackKey(track),track]));
  const withTempo=track=>measuredByKey.get(trackKey(track))||track;
  const rankedMeasured=orderWave([...familiar,...found].map(withTempo),context);
  if(rankedMeasured.length)return rankedMeasured;
  if(params.preferences.affinity>0 && library.length) {
    const related=orderWave(found.map(withTempo),{...context,fallback:'related',preferences:{...params.preferences,affinity:100}});
    if(related.length)return related;
  }
  if(includeLikes && rotated.length) {
    const reserve={...context,fallback:'library'};
    const backup=orderWave(rotated.map(withTempo),reserve);
    if(backup.length)return backup;
  }
  const compatible=orderWave([...familiar,...found].map(withTempo),{...context,fallback:'compatible'});
  if(compatible.length)return compatible.map(track=>({...track,waveUnverified:!matchesWave(track,params.preferences)}));
  return params.language ? [] : orderWave(catalog,context);
}
async function measureWaveTempo(tracks,context,signal) {
  if(typeof OfflineAudioContext!=='function')return [];
  const {language,preferences,profile,rejected,current,seen}=context;
  const artists=new Set(profile.artists.map(item=>item.key));
  const scope=sourceSignal(signal,2500);
  const saved=new Set([...context.likes,...context.playlistTracks].map(trackKey));
  const candidates=uniqueTracks(tracks).filter(track=>{
    const key=trackKey(track);
    return track.preview && !track.bpm && !rejected.includes(key) && !seen.has(key) && !sameTrack(track,current) &&
      (preferences.taste==='liked' || !saved.has(key)) && (language!=='ru' || trackLanguage(track)==='ru') &&
      (track.related || artists.has(normalize(artistOf(track))) || matchesWave(track,preferences,'mood')) &&
      waveMoodEvidence(track,preferences.mood)>0 && matchesWave(track,preferences,true);
  }).sort((a,b)=>waveMoodEvidence(b,preferences.mood)-waveMoodEvidence(a,preferences.mood) ||
    (b.popularity||0)-(a.popularity||0)).slice(0,6);
  const results=await Promise.allSettled(candidates.map(async track=>{
    const bpm=await previewBpm(track.preview,scope);
    return bpm?{...track,bpm}:null;
  }));
  return results.flatMap(item=>item.status==='fulfilled' && item.value?[item.value]:[]);
}

async function replenish(automatic = false) {
  const warm=playback.waveWarm;
  playback.waveWarm=null;
  playback.batch?.abort();
  playback.batch = warm?.controller ?? new AbortController();
  const cycle = playback.batch;
  playback.loading = true;
  playback.automatic=automatic;
  refreshPlayer();
  let list, interrupted=false;
  try {
    list=await (warm?.pending ?? waveBatch());
    if(!list.length && !cycle.signal.aborted) {
      playback.waveBatchIndex++;
      list=await waveBatch();
    }
  } catch(error) {
    if(!cycle.signal.aborted)console.warn('Wave selection failed',error);
    list=[];
    interrupted=true;
  }
  if (cycle.signal.aborted || !playback.wave) return;
  playback.loading = false;
  if (list.length) playback.waveBatchIndex++;
  if (!list.length) {
    playback.wave = false;
    audio.reset();
    toast(interrupted?'Подбор волны прервался. Можно запустить её снова.':
      data.wave.affinity>0 && (data.likes.length || data.playlists.some(playlist=>playlist.tracks.length))
      ? 'Не нашли достаточно похожих треков с этими фильтрами. Можно уменьшить влияние лайков или изменить настроение и темп.'
      : 'Не нашли треков, подходящих по настроению и темпу. Попробуй другой фильтр.');
    refreshPlayer();
    return;
  }
  playback.queue = list;
  playback.index = 0;
  if(!playback.waveFallbackShown && list[0].waveUnverified) {
    playback.waveFallbackShown=true;
    toast('Включаем близкий трек. Его точное настроение или темп неизвестны.');
  }
  try {
    await startTrack(list[0],{automatic,personal:true});
  } catch(error) {
    if(cycle.signal.aborted || playback.batch!==cycle)return;
    console.warn('Wave playback failed',error);
    unavailableTrack(true);
  }
}
// Spotify во встроенном плеере без входа в Spotify играет только 30 секунд. Поэтому звук для треков
// из Spotify ищем целиком на SoundCloud и YouTube (Spotify остаётся только источником названий и обложек).
const fullSource=kind=>kind==='spotify'?'':kind;
function providerFor(track) {
  if(track.platform==='seele')return 'seele';
  // В волне человек сам выбирает источник звука; если там трека нет, findTrackSource возьмёт другой.
  if (playback.wave && data.wave.source && data.wave.source !== 'auto') return fullSource(data.wave.source);
  if (['youtube','soundcloud'].includes(track.platform)) return track.platform;
  if (playback.likedShuffle && ['youtube','soundcloud'].includes(track.playPlatform))return track.playPlatform;
  // Выбор платформы в строке поиска действует только на треки, запущенные из поиска.
  // Волна, лайки, медиатека и плейлисты ищут звук на всех платформах.
  return playback.fromSearch && data.source !== 'all' ? fullSource(data.source) : '';
}
function isValidVideo(video) {return /^[\w-]{11}$/.test(video || '');}
function canUseAndroidYoutube() {
  return window.SeeleNative?.hasYoutubeDownload?.()===true &&
    (!document.hidden || androidAudio.keepsVideo());
}
function preparedKey(track,provider) {
  return JSON.stringify([track.id,provider]);
}
function setQueue(track,list) {
  track=supportedTrack(track);
  if(!track)return;
  playback.fromSearch=false;
  playback.likedShuffle=false;
  if(playback.prepared?.key!==preparedKey(track,providerFor(track)))clearPreparedTrack();
  playback.exhausted=0;
  playback.randomNext=null;
  playback.queue = uniqueTracks(list.length ? visibleTracks(list) : [track]);
  const at=playback.queue.findIndex(item=>sameTrack(item,track));
  if(at<0)playback.queue.unshift(track);
  playback.index=Math.max(0,at);
  playback.loop=true;
}
// Список (лайки, плейлист, файлы, альбом) закончился — играет сначала. Волна, комната и поиск отдельных песен идут как раньше.
function loopsQueue() {
  return !!playback.loop && !playback.wave && !rooms.active() && playback.queue.length>1 &&
    !(playback.fromSearch && !playback.fromCollection);
}
function sourceSignal(signal,timeout) {
  const deadline=AbortSignal.timeout(timeout);
  return signal?AbortSignal.any([signal,deadline]):deadline;
}
async function beforeAbort(pending,signal) {
  if(signal.aborted)return null;
  let abort;
  try {
    const cancelled=new Promise(resolve=>{
      abort=()=>resolve(null);
      signal.addEventListener('abort',abort,{once:true});
    });
    return await Promise.race([pending,cancelled]);
  } finally {signal.removeEventListener('abort',abort);}
}
function nativeSource(track,provider) {
  if(provider==='youtube') {
    const video=isValidVideo(track.video)?track.video:readLink(track.url)?.video;
    if(video)return {source:'youtube',video,duration:track.duration};
  }
  if(provider==='soundcloud') {
    const link=readLink((track.platform==='soundcloud'?track.url:track.soundcloud)||track.url);
    if(link?.platform==='soundcloud' && link.type==='track')return {source:'soundcloud',url:link.url,duration:track.duration};
  }
  return null;
}
async function resolveNativeUrl(item,signal,limit=8000,operation='prepareAudio') {
  if(!item || signal?.aborted || !window.seeleDesktop?.prepareAudio)return null;
  const deadline=sourceSignal(signal,limit);
  try {
    return await beforeAbort(window.seeleDesktop[operation]?.(item)??null,deadline);
  } catch {return null;}
}
async function playNativeSource(item,signal,{refresh=false,fullFile=false,startAt=0}={}) {
  const operation=fullFile?'fallbackAudio':refresh?'refreshAudio':'prepareAudio';
  const url=await resolveNativeUrl(item,signal,fullFile?22000:8000,operation);
  if(!url || signal?.aborted)return false;
  try {
    if(!await audio.playMedia([url],item.source==='soundcloud'?'sc-direct':'direct',{signal}))return false;
    if(signal?.aborted)return true;
    if(item.source==='youtube')playback.current.video=item.video;
    else {
      playback.current.soundcloud=item.url;
      playback.scItem={...playback.current,url:item.url};
    }
    if(startAt>0)audio.seek(startAt);
    playback.loading=false;
    watchPlaybackStart(audio.state.mode);
    refreshPlayer();
    return true;
  } catch {return false;}
}
function knownVideo(track) {
  const video=nativeSource(track,'youtube')?.video;
  return video?{...track,video,url:'https://www.youtube.com/watch?v='+video}:null;
}
async function findVideoItem(track,signal) {
  const known=knownVideo(track);
  if(known)return known;
  const lookup=alternateAudioTrack(track);
  const candidates=await youtubeSearch(trackQuery(lookup),sourceSignal(signal,appleMobile || canUseAndroidYoutube()?6500:4500)).catch(()=>[]);
  const match=candidates.find(item=>sameRecording(lookup,item)) || bestMatch(lookup,candidates);
  return !signal?.aborted && match?{...knownVideo({...track,video:match.video}),instance:match.instance}:null;
}
async function findVideoSource(track,signal) {
  const item=await findVideoItem(track,signal);
  if(!item || signal?.aborted)return null;
  if(track.platform==='spotify' && canUseAndroidYoutube())return {provider:'youtube',streams:[],item};
  const streams=await directAudio(item.video,sourceSignal(signal,appleMobile?7000:5500),item.instance,videoAudioFormats).catch(()=>[]);
  return {provider:'youtube',streams,item};
}
async function findTrackSource(track,kind,signal) {
  const soundcloud=findSoundCloud(track,sourceSignal(signal,appleMobile || canUseAndroidYoutube()?5500:3200));
  const youtube=findVideoSource(track,signal).catch(()=>null);
  const background={soundcloud,youtube};
  let plan;
  if(kind==='youtube')plan=await youtube;
  if(kind==='soundcloud') {
    const item=await soundcloud;
    if(item)plan={provider:kind,item};
  }
  if(!plan && !signal.aborted) {
    const full=[
      soundcloud.then(item=>item?{provider:'soundcloud',item}:null),
      youtube.then(item=>item && (item.streams.length || canUseAndroidYoutube())?item:null)
    ];
    plan=await Promise.any(full.map(async result=>{
      const source=await result;
      if(!source)throw new Error('No full source');
      return source;
    })).catch(()=>null);
  }
  if(!plan && !signal.aborted)plan=await youtube;
  return plan && !signal.aborted?{...plan,background}:null;
}
function clearPreparedTrack() {
  playback.prepared?.controller.abort();
  playback.prepared=null;
}
function refreshPreparedQueue() {
  clearPreparedTrack();
  if(playback.current)audio.queueAndroid(playback.current.id,[]);
  if(audio.state.isPlaying)prepareNextTrack();
}
function prepareNextTrack() {
  if(data.repeat&&!playback.likedShuffle)return;
  if(audio.state.android && (audio.state.time<10 || Date.now()-playback.startedAt<10000))return;
  const track=followingTrack()?.track;
  if(track)prepareTrack(track);
  else prepareUpcomingWave();
}
function prepareUpcomingWave() {
  if(playback.waveWarm || !playback.current)return;
  const controller=new AbortController();
  const selection=playback.wave?undefined:{mode:'track',seed:playback.current,offset:0};
  const warm={controller,pending:null};
  playback.waveWarm=warm;
  warm.pending=waveBatch(controller,selection).catch(error=>{
    if(!controller.signal.aborted)console.warn('Wave preload failed',error);
    return [];
  }).then(list=>{
    if(playback.waveWarm===warm && !controller.signal.aborted && list[0])prepareTrack(list[0]);
    return list;
  });
}
function mobileSoundCloudOrder(streams) {
  if(!mobileWeb || streams.length<2 || streams.snipped)return streams;
  return [...streams].sort((a,b)=>Number(a.hls)-Number(b.hls));
}
function prepareTrack(track) {
  if(track?.platform==='file' && !appleMobile && !(data.crossfade && audio.canCrossfade()))return;
  const provider=providerFor(track);
  const native=nativeSource(track,provider);
  const key=preparedKey(track,provider);
  if(playback.prepared?.key===key && Date.now()-playback.prepared.at<90000) {
    if(playback.prepared.media && !audio.state.android)audio.prepareMedia(playback.prepared.media.source,playback.prepared.controller.signal);
    return;
  }
  clearPreparedTrack();
  const controller=new AbortController();
  const prepared={key,at:Date.now(),controller,source:null,background:null};
  playback.prepared=prepared;
  const {signal}=controller;
  if(native && window.seeleDesktop?.prepareNextAudio) {
    prepared.native=resolveNativeUrl(native,signal,12000,'prepareNextAudio').then(source=>{
      if(!source || signal.aborted)return null;
      if(playback.prepared===prepared) {
        prepared.nativeTrack=native;
        prepared.nativeMedia={source,kind:provider==='soundcloud'?'sc-direct':'direct'};
        prepared.media=prepared.nativeMedia;
        audio.prepareMedia(source,signal);
      }
      return source;
    });
  } else if(native)window.seeleDesktop?.warmAudio?.(native);
  if(provider==='seele') {
    const source=communityAudioUrl(track);
    if(source){prepared.media={source,kind:'direct'};audio.prepareMedia(source,signal);}
    return;
  }
  if(provider==='youtube') {
    prepared.video=knownVideo(track);
  }
  if(track.platform==='file') {
    prepared.pending=fileAudioUrl(track.id).then(source=>{
      if(!source || signal.aborted)return null;
      prepared.media={source,kind:'local'};
      audio.prepareMedia(source,signal);
      return null;
    }).catch(()=>null);
    return;
  }
  prepared.pending=findTrackSource(track,provider,signal).then(async result=>{
    if(result?.provider==='soundcloud' && !signal.aborted) {
      const scStreams=await soundCloudStream(result.item.url,sourceSignal(signal,9000),audio.canPlayHls()).catch(()=>[]);
      if(scStreams.length || scStreams.snipped || scStreams.widget)result={...result,scStreams};
    }
    prepared.source=result;
    if(result?.provider==='youtube' && !signal.aborted) {
      prepared.video=result.item;
    }
    if(audio.state.android && !signal.aborted) {
      const item=androidQueueItem(track,result);
      if(item && !signal.aborted)audio.queueAndroid(playback.current.id,[item]);
    } else {
      const source=result?.streams?.[0] ?? (result?.scStreams && mobileSoundCloudOrder(result.scStreams)[0]);
      if(source && !prepared.nativeMedia) {
        prepared.media={source,kind:result.provider==='soundcloud'?'sc-direct':'direct'};
        audio.prepareMedia(source,signal);
      }
    }
    return result;
  }).catch(()=>null);
  // Start resolving alternate providers while the current track still has the audio session.
  prepared.background=prepared.pending.then(plan=>{
    if(signal.aborted)return {};
    if(plan?.background)return plan.background;
    const item=plan?.provider==='youtube'?plan.item:track;
    return {
      soundcloud:plan?.provider==='youtube'?findSoundCloud(item,sourceSignal(signal,3200)):null
    };
  });
}
function androidMetadata(track) {
  const {id,title,artist,album,genre,tags,bpm,cover,duration,platform,url,video,soundcloud,spotify,preview}=track;
  return {id,title,artist,album,genre,tags,bpm,cover,duration,platform,url,video,soundcloud,spotify,preview,
    liked:likeIndex(track)>=0,wave:playback.wave};
}
function androidQueueItem(track,plan) {
  const progressive=plan?.scStreams?.filter(stream=>!stream.hls);
  if(progressive?.length)return {...androidMetadata({...track,soundcloud:plan.item.url}),kind:'sc-direct',urls:progressive.map(stream=>stream.url)};
  if(plan?.streams?.length)return {...androidMetadata({...track,video:plan.item.video}),kind:'direct',urls:plan.streams};
  return null;
}
function adoptAndroidTrack({urls,kind,liked,wave,playRequest,...track}) {
  adoptPlayingTrack(track,kind);
  playback.startedAt=Date.now();
}
function adoptPlayingTrack(track,kind,keepQueue=false) {
  playback.resume=null;
  clearPreparedTrack();
  clearWarmWave();
  clearTimeout(playbackStartTimer);
  playback.controller?.abort();
  playback.controller=new AbortController();
  playback.epoch++;
  playback.current=track;
  playback.background=null;
  playback.scItem=kind==='sc-direct' && track.soundcloud?{...track,url:track.soundcloud}:null;
  playback.scRecovered=false;
  playback.tried.clear();
  playback.videoStreams=null;
  playback.loading=false;
  playback.automatic=true;
  const index=playback.queue.findIndex(item=>sameTrack(item,track));
  if(index>=0)playback.index=index;
  else if(!keepQueue)setQueue(track,[track]);
  if(playback.wave)waveSeen.add(trackKey(track));
}
let desktopFadeEpoch;
function tryCrossfade() {
  const prepared=playback.prepared;
  if(!prepared || prepared.controller.signal.aborted || data.repeat && !playback.likedShuffle)return;
  const next=followingTrack();
  if(!next || sameTrack(next.track,playback.current) || prepared.key!==preparedKey(next.track,providerFor(next.track)))return;
  if(prepared.media?.kind!=='local' && !listener.canContinuePlayback())return;
  const epoch=playback.epoch;
  const {video,media}=prepared;
  const {signal}=prepared.controller;
  if(video && !media && !prepared.native && audio.canStageCrossfade() && window.seeleDesktop?.prepareAudio && desktopFadeEpoch!==epoch) {
    // Older desktop builds prepare one candidate when crossfade is about to start.
    desktopFadeEpoch=epoch;
    prepared.native=resolveNativeUrl(nativeSource(video,'youtube'),signal).then(source=>{
      if(!source || signal.aborted)return null;
      if(playback.prepared!==prepared)return source;
      prepared.media={source,kind:'direct'};
      audio.prepareMedia(source,signal);
      return source;
    });
  }
  const claim=kind=>{
    if(epoch!==playback.epoch || playback.prepared!==prepared || playback.loading)return false;
    const following=followingTrack();
    if(!following || !sameTrack(next.track,following.track))return false;
    if(following.history)playedHistory.step(1);
    const track={...following.track};
    if(video)track.video=video.video;
    if(prepared.source?.provider==='soundcloud')track.soundcloud=prepared.source.item.url;
    if(media===prepared.nativeMedia && prepared.nativeTrack)window.seeleDesktop?.activateAudio?.(prepared.nativeTrack);
    playback.prepared=null;
    adoptPlayingTrack(track,kind,true);
    playback.background=prepared.background||null;
    playback.startedAt=Date.now();
    playback.randomNext=null;
    if(following.index!==undefined)playback.index=following.index;
    soundFx.trackChanged();
    return true;
  };
  if(media)audio.crossfade(media.source,media.kind,()=>claim(media.kind));
}
async function startTrack(track, {personal = false, source = '', automatic = false, continuation = false} = {}) {
  track=supportedTrack(track);
  if(!track)return;
  const previousEpoch=playback.epoch;
  audio.unlock();
  if(!((automatic||continuation)&&listener.canContinuePlayback()) && !listener.authorized() && !await verifyPlaybackAccess(track))return;
  if(automatic && previousEpoch!==playback.epoch)return;
  if(!playback.resume?.started || !sameTrack(playback.resume.track,track))playback.resume=null;
  clearTimeout(playbackStartTimer);
  clearWarmWave();
  if(playback.loading)playback.batch?.abort();
  playback.controller?.abort();
  const controller=new AbortController();
  playback.controller=controller;
  playback.epoch++;
  const {signal}=controller;
  playback.loading=true;
  playback.automatic=automatic;
  playback.current={...track};
  playback.startedAt=Date.now();
  if(!automatic) {
    rapidSkips.length=0;
    playback.exhausted=0;
  }
  const expireSearch=()=>{
    if(playback.controller!==controller || !playback.loading)return;
    controller.abort();
    unavailableTrack(personal);
  };
  let searchLimit=setTimeout(expireSearch,25000);
  playback.clearSearchTimeout=()=>clearTimeout(searchLimit);
  playback.extendSourceSearch=()=>{
    clearTimeout(searchLimit);
    // A native fallback can need to prepare a complete file before it can play.
    searchLimit=setTimeout(expireSearch,25000);
  };
  signal.addEventListener('abort',playback.clearSearchTimeout,{once:true});
  soundFx.trackChanged();
  playback.background=null;
  playback.scItem=null;
  playback.scRecovered=false;
  playback.randomNext=null;
  playback.tried.clear();
  playback.videoStreams=null;
  if(playback.wave)waveSeen.add(trackKey(track));
  if(track.platform==='seele') {
    const url=communityAudioUrl(track);
    if(url && await audio.playMedia([url],'direct',{signal})) {
      if(signal.aborted)return;
      playback.loading=false;
      watchPlaybackStart('direct');
      renderCurrentPage();refreshPlayer();
    } else if(!signal.aborted)unavailableTrack(personal);
    return;
  }
  // «Мои файлы»: играем прямо с устройства, без интернета. Если файла на этом устройстве нет
  // (лайк или история с другого устройства) — ищем песню онлайн, как обычный трек.
  if(track.platform==='file') {
    const local=appleMobile ? cachedFileAudioUrl(track.id) || await fileAudioUrl(track.id) : await fileAudioUrl(track.id);
    if(signal.aborted)return;
    if(local) {
      if(await audio.playMedia([local],'local',{signal,track:androidMetadata(playback.current)})) {
        if(signal.aborted)return;
        playback.loading=false;
        watchPlaybackStart('local');
        refreshPlayer();
      } else if(!signal.aborted) unavailableTrack(personal);
      return;
    }
  }
  const kind=source||providerFor(track);
  const androidApp=Boolean(window.SeeleNative);
  if((androidApp || window.seeleDesktop?.prepareAudio) && track.platform!=='file' && await playSavedAudio(track,signal))return;
  if(signal.aborted)return;
  const warm=playback.prepared;
  const prepared=warm?.key===preparedKey(track,kind) && Date.now()-warm.at<90000?warm:null;
  if(prepared) {
    playback.prepared=null;
    signal.addEventListener('abort',()=>warm.controller.abort(),{once:true});
  } else clearPreparedTrack();
  audio.hold(automatic,true);
  renderCurrentPage();
  if(prepared)playback.background=prepared.background;
  const native=nativeSource(track,kind);
  if(appleMobile && prepared?.media && !prepared.media.source?.hls) {
    const {source:ready,kind:mode}=prepared.media;
    if(await audio.playMedia([ready],mode,{signal,startLimit:2800})) {
      if(signal.aborted)return;
      if(prepared.source?.provider==='youtube')playback.current.video=prepared.source.item.video;
      if(prepared.source?.provider==='soundcloud') {
        playback.scItem=prepared.source.item;
        playback.current.soundcloud=playback.scItem.url;
      }
      playback.loading=false;
      watchPlaybackStart(mode);
      refreshPlayer();
      return;
    }
    if(signal.aborted)return;
  }
  if(kind==='youtube' && !document.hidden) {
    const item=prepared?.video || await findVideoItem(track,signal);
    if(signal.aborted)return;
    if(item) {
      playback.current.video=item.video;
      const alternate=matchingSoundCloud(item,sourceSignal(signal,6500),
        Promise.resolve(prepared?.background).then(pool=>pool?.soundcloud)).then(async match=>{
          if(!match || signal.aborted)return null;
          if(!androidApp && !window.seeleDesktop?.prepareAudio)return {match,streams:null};
          const streams=await soundCloudStream(match.url,sourceSignal(signal,9000),audio.canPlayHls()).catch(()=>[]);
          return streams.length || streams.widget || streams.snipped?{match,streams}:null;
        });
      const directLimit=appleMobile?7000:5500;
      const directSignal=sourceSignal(signal,directLimit);
      // Promote the staged stream to the active slot before preparing another one.
      const nativeUrl=window.seeleDesktop?.prepareNextAudio
        ?resolveNativeUrl(nativeSource(item,'youtube'),directSignal,directLimit)
        :prepared?.native ? beforeAbort(prepared.native,directSignal) :
          resolveNativeUrl(nativeSource(item,'youtube'),directSignal,directLimit);
      const preparedUrls=prepared?.media?[prepared.media.source]:prepared?.source?.streams;
      const requestDirect=()=>directAudio(item.video,directSignal,item.instance,videoAudioFormats);
      const freshUrls=preparedUrls?.length?null:beforeAbort(
        prepared?.pending?.then(plan=>plan?.streams?.length?plan.streams:requestDirect()) ?? requestDirect(),
        directSignal
      ).catch(()=>[]);
      const preferredNative=window.seeleDesktop?.prepareNextAudio?await nativeUrl:null;
      const urls=preferredNative?[preferredNative]:preparedUrls?.length?preparedUrls:await Promise.any([
          nativeUrl,
          freshUrls
        ].map(async result=>{
          const sources=await result;
          if(!sources?.length)throw new Error('YouTube audio unavailable');
          return Array.isArray(sources)?sources:[sources];
        })).catch(()=>[]);
      if(signal.aborted)return;
      if(urls.instanceUrl)playback.videoStreams=urls;
      const playDirect=urls=>audio.playMedia(urls,'direct',{signal,track:androidMetadata(playback.current)});
      let playing=urls.length && await playDirect(urls);
      if(!playing && !signal.aborted) {
        const backup=await nativeUrl;
        if(backup && !urls.includes(backup))playing=await playDirect([backup]);
      }
      if(!playing && !signal.aborted && freshUrls) {
        const streams=await freshUrls || [];
        if(!signal.aborted && streams.instanceUrl)playback.videoStreams=streams;
        const remaining=streams.filter(url=>!urls.includes(url));
        if(remaining.length && !signal.aborted)playing=await playDirect(remaining);
      }
      if(playing) {
        if(signal.aborted)return;
        playback.loading=false;
        watchPlaybackStart('direct');
        refreshPlayer();
      } else if(!signal.aborted) {
        await playFallback(track,signal,personal,alternate);
      }
      return;
    }
  }
  if((native || kind!=='youtube') && (await playNativeSource(native,signal) || signal.aborted))return;
  let plan=prepared?.source || await prepared?.pending;
  if(!plan && !signal.aborted)plan=await findTrackSource(track,kind,signal);
  if(signal.aborted)return;
  if(!playback.background && plan?.background)playback.background=plan.background;
  const specificTrack=personal;
  if(plan) {
    const alternateNative=nativeSource(plan.item,plan.provider);
    if(alternateNative && (alternateNative.video!==native?.video || alternateNative.url!==native?.url) &&
      (await playNativeSource(alternateNative,signal) || signal.aborted))return;
    if(plan.provider==='youtube') {
      playback.current.video=plan.item.video;
      playback.videoStreams=plan.streams;
    }
    if(plan.streams?.length && await audio.playMedia(plan.streams,'direct',{
      backupOnBlock:automatic&&document.hidden,signal,track:androidMetadata(playback.current)
    })) {
      if(signal.aborted)return;
      playback.loading=false;
      watchPlaybackStart('direct');
      refreshPlayer();
      return;
    }
    if (signal.aborted) return;
    if(plan.provider==='youtube') {
      if(appleMobile) {
        await playFallback(track,signal,specificTrack);
        return;
      }
      if(await trySoundCloud(track,signal))return;
      await playFallback(track,signal,specificTrack);
      return;
    }
    if(plan.provider==='soundcloud') {
      if(await playSoundCloud(plan.item,signal,{streams:plan.scStreams}) || signal.aborted)return;
      // Если SoundCloud не даёт полную запись, пробуем YouTube.
      const video=await Promise.resolve(plan.background?.youtube).catch(()=>null);
      if(signal.aborted)return;
      const nativeVideo=nativeSource(video?.item||track,'youtube');
      if(nativeVideo?.video) {
        playback.current.video=nativeVideo.video;
        if(video?.streams?.length)playback.videoStreams=video.streams;
      }
      if(nativeVideo?.video!==native?.video && (await playNativeSource(nativeVideo,signal) || signal.aborted))return;
      if(video?.streams?.length && sameTrack(track,playback.current) &&
        await audio.playMedia(video.streams,'direct',{signal,track:androidMetadata(playback.current)})) {
        if(signal.aborted)return;
        playback.current.video=video.item.video;
        playback.loading=false;
        watchPlaybackStart('direct');
        refreshPlayer();
        return;
      }
      if(signal.aborted || !sameTrack(track,playback.current))return;
    }
  }
  await playFallback(track,signal,specificTrack);
}
async function playSoundCloud(item,signal,{startAt=0,streams=null}={}) {
  playback.tried.add('soundcloud');
  playback.tried.add('soundcloud:'+item.url);
  playback.scItem=item;
  if(!streams?.length && !streams?.snipped && !streams?.widget)streams=await soundCloudStream(item.url,sourceSignal(signal,9000),audio.canPlayHls()).catch(()=>[]);
  if(signal?.aborted)return true;
  const previewOnly=streams.snipped;
  // «Отрывок» решает SoundCloud по стране сервера Cloudflare (он не в России), поэтому русские треки сервер
  // часто видит как 30 секунд. Окно SoundCloud грузит трек со страны человека — там он обычно целый.
  // Если и в окне только отрывок, audio.js сообщит об ошибке и плеер перейдёт к запасным источникам.
  if(streams.snipped) {
    if(playback.tried.has('soundcloud-widget'))return false;
    streams=Object.assign([],{widget:true});
  }
  if(streams.length && await audio.playMedia(mobileSoundCloudOrder(streams),'sc-direct',{signal,track:androidMetadata({...playback.current,soundcloud:item.url})})) {
    if(signal?.aborted)return true;
    playback.current.soundcloud=item.url;
    if(startAt>0)audio.seek(startAt);
    playback.loading=false;
    watchPlaybackStart('sc-direct');
    refreshPlayer();
    return true;
  }
  const androidSoundCloud=window.SeeleNative?.hasSoundCloudAudio?.()===true;
  if((appleMobile || canUseAndroidYoutube()) && !document.hidden && !signal?.aborted && !previewOnly &&
    !playback.tried.has('sc-file-audio:'+item.url)) {
    playback.tried.add('sc-file-audio:'+item.url);
    if(androidSoundCloud)playback.extendSourceSearch?.();
    const blob=androidSoundCloud
      ? await fetchAndroidSoundCloud(item.url,signal,item.duration) || await fetchSoundCloudAudio(item.url,signal).catch(()=>null)
      : await fetchSoundCloudAudio(item.url,signal).catch(()=>null);
    if(signal?.aborted)return true;
    if(blob) {
      const url=URL.createObjectURL(blob);
      if(await audio.playMedia([url],'local',{signal}) && !signal?.aborted) {
        signal?.addEventListener('abort',()=>URL.revokeObjectURL(url),{once:true});
        playback.current.soundcloud=item.url;
        if(startAt>0)audio.seek(startAt);
        playback.loading=false;
        watchPlaybackStart('local');
        refreshPlayer();
        return true;
      }
      URL.revokeObjectURL(url);
    }
  }
  if(streams.widget && !signal?.aborted && !playback.tried.has('soundcloud-widget')) {
    playback.tried.add('soundcloud-widget');
    playback.current.soundcloud=item.url;
    audio.embed('soundcloud',item,{startAt});
    playback.loading=false;
    watchPlaybackStart('soundcloud');
    refreshPlayer();
    return true;
  }
  return !!signal?.aborted;
}
async function matchingSoundCloud(track,signal,warm) {
  const lookup=alternateAudioTrack(track);
  const artist=value=>normalize(value?.replace(/\s*[-–—]\s*Topic\s*$/i,''));
  const matches=item=>{
    if(!item || (lookup.duration && item.duration && Math.abs(lookup.duration-item.duration)>12))return false;
    const knownUrl=readLink(track.soundcloud)?.url;
    if(knownUrl && knownUrl===item.url)return true;
    return Boolean(lookup.artist && artist(lookup.artist)===artist(item.artist) &&
      normalize(lookup.title)===normalize(item.title));
  };
  const cached=await beforeAbort(warm,signal).catch(()=>null);
  if(signal.aborted)return null;
  if(matches(cached))return cached;
  return findSoundCloud({...lookup,artist:lookup.artist?.replace(/\s*[-–—]\s*Topic\s*$/i,'')},signal,matches).catch(()=>null);
}
async function findSoundCloudAlternates(track,signal) {
  const title=creditedSoundtrack(track);
  const lookup=alternateAudioTrack(track);
  const query=title || (lookup.artist && trackQuery(lookup));
  if(!query)return [];
  const items=await providerSearch('soundcloud',query,signal).catch(()=>[]);
  if(signal.aborted)return [];
  const matching=items.filter(item=>!playback.tried.has('soundcloud:'+item.url) &&
    (title?item.duration>35 && normalize(item.title)===normalize(title):sameRecording(track,item))).slice(0,3);
  const results=await Promise.all(matching.map(async match=>{
    const streams=await soundCloudStream(match.url,signal,audio.canPlayHls());
    const fullFileFallback=!streams.snipped && (appleMobile || window.SeeleNative?.hasSoundCloudAudio?.()===true);
    return streams.length || streams.widget || fullFileFallback?{match,streams}:null;
  }));
  return results.filter(Boolean).sort((a,b)=>Number(!a.streams.length)-Number(!b.streams.length));
}
async function playSavedAudio(track,signal) {
  if(track.platform==='file' || playback.tried.has('saved-audio'))return false;
  playback.tried.add('saved-audio');
  const saved=await fileAudioUrl('file:download:'+trackKey(track));
  return Boolean(saved && await playFallbackAudio(saved,track,signal));
}
async function fetchAndroidAudio(video,signal) {
  return fetchAndroidAudioFile('/__seele_native_audio__/'+video,signal);
}
async function fetchAndroidSoundCloud(url,signal,duration) {
  const link=readLink(url);
  if(link?.platform!=='soundcloud' || link.type!=='track')return null;
  const path=new URL(link.url).pathname.replace(/\/$/,'');
  if(!/^\/[\w.-]+\/[\w.-]+$/.test(path))return null;
  return fetchAndroidAudioFile('/__seele_native_sc_audio__'+path,signal,duration);
}
async function fetchAndroidAudioFile(path,signal,expectedDuration=0) {
  try {
    const deadline=sourceSignal(signal,23000);
    for(let attempt=0;attempt<5;attempt++) {
      if(attempt)await beforeAbort(new Promise(resolve=>setTimeout(resolve,750*2**(attempt-1))),deadline);
      if(deadline.aborted)return null;
      const response=await fetch(path,{
        headers:{'X-Seele-Download':'1'},signal:deadline,cache:'no-store'
      });
      if(response.status===429) {
        await response.body?.cancel();
        continue;
      }
      const playable=response.ok && /^audio\/(?:mp4|webm|mpeg)\b/i.test(response.headers.get('Content-Type')||'');
      const actual=Number(response.headers.get('X-Seele-Audio-Duration'));
      const preview=expectedDuration>45 && actual>0 && actual<=35 && actual<expectedDuration-10;
      if(!playable || preview || Number(response.headers.get('Content-Length'))>48*1024*1024) {
        await response.body?.cancel();
        return null;
      }
      const file=await response.blob();
      return file.size>0 && file.size<=48*1024*1024?file:null;
    }
    return null;
  } catch {return null;}
}
async function playFallback(track,signal,force = false,soundcloud=null,startAt=0) {
  if(signal?.aborted || !sameTrack(track,playback.current))return;
  if(await playSavedAudio(track,signal))return;
  if(signal?.aborted || !sameTrack(track,playback.current))return;
  if(!isValidVideo(playback.current.video) && canUseAndroidYoutube()) {
    const background=await playback.background;
    const known=await (background?.youtube ?? findVideoItem(track,signal)).catch(()=>null);
    if(signal?.aborted || !sameTrack(track,playback.current))return;
    const candidate=known?.item||known;
    if(isValidVideo(candidate?.video))playback.current.video=candidate.video;
  }
  const video=playback.current.video;
  const nativeRequest=new AbortController();
  const candidates=new Map();
  if(soundcloud)candidates.set('soundcloud',soundcloud.then(source=>({kind:'soundcloud',source})));
  if(appleMobile && !soundcloud && !playback.tried.has('soundcloud')) {
    const requestSignal=sourceSignal(AbortSignal.any([signal,nativeRequest.signal].filter(Boolean)),5500);
    const lookup=Promise.resolve(playback.background).then(pool=>pool?.soundcloud || findSoundCloud(track,requestSignal));
    candidates.set('soundcloud',beforeAbort(lookup,requestSignal)
      .then(match=>({kind:'soundcloud',source:match?{match,streams:null}:null})).catch(()=>({kind:'soundcloud'})));
  }
  if(!playback.tried.has('soundcloud-alternates')) {
    playback.tried.add('soundcloud-alternates');
    const requestSignal=signal?AbortSignal.any([signal,nativeRequest.signal]):nativeRequest.signal;
    const lookup=findSoundCloudAlternates(track,sourceSignal(requestSignal,8500));
    candidates.set('soundcloud-alternates',lookup.then(source=>({kind:'soundcloud-alternates',source})).catch(()=>({kind:'soundcloud-alternates'})));
  }
  const previous=playback.videoStreams;
  if(isValidVideo(video) && previous?.instanceUrl && !playback.tried.has('backup-video-stream')) {
    playback.tried.add('backup-video-stream');
    const requestSignal=signal?AbortSignal.any([signal,nativeRequest.signal]):nativeRequest.signal;
    const deadline=sourceSignal(requestSignal,4000);
    const backup=directAudio(video,deadline,null,{...videoAudioFormats,excludeInstance:previous.instanceUrl});
    candidates.set('video',backup.then(urls=>({kind:'video',source:urls.filter(url=>!previous.includes(url))})).catch(()=>({kind:'video'})));
  }
  if(isValidVideo(video) && canUseAndroidYoutube() && !playback.tried.has('android-audio')) {
    playback.tried.add('android-audio');
    playback.extendSourceSearch?.();
    const nativeSignal=signal?AbortSignal.any([signal,nativeRequest.signal]):nativeRequest.signal;
    candidates.set('android',fetchAndroidAudio(video,nativeSignal).then(source=>({kind:'android',source})));
  }
  try {
    while(candidates.size) {
      const {kind,key=kind,source}=await Promise.race(candidates.values());
      candidates.delete(key);
      if(signal?.aborted || !sameTrack(track,playback.current))return;
      if(!source)continue;
      if(kind==='soundcloud') {
        if(!playback.tried.has('soundcloud:'+source.match.url) &&
          await playSoundCloud(source.match,signal,{streams:source.streams,startAt}))return;
      } else if(kind==='soundcloud-alternates') {
        for(const {match,streams} of source) {
          if(signal?.aborted || !sameTrack(track,playback.current))return;
          if(playback.tried.has('soundcloud:'+match.url))continue;
          if(await playSoundCloud(match,signal,{streams,startAt}))return;
        }
      } else if(kind==='video') {
        if(source.length && await audio.playMedia(source,'direct',{signal,track:androidMetadata(playback.current),startLimit:4200})) {
          if(signal?.aborted)return;
          if(startAt>0)audio.seek(startAt);
          playback.loading=false;
          watchPlaybackStart('direct');
          refreshPlayer();
          return;
        }
      } else {
        const url=URL.createObjectURL(source);
        if(await playFallbackAudio(url,track,signal) && !signal?.aborted) {
          signal?.addEventListener('abort',()=>URL.revokeObjectURL(url),{once:true});
          return;
        }
        URL.revokeObjectURL(url);
      }
    }
  } finally {nativeRequest.abort();}
  if(signal?.aborted || !sameTrack(track,playback.current))return;
  if(tryBrowserYouTube(track,video,startAt))return;
  if(window.seeleDesktop?.fallbackAudio && !playback.tried.has('desktop-file-fallback')) {
    const item=nativeSource(playback.current,providerFor(track)) ||
      nativeSource(playback.current,isValidVideo(video)?'youtube':'soundcloud');
    if(item) {
      playback.tried.add('desktop-file-fallback');
      playback.extendSourceSearch?.();
      if(await playNativeSource(item,signal,{fullFile:true,startAt}) || signal?.aborted)return;
    }
  }
  if(isValidVideo(video) && !document.hidden && !playback.tried.has('alternate-youtube-audio')) {
    playback.tried.add('alternate-youtube-audio');
    const lookup=alternateAudioTrack(track);
    const candidates=await youtubeSearch(trackQuery(lookup),sourceSignal(signal,4500)).catch(()=>[]);
    const match=candidates.find(item=>item.video!==video && isValidVideo(item.video) &&
      sameRecording(track,item));
    if(signal?.aborted || !sameTrack(track,playback.current))return;
    if(match) {
      const streams=await directAudio(match.video,sourceSignal(signal,5500),match.instance,videoAudioFormats).catch(()=>[]);
      if(signal?.aborted || !sameTrack(track,playback.current))return;
      if(streams.length && await audio.playMedia(streams,'direct',{signal,track:androidMetadata(playback.current)})) {
        if(signal?.aborted || !sameTrack(track,playback.current))return;
        playback.current.video=match.video;
        playback.videoStreams=streams;
        if(startAt>0)audio.seek(startAt);
        playback.loading=false;
        watchPlaybackStart('direct');
        refreshPlayer();
        return;
      }
    }
  }
  if(signal?.aborted || !sameTrack(track,playback.current))return;
  unavailableTrack(force);
}
function tryBrowserYouTube(track,video,startAt) {
  const agent=navigator.userAgent;
  const appleWebView=appleMobile && !/\b(?:Safari|CriOS|FxiOS|EdgiOS|OPiOS)\//i.test(agent);
  if(document.hidden || offlineMode || window.seeleDesktop || window.SeeleNative || androidAudio.available() ||
    appleWebView || /SeeleIOS\//i.test(agent) || playback.tried.has('browser-youtube') ||
    !isValidVideo(video) || !browserVideo.panel)return false;
  playback.tried.add('browser-youtube');
  playback.loading=false;
  playback.clearSearchTimeout?.();
  clearTimeout(playbackStartTimer);
  closeNow();
  hideVibe();
  audio.embed('youtube',{...track,video},{startAt});
  refreshPlayer();
  return true;
}
async function playFallbackAudio(url,track,signal) {
  if(signal?.aborted || !sameTrack(track,playback.current))return false;
  if(!await audio.playMedia([url],'local',{signal}))return false;
  if(!signal?.aborted && sameTrack(track,playback.current)) {
    playback.loading=false;
    watchPlaybackStart('local');
    refreshPlayer();
  }
  return true;
}
// Предохранитель от бесконечного листания: если треки подряд не играют (звук не нашёлся, обрывается
// или «заканчивается» сразу), после 5 быстрых пропусков за полторы минуты останавливаемся.
const rapidSkips=[];
function tooManySkips() {
  const now=Date.now();
  if(now-(playback.startedAt||0)>15000)return false; // трек нормально играл — это обычный переход
  rapidSkips.push(now);
  while(rapidSkips.length && now-rapidSkips[0]>90000)rapidSkips.shift();
  return rapidSkips.length>=5;
}
function stopSkipping() {
  rapidSkips.length=0;
  stopPlayback();
  cancelWave();
  refreshPlayer();
  toast('Звук не находится для нескольких треков подряд, поэтому остановили, чтобы не листать бесконечно. Проверь интернет и включи трек ещё раз.');
}
function unavailableTrack(force=false) {
  const allowSkip=playback.wave || playback.likedShuffle || playback.automatic;
  if(window.SeeleNative && allowSkip && playback.exhausted>=3) {
    stopSkipping();
    return;
  }
  playback.clearSearchTimeout?.();
  playback.controller?.abort();
  playback.loading = false;
  audio.reset();
  refreshPlayer();
  // В фоне часть треков недоступна (нет прямого звука) — там разрешаем пропустить больше подряд, чтобы волна не вставала.
  if (allowSkip && playback.exhausted < (document.hidden?15:5)) {
    if(tooManySkips()){stopSkipping();return;}
    playback.exhausted++;
    if(!document.hidden)toast('Аудио недоступно. Переходим к следующему треку.');
    advance(1,{automatic:true});
  } else {
    if(androidAudio.supportsControls())androidAudio.send('stop');
    playback.wave = false;
    refreshPlayer();
    const track=playback.current;
    const spotify=readLink(track?.spotify)?.platform==='spotify'?track.spotify:'';
    const link=spotify?{url:spotify,label:'Открыть в Spotify'}:null;
    toast(force && !link?'По этому запросу звук сейчас недоступен.':'Полная запись недоступна в плеере.',link);
  }
}
async function findSoundCloud(track,signal,matches=null) {
  const lookup=alternateAudioTrack(track);
  if(signal?.aborted)return null;
  const exact=readLink(track.soundcloud || (track.platform==='soundcloud'?track.url:''));
  if(exact?.platform==='soundcloud' && exact.type==='track') {
    const item={...track,...exact};
    if(!matches || matches(item))return item;
  }
  if(!lookup.artist)return null;
  const candidates=await providerSearch('soundcloud',trackQuery(lookup),signal).catch(()=>[]);
  return signal?.aborted?null:matches?candidates.find(matches)??null:bestMatch(lookup,candidates);
}
async function trySoundCloud(track,signal) {
  if(playback.tried.has('soundcloud'))return false;
  playback.tried.add('soundcloud');
  const warm=await playback.background;
  if(signal?.aborted || !sameTrack(track,playback.current))return false;
  const item=warm?.soundcloud?await warm.soundcloud:await findSoundCloud(track,sourceSignal(signal,3200));
  if (signal?.aborted || !sameTrack(track,playback.current)) return false;
  if (!item) return false;
  return playSoundCloud(item,signal);
}
function watchPlaybackStart(kind) {
  playback.clearSearchTimeout?.();
  clearTimeout(playbackStartTimer);
  if(audio.state.android || kind==='youtube')return;
  const epoch = playback.epoch;
  const sourceEpoch=audio.state.epoch;
  const waiting=()=>playback.epoch===epoch && audio.state.epoch===sourceEpoch && audio.state.mode===kind &&
    audio.awaitingPlayback() && (playback.automatic || !audio.state.blocked) &&
    !(audio.state.isPlaying && audio.state.time>=1);
  if(!waiting())return;
  playbackStartTimer=setTimeout(()=>{
    if(!waiting())return;
    if(!audio.state.providerBuffering)audio.retryStart();
    playbackStartTimer=setTimeout(()=>{
      if(waiting() && !audio.state.providerBuffering)onPlaybackError(kind);
    },6000);
  },5000);
}
async function onPlaybackError(kind,position=audio.state.time) {
  const epoch=playback.epoch;
  if(!listener.canContinuePlayback() && !listener.authorized() && !await verifyPlaybackAccess(playback.current))return;
  const track = playback.current;
  const signal = playback.controller?.signal;
  if (epoch!==playback.epoch || !track || signal?.aborted || playback.loading || !audio.awaitingPlayback()) return;
  if(kind==='youtube') {
    stopPlayback({keepControls:true});
    toast('Видео можно открыть на YouTube.',{url:browserVideo.link.href,label:'Открыть на YouTube'});
    return;
  }
  if(track.platform==='seele'){unavailableTrack(playback.wave);return;}
  if(kind==='local'){clearTimeout(playbackStartTimer);playback.loading=false;unavailableTrack();return;}
  const refreshDesktop=audio.usesDesktopStream() && window.seeleDesktop?.refreshAudio &&
    !playback.tried.has('desktop-stream-refresh');
  clearTimeout(playbackStartTimer);
  playback.loading = true;
  audio.reset();
  if(refreshDesktop) {
    playback.tried.add('desktop-stream-refresh');
    const item=nativeSource(track,kind==='sc-direct'?'soundcloud':'youtube');
    if(await playNativeSource(item,signal,{refresh:true,startAt:position}) || signal?.aborted)return;
  }
  if(kind==='sc-direct' && playback.scItem && !signal?.aborted) {
    if(!playback.scRecovered) {
      playback.scRecovered=true;
      if(await playSoundCloud(playback.scItem,signal,{startAt:position}))return;
    }
    await playFallback(track,signal);
    return;
  }
  if(kind==='direct' && !document.hidden && isValidVideo(track.video) && providerFor(track)==='youtube' && !playback.tried.has('youtube')) {
    const alternate=playback.tried.has('soundcloud')?null:matchingSoundCloud(track,sourceSignal(signal,3200),
      Promise.resolve(playback.background).then(pool=>pool?.soundcloud)).then(match=>match?{match}:null).catch(()=>null);
    await playFallback(track,signal,false,alternate,position);
    return;
  }
  if (kind==='direct' && await trySoundCloud(track,signal)) return;
  playFallback(track,signal);
}
async function onEnd() {
  const epoch=playback.epoch;
  const audioEpoch=audio.state.epoch;
  if(!listener.canContinuePlayback() && !listener.authorized() && !await verifyPlaybackAccess(playback.current))return;
  if(epoch!==playback.epoch || audioEpoch!==audio.state.epoch || playback.loading)return;
  // В комнате следующий трек выбирает комната, а не своя очередь.
  if(rooms.onEnded())return;
  if (data.repeat && !playback.likedShuffle && audio.state.total > 0) {audio.seek(0);audio.resume();return;}
  if(tooManySkips()){stopSkipping();return;}
  advance(1,{automatic:true});
}
// Ставит добавленное в очередь сразу после текущего трека. Список мог смениться, поэтому проверяем каждый раз.
function placeUpNext() {
  if(playback.current)playback.upNext=playback.upNext.filter(track=>!sameTrack(track,playback.current));
  const placed=placeNext(playback.queue,playback.index,playback.upNext,sameTrack);
  if(placed){Object.assign(playback,placed);playback.randomNext=null;}
  return playback.upNext.length>0;
}
function followingTrack() {
  // Добавленное в очередь важнее всего: и «Перемешать», и волны, и обычного порядка.
  if(placeUpNext())return {track:playback.upNext[0],index:playback.index+1};
  const forward=!playback.wave && playedHistory.peek(1);
  if(forward)return {track:forward,history:true};
  const {queue,index,current}=playback;
  if(playback.likedShuffle) {
    const next=queue.findIndex((track,i)=>i>index && likeIndex(track)>=0);
    if(next>=0)return {track:queue[next],index:next};
    const cycle=shuffleCycle(uniqueTracks(visibleTracks(data.likes)),current,sameTrack);
    if(!cycle.length)return null;
    playback.queue=[current,...cycle];
    playback.index=0;
    return {track:cycle[0],index:1};
  }
  if(data.shuffle&&!playback.wave&&queue.length>1) {
    const next=playback.randomNext??shuffleOrder(queue.map((_,i)=>i).filter(i=>i!==index))[0];
    playback.randomNext=next;
    return {track:queue[next],index:next};
  }
  const next=queue.findIndex((track,i)=>i>index && (!playback.wave || (!isRejected(track)&&!sameTrack(track,current))));
  if(next>=0)return {track:queue[next],index:next};
  return loopsQueue()?{track:queue[0],index:0}:null;
}
async function advance(direction,{automatic=false,mediaControl=false}={}) {
  if(rooms.onAdvance(direction,automatic))return;
  if(automatic && playback.loading && !mediaControl)return;
  const next=direction>0?followingTrack():null;
  const track=direction<0
    ? playedHistory.previous(playback.current) || playback.queue[playback.index-1]
    : next?.history?playedHistory.step(1):next?.track;
  if(!track) {
    if(direction<0){audio.seek(0);return;}
    if((automatic || appleMobile) && !offlineMode && !playback.wave && playback.current && playback.current.platform!=='file') {
      playback.wave=true;
      playback.fromSearch=false;
      playback.likedShuffle=false;
      playback.waveMode='track';
      playback.waveSeed=playback.current;
      playback.waveBatchIndex=0;
      waveSeen.clear();
      waveSeen.add(trackKey(playback.current));
      renderMixes();
    }
    if(playback.wave){await replenish(automatic);return;}
    toast('Очередь закончилась.');
    return;
  }
  const index=next?.index??playback.queue.findIndex(item=>sameTrack(item,track));
  if(index>=0)playback.index=index;
  if(audio.skipAndroid(track.id))return;
  await startTrack(track,{personal:playback.wave,automatic,continuation:appleMobile});
}
function cancelWave() {
  clearTimeout(playbackStartTimer);
  playback.wave = false;
  refreshPlayer();
  renderMixes();
  playback.batch?.abort();
  clearWarmWave();
}
function clearWarmWave() {
  playback.waveWarm?.controller.abort();
  playback.waveWarm=null;
}
async function startWave(mode = playback.wave ? playback.waveMode : "personal", seed = null) {
  audio.unlock();
  if(!listener.authorized() && !await verifyPlaybackAccess())return;
  if (playback.wave && playback.waveMode === mode && !seed) {
    if (playback.loading) {stopPlayback({keepControls:true});refreshPlayer();return;}
    if (audio.state.mode) {togglePlay();return;}
    replenish();
    return;
  }
  playback.controller?.abort();
  clearPreparedTrack();
  clearWarmWave();
  audio.hold();
  playback.wave = true;
  playback.fromSearch=false;
  playback.likedShuffle=false;
  playback.waveMode = mode;
  playback.waveSeed = mode === 'track' ? seed || playback.current : null;
  playback.waveBatchIndex = 0;
  playback.waveFallbackShown = false;
  playback.exhausted = 0;
  waveSeen.clear();
  renderMixes();
  replenish();
}
function refreshWaveQueue() {
  clearWarmWave();
  if (!playback.wave) return;
  clearPreparedTrack();
  if(playback.current)audio.queueAndroid(playback.current.id,[]);
  playback.queue = [playback.current];
  playback.index = 0;
}
function tuneWave() {
  if (view.name !== 'wave') go('wave');
  const panel = $('#wave-settings');
  panel.hidden = !panel.hidden;
  $('#tune-wave').setAttribute('aria-expanded',String(!panel.hidden));
  $('#tune-wave').classList.toggle('active',!panel.hidden);
  if (!panel.hidden) panel.scrollIntoView({block:'nearest',behavior:'smooth'});
}
function rejectTrack(target) {
  const key = trackKey(target);
  data.rejected = [key,...data.rejected.filter(item => item !== key)].slice(0,500);
  data.rejectedTracks = [target,...data.rejectedTracks.filter(item=>trackKey(item)!==key)].slice(0,500);
  const likedIndex = likeIndex(target);
  if (likedIndex >= 0) data.likes.splice(likedIndex,1);
  refreshWaveQueue();
  saveLikes();refreshNav();renderTaste();renderCurrentPage();refreshPlayer();
}
function dislike() {
  const target = playback.current;
  if (!playback.wave || !target) return;
  rejectTrack(target);
  continueAfterDislike();
}
function continueAfterDislike() {
  toast('Трек исключён из волны');
  playback.controller?.abort();
  audio.hold();
  playback.loading = false;
  advance(1,{automatic:true,mediaControl:true});
}

function onAndroidControl(command) {
  const {action,id,track:raw,position}=command;
  if(!raw?.id)return;
  const {urls,kind,liked:marked,wave,playRequest,...track}=raw;
  if(action==='like' || action==='dislike') {
    if(!id)return;
    if(!appliedAndroidFeedback.has(id)) {
      if(action==='like' && Boolean(marked)!==(likeIndex(track)>=0))liked(track,false);
      if(action==='dislike' && (command.wave ?? (playback.wave && raw.wave===true))) {
        rejectTrack(track);
        if(command.replan && playback.wave && sameTrack(track,playback.current))continueAfterDislike();
      }
      appliedAndroidFeedback.add(id);
      if(appliedAndroidFeedback.size>200)appliedAndroidFeedback.delete(appliedAndroidFeedback.values().next().value);
    }
    androidAudio.send('feedback-ack',{id});
    return;
  }
  if(!sameTrack(track,playback.current))return;
  listener.touch();
  switch(action) {
    case 'play':
      if(!audio.state.isPlaying && !playback.loading && !audio.state.buffering)togglePlay();
      break;
    case 'pause':
      if(playback.loading) {
        stopPlayback({keepControls:true});
        androidAudio.send('web-state',{item:androidMetadata(track),playing:false,buffering:false});
      } else audio.pause();
      break;
    case 'next': advance(1,{automatic:true,mediaControl:true}); break;
    case 'previous': advance(-1,{automatic:true,mediaControl:true}); break;
    case 'seek': if(Number.isFinite(position))audio.seek(position/1000); break;
    case 'stop': stopPlayback(); break;
  }
}

let searchBusy=false;
let searchFailed=false;
function resetSearch(query) {
  clearTimeout(search.timer);
  search.timer=null;
  search.controller?.abort();
  search.query=searchQuery(profileAddress(query)||query);
  search.peopleQuery='';
  search.status=search.query ? 'Ищем музыку…' : '';
  search.results=blankCatalog();
  search.tracks=[];
  search.collection=null;
  search.returnToResults=false;
  search.shown=30;
  searchBusy=!!search.query;
  searchFailed=false;
}
function updateSearch() {
  if(view.name==='search')renderPage();
}
async function showSearchEntity(entity,back=false,method='pushState') {
  search.controller?.abort();
  const controller=new AbortController();
  search.controller=controller;
  search.returnToResults=back;
  search.collection={name:entity.title,platform:entity.platform,url:entity.url,type:entity.type};
  search.tracks=[];
  searchBusy=true;
  go('search','',false,method);
  const {signal}=controller;
  const link=readLink(entity.url) || {platform:entity.platform,url:entity.url,type:entity.type};
  let result=link.url?await resolveCollection(link,signal):{tracks:[],name:''};
  if(signal.aborted)return;
  const title=entity.title || result.name;
  if(!result.tracks.length && entity.type==='artist' && title) {
    // Своей страницы нет или она пустая: собираем треки поиском по имени.
    const key=artistKey(title);
    for(const platform of new Set([entity.platform,'spotify','soundcloud'])) {
      const found=await searchCatalog(platform,'tracks',title,signal).catch(blankCatalog);
      if(signal.aborted)return;
      result={...result,tracks:found.tracks.filter(track=>track.artist.split(/\s*,\s*/).some(name=>artistKey(name)===key) || artistKey(track.title).startsWith(key+' '))};
      if(result.tracks.length)break;
    }
  }
  searchBusy=false;
  search.tracks=result.tracks;
  search.collection={...search.collection,...result,name:title||result.name||'Коллекция'};
  search.status=search.tracks.length ? '' : 'Источник не вернул доступные треки.';
  updateSearch();
  if(entity.type==='artist')loadArtistAbout(search.collection);
}
async function runSearch(query, fallback=false,playLinkedTrack=true) {
  resetSearch(query);
  const q=search.query;
  const controller=new AbortController();
  search.controller=controller;
  const {signal}=controller;
  if(!q && data.source!=='seele'){search.linkOpen='';updateSearch();return;}
  const link=readLink(q);
  updateSearch();
  if(link) {
    if(['playlist','album','profile','artist','user'].includes(link.type)) {
      showSearchEntity({...link,type:link.type==='profile'?'artist':link.type},false,null);
      return;
    }
    const track=await metadata(link,signal);
    if(signal.aborted)return;
    search.tracks=[track];search.results.tracks=[track];
    search.status='';searchBusy=false;
    updateSearch();
    if(playLinkedTrack && search.linkOpen!==q) {
      search.linkOpen=q;
      cancelWave();setQueue(track,[track]);startTrack(track);
    }
    return;
  }
  search.linkOpen='';
  search.peopleQuery=q;
  // Людей показываем сразу, не дожидаясь ответа музыкального источника.
  peopleInSearch(q);
  const source=fallback?'all':data.source,type=search.type;
  if(source==='spotify') {
    try {
      const results=await searchCatalog('spotify',type,q,signal);
      if(signal.aborted)return;
      if((type==='tracks' || type==='all') && !Object.values(results).some(list=>list.length))return runSearch(q,true);
      search.results=results;
      search.tracks=results.tracks;
      search.status='';
    } catch {
      if(signal.aborted)return;
      if(type==='tracks' || type==='all')return runSearch(q,true);
      searchFailed=true;
      search.status='Поиск Spotify временно недоступен.';
    }
    searchBusy=false;
    updateSearch();
    return;
  }
  const plan=searchPlan(source,type).filter(platform=>!fallback || platform!=='spotify');
  const parts=new Map();
  function mergeParts() {
    search.results=combineSearch([...parts.values()],q);
    search.tracks=search.results.tracks;
  }
  if(['tracks','all'].includes(type)) {
    const terms=normalize(q).split(' ').filter(Boolean);
    const local=uniqueTracks(visibleTracks([...data.likes,...data.history])).filter(track=>{
      const metadata=normalize(trackQuery(track));
      return (source==='all'||track.platform===source||track.playPlatform===source) && terms.length>0 && terms.every(word=>metadata.includes(word));
    });
    if(local.length)parts.set('library',{...blankCatalog(),tracks:local});
  }
  if(parts.size){mergeParts();updateSearch();}
  let failures=0;
  function applyResults(results) {
    if(signal.aborted)return;
    for(const [platform,found] of results) {
      if(found)parts.set(platform,found);
      else failures++;
    }
    mergeParts();
    search.status=plan.length>1?'Ещё проверяем другие источники…':'';
    updateSearch();
  }
  const grouped=plan.filter(platform=>platform!=='spotify');
  const requests=[];
  if(grouped.length)requests.push(searchCatalogGroup(grouped,type,q,signal).then(applyResults));
  if(plan.includes('spotify'))requests.push(searchCatalog('spotify',type,q,signal).catch(()=>null)
    .then(found=>applyResults([['spotify',found]])));
  await Promise.all(requests);
  if(signal.aborted)return;
  searchBusy=false;
  const hasResults=type==='all' ? Object.values(search.results).some(list=>list.length) : !!search.results[type]?.length;
  const local=type==='playlists'&&matchingPlaylists().length>0;
  searchFailed=failures===plan.length && !hasResults && !local;
  search.status=searchFailed ? 'Источники сейчас не ответили.' :
    failures && !hasResults && !local ? 'Часть источников сейчас недоступна.' : '';
  updateSearch();
}
searchInput.addEventListener('input',()=>{
  const q=searchInput.value.trim();
  resetSearch(q);
  go('search','',false,view.name==='search'?'replaceState':'pushState');
  if(!q || readLink(q)){runSearch(q);return;}
  search.timer=setTimeout(()=>runSearch(q),600);
});
$('#search-form').addEventListener('submit',event=>{
  event.preventDefault();rememberQuery(searchInput.value);searchInput.blur();
  const person=profileAddress(searchInput.value);
  if(person){clearTimeout(search.timer);go(person===ownHandle?'profile':'user',person===ownHandle?'':person);return;}
  const q=searchQuery(searchInput.value);
  const changed=q!==search.query;
  const pending=search.timer!==null;
  if(changed)resetSearch(q);
  if(view.name!=='search')go('search');
  else updateSectionUrl('search','','replaceState');
  if(changed || pending || searchFailed)runSearch(q);
});
let restingViewport = window.visualViewport?.height || innerHeight;
function phoneKeyboard() {
  const visible = window.visualViewport?.height || innerHeight;
  const focused = phoneViewport.matches && document.activeElement === searchInput;
  if(!focused)restingViewport=visible;
  document.documentElement.dataset.searchFocused=focused && Math.max(restingViewport,innerHeight)-visible>100 ? 'yes' : 'no';
}
searchInput.addEventListener('focus',phoneKeyboard);
searchInput.addEventListener('blur',phoneKeyboard);
window.visualViewport?.addEventListener('resize',phoneKeyboard);
function phoneSource() {
  const source=$('#phone-source-icon');
  source.dataset.platform=data.source;
  setIcon(source,{soundcloud:'audio',youtube:'play',spotify:'music',seele:'music',all:'audio'}[data.source]);
}
$('#source').value = data.source;
phoneSource();
$('#source').addEventListener('change',event => {
  data.source = event.target.value;
  phoneSource();
  save(data);
  if (searchInput.value.trim() || data.source==='seele' || view.name==='search') {
    clearTimeout(search.timer);
    resetSearch(searchInput.value);
    go('search');
    runSearch(searchInput.value);
  }
});


// Меню или окно закрылось и тут же открывается следующее. Обрываем анимацию закрытия, иначе затемнение сзади
// проигрывается дважды и моргает. Если сзади уже было темно, оставляем как есть, без повторного затемнения.
function clearDialog() {
  const dark=!dialog.classList.contains('menu-dialog') && Number(getComputedStyle(dialog,'::backdrop').opacity)>.3;
  if (dialog.open) dialog.close();
  dialog.classList.add('reopening');
  void getComputedStyle(dialog).display;
  void getComputedStyle(dialog,'::backdrop').display;
  dialog.classList.remove('reopening');
  dialog.classList.toggle('keep-shade',dark);
}
let sheetTimer;
// Вид «шторки» и меню держим, пока окно закрывается. Если вместо него уже открыто другое, вид выбрало оно само.
dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  clearTimeout(sheetTimer);
  sheetTimer=setTimeout(()=>{if(!dialog.open)dialog.classList.remove('sheet-dialog','menu-dialog');},320);
});
function modal(title,body) {
  clearDialog();
  clearTimeout(sheetTimer);
  dialog.classList.remove('sheet-dialog','menu-dialog','update-dialog');
  dialog.innerHTML = '<div class="dialog-top"><h2>' + esc(title) + '</h2><button class="icon-button soft" data-action="close-dialog" aria-label="Закрыть">' +
    icon('x') + '</button></div>' + body;
  dialog.showModal();
}
// Условия и политика открываются окном поверх плеера: музыка не прерывается. Текст один и тот же, что на /terms и /privacy.
async function showLegal(kind) {
  modal(kind==='privacy'?'Политика конфиденциальности':'Условия использования','<div class="legal-text" role="status">Загружаем…</div>');
  const box=dialog.querySelector('.legal-text');
  try {
    const response=await fetch('/'+kind,{signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw new Error('unavailable');
    const card=new DOMParser().parseFromString(await response.text(),'text/html').querySelector('.legal-page .access-card');
    if(!card)throw new Error('unavailable');
    card.querySelector('h1')?.remove();
    card.querySelector('.access-button')?.parentElement.remove();
    for(const link of card.querySelectorAll('a')){link.target='_blank';link.rel='noopener noreferrer';}
    box.replaceChildren(...card.childNodes);
  } catch {box.textContent='Не удалось открыть текст. Проверь интернет и попробуй ещё раз.';}
}
let communityRender;
let communityPageTracks=[];
let communityPagePlaylist;
let communityLimit=200, communityLimitFor='';
// Длинный публичный плейлист показываем частями, как «Мои лайки», а играть можно сразу весь.
function communityRows() {
  const list=communityPageTracks;
  return rows(list.slice(0,communityLimit),'community')+
    moreButtons(list.length>communityLimit?'Показать ещё (' + (list.length - communityLimit) + ')':'','community-more',communityLimit>200);
}
function showCommunityRows() {
  const box=$('#community-tracks');
  if(box)box.innerHTML=communityRows();
}
async function renderCommunityPage() {
  const name=view.name,id=view.playlist;
  const token=communityRender=Symbol();
  const active=()=>communityRender===token && view.name===name && view.playlist===id;
  const mine=name==='uploads';
  const playlist=name==='published-playlist';
  communityPageTracks=[];
  communityPagePlaylist=null;
  if(communityLimitFor!==name+'|'+id){communityLimitFor=name+'|'+id;communityLimit=200;}
  page.innerHTML=(mine?head('Мои публикации','',btn('Опубликовать трек','upload-own-track','plus',true)):'')+
    '<p class="page-status" role="status">Загружаем…</p>';
  try {
    const {track,tracks,playlist:collection}=await communityRequest(mine?'tracks':(playlist?'playlists/':'tracks/')+encodeURIComponent(id));
    if(!active())return;
    communityPageTracks=visibleTracks(tracks||(track?[track]:[]));
    communityPagePlaylist=collection;
    rememberPublicCover(collection);
    if(collection && !collection.own && !viewedCommunityPlaylists.has(id)) {
      viewedCommunityPlaylists.add(id);
      communityRequest('playlists/'+id+'/view',{method:'POST'}).catch(()=>viewedCommunityPlaylists.delete(id));
    }
    const details=mine?'':(collection?.own || track?.own?'Видно другим пользователям Seele':'');
    const actions=mine?btn('Опубликовать трек','upload-own-track','plus',true):pageTools(
      (communityPageTracks.length?btn('Слушать','play-public-tracks','play',true):'')+
      (collection?playlistLikeButton(collection.url):'')+iconAction('link','Скопировать ссылку','copy-public-link'));
    page.innerHTML=head(mine?'Мои публикации':collection?.title||track?.title||'',[collection?listSummary(communityPageTracks):'',details].filter(Boolean).join(' · '),actions,collection?playlistArtwork(collection.url):'')+
      (mine && communityPageTracks.length?'<section class="author-stats"></section>':'')+
      (mine ? communityPageTracks.map(item=>'<section class="setting">'+rows([item],'community')+(item.whilePremium?'<p>Удалится, когда закончится подписка.</p>':'')+
        '<div class="page-actions">'+btn('Открыть публикацию','view-published-track','link',false,'data-id="'+storeTrack(item)+'"')+
        btn('Изменить обложку','edit-community-cover','',false,'data-id="'+storeTrack(item)+'"')+
        btn('Снять с публикации','unpublish-community','x',false,'data-id="'+storeTrack(item)+'"')+'</div></section>').join('') : '<div id="community-tracks">'+communityRows()+'</div>')+
      (!communityPageTracks.length?'<p class="page-status">Пока нет треков.</p>':'');
    playScopes.community=communityPageTracks;
    if(mine && communityPageTracks.length)authorStats(page.querySelector('.author-stats'),()=>communityRequest('stats'),{icon,escape:esc});
    if(collection?.author)page.querySelector('.page-top h1').insertAdjacentHTML('afterend','<button type="button" class="playlist-author" title="Открыть профиль" data-view="'+
      (collection.own?'profile"':'user" data-id="'+esc(collection.author.key)+'"')+'>'+icon('person')+'<span>'+esc(collection.author.nickname)+'</span></button>');
  } catch(error) {
    if(active()) {
      const url=playlist?playerPath('published-playlist',id):'';
      const saved=data.likedPlaylists.find(item=>item.url===url);
      if(saved)communityPagePlaylist={url,title:saved.name};
      page.innerHTML=head(error.message==='not_found'?'Публикация недоступна':'Не удалось загрузить публикации.','',
        saved?'<div class="page-tools">'+playlistLikeButton(url)+playlistCoverButton(url)+'</div>':'',saved?playlistArtwork(url):'');
    }
  }
}
const communityCoverInput='<input class="field" name="cover" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp">';
const invalidCommunityCover='Выбери изображение JPG, PNG или WebP до 12 МБ.';
const wrongPlaylistCover='Выбери JPG, PNG или WebP до 12 МБ либо гифку до 10 МБ.';
// Готовая картинка из файла: гифка целиком, фото — выбранная часть. undefined — человек передумал.
async function pickedPlaylistCover(file) {
  return isGif(file)?prepareGifCover(file):await prepareCommunityCover(file,image=>cropImage(dialog,image,{ratio:1,title:'Выбери часть фото',
    note:'Двигай фото и приближай. На обложке останется то, что в квадрате.'}))||undefined;
}
// Выбор обложки внутри другого окна: показывает её сразу, а сохраняет уже само окно.
function playlistCoverPicker(box,locked=()=>false) {
  const input=box.querySelector('input[type="file"]'), preview=box.querySelector('.cover'), status=box.querySelector('[role="status"]');
  const picker={image:null,busy:false};
  let url='';
  for(const button of box.querySelectorAll('[data-pick]'))button.addEventListener('click',()=>input.click());
  dialog.addEventListener('close',()=>URL.revokeObjectURL(url),{once:true});
  input.addEventListener('change',async()=>{
    const file=input.files[0];
    input.value='';
    if(!file || picker.busy || locked())return;
    picker.busy=true;status.textContent='';
    try {
      const image=await pickedPlaylistCover(file);
      if(!image || !box.isConnected || !dialog.open)return;
      picker.image=image;
      URL.revokeObjectURL(url);
      url=URL.createObjectURL(image);
      preview.innerHTML=icon('music')+'<img alt="" src="'+esc(url)+'">';
    } catch {status.textContent=wrongPlaylistCover;}
    finally {picker.busy=false;}
  });
  return picker;
}
// Окно обложки плейлиста: превью, выбор фото с кадрированием и сброс.
// current — что показать сейчас, note — кто её увидит, save(картинка или null) сохраняет.
function playlistCoverDialog({current,custom,note,save:saveCover}) {
  modal('Обложка плейлиста','<div class="playlist-cover-edit">'+
    '<button type="button" class="cover" data-pick aria-label="Выбрать фото">'+icon('music')+(current?'<img alt="" src="'+esc(current)+'">':'')+'</button>'+
    '<p class="page-copy">'+note+'</p><p class="page-copy">Можно поставить гифку до 10 МБ.</p><p role="status" hidden></p><input type="file" accept="image/*" hidden>'+
    '<div class="form-actions">'+(custom?'<button type="button" class="outline-button" data-reset>Убрать обложку</button>':'')+
    '<button type="button" class="primary-button" data-pick>Выбрать фото</button></div></div>');
  const box=dialog.querySelector('.playlist-cover-edit'),input=box.querySelector('input'),status=box.querySelector('[role="status"]');
  let busy=false;
  const change=async prepare=>{
    if(busy)return;
    busy=true;status.hidden=true;
    let message=wrongPlaylistCover;
    try {
      const image=await prepare();
      if(image===undefined || !box.isConnected || !dialog.open)return;
      message='Не удалось сохранить обложку плейлиста.';
      status.textContent='Сохраняем…';status.hidden=false;
      await saveCover(image);
      if(box.isConnected && dialog.open)dialog.close();
    } catch {status.textContent=message;status.hidden=false;}
    finally {busy=false;}
  };
  for(const button of box.querySelectorAll('[data-pick]'))button.addEventListener('click',()=>input.click());
  box.querySelector('[data-reset]')?.addEventListener('click',()=>change(async()=>null));
  input.addEventListener('change',()=>{
    const file=input.files[0];
    input.value='';
    if(file)change(()=>pickedPlaylistCover(file));
  });
}
async function editLikedPlaylistCover(url) {
  const playlist=data.likedPlaylists.find(item=>item.url===url);
  if(!playlist)return;
  await loadedPlaylistCovers;
  if(!data.likedPlaylists.includes(playlist))return;
  playlistCoverDialog({current:playlistCoverUrls.get(url)||artUrl(publicPlaylistCovers.get(url)),custom:playlistCoverUrls.has(url),
    note:'Фото будет видно только на этом устройстве.',
    save:async image=>{
      await playlistCovers.set(url,image);
      if(data.likedPlaylists.includes(playlist))showPlaylistCover(url,image);
    }});
}
// Обложка своего плейлиста. Хранится на устройстве, а у публичного плейлиста ещё и на сервере — её видят все.
async function editOwnPlaylistCover(playlist) {
  await loadedPlaylistCovers;
  if(!playlist || !data.playlists.includes(playlist))return;
  const key=ownCoverKey(playlist);
  playlistCoverDialog({current:ownPlaylistCover(playlist),custom:playlistCoverUrls.has(key),
    note:playlist.published?'Плейлист публичный: обложку увидят все.':'Если сделаешь плейлист публичным, обложку увидят все.',
    save:async image=>{
      await playlistCovers.set(key,image);
      if(!data.playlists.includes(playlist)){await playlistCovers.set(key,null);return;}
      showPlaylistCover(key,image);
      playlistSync?.coverChanged(playlist.id,image);
      let shared=true;
      if(playlist.published)shared=await sharePlaylistCover(playlist,image).then(()=>true,error=>error.message==='cover_quota'?'full':false);
      refreshNav();renderPage();
      toast(shared==='full'?'Обложка изменилась только у тебя: место для обложек публичных плейлистов закончилось. Выбери файл поменьше.':shared?image?'Обложка сохранена':'Обложка убрана':'Обложка изменилась только у тебя. Нажми «Обновить публикацию», когда появится интернет.');
    }});
}
async function sharePlaylistCover(playlist,image) {
  const {playlist:shared}=await communityRequest('playlists/'+playlist.publicId+'/cover',image?{method:'PUT',body:image}:{method:'DELETE'});
  rememberPublicCover(shared);
}
function uploadNeedsPremium() {
  modal('Загрузка треков — по подписке','<p>Чтобы публиковать свои треки, нужна подписка Seele Premium. Подаренный всем Premium не подходит.</p>'+
    '<p>Треки, опубликованные до этого правила, останутся.</p>'+
    '<div class="form-actions"><button type="button" class="primary-button" data-action="upload-premium">Открыть Premium</button></div>');
}
async function openTrackUpload() {
  const state=await listener.premium().catch(()=>null);
  if(state && !state.uploads){uploadNeedsPremium();return;}
  modal('Опубликовать трек','<form id="community-upload" class="dialog-list">'+
    '<label>Аудиофайл MP3, до 12 МБ<input class="field" name="audio" type="file" accept=".mp3,audio/mpeg" required></label>'+
    '<label>Название<input class="field" name="title" maxlength="100" required></label>'+
    '<label>Исполнитель или псевдоним<input class="field" name="artist" maxlength="100" required></label>'+
    '<label>Обложка трека'+communityCoverInput+'</label>'+
    '<label><input name="permission" type="checkbox" required> У меня есть право публиковать этот трек и разрешать его скачивание.</label>'+
    '<p>Трек появится в поиске и в твоём профиле.</p>'+(accountState.account?.admin?'':'<p>Трек хранится, пока действует подписка. Когда она закончится, он удалится навсегда.</p>')+'<p role="status"></p>'+
    '<div class="form-actions"><button class="primary-button">Опубликовать</button></div></form>');
  const form=$('#community-upload');
  const status=form.querySelector('[role="status"]');
  const submit=form.querySelector('button');
  const file=form.elements.audio;
  const controller=new AbortController();
  dialog.addEventListener('close',()=>controller.abort(),{once:true});
  file.addEventListener('change',()=>{
    if(!form.elements.title.value)form.elements.title.value=(file.files[0]?.name||'').replace(/\.mp3$/i,'').slice(0,100);
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const selected=file.files[0];
    if(!selected || !/\.mp3$/i.test(selected.name) || selected.size>12*1024*1024) {
      status.textContent='Выбери MP3 размером до 12 МБ.';
      return;
    }
    submit.disabled=true;
    status.textContent='Загружаем трек…';
    try {
      const coverFile=form.elements.cover.files[0];
      const cover=coverFile?await prepareCommunityCover(coverFile):null;
      const duration=await audioFileDuration(selected);
      controller.signal.throwIfAborted();
      const track=await uploadCommunityTrack(selected,{title:form.elements.title.value,artist:form.elements.artist.value,
        duration,permission:form.elements.permission.checked},controller.signal,progress=>{status.textContent='Публикуем трек…'+' '+progress+'%';},cover);
      if(controller.signal.aborted)return;
      dialog.close();go('published-track',track.id.slice(6));toast('Трек опубликован');
    } catch(error) {
      if(!controller.signal.aborted && error.message==='premium_required'){dialog.close();uploadNeedsPremium();return;}
      if(!controller.signal.aborted)status.textContent=error.message==='upload_quota'?'Твоё место для треков закончилось: можно загрузить до 36 МБ. Сними с публикации что-нибудь старое.':
        error.message==='upload_full'?'На сайте закончилось место для треков. Это не твой лимит, напиши владельцу Seele.':
        error.message==='invalid_cover'?invalidCommunityCover:
        error.message==='invalid_audio'?'Выбранный файл не похож на MP3.':'Не удалось опубликовать трек.';
    } finally {submit.disabled=false;}
  });
}
function editCommunityCover(track) {
  modal('Изменить обложку','<form id="community-cover-form" class="dialog-list">'+
    '<label>Обложка трека'+communityCoverInput+'</label><p role="status"></p>'+
    '<div class="form-actions"><button class="primary-button">Сохранить</button></div></form>');
  const form=$('#community-cover-form');
  const status=form.querySelector('[role="status"]');
  const submit=form.querySelector('button');
  form.elements.cover.required=true;
  const controller=new AbortController();
  dialog.addEventListener('close',()=>controller.abort(),{once:true});
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const selected=form.elements.cover.files[0];
    if(!selected)return;
    submit.disabled=true;
    try {
      const body=await prepareCommunityCover(selected);
      controller.signal.throwIfAborted();
      const {track:updated}=await communityRequest('tracks/'+track.id.slice(6)+'/cover',
        {method:'PUT',body,signal:controller.signal});
      if(controller.signal.aborted)return;
      const replace=item=>item.id===updated.id?{...item,cover:updated.cover,playPlatform:'seele'}:item;
      if(playback.current)playback.current=replace(playback.current);
      playback.queue=playback.queue.map(replace);
      data.history=data.history.map(replace);
      data.likes=data.likes.map(replace);
      for(const playlist of data.playlists)playlist.tracks=playlist.tracks.map(replace);
      storeTrack(updated);save(data);
      dialog.close();renderPage();refreshPlayer();toast('Обложка сохранена');
    } catch(error) {
      if(!controller.signal.aborted)status.textContent=error.message==='invalid_cover'?invalidCommunityCover:'Не удалось сохранить обложку.';
    } finally {submit.disabled=false;}
  });
}
const changingPlaylists=new Set();
function publishLocalPlaylist(playlist) {
  if(changingPlaylists.has(playlist.id))return;
  const tracks=visibleTracks(playlist.tracks).filter(track=>['seele','youtube','soundcloud','spotify','yandex','deezer'].includes(track.platform));
  const skipped=playlist.tracks.length-tracks.length;
  const cover=ownPlaylistCover(playlist);
  modal('Опубликовать плейлист','<div class="playlist-cover-edit">'+
    '<button type="button" class="cover" data-pick aria-label="Выбрать фото или гифку">'+icon('music')+(cover?'<img alt="" src="'+esc(cover)+'">':'')+'</button>'+
    '<p class="page-copy">Плейлист появится в поиске у других пользователей Seele. В публикацию войдут треки, доступные онлайн.</p>'+
    '<p class="page-copy">'+'Опубликуются треки:'+' '+tracks.length+(skipped?'. '+'Не войдут файлы с устройства и треки без ссылки:'+' '+skipped:'')+'</p>'+
    '<p role="status"></p><input type="file" accept="image/*" hidden>'+
    '<div class="form-actions"><button type="button" class="outline-button" data-pick>Фото или гифка</button>'+btn('Опубликовать','confirm-publish-playlist','link',true)+'</div></div>');
  // Обложку выбирают прямо здесь; сохраняется она вместе с публикацией.
  const picker=playlistCoverPicker(dialog.querySelector('.playlist-cover-edit'),()=>changingPlaylists.has(playlist.id));
  const current=dialog.querySelector('[data-action="confirm-publish-playlist"]');
  current.addEventListener('click',async()=>{
    const status=dialog.querySelector('[role="status"]');
    if(picker.busy)return;
    current.disabled=true;
    status.textContent='Сохраняем…';
    changingPlaylists.add(playlist.id);
    try {
      const id=playlist.publicId||crypto.randomUUID();
      await communityRequest('playlists/'+id,{method:'PUT',body:{title:playlist.name,
        tracks:tracks.map(({preview,tags,cover,...track})=>track)}});
      playlist.publicId=id;
      playlist.published=true;
      save(data);
      await loadedPlaylistCovers;
      const key=ownCoverKey(playlist);
      if(picker.image) {
        await playlistCovers.set(key,picker.image).catch(()=>{});
        showPlaylistCover(key,picker.image);
        playlistSync?.coverChanged(playlist.id,picker.image);
        refreshNav();
      }
      const image=playlistCoverImages.get(key);
      const shared=!image || await sharePlaylistCover(playlist,image).then(()=>true,error=>error.message==='cover_quota'?'full':false);
      if(current.isConnected && dialog.open) {dialog.close();go('published-playlist',id);}
      toast(shared==='full'?'Плейлист опубликован, но без новой обложки: место для них закончилось. Выбери файл поменьше.':shared?'Плейлист опубликован':'Плейлист опубликован, но обложка не загрузилась. Обнови публикацию ещё раз.');
    } catch {status.textContent='Не удалось опубликовать плейлист.';}
    finally {current.disabled=false;changingPlaylists.delete(playlist.id);}
  });
}
function deletePlaylist(id) {
  const ownPublication=!id && view.name==='published-playlist' && communityPagePlaylist?.own;
  const publicId=ownPublication?view.playlist:'';
  const local=id || view.name==='playlist'?data.playlists.find(item=>item.id===(id||view.playlist)):
    publicId?data.playlists.find(item=>item.publicId===publicId):null;
  if(!local && !ownPublication)return;
  const publication=publicId || (local?.published?local.publicId:'');
  const key=local?.id||publication;
  if(changingPlaylists.has(key))return;
  if(publication && offlineMode) {
    toast('Подключись к интернету, чтобы удалить опубликованный плейлист.');
    return;
  }
  modal('Удалить плейлист','<p>'+esc(local?.name||communityPagePlaylist.title)+'</p>'+
    (publication?'<p>Публичная ссылка на этот плейлист перестанет работать.</p>':'')+
    '<p role="status" hidden></p><div class="form-actions">'+btn('Отмена','close-dialog','')+
    '<button type="button" class="primary-button" id="confirm-delete-playlist">Удалить плейлист</button></div>');
  const confirm=$('#confirm-delete-playlist');
  confirm.addEventListener('click',async()=>{
    if(changingPlaylists.has(key))return;
    changingPlaylists.add(key);
    confirm.disabled=true;
    const status=dialog.querySelector('[role="status"]');
    try {
      if(publication)await communityRequest('playlists/'+publication,{method:'DELETE'});
      if(local) {
        data.playlists=data.playlists.filter(item=>item.id!==local.id);
        removePlaylistCover(ownCoverKey(local)).catch(()=>{});
        playlistSync?.removed(local.id);
      }
      if(publication) {
        const url=playerPath('published-playlist',publication);
        data.likedPlaylists=data.likedPlaylists.filter(item=>item.url!==url);
        removePlaylistCover(url).catch(()=>{});
      }
      save(data);
      if(confirm.isConnected && dialog.open)dialog.close();
      if((view.name==='playlist' && local?.id===view.playlist) ||
        (view.name==='published-playlist' && publication===view.playlist))go('library','',false,'replaceState');
      else {refreshNav();renderCurrentPage();}
      toast('Плейлист удалён');
    } catch {status.hidden=false;status.textContent='Не удалось удалить плейлист.';}
    finally {confirm.disabled=false;changingPlaylists.delete(key);}
  });
}
function newPlaylist(tracks=[],suggestedName='') {
  if(data.playlists.length>=playlistLimit) {toast('Достигнут лимит плейлистов.');return;}
  modal('Новый плейлист','<form id="playlist-form"><div class="playlist-cover-edit new-playlist-cover">'+
    '<button type="button" class="cover" data-pick aria-label="Выбрать фото или гифку">'+icon('music')+'</button>'+
    '<button type="button" class="outline-button" data-pick>Фото или гифка</button><p role="status"></p><input type="file" accept="image/*" hidden></div><label>Название<input class="field" id="playlist-name" maxlength="60" required placeholder="Например, Ночной город" value="'+esc(suggestedName.slice(0,60))+'"></label>' +
    '<div class="form-actions"><button type="button" class="outline-button" data-action="close-dialog">Отмена</button><button class="primary-button">Создать</button></div></form>');
  const picker=playlistCoverPicker(dialog.querySelector('.playlist-cover-edit'));
  $('#playlist-name').focus();
  $('#playlist-form').addEventListener('submit',event => {
    event.preventDefault();
    if(picker.busy)return;
    const name = $('#playlist-name').value.trim();
    if (!name) return;
    const id = crypto.randomUUID();
    data.playlists.push({id,name,tracks:tracks.slice(0,trackLimit)});
    save(data);
    if(picker.image) {
      const key=ownCoverKey({id});
      showPlaylistCover(key,picker.image);
      playlistSync?.coverChanged(id,picker.image);
      playlistCovers.set(key,picker.image).catch(()=>toast('Не удалось сохранить обложку плейлиста.'));
    }
    dialog.close();
    go('playlist',id);
    toast('Плейлист создан');
  });
}
// ---------- Devices: play on another tab/app of the same account ----------
const remote={id:'',name:'',state:null};
const devices=createDevices({
  onDevices:list=>{
    if(remote.id && !list.some(device=>device.id===remote.id)){toast('«'+remote.name+'» отключилось');remote.id='';remote.state=null;}
    else if(remote.id)remote.state=list.find(device=>device.id===remote.id)?.state||remote.state;
    renderRemote();
    if(dialog.open && dialog.querySelector('.devices-sheet'))devicesSheet();
  },
  onState:(from,state)=>{if(from===remote.id){remote.state=state;renderRemote();}},
  onCommand:(command,from)=>remoteCommand(command,from),
  onError:error=>{if(error==='device_offline')toast('Устройство недоступно');},
});
// Other devices only need to know about changes: track, play/pause, seeking. Not every second of progress.
let lastDeviceReport=null;
function reportDeviceState(state=audio.state) {
  const track=playback.current;
  const playing=!!(state.isPlaying||playback.loading);
  const time=Math.round(state.time||0);
  const now=Date.now();
  const last=lastDeviceReport;
  if(track && last && last.id===track.id && last.playing===playing) {
    const expected=last.time+(playing?(now-last.at)/1000:0);
    if(Math.abs(expected-time)<4)return;
  }
  if(!track && !last)return;
  lastDeviceReport=track?{id:track.id,playing,time,at:now}:null;
  devices.report(track?{id:track.id,title:track.title||'',artist:track.artist||'',cover:artUrl(track.cover)||'',
    playing,time,total:Math.round(state.total||0)}:null);
}
function sendRemote(command) {
  if(!remote.id)return;
  if(!devices.command(remote.id,command))toast('Нет связи с устройством');
}
const kindIcon=kind=>kind==='computer'?'maximize':kind==='app'||kind==='phone'||kind==='tablet'?'music':'activity';
function devicesSheet() {
  const list=devices.list();
  const active=remote.id||devices.id();
  const row=device=>'<button type="button" class="sheet-row device-row'+(device.id===active?' active':'')+'" data-action="device-pick" data-value="'+esc(device.id)+'">'+
    '<span class="sheet-icon">'+icon(kindIcon(device.kind))+'</span><span class="sheet-text"><b>'+esc(device.name)+(device.self?' (это устройство)':'')+'</b><small>'+
    esc(device.state?.title?(device.state.playing?'Играет: ':'На паузе: ')+device.state.title+(device.state.artist?' — '+device.state.artist:''):'Ничего не играет')+
    '</small></span>'+(device.id===active?'<span class="sheet-chevron">'+icon('check')+'</span>':'')+'</button>';
  const others=list.filter(device=>!device.self);
  const self=list.find(device=>device.self)||{id:devices.id(),name:devices.name(),kind:devices.kind,self:true,state:null};
  modal('Устройства','<div class="devices-sheet"><p>Где играет музыка. Открой Seele на другом устройстве под этим же аккаунтом — оно появится здесь.</p>'+
    '<div class="sheet-list">'+row(self)+others.map(row).join('')+'</div>'+
    (devices.connected()?'':'<p class="page-status">Подключаемся…</p>')+
    (others.length?'':'<p class="page-status">Других устройств пока нет. Открой seele-music.cc на компьютере или в приложении.</p>')+
    '<div class="form-actions"><button type="button" class="outline-button" data-action="device-rename">Переименовать это устройство</button></div></div>');
}
async function pickDevice(id) {
  const target=devices.list().find(device=>device.id===id);
  dialog.close();
  if(id===devices.id()) {
    // Bring playback back here, from the remote position.
    const state=remote.state, from=remote.id;
    remote.id='';remote.state=null;renderRemote();
    if(from && state?.title && playback.current?.id===state.id) {
      devices.command(from,{action:'pause'});
      if(!audio.state.mode)await startTrack(playback.current);
      else if(!audio.state.isPlaying)togglePlay();
      if(state.time>3)setTimeout(()=>audio.seek(state.time),1200);
    } else if(from) devices.command(from,{action:'pause'});
    return;
  }
  if(!target){toast('Устройство отключилось');return;}
  remote.id=id;remote.name=target.name;remote.state=target.state||null;
  const track=playback.current;
  if(track && (audio.state.mode || playback.loading)) {
    const start=Math.max(0,playback.queue.findIndex(item=>sameTrack(item,track)));
    devices.command(id,{action:'play',track,queue:playback.queue.slice(start,start+60),time:Math.floor(audio.state.time||0)});
    if(audio.state.isPlaying || playback.loading)audio.pause();
    toast('Музыка переключена на «'+target.name+'»');
  } else toast('Управляешь «'+target.name+'»');
  renderRemote();
}
function renderRemote() {
  let bar=$('#remote-bar');
  if(!remote.id){bar?.remove();document.documentElement.classList.remove('remote-on');return;}
  if(!bar) {
    bar=document.createElement('div');
    bar.id='remote-bar';
    bar.className='remote-bar';
    document.body.append(bar);
  }
  document.documentElement.classList.add('remote-on');
  const state=remote.state;
  bar.innerHTML='<span class="remote-icon">'+icon('activity')+'</span><span class="remote-text"><small>Играет на «'+esc(remote.name)+'»</small><b>'+
    esc(state?.title?state.title+(state.artist?' — '+state.artist:''):'Ничего не играет')+'</b></span>'+
    '<button class="icon-button" data-action="remote-previous" aria-label="Предыдущий">'+icon('previous')+'</button>'+
    '<button class="icon-button remote-play" data-action="remote-toggle" aria-label="'+(state?.playing?'Пауза':'Играть')+'">'+icon(state?.playing?'pause':'play')+'</button>'+
    '<button class="icon-button" data-action="remote-next" aria-label="Следующий">'+icon('next')+'</button>'+
    '<button class="text-button" data-action="remote-here">Сюда</button>';
}
// Tracks from another device of the same account: keep known fields, https links only.
function cleanRemoteTrack(value) {
  if(!value || typeof value.id!=='string' || typeof value.title!=='string' || !value.id || !value.title)return null;
  const out={};
  for(const key of ['id','title','artist','album','genre','platform','playPlatform','video','type'])
    if(typeof value[key]==='string')out[key]=value[key].slice(0,500);
  for(const key of ['url','preview','spotify','soundcloud','cover'])
    if(typeof value[key]==='string' && (urlValue(value[key]) || /^\.\/assets\/cover-[0-4]\.jpg$/.test(value[key])))out[key]=value[key];
  if(Number.isFinite(value.duration))out.duration=Math.max(0,Math.min(18000,value.duration));
  if(Array.isArray(value.tags))out.tags=value.tags.filter(tag=>typeof tag==='string').slice(0,12).map(tag=>tag.slice(0,40));
  return supportedTrack(out);
}
async function remoteCommand(command,from) {
  listener.touch();
  switch(command.action) {
    case 'play': {
      const track=cleanRemoteTrack(command.track);
      if(!track)return;
      const queue=(Array.isArray(command.queue)?command.queue:[]).slice(0,60).map(cleanRemoteTrack).filter(Boolean);
      cancelWave();
      setQueue(track,queue.length?queue:[track]);
      playback.loop=queue.length<60; // с другого устройства приходит не больше 60 треков
      playback.context='С устройства «'+(from.name||'')+'»';
      toast('Включено с «'+(from.name||'другого устройства')+'»');
      await startTrack(track);
      const time=Number(command.time)||0;
      if(time>3)setTimeout(()=>{if(sameTrack(playback.current,track))audio.seek(time);},1500);
      break;
    }
    case 'pause':if(playback.loading)stopPlayback({keepControls:true});else audio.pause();break;
    case 'resume':if(!audio.state.isPlaying)togglePlay();break;
    case 'next':advance(1,{mediaControl:true});break;
    case 'previous':advance(-1,{mediaControl:true});break;
    case 'seek':if(Number.isFinite(command.time))audio.seek(command.time);break;
    case 'volume':if(Number.isFinite(command.value))setVolume(command.value);break;
    case 'stop':stopPlayback();break;
  }
}
const sleep={timer:0,until:0};
function sleepLabel() {
  if(!sleep.until)return 'Остановить музыку через заданное время';
  const left=Math.max(1,Math.round((sleep.until-Date.now())/60000));
  return 'Музыка остановится через '+left+' мин';
}
function setSleep(minutes) {
  clearTimeout(sleep.timer);
  sleep.timer=0;sleep.until=0;
  if(minutes>0) {
    sleep.until=Date.now()+minutes*60000;
    sleep.timer=setTimeout(()=>{sleep.timer=0;sleep.until=0;if(playback.loading)stopPlayback();else audio.pause();toast('Таймер сна: музыка остановлена');},minutes*60000);
    toast('Музыка остановится через '+minutes+' мин');
  } else toast('Таймер сна выключен');
}
function sheetRow(iconName,title,subtitle,action,attrs='',chevron=false) {
  return '<button type="button" class="sheet-row" data-action="'+action+'" '+attrs+'><span class="sheet-icon">'+icon(iconName)+'</span><span class="sheet-text"><b>'+
    esc(title)+'</b>'+(subtitle?'<small>'+esc(subtitle)+'</small>':'')+'</span>'+(chevron?'<span class="sheet-chevron">'+icon('chevron-right')+'</span>':'')+'</button>';
}
// Перенос без перетаскивания: запасной способ для телефонов, где жест не срабатывает.
const movableTracks=()=>['likes','playlist'].includes(view.name)?libraryTracks():view.name==='files'?[...localFiles]:[];
function moveMenu(track) {
  const place=()=>movableTracks().findIndex(item=>sameTrack(item,track));
  modal('Переместить трек','<p class="page-copy" role="status"></p><div class="sheet-list">'+
    [['top','В самый верх'],['up','Выше'],['down','Ниже'],['bottom','В самый низ']].map(([way,label])=>
      '<button type="button" class="sheet-row" data-way="'+way+'"><span class="sheet-text"><b>'+label+'</b></span></button>').join('')+'</div>');
  const list=dialog.querySelector('.sheet-list'), status=dialog.querySelector('[role="status"]');
  function show() {
    const at=place(), total=movableTracks().length;
    status.textContent=track.title+' · '+(at+1)+' / '+total;
    for(const button of list.children)button.disabled=at<0 || (['top','up'].includes(button.dataset.way)?at===0:at===total-1);
  }
  list.addEventListener('click',event=>{
    const way=event.target.closest('[data-way]')?.dataset.way, from=place(), shown=movableTracks();
    if(!way || from<0)return;
    const to={top:0,up:from-1,down:from+1,bottom:shown.length-1}[way];
    if(to===from || to<0 || to>=shown.length)return;
    if(view.name!=='files') {
      if(!moveInLibrary(shown,from,to))return;
      renderCurrentPage();
    } else {
      localFiles.splice(to,0,...localFiles.splice(from,1));
      if(!saveFilesOrder(localFiles))toast('Не удалось сохранить порядок: на устройстве мало места');
      renderFiles();
    }
    show();
  });
  show();
}
// Меню по правой кнопке мыши: только самое нужное. Остальное — в меню «…».
function quickMenu(track,point) {
  const id='data-id="'+storeTrack(track)+'"', isLiked=likeIndex(track)>=0, device=track.platform==='file';
  modal(track.title||'Без названия','<div class="sheet-list page-menu">'+
    (communityAudioUrl(track)?sheetRow('person','Профиль автора','','track-author',id):track.artist?sheetRow('person','Перейти к артисту','','sheet-artist',id):'')+
    sheetRow('heart',isLiked?'Убрать из лайков':'В лайки','','like',id)+
    (offlineMode || device?'':sheetRow('room','Добавить в комнату','','room-add',id))+
    sheetRow('list-music','Добавить в очередь','','queue-add',id)+
    (!offlineMode && canDownload(track)?sheetRow('download','Скачать трек','','download-track',id):'')+'</div>');
  dialog.querySelector('.page-menu').addEventListener('click',event=>{if(event.target.closest('.sheet-row'))dialog.close();});
  placeMenu(point);
}
function trackMenu(track,playlist) {
  if (!track) return;
  const id=storeTrack(track);
  const original=track.url||track.spotify||track.soundcloud||
    (isValidVideo(track.video)?'https://www.youtube.com/watch?v='+track.video:'');
  const source=readLink(original||'')?.platform;
  const openLabel=source==='spotify'?'Слушать в Spotify':source==='soundcloud'?'Слушать в SoundCloud':source==='youtube'?'Смотреть на YouTube':track.platform==='yandex'?'Открыть в Яндекс Музыке':'Открыть на платформе';
  const isLiked=likeIndex(track)>=0;
  const art=artUrl(track.cover);
  clearDialog();
  dialog.innerHTML='<div class="track-sheet"><div class="sheet-hero"'+(art?' style="--sheet-art:url(&quot;'+esc(art)+'&quot;)"':'')+'>'+
    '<button class="icon-button soft sheet-close" data-action="close-dialog" aria-label="Закрыть">'+icon('x')+'</button>'+
    '<div class="sheet-title"><strong>'+esc(track.title||'Без названия')+'</strong><span>'+artistText(track)+'</span><small class="sheet-heard" hidden></small></div></div>'+
    '<div class="sheet-actions">'+
      '<button type="button" class="sheet-action'+(isLiked?' active':'')+'" data-action="sheet-like" data-id="'+id+'" aria-pressed="'+isLiked+'" aria-label="'+(isLiked?'Убрать из лайков':'В лайки')+'">'+icon('heart')+'</button>'+
      '<button type="button" class="sheet-action" data-action="sheet-playlists" data-id="'+id+'" aria-label="Добавить в плейлист">'+icon('plus')+'</button>'+
      '<button type="button" class="sheet-action" data-action="sheet-share" data-id="'+id+'" aria-label="Поделиться">'+icon('link')+'</button></div>'+
    '<div class="sheet-list">'+
      sheetRow('wave','Волна по треку','Подборка похожего','wave-from-track','data-id="'+id+'"')+
      (communityAudioUrl(track)?sheetRow('person','Профиль автора','','track-author','data-id="'+id+'"'):
        track.artist?sheetRow('person','Перейти к артисту',track.artist,'sheet-artist','data-id="'+id+'"'):'')+
      sheetRow('lyrics','Текст песни','','lyrics','data-id="'+id+'"')+
      (rooms.active()?sheetRow('room','Добавить в комнату','В общую очередь','room-add','data-id="'+id+'"'):'')+
      sheetRow('list-music','Добавить в очередь','Сыграет следующим','queue-add','data-id="'+id+'"')+
      (!offlineMode && canDownload(track)?sheetRow('download','Скачать трек','Сохранить в «Мои файлы»','download-track','data-id="'+id+'"'):'')+
      (track.platform==='seele'?sheetRow('link','Открыть публикацию','','view-published-track','data-id="'+id+'"'):'')+
      (movableTracks().length>1 && movableTracks().some(item=>sameTrack(item,track))?sheetRow('list-music','Переместить','Поменять место в списке','track-move','data-id="'+id+'"',true):'')+
      sheetRow('sliders','Эффекты звука','Slowed, speed up, басы, эхо','sheet-sound','',true)+
      sheetRow('timer','Таймер сна',sleepLabel(),'sheet-sleep','',true)+
      sheetRow('activity','Устройства','Выбрать, где играет музыка','sheet-devices','',true)+
      (track.platform==='file'?sheetRow('x','Удалить с устройства',track.fileName||'','remove-file','data-id="'+id+'"'):
        sheetRow('person','Закрепить в профиле','Виден всем в профиле','sheet-pin','data-id="'+id+'"'))+
      sheetRow('thumb-down','Не интересно','Не попадётся в подборках','sheet-reject','data-id="'+id+'"')+
      (playlist?sheetRow('x','Убрать из плейлиста','','playlist-remove','data-id="'+id+'" data-playlist="'+esc(playlist)+'"'):'')+
      (urlValue(original)?'<a class="sheet-row" href="'+esc(original)+'" target="_blank" rel="noopener noreferrer"><span class="sheet-icon">'+icon('link')+'</span><span class="sheet-text"><b>'+openLabel+'</b></span></a>':'')+
    '</div></div>';
  clearTimeout(sheetTimer);
  dialog.classList.remove('menu-dialog');
  dialog.classList.add('sheet-dialog');
  dialog.showModal();
  const heard=dialog.querySelector('.sheet-heard');
  listenerViews.trackTime(track).then(text=>{if(text){heard.textContent=text;heard.hidden=false;}});
  listenerViews.isPinned(track).then(pinned=>{
    const row=dialog.querySelector('[data-action="sheet-pin"]');
    if(pinned && row){row.querySelector('b').textContent='Убрать из профиля';row.querySelector('small').textContent='Сейчас закреплён в профиле';}
  });
}
function missingPlaylistTracks(tracks,current=[]) {
  const ids=new Set(current.map(track=>track.id));
  const keys=new Set(current.map(trackKey));
  return tracks.filter(track=>{
    const key=trackKey(track);
    if(ids.has(track.id) || keys.has(key))return false;
    ids.add(track.id);
    keys.add(key);
    return true;
  });
}
function playlistSheet(tracks,title,bulk=false) {
  const incoming=missingPlaylistTracks(tracks);
  if(!incoming.length)return;
  const choices=data.playlists.map(playlist=>{
    const full=playlist.tracks.length>=trackLimit;
    const added=!missingPlaylistTracks(incoming,playlist.tracks).length;
    return sheetRow('folder',playlist.name,added?'Уже в плейлисте':full?'Плейлист заполнен.':'','playlist-add',
      'data-playlist="'+esc(playlist.id)+'"'+(added || full?' disabled':''));
  }).join('');
  modal(bulk?'Добавить треки в плейлист':'Добавить в плейлист','<p class="playlist-picker-track">'+esc(title)+'</p>'+
    '<div class="playlist-picker">'+choices+'</div><div class="form-actions">'+
    btn(bulk?'Новый плейлист с треками':'Новый плейлист с треком','playlist-create-with-tracks','plus',true)+'</div>');
  const picker=dialog.querySelector('.playlist-picker');
  picker.addEventListener('click',event=>{
    const button=event.target.closest('[data-action="playlist-add"]');
    if(!button || button.disabled)return;
    const target=data.playlists.find(item=>item.id===button.dataset.playlist);
    if(!target)return;
    const additions=missingPlaylistTracks(incoming,target.tracks).slice(0,Math.max(0,trackLimit-target.tracks.length));
    if(!additions.length)return;
    target.tracks.push(...additions);
    save(data);dialog.close();renderCurrentPage();
    toast(bulk?'Добавлено: '+additions.length+' · '+target.name:'Трек в плейлисте «'+target.name+'»');
  });
  dialog.querySelector('[data-action="playlist-create-with-tracks"]').addEventListener('click',()=>{
    newPlaylist(incoming,bulk?title:'');
  });
}
// Песни из лайков в плейлист: можно отметить нужные или взять сразу все. Те, что уже в плейлисте, не показываем.
function pickLikes(playlist) {
  const likes=visibleTracks(data.likes), list=missingPlaylistTracks(likes,playlist.tracks);
  if(!list.length){toast(likes.length?'Все лайки уже в этом плейлисте.':'В «Моих лайках» пока нет треков.');return;}
  const free=trackLimit-playlist.tracks.length;
  if(free<=0){toast('Плейлист заполнен.');return;}
  pickTracks({title:'Добавить из лайков',heading:playlist.name,list,searchLabel:'Поиск в лайках',allLabel:'Выбрать все лайки:',glyph:'plus',
    submitLabel:picked=>picked.size?'Добавить: '+picked.size:'Добавить',
    onSubmit(picked) {
      const target=data.playlists.find(item=>item.id===playlist.id);
      if(!target)return;
      // Порядок как в лайках. За время выбора плейлист мог измениться на другом устройстве, поэтому сверяем ещё раз.
      const additions=missingPlaylistTracks(list.filter(track=>picked.has(track)),target.tracks).slice(0,Math.max(0,trackLimit-target.tracks.length));
      if(JSON.stringify(data).length+JSON.stringify(additions).length>4400000){toast('Не хватает места в памяти браузера. Выбери меньше песен.');return;}
      target.tracks.push(...additions.map(track=>({...track})));
      save(data);dialog.close();renderCurrentPage();
      toast('Добавлено: '+additions.length+' · '+target.name+(additions.length<picked.size?' · Плейлист заполнен.':''));
    }});
}
// Окно, где отмечают треки галочками: поиск, «выбрать все» и одна кнопка внизу.
function pickTracks({title,heading='',note='',list,searchLabel,allLabel,glyph,detail=track=>track.artist||'',submitLabel,onSubmit}) {
  const picked=new Set();
  let shown=60, found=list;
  modal(title,'<form id="tracks-pick">'+(heading?'<p class="playlist-picker-track">'+esc(heading)+'</p>':'')+(note?'<p>'+note+'</p>':'')+
    '<input class="field" type="search" placeholder="'+searchLabel+'" aria-label="'+searchLabel+'">'+
    '<label class="pick-row pick-all"><input type="checkbox" data-all><b></b></label><div class="pick-list"></div>'+
    '<div class="form-actions"><button type="button" class="outline-button" data-action="close-dialog">Отмена</button>'+
    '<button type="submit" class="primary-button" disabled>'+icon(glyph)+'<span></span></button></div></form>');
  const form=$('#tracks-pick'), search=form.querySelector('[type="search"]'), all=form.querySelector('[data-all]');
  const box=form.querySelector('.pick-list'), submit=form.querySelector('[type="submit"]');
  const count=()=>{
    const chosen=found.filter(track=>picked.has(track)).length;
    all.checked=found.length>0 && chosen===found.length;
    all.indeterminate=chosen>0 && chosen<found.length;
    all.disabled=!found.length;
    submit.disabled=!picked.size;
    submit.querySelector('span').textContent=submitLabel(picked);
  };
  const draw=()=>{
    all.nextElementSibling.textContent=search.value.trim()?'Выбрать найденные: '+found.length:allLabel+' '+found.length;
    box.innerHTML=found.length?found.slice(0,shown).map((track,index)=>'<label class="pick-row"><input type="checkbox" value="'+index+'"'+(picked.has(track)?' checked':'')+'>'+
      cover(track)+'<span class="pick-text"><b>'+esc(track.title)+'</b><small>'+esc(detail(track))+'</small></span></label>').join('')+
      (found.length>shown?'<button type="button" class="text-button" data-more>Показать ещё</button>':''):'<p class="page-status">Ничего не найдено</p>';
    count();
  };
  search.addEventListener('input',()=>{
    const words=normalize(search.value).split(' ').filter(Boolean);
    found=words.length?list.filter(track=>{const text=normalize((track.artist||'')+' '+track.title);return words.every(word=>text.includes(word));}):list;
    shown=60;box.scrollTop=0;draw();
  });
  box.addEventListener('click',event=>{if(event.target.closest('[data-more]')){shown+=200;draw();}});
  form.addEventListener('change',event=>{
    if(event.target===all) {
      for(const track of found)if(all.checked)picked.add(track);else picked.delete(track);
      draw();
    } else if(event.target.closest('.pick-list')) {
      const track=found[event.target.value];
      if(event.target.checked)picked.add(track);else picked.delete(track);
      count();
    }
  });
  form.addEventListener('submit',event=>{
    event.preventDefault();
    if(picked.size)onSubmit(picked);
  });
  draw();
}
function sleepSheet() {
  modal('Таймер сна','<p>'+esc(sleepLabel())+'</p><div class="dialog-list">'+
    [15,30,45,60,90].map(m=>btn(m+' минут','sleep-set','timer',false,'data-value="'+m+'"')).join('')+
    (sleep.until?btn('Выключить таймер','sleep-set','x',false,'data-value="0"'):'')+'</div>');
}
async function shareTrack(track) {
  const link=track.platform==='seele'?new URL(playerPath('published-track',track.id.slice(6)),location.href).href:
    track.url||track.spotify||track.soundcloud||(isValidVideo(track.video)?'https://www.youtube.com/watch?v='+track.video:'');
  const text=[track.artist,track.title].filter(Boolean).join(' — ');
  try {
    if(navigator.share){await navigator.share({title:text,text,url:urlValue(link)?link:undefined});return;}
  } catch(error) {if(error?.name==='AbortError')return;}
  try {await navigator.clipboard.writeText(urlValue(link)?text+' '+link:text);toast('Ссылка скопирована');}
  catch {toast(text);}
}
function openLyrics(track,follow) {
  if(!track)return;
  modal('Текст песни','<section class="lyrics-view"><div class="lyrics-heading"><div><strong></strong><small></small></div>'+
    '<label class="lyrics-follow" hidden><input type="checkbox" checked> Автопрокрутка</label></div>'+
    '<p class="lyrics-status" role="status"></p><div class="lyrics-list" tabindex="0" aria-label="Строки песни"></div></section>');
  lyricsView.open(dialog.querySelector('.lyrics-view'),track,follow,playback.current,audio.state);
}
function queueDialog() {
  placeUpNext();
  const list = playback.queue.slice(Math.max(0,playback.index));
  playScopes.queue = playback.queue;
  modal('Очередь',list.length ? rows(list,'queue') : blank('Очередь пуста','Добавь треки из поиска или библиотеки.'));
}
function openImport() {
  modal('Перенести музыку','<section class="import-main"><h3>Всё из Яндекс Музыки</h3><p>Лайки и свои плейлисты. Войти нужно на сайте Яндекса: пароль Seele не видит, а вход стирается сразу после переноса.</p>'+
    (yandexBridge() && !offlineMode?
      '<button type="button" class="primary-button" id="yandex-start">'+icon('music')+'<span>Войти в Яндекс Музыку</span></button><p id="yandex-status" role="status" hidden></p>'+
      '<p class="import-app-note">Входи по логину, почте или телефону. Кнопки ВК, Google, Mail.ru, Одноклассников, X и вход по отпечатку в этом окне не работают.</p>':
      yandexNeedsApp())+'</section>'+
    '<section class="import-main"><h3>Всё из Spotify сразу</h3><p>Все лайки и все плейлисты. Spotify Premium не нужен.</p><ol>'+
    '<li>Открой <a href="https://www.spotify.com/account/privacy/" target="_blank" rel="noopener noreferrer">страницу приватности Spotify</a> и запроси «Данные аккаунта».</li>'+
    '<li>Подтверди запрос в письме от Spotify. Архив придёт на почту через несколько дней.</li>'+
    '<li>Выбери этот архив здесь, распаковывать его не нужно.</li></ol>'+
    '<label class="primary-button import-pick">'+icon('folder')+'<span>Выбрать архив</span><input type="file" id="import-file" multiple></label>'+
    '<p id="import-file-status" role="status" hidden></p></section>'+
    '<h3>По ссылке или списком</h3><p>Вставь ссылку на плейлист Spotify, SoundCloud или YouTube, профиль Spotify или SoundCloud, либо список треков. Для списка укажи по одному треку на строку.</p>' +
    '<p class="import-howto"><b>Всё из SoundCloud:</b> вставь ссылку на свои лайки — soundcloud.com/твой-ник/likes. Перенесутся все лайки. Плейлисты — ссылкой на каждый.</p>' +
    '<form id="import-form"><label>Ссылка или список треков<textarea class="field" id="import-input" maxlength="400000" ' +
    'placeholder="https://open.spotify.com/playlist/…&#10;M83 - Midnight City&#10;ODESZA - A Moment Apart"></textarea></label>' +
    '<div class="import-target"><label>Куда добавить<select class="field" id="import-target"><option value="likes">В «Мои лайки»</option><option value="playlist">В новый плейлист</option></select></label>' +
    '<label id="import-playlist" hidden>Название плейлиста<input class="field" id="import-playlist-name" maxlength="60" placeholder="Например, Моя музыка из ВК"></label></div>' +
    '<p id="import-status" role="status" hidden></p><div id="import-missing"></div><div class="form-actions"><button type="button" class="outline-button" data-action="close-dialog">Закрыть</button>' +
    '<button type="submit" class="primary-button">' + icon('download') + ' Импортировать</button></div></form>');
  importFileText = '';
  $('#import-target').addEventListener('change', event => {
    $('#import-playlist').hidden = event.target.value !== 'playlist';
    if (!$('#import-playlist').hidden) $('#import-playlist-name').focus();
  });
  $('#import-file').addEventListener('change', async event => {
    const files = [...event.target.files], file = files[0];
    const status = $('#import-file-status');
    importFileText = '';
    if (!file) return;
    status.hidden = false;
    status.textContent = 'Читаем файл…';
    let lists = [];
    try { lists = await readSpotifyFiles(files); }
    catch { if (status.isConnected) status.textContent = 'Не получилось прочитать архив. Скачай его из письма ещё раз и выбери целиком.'; return; }
    if (!status.isConnected) return;
    if (lists.length) { chooseTransfer(lists); return; }
    if (/\.zip$/i.test(file.name)) { status.textContent = 'В этом архиве нет музыки. Нужен архив «Данные аккаунта» из Spotify.'; return; }
    if (file.size > 30*1024*1024) { status.textContent = 'Файл слишком большой (больше 30 МБ).'; return; }
    importFileText = await file.text().catch(() => '');
    const found = importLines(importFileText).length;
    status.textContent = found ? 'Файл загружен: ' + found + ' треков. Нажми «Импортировать».' : 'В файле не нашлось треков.';
  });
  $('#import-form').addEventListener('submit', importMusic);
  $('#yandex-start')?.addEventListener('click',importYandex);
}
// Кнопки входа нет: говорим почему и сразу даём скачать приложение, где она есть.
function yandexNeedsApp() {
  const release='https://github.com/Fryzzlik/Seele-Music/releases/download/v5.2.8/';
  const download=(text,file,label)=>'<p>'+text+'</p><a class="primary-button import-pick" href="'+release+file+'" target="_blank" rel="noopener noreferrer">'+icon('download')+'<span>'+label+'</span></a>'+
    '<p class="import-app-note">Если Seele уже стоит, установи поверх, удалять ничего не нужно.</p>';
  const native=window.SeeleNative, desktop=window.seeleDesktop;
  if(yandexBridge())return '<p>Для переноса нужен интернет. Подключись к сайту и попробуй снова.</p>';
  if(typeof native?.hasYandexImport==='function')return '<p>Для переноса нужен Android 9 или новее.</p>';
  const old='У тебя старая версия Seele. Обнови приложение, и здесь появится кнопка входа.';
  const browser='В браузере перенос не работает, нужно приложение Seele.';
  if(native || /Android/.test(navigator.userAgent))return download(native?old:browser,'Seele-Android-4.16.apk','Скачать Seele 4.16 для Android');
  if(desktop || /Windows/.test(navigator.userAgent))return download(desktop?old:browser,'Seele-Setup-5.2.8.exe','Скачать Seele 5.2.8 для Windows');
  return '<p>Это работает в приложениях Seele: для Windows с версии 5.2.8, для Android с версии 4.16.</p>';
}
let yandexProgress=null;
// Окно входа открывает приложение: в Windows через seeleDesktop, в Android через SeeleNative.
function yandexBridge() {
  if(window.seeleDesktop?.importYandex)return {
    start:()=>window.seeleDesktop.importYandex(),
    cancel:()=>window.seeleDesktop.cancelYandex()
  };
  const native=window.SeeleNative;
  if(native?.hasYandexImport?.()!==true)return null;
  return {
    start:()=>new Promise(resolve=>{
      window.addEventListener('seele-native',function answer({detail}) {
        if(typeof detail?.yandex!=='string')return;
        window.removeEventListener('seele-native',answer);
        if(detail.yandex!=='ok'){resolve({status:detail.yandex});return;}
        try {resolve({status:'ok',...JSON.parse(native.takeYandex())});} catch {resolve({status:'failed'});}
      });
      native.importYandex(document.documentElement.lang||'ru');
    }),
    cancel() {}
  };
}
async function importYandex(event) {
  const button=event.currentTarget, status=$('#yandex-status'), bridge=yandexBridge();
  const show=text=>{status.hidden=false;status.textContent=text;};
  button.disabled=true;
  show('Войди в Яндекс в открывшемся окне.');
  if(!yandexProgress)window.seeleDesktop?.onYandexProgress?.(state=>yandexProgress?.(state));
  yandexProgress=({done,total}={})=>{if(status.isConnected)show(total?'Читаем песни: '+done+' из '+total:'Читаем лайки и плейлисты…');};
  // Закрыли окно импорта — вход и перенос тоже отменяем.
  const cancel=()=>bridge.cancel();
  dialog.addEventListener('close',cancel,{once:true});
  const result=await bridge.start().catch(()=>null);
  dialog.removeEventListener('close',cancel);
  if(!status.isConnected || !dialog.open)return;
  button.disabled=false;
  if(result?.status==='ok' && result.lists?.length){chooseTransfer(result.lists,{yandex:true,failed:result.failed});return;}
  show(result?.status==='ok'?'В Яндекс Музыке нет лайков и плейлистов.':
    result?.status==='closed'?'Вход отменён.':
    result?.status==='busy'?'Войди в Яндекс в открывшемся окне.':
    result?.status==='region'?'Яндекс Музыка не работает в твоей стране. Если включён VPN, выключи его и попробуй ещё раз.':
    result?.status==='network'?'Сайт Яндекса не открылся. Проверь интернет и попробуй ещё раз.':
    'Яндекс не отдал список песен. Попробуй ещё раз позже.');
}
let importFileText = '';
// Что нашлось в архиве Spotify: человек отмечает, что перенести. Песни уже с названиями, искать их по одной не нужно.
function chooseTransfer(lists,{yandex=false,failed=0}={}) {
  const songs=new Set(lists.flatMap(list=>list.tracks.map(track=>track.id))).size;
  const skipped=lists.reduce((sum,list)=>sum+list.skipped,0);
  modal('Что перенести','<form id="transfer-form"><p class="transfer-total">Найдено песен: <b>'+songs+'</b></p><div class="transfer-list">'+
    '<label class="transfer-row transfer-all"><input type="checkbox" checked data-all><span><b>Выбрать всё</b></span></label>'+
    lists.map((list,index)=>'<label class="transfer-row"><input type="checkbox" checked name="list" value="'+index+'">'+icon(list.likes?'heart':'folder')+
      '<span><b>'+(list.likes?'Мои лайки':esc(list.name||'Без названия'))+'</b><small>'+list.tracks.length+' треков'+'</small></span></label>').join('')+'</div>'+
    (yandex?'<p class="transfer-note">Песни Seele ищет по названию, когда ты их включаешь. Иногда может попасться другая версия.</p>'+
      (skipped?'<p class="transfer-note">Песен без названия, которые Яндекс больше не показывает: '+skipped+'.</p>':'')+
      (failed?'<p class="transfer-note">Плейлистов, которые Яндекс не отдал: '+failed+'.</p>':''):
    skipped?'<p class="transfer-note">Своих файлов с компьютера, которых нет в Spotify: '+skipped+'. Их перенести нельзя.</p>':'')+
    '<p id="transfer-status" role="status" hidden></p><div class="form-actions"><button type="button" class="outline-button" data-action="import">Назад</button>'+
    '<button type="submit" class="primary-button">'+icon('download')+' Перенести</button></div></form>');
  const form=$('#transfer-form'), all=form.querySelector('[data-all]'), boxes=[...form.querySelectorAll('[name="list"]')];
  const button=form.querySelector('[type="submit"]');
  form.addEventListener('change',event=>{
    if(event.target===all)boxes.forEach(box=>{box.checked=all.checked;});
    const picked=boxes.filter(box=>box.checked).length;
    all.checked=picked===boxes.length;
    all.indeterminate=picked>0 && picked<boxes.length;
    button.disabled=!picked;
  });
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const report=transferLists(boxes.filter(box=>box.checked).map(box=>lists[box.value]));
    const text='Перенесено: лайков '+report.likes+', плейлистов '+report.playlists+'.';
    if(!report.left.length){dialog.close();go('library');toast(text);return;}
    const status=$('#transfer-status');
    form.querySelector('.transfer-list').hidden=true;button.hidden=true;status.hidden=false;
    status.innerHTML=esc(text)+'<br>Не поместилось в Seele:<br>'+report.left.map(esc).join('<br>');
  });
}
function transferLists(lists) {
  // Память браузера ограничена, а рядом ещё лежит очередь лайков на отправку. Лучше не взять плейлист, чем потерять сохранённое.
  let room=4400000-JSON.stringify(data).length;
  const size=tracks=>JSON.stringify(tracks).length+tracks.length*120;
  const report={likes:0,playlists:0,left:[]}, used=new Set();
  for(const list of lists) {
    const name=list.likes?'Мои лайки':list.name||'Без названия';
    if(list.likes) {
      const need=size(list.tracks)*2+list.tracks.length*150;
      if(need>room){report.left.push(name);continue;}
      room-=need;
      report.likes=addLikes(list.tracks);
      // Лайки уходят на сервер частями: отдельно говорим ему порядок, чтобы он остался как в Spotify.
      if(report.likes>1)likesSync.reorder();
      continue;
    }
    // Повторный перенос дополняет уже перенесённый плейлист, а не создаёт второй такой же. Опубликованные не трогаем.
    const same=data.playlists.find(item=>item.name===name && !item.publicId && !used.has(item.id));
    const keys=new Set((same?.tracks||[]).map(trackKey));
    const fresh=list.tracks.filter(track=>!keys.has(trackKey(track)) && keys.add(trackKey(track)));
    const fits=fresh.slice(0,trackLimit-(same?.tracks.length||0));
    if(!same && data.playlists.length>=playlistLimit || size(fits)>room){report.left.push(name);continue;}
    if(fits.length<fresh.length)report.left.push(name+' (часть песен)');
    room-=size(fits);
    const target=same||{id:crypto.randomUUID(),name,tracks:[]};
    target.tracks.push(...fits.map(track=>({...track})));
    if(!same)data.playlists.push(target);
    used.add(target.id);
    if(target.tracks[0])spotifyCovers.want(target.tracks[0]);
    report.playlists++;
  }
  save(data);
  refreshNav();renderCurrentPage();
  return report;
}
// Строки для импорта. Если в тексте есть треки Spotify внутри файла (YourLibrary.json из архива данных Spotify,
// таблица CSV и т. п.) — берём только их; иначе каждая строка = ссылка или «Исполнитель - Трек».
function importLines(text) {
  const ids = [...new Set([...String(text).matchAll(/(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/|spotify:track:)([0-9A-Za-z]{22})/g)].map(match => match[1]))];
  const structured = /^\s*[\[{]/.test(text) || /^[^\n]*,[^\n]*\n/.test(text) && /track|uri|spotify/i.test(String(text).split('\n')[0]);
  if (ids.length && structured) return ids.slice(0,5000).map(id => 'https://open.spotify.com/track/' + id);
  const vk = vkImportLines(text);
  if (vk) return vk.slice(0,5000);
  return String(text).split(/\r?\n|\s+(?=https?:\/\/|spotify:)/).map(line => line.trim()).filter(Boolean).slice(0,5000);
}
// Текст, скопированный со страницы ВК Музыки: у каждого трека название и исполнитель на отдельных строках,
// а после них длительность («3:25»). Склеиваем их в «Исполнитель - Название»; порядок строк ВК не важен —
// при поиске пробуем оба варианта. Служебные строки ВК («E», «Новинка», номера) пропускаем.
const vkDuration = /^\d{1,2}:\d{2}(?::\d{2})?$/;
const vkJunk = /^(?:e|explicit|новинка|new|\d+|•|·|-|—)$/i;
function vkImportLines(text) {
  const lines = String(text).split(/\r?\n/).map(line => line.replace(/\s+/g,' ').trim()).filter(Boolean);
  const durations = lines.filter(line => vkDuration.test(line)).length;
  if (durations < 2 || durations * 2 > lines.length) return null;
  const result = [];
  let block = [];
  for (const line of lines) {
    if (vkDuration.test(line)) {
      const parts = block.filter(part => !vkJunk.test(part) && !/^https?:\/\//i.test(part)).slice(-2);
      if (parts.length === 2) result.push(parts[1] + ' - ' + parts[0]);
      else if (parts.length === 1) result.push(parts[0]);
      block = [];
    } else block.push(line);
  }
  return result.length ? result : null;
}
async function importMusic(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const status = $('#import-status');
  const button = form.querySelector('[type="submit"]');
  // Сначала текст из поля, если он пуст — выбранный файл.
  const lines = importLines($('#import-input').value.trim() || importFileText);
  if (!lines.length) { status.hidden = false; status.textContent = 'Вставь ссылку, список треков или выбери файл.'; return; }
  // Куда кладём найденное: в «Мои лайки» или в новый плейлист.
  const toPlaylist = $('#import-target')?.value === 'playlist';
  if (toPlaylist && data.playlists.length >= playlistLimit) { status.hidden = false; status.textContent = 'Достигнут лимит плейлистов.'; return; }
  const playlistName = ($('#import-playlist-name')?.value.trim() || 'Импорт').slice(0,60);
  const collected = [], collectedKeys = new Set();
  const notFound = [];
  let vkLinks = 0, cutPlaylists = 0;
  $('#import-missing').replaceChildren();
  button.disabled = true;
  status.hidden = false;
  let complete = 0, missing = 0, inserted = 0, duplicates = 0;
  const controller = new AbortController();
  const {signal} = controller;
  const cancel = () => controller.abort();
  dialog.addEventListener('close',cancel,{once:true});
  const update = () => {status.textContent = 'Обработано ' + complete + ' из ' + lines.length + ' · добавлено ' + inserted;};
  const add = track => {
    track=supportedTrack(track);
    if(!track){missing++;return;}
    if (toPlaylist) {
      const key = trackKey(track);
      if (collectedKeys.has(key)) { duplicates++;return; }
      collectedKeys.add(key);
      collected.push(track);
      inserted++;
      return;
    }
    if (likeIndex(track) >= 0) { duplicates++;return; }
    addLike(track);
    data.rejected = data.rejected.filter(key => key !== trackKey(track));
    inserted++;
  };
  // Треки Spotify по ссылкам узнаём пачками по 40 за один запрос к серверу (а не по одному).
  const spotifyFound = new Map();
  const spotifyIds = [...new Set(lines.map(line => readLink(line)).filter(link => link?.platform === 'spotify' && link.type === 'track').map(link => link.spotifyId))];
  for (let i = 0; i < spotifyIds.length && !signal.aborted; i += 40) {
    // Что не узналось с первого раза, спрашиваем ещё раз: Spotify иногда не отвечает на часть запросов.
    for (let attempt = 0; attempt < 2 && !signal.aborted; attempt++) {
      const batch = spotifyIds.slice(i,i+40).filter(id => !spotifyFound.has(id));
      if (!batch.length) break;
      const result = await json('./api/spotify/tracks?ids=' + batch.join(','),signal,40000).catch(() => ({tracks:[]}));
      for (const track of result.tracks || []) spotifyFound.set(track.id.slice(8),track);
    }
    status.hidden = false;
    status.textContent = 'Узнаём треки Spotify: ' + Math.min(i+40,spotifyIds.length) + ' из ' + spotifyIds.length;
  }
  const next = async line => {
    const before = missing;
    try {
      const link = readLink(line);
      if (link?.platform === 'spotify' && link.type === 'track' && spotifyFound.has(link.spotifyId)) {
        add(spotifyFound.get(link.spotifyId));
      } else if (link) {
        const sourceCollection = !['track','short'].includes(link.type);
        const opened = sourceCollection ? await resolveCollection(link,signal) : null;
        const items = opened ? opened.tracks : [await metadata(link,signal)];
        if (opened?.partial && link.platform === 'spotify' && link.type === 'playlist') cutPlaylists++;
        if (!items.length) missing++;
        if (!signal.aborted) items.forEach(add);
      } else if (!/^https?:\/\//i.test(line)) {
        const query = line.replace(/^\d+\.\s*/, '');
        const parts = query.split(/\s+[-–—]\s+/);
        const term=parts.join(' ');
        const results=await Promise.all(searchPlan('all','tracks').map(source=>searchCatalog(source,'tracks',term,signal).catch(blankCatalog)));
        const list=combineSearch(results,term).tracks;
        // В списках (особенно из ВК) исполнитель и название могут стоять в любом порядке — пробуем оба.
        const first=parts[0], rest=parts.slice(1).join(' - ');
        const item = parts.length > 1 ? bestMatch({artist:first,title:rest},list) || bestMatch({artist:rest,title:first},list) : rank(query,list)[0];
        if (item && !signal.aborted) add(item); else missing++;
      } else {
        // Ссылки ВК Музыки закрыты для других сайтов — такие треки нужно вставить текстом.
        if (/^https?:\/\/(?:[\w-]+\.)?(?:vk\.com|vk\.ru|vkontakte\.ru|boom\.ru)\//i.test(line)) vkLinks++;
        missing++;
      }
    } catch { missing++; }
    if (missing > before && !/^https?:\/\//i.test(line)) notFound.push(line);
    complete++;
    if (!signal.aborted) update();
    // При большом переносе сохраняем раз в 25 треков, иначе тысячи сохранений подвешивают страницу.
    if (complete % 25 === 0 || complete === lines.length) saveLikes();
  };
  update();
  for (let i = 0; i < lines.length && !signal.aborted; i += 3) await Promise.all(lines.slice(i,i+3).map(next));
  saveLikes();
  if (signal.aborted) {
    refreshNav();renderCurrentPage();refreshPlayer();
    return;
  }
  dialog.removeEventListener('close',cancel);
  button.disabled = false;
  status.textContent = (toPlaylist ? 'В плейлист «' + playlistName + '» добавлено: ' + inserted + (duplicates ? ' · повторов: ' + duplicates : '') :
    'Добавлено: ' + inserted + ' · уже в библиотеке: ' + duplicates) + (missing ? ' · не найдено: ' + missing : '') + '.' +
    (missing && lines.some(line => readLink(line)?.type !== 'track' && readLink(line)) ? ' Если коллекция закрыта или недоступна, вставь список «Исполнитель - Трек».' : '') +
    (cutPlaylists ? ' По ссылке Spotify отдаёт только первые 100 песен плейлиста. Чтобы перенести все, выбери архив Spotify выше.' : '') +
    (vkLinks ? ' Ссылки ВК Музыки закрыты для других сайтов: открой плейлист в ВК, выдели треки, нажми Ctrl+C и вставь сюда текстом.' : '');
  // Что не нашлось — списком, чтобы можно было поискать вручную.
  if (notFound.length) {
    const box = document.createElement('details');
    box.className = 'import-missing';
    box.innerHTML = '<summary>Не нашлись (' + notFound.length + ')</summary><ol>' +
      notFound.slice(0,300).map(line => '<li>' + esc(line) + '</li>').join('') + '</ol>' +
      (notFound.length > 300 ? '<p>И ещё ' + (notFound.length - 300) + '.</p>' : '');
    $('#import-missing').replaceChildren(box);
  }
  if (toPlaylist && collected.length) {
    const id = crypto.randomUUID();
    data.playlists.push({id,name:playlistName,tracks:collected.slice(0,trackLimit)});
    save(data);
    refreshNav();
    if (!notFound.length && !cutPlaylists) {dialog.close();go('playlist',id);}
    toast('Плейлист «' + playlistName + '» создан');
    return;
  }
  if (inserted && !notFound.length && !cutPlaylists) {refreshWaveQueue();renderTaste();go('likes');refreshPlayer();}
  else if (inserted) {refreshWaveQueue();renderTaste();refreshNav();renderCurrentPage();refreshPlayer();}
}
async function resolveCollection(link,signal) {
  const response = await collectionDetails(link,signal).catch(()=>({tracks:[]}));
  const fetched = Array.isArray(response.tracks) ? response.tracks : [];
  const isSoundCloudSet = link.platform === 'soundcloud' && ['playlist','short'].includes(link.type);
  const embedded = isSoundCloudSet && !signal.aborted && (!fetched.length || response.partial) ? await soundCloudCollection(link,signal).catch(()=>[]) : [];
  const tracks = uniqueTracks(visibleTracks([...fetched,...embedded]));
  const {cover,about,followers,verified}=response;
  return {tracks,name:response.name || '',partial:!!response.partial,cover,about,followers,verified};
}
function addLikes(list) {
  const likes=visibleTracks(data.likes);
  const existing = new Set(likes.map(trackKey));
  const ids = new Set(likes.map(t=>t.id));
  const newTracks = uniqueTracks(visibleTracks(list)).filter(track=>{
    const key=trackKey(track);
    if (!track.title || existing.has(key) || ids.has(track.id)) return false;
    existing.add(key);
    ids.add(track.id);
    return true;
  });
  if (newTracks.length) {
    const added = new Set(newTracks.map(trackKey));
    data.likes = [...newTracks,...data.likes.filter(track=>!added.has(cachedKey(track)))];
    data.rejected = data.rejected.filter(key=>!added.has(key));
    refreshWaveQueue();
    saveLikes();refreshNav();renderTaste();renderCurrentPage();refreshPlayer();
  }
  toast(newTracks.length ? 'Добавлено в «Мои лайки»: '+newTracks.length : 'Все доступные треки уже в лайках');
  return newTracks.length;
}
function playCollection(list,fromSearch=false) {
  list=visibleTracks(list);
  if (!list.length) {toast('В плейлисте пока нет треков');return;}
  cancelWave();setQueue(list[0],list);playback.fromSearch=fromSearch;playback.fromCollection=true;startTrack(list[0]);
}
function playShuffledLikes() {
  const cycle=shuffleCycle(uniqueTracks(visibleTracks(data.likes)),audio.state.isPlaying?playback.current:null,sameTrack);
  if(!cycle.length){toast('В «Моих лайках» пока нет треков.');return;}
  cancelWave();
  setQueue(cycle[0],cycle);
  playback.likedShuffle=true;
  startTrack(cycle[0]);
}
function openBulk() {
  bulkResult = null;
  modal('Лайкнуть плейлист','<p>Вставь ссылку на плейлист Spotify, SoundCloud или YouTube. Треки добавятся в «Мои лайки» одним действием.</p>'+
    '<form id="bulk-form"><label>Ссылка на плейлист<input id="bulk-url" class="field" required placeholder="https://…" inputmode="url"></label><div id="bulk-preview" role="status"></div>'+
    '<div class="form-actions"><button type="submit" class="outline-button">'+icon('search')+' Найти треки</button><button id="bulk-confirm" type="button" class="primary-button" data-action="bulk-confirm" disabled>'+icon('heart')+' Лайкнуть все</button></div></form>');
  $('#bulk-url').focus();
  let pending;
  const reset = () => {
    pending?.abort();
    bulkResult=null;
    $('#bulk-confirm').disabled=true;
    $('#bulk-confirm').innerHTML=icon('heart')+' Лайкнуть все';
  };
  dialog.addEventListener('close',()=>pending?.abort(),{once:true});
  $('#bulk-url').addEventListener('input',()=>{reset();$('#bulk-preview').textContent='';});
  $('#bulk-form').addEventListener('submit',async event=>{
    event.preventDefault();
    reset();
    const message = $('#bulk-preview');
    const link = readLink($('#bulk-url').value,{playlist:true});
    if (!link || !['playlist','album','profile','artist','user','short'].includes(link.type)) {
      message.textContent='Нужна ссылка на плейлист или коллекцию Spotify, SoundCloud или YouTube.';
      return;
    }
    pending=new AbortController();
    const {signal}=pending;
    message.textContent='Загружаем треки…';
    const result=await resolveCollection(link,signal);
    if(signal.aborted || !dialog.open)return;
    if(!result.tracks.length) {
      message.textContent='По этой ссылке список недоступен. Треки можно вставить текстом: Медиатека, «Перенести музыку».';
      return;
    }
    bulkResult=result;
    const likes=visibleTracks(data.likes);
    const keys = new Set(likes.map(trackKey));
    const ids = new Set(likes.map(track=>track.id));
    const already = result.tracks.filter(track=>ids.has(track.id)||keys.has(trackKey(track))).length;
    message.innerHTML='<div class="bulk-summary">'+icon('folder')+'<span><b>'+esc(result.name || platforms[link.platform])+'</b><br>'+
      result.tracks.length+' доступных треков · '+already+' уже в лайках</span></div>'+
      '<ol class="bulk-tracks">'+result.tracks.slice(0,6).map(track=>'<li>'+esc(trackQuery(track))+'</li>').join('')+'</ol>'+
      (result.partial ? '<p>Источник мог выдать часть плейлиста.</p>' : '');
    const confirm = $('#bulk-confirm');
    confirm.disabled=false;
    confirm.innerHTML=icon('heart')+' Лайкнуть все ('+result.tracks.length+')';
  });
}
function soundCloudCollection(link,signal) {
  return new Promise((resolve,reject) => {
    if (signal.aborted) {reject(signal.reason);return;}
    const frame = document.createElement('iframe');
    frame.allow = 'autoplay';
    frame.title = 'Импорт из SoundCloud';
    frame.style.cssText = 'position:absolute;width:1px;height:1px;left:-9999px;border:0';
    frame.src = 'https://w.soundcloud.com/player/?' + new URLSearchParams({url:link.url,auto_play:'false',single_active:'false'});
    const timer = setTimeout(() => end(new Error('Время ожидания истекло')),9000);
    function end(error,tracks) {
      clearTimeout(timer);frame.remove();signal.removeEventListener('abort',cancel);
      if (error) reject(error);else resolve(tracks);
    }
    const cancel = () => end(signal.reason);
    const setup = () => {
      if (signal.aborted || !frame.isConnected || !window.SC?.Widget) return;
      const widget = window.SC.Widget(frame);
      widget.bind(window.SC.Widget.Events.READY, () => widget.getSounds((items = []) =>
        end(null,items.filter(item => urlValue(item.permalink_url)).map(item => ({
          id:'soundcloud:' + item.permalink_url,platform:'soundcloud',url:item.permalink_url,title:item.title,
          artist:item.user?.username,cover:item.artwork_url?.replace('-large.','-t500x500.'),duration:item.duration / 1000
        })))));
      widget.bind(window.SC.Widget.Events.ERROR,() => end(new Error('SoundCloud недоступен')));
    };
    signal.addEventListener('abort',cancel,{once:true});
    document.body.append(frame);
    if (window.SC?.Widget) setup();
    else {
      const script = document.createElement('script');
      script.src='https://w.soundcloud.com/player/api.js';
      script.onload=setup;
      script.onerror=() => end(new Error('SoundCloud недоступен'));
      document.head.append(script);
    }
  });
}
const imageText=image=>new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result);
  reader.onerror=()=>reject(reader.error);
  reader.readAsDataURL(image);
});
async function restorePlaylistCovers(covers) {
  for(const playlist of data.playlists) {
    const text=covers?.[playlist.id], key=ownCoverKey(playlist);
    if(playlistCoverUrls.has(key) || typeof text!=='string' || text.length>14100000 || !/^data:image\/(?:jpeg|gif);base64,/.test(text))continue;
    const image=new Blob([Uint8Array.from(atob(text.split(',')[1]),char=>char.charCodeAt(0))],{type:text.startsWith('data:image/gif')?'image/gif':'image/jpeg'});
    await playlistCovers.set(key,image);
    showPlaylistCover(key,image);
    playlistSync?.coverChanged(playlist.id,image);
  }
}
async function exportBackup() {
  await loadedPlaylistCovers;
  const playlistCoverTexts={};
  let room=30*1024*1024; // чтобы копия с гифками не стала неподъёмной
  for(const playlist of data.playlists) {
    const image=playlistCoverImages.get(ownCoverKey(playlist));
    if(image && (room-=image.size)>=0)playlistCoverTexts[playlist.id]=await imageText(image).catch(()=>undefined);
  }
  const encoded = new Blob([JSON.stringify({version:1,...data,playlistCovers:playlistCoverTexts},null,2)],{type:'application/json'});
  const url = URL.createObjectURL(encoded);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'volna-fm-backup.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),2000);
  toast('Бэкап сохранён');
}
$('#backup-file').addEventListener('change',async event => {
  const input = event.target;
  try {
    const file = input.files[0];
    if (!file) return;
    if (file.size > 50*1024*1024) throw new Error('Too large');
    const raw = JSON.parse(await file.text());
    if (raw?.version !== 1 || !Array.isArray(raw.likes) || !Array.isArray(raw.playlists)) throw new Error('Invalid backup');
    const next = checkedData(raw);
    next.likes = uniqueTracks([...data.likes,...next.likes]);
    next.history = uniqueTracks([...data.history,...next.history]).slice(0,150);
    next.rejected = [...new Set([...data.rejected,...next.rejected])].slice(0,500);
    next.rejectedTracks = uniqueTracks([...data.rejectedTracks,...next.rejectedTracks]).slice(0,500);
    const merged = new Map(data.playlists.map(playlist => [playlist.id,playlist]));
    // Версия из файла устарела: берём нынешнюю, а у вернувшегося плейлиста её нет.
    next.playlists.forEach(p => merged.set(p.id,{...p,rev:merged.get(p.id)?.rev,tracks:uniqueTracks([...(merged.get(p.id)?.tracks || []),...p.tracks])}));
    next.playlists = [...merged.values()];
    if (!raw.style) next.style=data.style;
    Object.assign(data,next);
    await restorePlaylistCovers(raw.playlistCovers).catch(()=>{});
    saveLikes();
    theme();soundUI();refreshControls();refreshNav();refreshPlayer();renderPage();audio.settings(data);
    $('#source').value = data.source;
    phoneSource();
    toast('Бэкап загружен');
  } catch {toast('Не удалось загрузить бэкап. Проверь JSON-файл.');}
  finally {input.value = '';}
});

function shortcuts() {
  const list = [['Пуск / пауза','Пробел'],['Перемотка на 5 секунд','← / →'],['Громкость','↑ / ↓'],['Лайк','L'],['Не нравится и пропуск','D'],['Открыть поиск','Ctrl / ⌘ + K']];
  modal('Горячие клавиши',list.map(([name,keys]) => '<div class="shortcut-row"><span>' + name + '</span><kbd>' + keys + '</kbd></div>').join(''));
}
function showVibe() {
  if (dialog.open) dialog.close();
  const el = $('#vibe-view');
  $('#sound-panel').hidden = true;
  markSound(false);
  el.hidden = false;
  const clock = data.style.clock === 'seconds' ? new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'}) : pretty;
  const update = () => $('#vibe-clock').textContent = clock.format(new Date());
  update();
  clearInterval(vibeTimer);
  vibeTimer = setInterval(update,1000);
  el.requestFullscreen?.().catch(() => {});
  $('.vibe-close').focus();
}
function hideVibe(exit = true) {
  $('#vibe-view').hidden = true;
  clearInterval(vibeTimer);
  if (exit && document.fullscreenElement === $('#vibe-view')) document.exitFullscreen?.().catch(() => {});
}
document.addEventListener('fullscreenchange',() => {if (!document.fullscreenElement && !$('#vibe-view').hidden) hideVibe(false);});
function setVolume(value) {
  data.volume = Math.min(100,Math.max(0,value));
  if (data.volume) volumeBeforeMute = data.volume;
  save(data);audio.settings(data);refreshPlayer();
}
async function togglePlay() {
  if(rooms.onToggle())return;
  // Во время поиска источника ▶ всегда работает как «отмена»: раньше кнопка не реагировала,
  // и если загрузка зависала, выйти можно было только перезапуском Seele. Повторное нажатие включит трек заново.
  if (playback.loading) {
    stopPlayback({keepControls:true});
    refreshPlayer();
    return;
  }
  if (!audio.state.isPlaying) {
    audio.unlock();
    if(!listener.authorized() && !await verifyPlaybackAccess(playback.current))return;
  }
  if (audio.state.mode) {
    audio.toggle();
    if(audio.awaitingPlayback() && audio.state.time<1)watchPlaybackStart(audio.state.mode);
  }
  else if (playback.resume) resumeSession();
  else if (playback.wave || !playback.current) startWave();
  else startTrack(playback.current);
}
async function verifyPlaybackAccess(track) {
  if(offlineMode || track?.platform==='file')return true;
  if(await listener.ensure())return true;
  if(!document.body.inert)toast('Не удалось проверить вход. Попробуй ещё раз.');
  return false;
}
function stopPlayback({keepControls=false}={}) {
  playback.epoch++;
  playback.controller?.abort();
  playback.batch?.abort();
  clearPreparedTrack();
  clearWarmWave();
  playback.background=null;
  clearTimeout(playbackStartTimer);
  playback.loading=false;
  audio.reset();
  if(!keepControls && androidAudio.supportsControls())androidAudio.send('stop');
  audio.suspend();
}
// Сторож воспроизведения. Если плеер завис («ищем источник» дольше 45 с или звук «грузится» дольше 30 с),
// он сам переходит дальше — раньше в таких случаях музыка вставала и помогал только перезапуск Seele.
const stuckWatch={key:'',since:0,recoveries:0,stall:'',stallSince:0};
if(window.SeeleNative)document.addEventListener('visibilitychange',()=>{
  stuckWatch.key=stuckWatch.stall='';
});
function recoverStuckPlayback() {
  if(window.SeeleNative) {
    stopPlayback();
    refreshPlayer();
    toast('Трек не загрузился. Нажми ▶ ещё раз.');
    return;
  }
  if(++stuckWatch.recoveries>3) {
    stuckWatch.recoveries=0;
    stopPlayback({keepControls:true});
    refreshPlayer();
    toast('Не получается загрузить треки. Проверь интернет и нажми ▶ ещё раз.');
    return;
  }
  const wave=playback.wave, hasNext=!!followingTrack();
  stopPlayback({keepControls:true});
  playback.wave=wave;
  if(wave || hasNext) {
    if(!document.hidden)toast('Трек долго не загружался — включаем следующий.');
    advance(1,{automatic:true});
  } else {
    refreshPlayer();
    toast('Трек не загрузился. Нажми ▶ ещё раз.');
  }
}
setInterval(()=>{
  const now=Date.now(), state=audio.state;
  if(window.SeeleNative && document.hidden) {
    stuckWatch.key=stuckWatch.stall='';
    return;
  }
  // 1. Завис поиск источника / подбор волны.
  if(playback.loading) {
    const key=playback.epoch+'|'+(playback.current?.id||'')+'|'+playback.waveBatchIndex;
    if(stuckWatch.key!==key){stuckWatch.key=key;stuckWatch.since=now;}
    else if(now-stuckWatch.since>45000){stuckWatch.since=now;recoverStuckPlayback();}
  } else stuckWatch.key='';
  // 2. Звук «грузится» и не идёт (сеть оборвалась, ссылка на поток устарела).
  const stalled=!state.android && !playback.loading && state.mode && state.buffering && !state.isPlaying && !state.blocked && audio.awaitingPlayback();
  if(stalled) {
    const key=playback.epoch+'|'+state.epoch+'|'+Math.floor(state.time);
    if(stuckWatch.stall!==key){stuckWatch.stall=key;stuckWatch.stallSince=now;}
    else if(now-stuckWatch.stallSince>30000) {
      stuckWatch.stallSince=now;
      onPlaybackError(state.mode,state.time);
    }
  } else stuckWatch.stall='';
  if(state.isPlaying && state.time>5)stuckWatch.recoveries=0;
},5000);
function lockPlayer(next) {
  document.body.inert=true;
  stopPlayback();
  location.replace(next);
}
// Кнопок звука две: в плеере на компьютере и в нижнем плеере на телефоне.
function soundButtons() { return [...document.querySelectorAll('#sound-button,#phone-sound')]; }
function markSound(open) {
  soundButtons().forEach(button=>{button.classList.toggle('active',open);button.setAttribute('aria-expanded',String(open));});
}
function focusSound() {
  const panel=$('#sound-panel');
  const open=panel.hidden;
  panel.hidden=!open;
  markSound(open);
  if(open) panel.querySelector('.mobile-close').focus();
  else soundButtons().find(button=>button.offsetParent)?.focus({preventScroll:true});
}
function updateDesign(previous) {
  theme();save(data);
  if(view.name!=='settings')return;
  const {action,group,value}=previous?.dataset || {};
  renderSettings();
  if(action) {
    [...page.querySelectorAll('button[data-action]')].find(el=>el.dataset.action===action && el.dataset.group===group &&
      el.dataset.value===value)?.focus({preventScroll:true});
  }
}
// Человек сам выбрал фон: он должен быть виден. На телефоне зимний парк по умолчанию выключен,
// а «Перекрасить весь Seele» закрывает любой фон своим.
function showChosenBackground(own=false) {
  if(data.style.background==='forest' && matchMedia('(max-width:640px)').matches)data.style.mobileBackdrop=true;
  if(own && data.style.paintOn)data.style.paintBackdrop=false;
}
function applyLook(look,source) {
  const {presets,wallpaper}=data.style;
  data.style=checkedStyle(look.style,false);
  data.style.presets=presets;
  // Готовый стиль меняет вид, но загруженную картинку не стирает: к ней можно вернуться одной кнопкой.
  data.style.wallpaper ||= wallpaper;
  showChosenBackground();
  if (Object.hasOwn(themes,look.theme)) data.theme=look.theme;
  if (Object.hasOwn(visualNames,look.visual)) data.visual=look.visual;
  data.radius=look.radius;
  updateDesign(source);
  toast('Стиль применён');
}
function saveLook() {
  modal('Сохранить стиль','<form id="look-form"><label>Название<input id="look-name" class="field" maxlength="42" required placeholder="Например, Ночной дождь"></label>'+
    '<div class="form-actions"><button type="button" class="outline-button" data-action="close-dialog">Отмена</button><button class="primary-button">Сохранить</button></div></form>');
  $('#look-name').focus();
  $('#look-form').addEventListener('submit',event=>{
    event.preventDefault();
    const name=$('#look-name').value.trim();
    if(!name)return;
    const next={name,config:checkedStyle(data.style,false),theme:data.theme,visual:data.visual,radius:data.radius};
    data.style.presets=[next,...data.style.presets.filter(p=>normalize(p.name)!==normalize(name))].slice(0,8);
    dialog.close();updateDesign();toast('Стиль сохранён');
  });
}
// Своя картинка: показываем её в родных цветах. Обычные настройки фона (ч/б, затемнение 57%)
// делали её серой и почти чёрной, особенно на телефоне, и казалось, что фон не поменялся.
function showOwnWallpaper() {
  data.style.background='custom';
  if(data.style.saturation<60)data.style.saturation=100;
  if(data.style.shade>35)data.style.shade=30;
  if(data.style.blur>4)data.style.blur=1;
  showChosenBackground(true);
}
// Старое Android-приложение (до 2.6) не умеет открывать выбор файла: кнопка просто молчала. Подсказываем обновиться.
document.addEventListener('click',event=>{
  if(event.target?.matches?.('input[type="file"]') && androidAudio.oldAppWithoutFiles?.())
    toast('Чтобы выбрать картинку, обнови приложение Seele до новой версии');
},true);
// Песни с устройства сразу в лайки: сам файл остаётся в «Моих файлах», а в лайках — запись о нём.
$('#likes-files').addEventListener('change',async event=>{
  const picked=[...event.target.files];
  event.target.value='';
  if(!picked.length)return;
  try {
    toast('Добавляем файлы…');
    const added=await addFiles(picked);
    const fresh=uniqueTracks(added).filter(track=>likeIndex(track)<0);
    for(const track of [...fresh].reverse())addLike({...track,cover:''});
    if(fresh.length) {
      const keys=new Set(fresh.map(trackKey));
      data.rejected=data.rejected.filter(key=>!keys.has(key));
      if(playback.wave)refreshWaveQueue();
      saveLikes();refreshNav();renderTaste();refreshPlayer();
    }
    toast(fresh.length?'Добавлено в лайки и в «Мои файлы»:'+' '+fresh.length:added.length?'Файлы сохранены. Эти песни уже были в лайках.':'Это не аудиофайлы');
  } catch {
    toast('Не удалось сохранить файлы: на устройстве мало места или браузер запретил хранение');
  }
  if(view.name==='files')renderFiles();
  else if(view.name==='likes')renderCurrentPage();
});
$('#wallpaper-file').addEventListener('change',async event=>{
  const input=event.target;
  const file=input.files[0];
  if(!file)return;
  if(!premiumActive){input.value='';premiumOnly('Своя картинка фона');return;}
  try {
    data.style.wallpaper=await wallpaperFromFile(file);
    showOwnWallpaper();updateDesign();toast('Фон обновлён');
  } catch {toast('Картинку не удалось открыть. Попробуй JPG или PNG.');}
  finally {input.value='';}
});

// Телефон: нажатие мимо панели звука закрывает её. Кнопки плеера при этом работают как обычно,
// нижнее меню открывает раздел, а остальное нажатие только закрывает, чтобы случайно ничего не включить.
document.addEventListener('click',event=>{
  const panel=$('#sound-panel');
  if(panel.hidden || !phoneViewport.matches || !event.target.isConnected || event.target.closest('#sound-panel,.player,dialog,.now-view,.vibe-view,.toast'))return;
  focusSound();
  if(event.target.closest('.sidebar'))return;
  event.preventDefault();
  event.stopPropagation();
},true);
document.addEventListener('click',async event => {
  const control = event.target.closest('button[data-action],button[data-view]');
  if (!control) return;
  const {action,view:target,value,group,id,playlist,scope} = control.dataset;
  if (target) {
    const destination=control.classList.contains('studio-nav') && view.name==='settings' && !view.playlist ? 'wave' : target;
    go(destination,id || '',destination==='search');
    return;
  }
  const track = id ? getTrack(id) : playback.current;
  // Styles, colours, background and visualizer settings are Premium.
  if (!premiumActive && view.name==='settings' && (premiumActions.has(action) ||
      action==='style-option' && premiumGroups.has(group) || action==='style-toggle' && premiumSwitches.has(value))) {
    premiumOnly('Эта настройка');return;
  }
  switch (action) {
    case 'track':
      if(!track)break;
      if (view.name==='search') rememberQuery();
      if (dialog.open) dialog.close();
      if (sameTrack(track,playback.current) && audio.state.mode) {togglePlay();return;}
      if(remote.id) {
        const list=playScopes[scope] || [track];
        const start=Math.max(0,list.findIndex(item=>sameTrack(item,track)));
        sendRemote({action:'play',track,queue:list.slice(start,start+60),time:0});
        break;
      }
      cancelWave();
      setQueue(track,playScopes[scope] || [track]);
      playback.fromSearch=view.name==='search';
      playback.fromCollection=!!search.collection;
      playback.context=({likes:'Любимые',history:'История',search:'Поиск',library:'Медиатека',
        playlist:data.playlists.find(p=>p.id===view.playlist)?.name||'Плейлист'})[view.name]||'';
      startTrack(track);
      break;
    case 'track-menu': trackMenu(track,playlist);break;
    case 'retry-downloads':
      if(!offlineMode && downloadReport)downloadToDevice([...downloadReport.failed.map(item=>item.track),...downloadReport.pending]);
      break;
    case 'download-track':
      if(track && !offlineMode){if(dialog.open)dialog.close();downloadToDevice([track]);}
      break;
    case 'download-collection':
      if(!offlineMode)downloadToDevice(view.name==='likes' && !control.dataset.playlist?data.likes:menuPlaylist(control)?.tracks||[]);
      break;
    case 'cancel-download':downloadBatch?.controller.abort();break;
    case 'retry-online':
      if(window.seeleDesktop)window.seeleDesktop.screen('retry');
      else window.SeeleNative?.retry?.();
      break;
    case 'page-menu':pageMenu();break;
    case 'toggle-auto-download': {
      autoDownloads.toggle();
      const menu=dialog.querySelector('.page-menu');
      if(menu){menu.innerHTML=pageMenuRows();menu.querySelector('[role="switch"]')?.focus();}
      renderCurrentPage();
      break;
    }
    case 'lyrics': if(!id && playback.current)openNow();else openLyrics(track,!id);break;
    case 'wave-toggle':startWave();break;
    case 'tune-wave':tuneWave();break;
    case 'wave-mode':if (Object.hasOwn(waveModes,value)) startWave(value);break;
    case 'wave-from-track':
      if(track){dialog.close();go('wave');startWave('track',track);}
      break;
    case 'reset-visual':visualRotation.reset();toast('Исходный угол восстановлен');break;
    case 'phone-player': {
      if(playback.current){openNow();break;}
      const expanded=document.documentElement.dataset.playerExpanded!=='yes';
      document.documentElement.dataset.playerExpanded=expanded?'yes':'no';
      control.setAttribute('aria-expanded',String(expanded));
      control.setAttribute('aria-label',expanded?'Свернуть плеер':'Развернуть плеер');
      break;
    }
    case 'play-toggle':togglePlay();break;
    case 'close-browser-youtube':stopPlayback({keepControls:true});break;
    case 'pop-out-youtube':
      audio.popOutVideo()?.catch(()=>toast('Не удалось открыть YouTube в отдельном окне.'));
      break;
    case 'like':liked(track);break;
    case 'dislike':dislike();break;
    case 'previous':
    case 'previous-played':advance(-1);break;
    case 'next':advance(1);break;
    case 'shuffle':
      if(playback.likedShuffle){setQueue(playback.current,data.likes);data.shuffle=false;}
      else data.shuffle=!data.shuffle;
      playback.randomNext=null;
      save(data);refreshPreparedQueue();refreshPlayer();break;
    case 'shuffle-likes':playShuffledLikes();break;
    case 'like-files':$('#likes-files').click();break;
    case 'add-files':$('#files-input')?.click();break;
    case 'play-files':
    case 'shuffle-files': {
      const list=action==='shuffle-files'?[...localFiles].sort(()=>Math.random()-.5):localFiles;
      if(!list.length)break;
      cancelWave();setQueue(list[0],list);startTrack(list[0]);
      break;
    }
    case 'remove-downloads':pickDownloads();break;
    case 'remove-file': {
      if(!track)break;
      if(!confirm('Удалить файл с этого устройства?'))break;
      if(dialog.open)dialog.close();
      removeFile(track.id).then(()=>{
        if(track.id.startsWith('file:download:'))autoDownloads.skip(track.id.slice('file:download:'.length));
        toast('Файл удалён с устройства');if(view.name==='files')renderFiles();
      }).catch(()=>toast('Не удалось удалить файл'));
      break;
    }
    case 'reorder-likes': {
      if(data.likes.length<2)break;
      const list=[...data.likes];
      for(let i=list.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[list[i],list[j]]=[list[j],list[i]];}
      data.likes=list;
      save(data);
      likesSync.reorder();
      renderCurrentPage();
      toast('Лайки перемешаны');
      break;
    }
    case 'repeat':
      if(playback.likedShuffle){setQueue(playback.current,data.likes);data.repeat=true;}
      else data.repeat=!data.repeat;
      save(data);refreshPreparedQueue();refreshPlayer();break;
    case 'mute':audio.unlock();setVolume(data.volume ? 0 : volumeBeforeMute);break;
    case 'wave-filter':
      if (multiWave.includes(group)) {
        data.wave.picks ||= {};
        const picks = data.wave.picks[group] ||= [data.wave[group]];
        if (picks.includes(value)) {
          if (picks.length === 1) {toast('Оставь хотя бы один вариант');break;}
          picks.splice(picks.indexOf(value),1);
        } else picks.push(value);
        data.wave[group] = picks[0]; // первый выбранный — для старых частей кода, которым нужен один вариант
        save(data);refreshControls();
      } else {
        if (data.wave[group] === value) break;
        data.wave[group] = value;save(data);refreshControls();
      }
      if (playback.wave) {
        refreshWaveQueue();
        if (playback.loading) {playback.controller?.abort();replenish();}
        else prepareUpcomingWave();
        toast('Настройки применены к следующим трекам');
      }
      break;
    case 'library-filter':view.localSource=value;renderPage();break;
    case 'library-tab':view.libraryTab=value;renderLibrary();break;
    case 'library-sort':view.librarySort=!view.librarySort;renderLibrary();break;
    case 'library-query':
      view.libraryFilter=!view.libraryFilter;
      if(!view.libraryFilter)view.localQuery='';
      renderLibrary();$('#phone-library-query')?.focus();break;
    case 'library-add':
      modal('Добавить в медиатеку','<div class="dialog-list">'+btn('Новый плейлист','new-playlist','plus')+
        btn('Лайкнуть по ссылке','bulk','heart')+btn('Перенести музыку','import','download')+
        (!offlineMode?btn('Опубликовать трек','upload-own-track','audio')+btn('Мои публикации','my-uploads','folder'):'')+'</div>');break;
    case 'library-group':{
      if(group==='albums' || group==='artists')openLibraryGroup(group,value);
      break;
    }
    case 'back-library':go(view.groupBack || 'library');break;
    case 'search-type':
      clearTimeout(search.timer);
      if(!Object.hasOwn(searchTypes,value))break;
      search.type=value;
      search.collection=null;
      updateSectionUrl('search');
      searchInput.blur();
      if(search.query || data.source==='seele')runSearch(search.query);else renderPage();
      page.querySelector('[data-action="search-type"][aria-pressed="true"]')?.scrollIntoView({block:'nearest',inline:'nearest'});
      break;
    case 'search-entity':{
      const item=visibleSearchEntities.get(value);
      if(!item)break;
      rememberQuery();
      if(item.platform==='local'){go('playlist',item.localId);break;}
      if(item.platform==='seele'){go('published-playlist',item.id.slice('seele-playlist:'.length));break;}
      showSearchEntity(item,true);
      break;
    }
    case 'search-back':
      search.controller?.abort();search.collection=null;searchBusy=false;search.status='';searchFailed=false;
      updateSectionUrl('search');
      search.tracks=search.results.tracks;renderPage();break;
    case 'search-more':
      search.shown+=30;renderPage();break;
    case 'search-retry':runSearch(searchInput.value);break;
    case 'community-more':communityLimit+=200;showCommunityRows();break;
    case 'library-more':libraryLimit+=200;libraryResults();break;
    case 'fold-list':
      if(view.name==='search'){search.shown=30;renderPage();}
      else if(view.name==='published-playlist'){communityLimit=200;showCommunityRows();}else {libraryLimit=200;libraryResults();}
      window.scrollTo(0,0);break;
    case 'dns-copy':
      try {await navigator.clipboard.writeText(DNS_DOH);toast('Адрес DNS скопирован: '+DNS_DOH);}
      catch {modal('Адрес DNS','<textarea class="field" readonly>'+esc(DNS_DOH)+'</textarea>');}
      break;
    case 'dns-android':
      try {window.SeeleNative.openDnsSettings(DNS_HOST);toast('Скопировано: '+DNS_HOST+'. Вставь в «Частный DNS» → «Имя хоста».');}
      catch {toast('Не удалось открыть настройки. Открой вручную: Настройки → Сеть → Частный DNS → '+DNS_HOST);}
      break;
    case 'dns-win-on':location.href='seele://dns/on';break;
    case 'dns-win-off':location.href='seele://dns/off';break;
    case 'search-recall': {
      const query=data.recentSearches[Number(value)];
      if(query){searchInput.value=query;rememberQuery(query);runSearch(query);updateSectionUrl('search');}
      break;
    }
    case 'search-remove':
      data.recentSearches.splice(Number(value),1);save(data);renderPage();break;
    case 'search-clear':
      data.recentSearches=[];save(data);renderPage();break;
    case 'phone-album':{
      const album=phoneFeed.albums[Number(value)];
      const link=readLink(album?.url||'');
      if(link?.type==='album')openLibraryRelease(link,album.title);
      break;
    }
    case 'bulk':openBulk();break;
    case 'bulk-confirm':
      if (bulkResult?.tracks.length) {
        const list=bulkResult.tracks;bulkResult=null;dialog.close();go('likes');addLikes(list);
      }
      break;
    case 'toggle-collection-likes': {
      const tracks=control.dataset.playlist?menuPlaylist(control)?.tracks||[]:view.name==='search'?search.tracks:
        view.name==='published-playlist'?communityPageTracks:menuPlaylist(control)?.tracks||[];
      if(control.getAttribute('aria-pressed')==='true') {
        if(!window.confirm('Убрать из «Моих лайков» все треки этого списка?'))break;
        const keys=new Set(visibleTracks(tracks).map(trackKey));
        data.likes=data.likes.filter(track=>!keys.has(trackKey(track)));
        refreshWaveQueue();saveLikes();refreshNav();renderTaste();refreshPlayer();
        toast('Лайки с треков сняты');
      } else addLikes(tracks);
      renderPage();
      break;
    }
    case 'toggle-playlist-like': {
      const item=view.name==='published-playlist'?communityPagePlaylist:view.name==='search'?search.collection:null;
      if(!item?.url)break;
      const liked=data.likedPlaylists.some(entry=>entry.url===item.url);
      if(liked) {
        data.likedPlaylists=data.likedPlaylists.filter(entry=>entry.url!==item.url);
        removePlaylistCover(item.url).catch(()=>{});
      } else {
        data.likedPlaylists.unshift({url:item.url,name:item.title||item.name||'Плейлист'});
        const evicted=data.likedPlaylists.length>150?data.likedPlaylists.pop():null;
        if(evicted)removePlaylistCover(evicted.url).catch(()=>{});
      }
      save(data);
      control.outerHTML=playlistLikeButton(item.url);
      page.querySelector('[data-action="toggle-playlist-like"]')?.focus({preventScroll:true});
      toast(liked?'Лайк с плейлиста снят':'Плейлист добавлен в лайки');
      break;
    }
    case 'edit-playlist-cover':editOwnPlaylistCover(menuPlaylist(control));break;
    case 'edit-liked-playlist-cover':editLikedPlaylistCover(value);break;
    case 'open-liked-playlist': {
      if(!data.likedPlaylists.some(item=>item.url===value))break;
      const publication=playerRoute(value);
      if(publication?.name==='published-playlist')go(publication.name,publication.id);
      else {
        const link=readLink(value);
        if(link?.type==='playlist')showSearchEntity(link);
      }
      break;
    }
    case 'delete-playlist':deletePlaylist(control.dataset.playlist);break;
    case 'play-local-collection':playCollection(menuPlaylist(control)?.tracks || []);break;
    case 'play-search-collection':playCollection(search.tracks,true);break;
    case 'show-likes':go('likes');break;
    case 'account':openAccount();break;
    case 'account-logout':signOutMember(control);break;
    case 'sync-likes':likesSync.refresh();playlistSync.refresh();break;
    case 'import':openImport();break;
    case 'new-playlist':newPlaylist();break;
    case 'upload-own-track':if(!offlineMode)openTrackUpload();break;
    case 'upload-premium':if(dialog.open)dialog.close();go('premium');break;
    case 'my-uploads':if(dialog.open)dialog.close();go('uploads');break;
    case 'toggle-community-section': {
      if(!Object.hasOwn(data.communityCollapsed,value))break;
      const collapsed=data.communityCollapsed[value]=!data.communityCollapsed[value];
      control.setAttribute('aria-expanded',String(!collapsed));
      document.getElementById(control.getAttribute('aria-controls')).hidden=collapsed;
      save(data);
      break;
    }
    case 'browse-community':
      data.source='seele';$('#source').value='seele';phoneSource();
      search.type=['tracks','playlists'].includes(value)?value:'all';
      searchInput.value='';resetSearch('');go('search');runSearch('');
      break;
    case 'play-public-tracks':playCollection(communityPageTracks);break;
    case 'download-public-tracks':downloadToDevice(communityPageTracks);break;
    case 'view-published-track':
      if(track?.platform==='seele'){if(dialog.open)dialog.close();go('published-track',track.id.slice(6));}
      break;
    case 'edit-community-cover':if(track?.platform==='seele' && track.own)editCommunityCover(track);break;
    case 'unpublish-playlist':unpublishPlaylist(menuPlaylist(control));break;
    case 'view-published-playlist': {
      const current=menuPlaylist(control);
      if(current?.publicId)go('published-playlist',current.publicId);
      break;
    }
    case 'playlist-from-likes': {
      const current=menuPlaylist(control);
      if(current)pickLikes(current);
      break;
    }
    case 'publish-playlist': {
      const current=menuPlaylist(control);
      if(current && !offlineMode)publishLocalPlaylist(current);
      break;
    }
    case 'copy-public-link':
      try {await navigator.clipboard.writeText(location.href);toast('Ссылка скопирована');}
      catch {modal('Ссылка','<textarea class="field" readonly>'+esc(location.href)+'</textarea>');}
      break;
    case 'unpublish-community': {
      if(!window.confirm('Снять публикацию с общего доступа?'))break;
      const playlist=view.name==='published-playlist';
      const key=id?track?.id.slice(6):view.playlist;
      if(!key)break;
      try {
        await communityRequest((playlist?'playlists/':'tracks/')+encodeURIComponent(key),{method:'DELETE'});
        if(playlist) {
          const local=data.playlists.find(item=>item.publicId===key);
          if(local){local.published=false;save(data);}
        }
        go(playlist?'library':'uploads');toast('Публикация снята');
      } catch {toast('Не удалось снять публикацию.');}
      break;
    }
    case 'room-add-all': {
      const tracks=view.name==='likes'?data.likes:view.name==='playlist'?data.playlists.find(item=>item.id===view.playlist)?.tracks:
        view.name==='published-playlist'||view.name==='uploads'?communityPageTracks:view.name==='search'?search.tracks:null;
      if(tracks?.length)rooms.addTracks(visibleTracks(tracks));
      break;
    }
    case 'add-collection-to-playlist': {
      if(view.name==='search' && search.collection)playlistSheet(search.tracks,search.collection.name,true);
      if(view.name==='published-playlist' && communityPagePlaylist)playlistSheet(communityPageTracks,communityPagePlaylist.title,true);
      break;
    }
    case 'playlist-remove': {
      const target = data.playlists.find(p => p.id === playlist);
      if (target) target.tracks = target.tracks.filter(t => !sameTrack(t,track));
      save(data);dialog.close();renderCurrentPage();toast('Трек убран из плейлиста');break;
    }
    case 'copy-playlist': {
      const list = visibleTracks(menuPlaylist(control)?.tracks || []);
      try {await navigator.clipboard.writeText(list.map(trackQuery).join('\n'));toast('Список скопирован');}
      catch {modal('Список треков','<textarea class="field" readonly>' + esc(list.map(trackQuery).join('\n')) + '</textarea>');}
      break;
    }
    case 'queue':queueDialog();break;
    case 'room-add':
      dialog.close();
      if(!track)break;
      if(rooms.active())rooms.addTracks([track]);
      else {rooms.openRoom();toast('Сначала создай комнату или зайди в неё');}
      break;
    case 'queue-add':
      dialog.close();
      if(!track)break;
      if(sameTrack(track,playback.current)){toast('Этот трек уже играет');break;}
      playback.upNext=[...playback.upNext.filter(item=>!sameTrack(item,track)),track];
      placeUpNext();clearWarmWave();refreshPreparedQueue();refreshPlayer();
      toast(playback.upNext.length>1?'Трек в очереди':'Сыграет следующим');break;
    case 'eq-toggle':data.eqEnabled=!data.eqEnabled;save(data);soundUI();audio.settings(data);break;
    case 'eq-preset':data.bands=presets[value].slice();data.eqEnabled=true;save(data);soundUI();audio.settings(data);break;
    case 'mix-toggle':
      if(!listener.authorized() && !await verifyPlaybackAccess())break;
      data.mixer[value].on=!data.mixer[value].on;save(data);soundUI();audio.settings(data);audio.unlock();break;
    case 'theme':
      if (themes[value] && !themes[value].free && !premiumActive) {premiumOnly('Этот акцент');break;}
      if (Object.hasOwn(themes,value)) {data.style.accent='';data.theme=value;updateDesign(control);}
      break;
    case 'visual':
      if (Object.hasOwn(visualNames,value)) {data.visual=value;updateDesign(control);}
      break;
    case 'style-option':
      if (!Object.hasOwn(styleChoices[group] || {},value)) break;
      if(value==='custom' && group==='background' && !premiumActive){premiumOnly('Своя картинка фона');break;}
      if(value==='custom' && group==='background' && !data.style.wallpaper){$('#wallpaper-file').click();break;}
      if(value==='custom' && group==='background' && data.style.background!=='custom'){showOwnWallpaper();updateDesign(control);break;}
      data.style[group]=value;
      if(group==='background')showChosenBackground(true);
      updateDesign(control);break;
    case 'style-toggle':data.style[value]=!data.style[value];updateDesign(control);break;
    case 'lite-mode': {
      const enabled=!liteMode();
      setLiteMode(enabled);
      control.setAttribute('aria-checked',String(enabled));
      control.querySelector('.toggle')?.classList.toggle('on',enabled);
      break;
    }
    case 'winter-preference': {
      const enabled=!winterPreference();
      setWinterPreference(enabled);
      control.setAttribute('aria-checked',String(enabled));
      control.querySelector('.toggle').classList.toggle('on',enabled);
      break;
    }
    case 'winter-trees':
      control.classList.remove('celebrate');
      void control.offsetWidth;
      control.classList.add('celebrate');
      playWinterChime();
      break;
    case 'year-review':yearReview.openYear(Number(id)).catch(()=>toast('Не удалось открыть итоги. Попробуй ещё раз.'));break;
    case 'shop':shop.open(id,control.dataset.person);break;
    case 'open-premium':go('premium');break;
    case 'visual-color':data.style.visualColor=value;updateDesign(control);break;
    case 'scroll-paint':page.querySelector('#studio-paint-block')?.scrollIntoView({behavior:'smooth',block:'start'});break;
    case 'player-color': {
      if(!premiumActive){toast('Цвет плеера доступен с Seele Premium');go('premium');break;}
      const [first,second]=value.split(',');
      data.style.playerColor=first;data.style.playerColor2=second;updateDesign(control);break;
    }
    case 'paint-preset': {
      if(!premiumActive){toast('Перекраска доступна с Seele Premium');go('premium');break;}
      const preset=paintPresets[Number(value)];
      if(!preset)break;
      paintKeys.forEach((key,index)=>{data.style[key]=preset[index+1];});
      data.style.paintOn=true;updateDesign(control);break;
    }
    case 'paint-reset':data.style.paintOn=false;updateDesign(control);break;
    case 'player-color-reset':data.style.playerColor='';data.style.playerColor2='';data.style.playerGlow=false;updateDesign(control);break;
    case 'look':
      if (looks[value]) applyLook(looks[value],control);
      break;
    case 'save-look':saveLook();break;
    case 'load-look': {
      const preset=data.style.presets[Number(value)];
      if(preset)applyLook({...preset,style:preset.config},control);
      break;
    }
    case 'delete-look':
      if(data.style.presets[Number(value)]){data.style.presets.splice(Number(value),1);updateDesign();}
      break;
    case 'wallpaper':if(!premiumActive){premiumOnly('Своя картинка фона');break;}$('#wallpaper-file').click();break;
    case 'sound':focusSound();break;
    case 'shortcuts':shortcuts();break;
    case 'vibe':showVibe();break;
    case 'legal':showLegal(id==='privacy'?'privacy':'terms');break;
    case 'close-vibe':hideVibe();break;
    case 'close-now':closeNow();break;
    case 'now-lyrics': {
      const lyricsMode=nowView.dataset.mode!=='lyrics';
      nowView.dataset.mode=lyricsMode?'lyrics':'cover';
      $('#now-text-toggle').setAttribute('aria-pressed',String(lyricsMode));
      break;
    }
    case 'now-sound':closeNow();focusSound();break;
    case 'sheet-like': {
      if(!track)break;
      liked(track);
      const on=likeIndex(track)>=0;
      control.classList.toggle('active',on);control.setAttribute('aria-pressed',String(on));
      break;
    }
    case 'sheet-playlists':if(track)playlistSheet([track],[track.title,track.artist].filter(Boolean).join(' · '));break;
    case 'sheet-share':if(track)shareTrack(track);break;
    case 'track-author':if(track)openTrackAuthor(track.id.slice(6));break;
    case 'sheet-artist':
      openArtist(track);break;
    case 'artist-bio':
      if(search.collection){search.collection.bioOpen=!search.collection.bioOpen;showArtistAbout(search.collection);
        const about=$('#artist-about');if(!search.collection.bioOpen && about?.getBoundingClientRect().top<0)about.scrollIntoView({block:'start'});}
      break;
    case 'sheet-sound':dialog.close();closeNow();if($('#sound-panel').hidden)focusSound();break;
    case 'track-move':if(track)moveMenu(track);break;
    case 'sheet-sleep':sleepSheet();break;
    case 'sheet-devices':devicesSheet();break;
    case 'device-pick':pickDevice(value);break;
    case 'device-rename': {
      const next=prompt('Название этого устройства',devices.name());
      if(next!==null){devices.rename(next);dialog.close();toast('Устройство переименовано');}
      break;
    }
    case 'remote-toggle':sendRemote({action:remote.state?.playing?'pause':'resume'});break;
    case 'remote-next':sendRemote({action:'next'});break;
    case 'remote-previous':sendRemote({action:'previous'});break;
    case 'remote-here':pickDevice(devices.id());break;
    case 'sheet-pin': {
      if(!track)break;
      control.disabled=true;
      try {
        const pinned=await listenerViews.pinTrack(track);
        toast(pinned?'Трек закреплён в профиле':'Трек убран из профиля');
        dialog.close();
        if(view.name==='profile')renderPage();
      } catch {toast('Не удалось обновить профиль');control.disabled=false;}
      break;
    }
    case 'sleep-set':setSleep(+value);dialog.close();break;
    case 'sheet-reject':
      if(!track)break;
      dialog.close();
      if(sameTrack(track,playback.current) && playback.wave){dislike();break;}
      rejectTrack(track);toast('Трек не попадётся в подборках');
      break;
    case 'open-now':openNow();break;
    case 'close-dialog':dialog.close();break;
    case 'export':exportBackup();break;
    case 'restore':$('#backup-file').click();break;
  }
});
document.addEventListener('input',event => {
  const el = event.target;
  if (el.dataset?.paint && paintKeys.includes(el.dataset.paint)) {
    if(!premiumActive)return;
    data.style[el.dataset.paint]=el.value;
    if(!data.style.paintOn){data.style.paintOn=true;const toggle=page.querySelector('[data-action="style-toggle"][data-value="paintOn"]');
      toggle?.setAttribute('aria-checked','true');toggle?.querySelector('.toggle')?.classList.add('on');}
    theme();save(data);
    page.querySelectorAll('.paint-preset').forEach(button=>button.classList.remove('active'));
    return;
  }
  if (el.id === 'player-c1' || el.id === 'player-c2') {
    if(!premiumActive)return;
    data.style.playerColor=$('#player-c1').value;data.style.playerColor2=$('#player-c2').value;
    theme();save(data);
    page.querySelectorAll('[data-action="player-color"]').forEach(button=>button.classList.remove('active'));
    return;
  }
  if (el.id === 'visual-color') {
    if(!premiumActive){premiumOnly('Цвет визуализатора');return;}
    data.style.visualColor=el.value;save(data);
    page.querySelectorAll('[data-action="visual-color"]').forEach(button=>button.classList.remove('active'));
    return;
  }
  if (el.id === 'custom-accent' && !premiumActive) {el.value=data.style.accent||themes[data.theme].accent;premiumOnly('Свой цвет');return;}
  if (el.id === 'custom-accent') {
    data.style.accent=el.value;
    theme();save(data);
    page.querySelectorAll('[data-action="theme"]').forEach(button=>{
      button.setAttribute('aria-pressed','false');button.classList.remove('active');
    });
    return;
  }
  if (el.type !== 'range') return;
  const value = Number(el.value);
  if (el.id === 'seek' || el.id === 'now-seek') {
    if(appleMobile) {
      seekGesture||={input:el,epoch:audio.state.epoch,track:playback.current?.id};
      refreshPlayer();
    } else seekCurrent(value/1000*seekableDuration());
  } else if (el.id === 'volume' || el.id === 'now-volume') setVolume(value);
  else if (el.id === 'crossfade') {
    data.crossfade=value;
    audio.settings(data);
    crossfadeUI();
    save(data);
  }
  else if (el.id === 'taste-affinity') {
    range(el);
    el.previousElementSibling.textContent=value+'%';
  } else if (el.dataset.styleRange) {
    const key=el.dataset.styleRange;
    if(premiumRanges.has(key) && !premiumActive){el.value=data.style[key];premiumOnly('Эта настройка');return;}
    data.style[key]=value;
    range(el,(value-Number(el.min))/(Number(el.max)-Number(el.min))*100);
    el.previousElementSibling.textContent=value+(key==='blur'||key==='glassBlur'?' px':'%');
    theme();save(data);
  } else if (el.id === 'radius') {
    data.radius = value;
    range(el,value/28*100);
    theme();$('#radius-label').textContent = value + ' px';save(data);
  } else if (Object.hasOwn(el.dataset,'band')) {
    data.bands[el.dataset.band] = value;
    audio.settings(data);save(data);soundUI();
  } else if (el.dataset.mix) {
    data.mixer[el.dataset.mix].level = value;
    audio.settings(data);save(data);range(el);
  }
});
function finishSeek(input) {
  const gesture=seekGesture;
  if(gesture?.input!==input)return;
  seekGesture=null;
  if(audio.state.epoch!==gesture.epoch || playback.current?.id!==gesture.track)return;
  seekCurrent(Number(input.value)/1000*seekableDuration());
}
function positionSeekPointer(event) {
  const gesture=seekGesture;
  if(gesture?.pointer!==event.pointerId)return;
  const {input}=gesture;
  const rect=input.getBoundingClientRect();
  if(rect.width>0)input.value=Math.round(Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width))*1000);
  refreshPlayer();
}
document.addEventListener('pointerdown',event=>{
  const input=event.target;
  if(!appleMobile || !event.isPrimary || event.button!==0 ||
    !['seek','now-seek'].includes(input.id) || input.disabled)return;
  event.preventDefault();
  input.setPointerCapture(event.pointerId);
  seekGesture={input,epoch:audio.state.epoch,track:playback.current?.id,pointer:event.pointerId};
  positionSeekPointer(event);
});
document.addEventListener('pointermove',positionSeekPointer);

function installPauseEyes() {
  const eyes=$$('#play-main > span, #now-play > span, #vibe-view .play-main > span');
  const motion=window.matchMedia('(prefers-reduced-motion: no-preference)');
  let frame=0, pointer=null;

  function centerEyes() {
    pointer=null;
    if(frame)cancelAnimationFrame(frame);
    frame=0;
    for(const eye of eyes) {
      eye.style.removeProperty('--pause-look-x');
      eye.style.removeProperty('--pause-look-y');
    }
  }

  function moveEyes() {
    frame=0;
    if(!pointer)return;
    const positions=eyes.filter(eye=>eye.dataset.i==='pause').map(eye=>[eye,eye.parentElement.getBoundingClientRect()]);
    for(const [eye,rect] of positions) {
      if(!rect.width || !rect.height)continue;
      const x=pointer.x-(rect.left+rect.width/2);
      const y=pointer.y-(rect.top+rect.height/2);
      const scale=Math.min(4,rect.width*.12)/(Math.hypot(x,y)+20);
      eye.style.setProperty('--pause-look-x',(x*scale).toFixed(2)+'px');
      eye.style.setProperty('--pause-look-y',(y*scale).toFixed(2)+'px');
    }
  }

  document.addEventListener('pointermove',event=>{
    if(event.pointerType!=='mouse' || !motion.matches || !eyes.some(eye=>eye.dataset.i==='pause'))return;
    pointer={x:event.clientX,y:event.clientY};
    if(!frame)frame=requestAnimationFrame(moveEyes);
  },{passive:true});
  document.documentElement.addEventListener('pointerleave',centerEyes);
  window.addEventListener('blur',centerEyes);
  motion.addEventListener('change',centerEyes);
}
installPauseEyes();

document.addEventListener('change',event=>{
  const input=event.target;
  if(seekGesture?.input===input) {
    if(seekGesture.pointer===undefined)finishSeek(input);
    return;
  }
  if(appleMobile && ['seek','now-seek'].includes(input.id) && !input.disabled) {
    seekCurrent(Number(input.value)/1000*seekableDuration());
    return;
  }
  if(input.id!=='taste-affinity' || data.wave.affinity===Number(input.value))return;
  data.wave.affinity=Number(input.value);
  save(data);
  refreshWaveQueue();
  if(!playback.wave)return;
  if(playback.loading) {
    playback.controller?.abort();
    replenish(playback.automatic);
  } else prepareUpcomingWave();
});
document.addEventListener('pointerup',event=>{
  if(seekGesture?.pointer!==event.pointerId)return;
  positionSeekPointer(event);
  finishSeek(event.target);
});
document.addEventListener('pointercancel',event=>{
  if(seekGesture?.input!==event.target)return;
  seekGesture=null;
  refreshPlayer();
});
// Escape закрывает то, что открыто сверху, по одному за нажатие. Обычные окна (dialog) браузер закрывает сам.
// Если сверху ничего не открыто, из любого раздела возвращает на «Мою волну».
const textFields='textarea,[contenteditable],input:not([type=range],[type=checkbox],[type=radio],[type=color],[type=file],[type=button],[type=submit])';
function escapeKey(target) {
  if (dialog.open || document.querySelector('dialog.year-review,dialog.year-ask')) return false;
  if (!$('#vibe-view').hidden) hideVibe();
  else if (rooms.opened()) {if(!rooms.dismiss())rooms.close();}
  else if (!nowView.hidden) closeNow();
  else if (!$('#sound-panel').hidden) focusSound();
  else if (view.name === 'wave' && !$('#wave-settings').hidden) tuneWave();
  else if (view.name !== 'wave') {
    // Во время ввода текста первое нажатие только убирает курсор, чтобы не потерять написанное. Из поиска выходим сразу.
    if (target.matches?.(textFields) && target.type !== 'search') target.blur();
    else {target.blur?.();go('wave');}
  } else return false;
  return true;
}
// После клика мышью кнопка остаётся «выбранной», и пробел нажимал её снова вместо паузы. Поэтому после мыши пробел
// всегда управляет музыкой, а кнопки нажимает, только если до них дошли клавишей Tab. Набор текста не трогаем.
// По этой же отметке motion.css показывает обводку выбранной кнопки: только тем, кто ходит по кнопкам через Tab.
let tabbing=false;
function setTabbing(value) {tabbing=value;document.documentElement.toggleAttribute('data-tabbing',value);}
window.addEventListener('pointerdown',()=>setTabbing(false),true);
window.addEventListener('keydown',event=>{
  if(event.key==='Escape' && cancelSorting()){event.preventDefault();event.stopPropagation();return;}
  if(event.key==='Tab')setTabbing(true);
  if(tabbing || event.isComposing || event.altKey || event.metaKey || event.ctrlKey || event.target.closest?.(textFields))return;
  if(event.code==='Space') {
    event.preventDefault();event.stopPropagation();
    event.target.blur?.();
    if(!event.repeat)togglePlay();
  } else if(event.key==='Escape' && !event.repeat && escapeKey(event.target)) {
    event.preventDefault();event.stopPropagation();
  }
},true);
// Firefox нажимает кнопку, когда пробел отпускают.
window.addEventListener('keyup',event=>{
  if(event.code==='Space' && !tabbing && !event.target.closest?.(textFields))event.preventDefault();
},true);
document.addEventListener('keydown',event => {
  if (event.key === 'Escape' && !event.isComposing) {
    if (!event.repeat && !event.defaultPrevented && escapeKey(event.target)) event.preventDefault();
    return;
  }
  if (event.code === 'KeyK' && (event.ctrlKey || event.metaKey) && !dialog.open) {
    event.preventDefault();hideVibe();go('search','',true);return;
  }
  if (dialog.open || event.altKey || event.metaKey || event.ctrlKey || event.target.closest?.('input,select,textarea,[contenteditable]') || (event.code === 'Space' && event.target.closest?.('button,a'))) return;
  const action = {
    Space:togglePlay,ArrowLeft:()=>audio.seek(audio.state.time-5),ArrowRight:()=>audio.seek(audio.state.time+5),
    ArrowUp:()=>setVolume(data.volume+5),ArrowDown:()=>setVolume(data.volume-5),KeyL:()=>liked(playback.current),KeyD:dislike
  }[event.code];
  if (action) {event.preventDefault();if (!event.repeat || event.code.startsWith('Arrow')) action();}
});
document.body.addEventListener('click',event => {if (event.target === dialog && !dialog.dataset.locked) dialog.close();});


// Плейлисты пришли с другого устройства: обновляем то, что сейчас на экране.
function playlistsChanged(ids) {
  storeData(data);
  if(ids.size===1 && ids.has(''))return; // только номер версии, на экране ничего не поменялось
  refreshNav();
  if(view.name==='library')renderLibrary();
  if(view.name!=='playlist')return;
  if(!data.playlists.some(item=>item.id===view.playlist)) {
    if(ids.has(view.playlist))go('library','',false,'replaceState');
  } else if(document.activeElement?.id==='library-input')libraryResults();
  else renderPage();
}
playlistSync=createPlaylistSync({
  list:()=>data.playlists,
  replace:playlists=>{data.playlists=playlists;},
  busy:id=>changingPlaylists.has(id),
  limit:playlistLimit,
  // Память браузера для сайта — около 5 млн знаков. Если чужой большой плейлист её переполнит, перестанут сохраняться и лайки.
  hasRoom:size=>JSON.stringify(data).length+size<4400000,
  cover:id=>playlistCoverImages.get('own:'+id)||null,
  async setCover(id,image) {
    showPlaylistCover('own:'+id,image);
    await playlistCovers.set('own:'+id,image).catch(()=>{});
    refreshNav();
    if(view.name==='library')renderLibraryCards();
    if(view.name==='playlist' && view.playlist===id)showOwnArtwork();
  },
  changed:playlistsChanged
});
const likesSync=createLikesSync({
  getLikes:()=>data.likes,
  replaceLikes(tracks) {
    const same=tracks.length===data.likes.length&&tracks.every((track,index)=>{
      const current=data.likes[index];
      return ['id','title','artist','genre','tags','album','bpm','platform','playPlatform']
        .every(field=>(track[field]||'')===(current[field]||''));
    });
    data.likes=tracks;
    save(data);
    autoDownloads.sync();
    if(!same)refreshWaveQueue();
    refreshNav();renderTaste();renderCurrentPage();refreshPlayer();
  },
  onState(next) {
    accountState=next;
    if(next.status!=='syncing')settleInitialLikes();
    if(next.status==='saved' && next.account?.id)playlistSync.start(next.account.id,loadedPlaylistCovers);
    if(next.status==='signedOut')listener.expire();
    renderAccountStatus();
  }
});
function saveLikes() {
  likesSync.observe();
  save(data);
  autoDownloads.sync();
}
function renderAccountStatus() {
  const message=$('#account-sync-status');
  if(!message)return;
  const {status,account}=accountState;
  $('#account-profile').textContent=account?.name || account?.email || (account?.admin?'Владелец':'');
  $('#account-profile').hidden=!account;
  message.textContent={
    syncing:'Синхронизируем лайки…',
    saved:'Лайки сохранены в аккаунте и доступны на другом устройстве.',
    signedOut:'Сеанс завершён. Войди в свой аккаунт, чтобы синхронизировать лайки.',
    offline:'Синхронизация временно недоступна. Изменения сохраняются в этом браузере.'
  }[status];
  $('#account-sign-in').hidden=status!=='signedOut';
  $('#account-admin').hidden=!account?.admin;
  $('#account-logout').hidden=!account;
  $('#account-sync-now').hidden=status==='signedOut';
  $('#account-sync-now').disabled=status==='syncing';
}
function openAccount() {
  modal('Аккаунт','<p>Лайки и плейлисты сохраняются в твоём аккаунте и видны на всех твоих устройствах.</p>'+
    '<p id="account-profile" hidden></p><p id="account-sync-status" role="status"></p><div class="form-actions">'+
    '<a class="primary-button" id="account-sign-in" href="/login" hidden>Войти</a>'+
    '<a class="primary-button" id="account-admin" href="/admin" hidden>Админ-панель</a>'+
    btn('Выйти','account-logout','',false,'id="account-logout" hidden')+
    btn('Синхронизировать','sync-likes','repeat',false,'id="account-sync-now"')+'</div>'+
    (offlineMode?'':'<h3>Аккаунты на этом устройстве</h3><div class="account-switcher" id="account-switcher-dialog"></div>'));
  renderAccountStatus();
  if(!offlineMode)bindAccountSwitcher($('#account-switcher-dialog'),{esc,icon,toast,beforeLeave:()=>listener.flush()});
}
async function signOutMember(button) {
  button.disabled=true;
  try {
    await listener.flush();
    const response=await fetch('/api/access/logout',{method:'POST',headers:{'Content-Type':'application/json'},
      body:'{}',credentials:'same-origin',cache:'no-store'});
    if(!response.ok)throw new Error('Sign out failed');
    const result=await response.json();
    // На устройстве был ещё один аккаунт — сервер уже переключил на него.
    if(result.switched){location.replace('/');return;}
    if(result.chatgpt)lockPlayer('/signout-with-chatgpt?return_to=%2Flogin');
    else listener.expire();
  } catch {
    toast('Не удалось выйти. Попробуй ещё раз.');
    button.disabled=false;
  }
}

document.documentElement.dataset.view='wave';
phoneViewport.addEventListener('change',()=>{refreshNav();if(view.name==='wave')loadPhoneFeed();else if(view.name==='search')renderPage();});
theme();soundUI();refreshControls();refreshNav();recents();refreshPlayer();
// Premium: own visualizer colour, otherwise the accent.
const visualRGB=()=>premiumActive && data.style.visualColor ? data.style.visualColor.slice(1).match(/../g).map(hex=>parseInt(hex,16)).join(',') : accentRGB();
// На телефоне открытое окно закрывает фигуру: не рисуем её под ним и пока окно уезжает, чтобы анимация шла ровно.
new MutationObserver(()=>document.documentElement.classList.toggle('dialog-open',dialog.open)).observe(dialog,{attributes:true,attributeFilter:['open']});
let visualPause=0;
function visualVisible() {
  if(view.name!=='wave')return false;
  if(!matchMedia('(max-width:820px)').matches)return true;
  if(dialog.open || rooms.opened() || !nowView.hidden)visualPause=performance.now()+400;
  return performance.now()>=visualPause;
}
startVisualizer({canvas:$("#visualizer"),audio,data,visible:visualVisible,color:visualRGB});
watchSpeed(()=>toast('Включили облегчённый режим, чтобы Seele не тормозил. Выключить: Настройки, «Облегчённый режим».'));
if(!offlineMode) {
  likesSync.start();
  watchWinterTheme();
  autoDownloads.sync();
  window.addEventListener('online',()=>{
    autoDownloads.sync();
    if(view.name==='wave')loadCommunityFeed();
  });
  window.addEventListener('offline',()=>{
    autoDownloads.pause();
    if((window.seeleDesktop || window.SeeleNative) && view.name!=='files')go('files');
  });
  listener.start();
  devices.start();
  rooms.start();
}
restoreSession();
window.addEventListener('pagehide',()=>rememberSession(audio.state,true));
document.addEventListener('visibilitychange',()=>{if(document.hidden)rememberSession(audio.state,true);});
androidAudio.onControl(onAndroidControl);
androidAudio.onReady(()=>{androidMirrorKey='';refreshPlayer();});
const returnView=languageReturnView();
if(useSectionUrls && (location.pathname!=='/' || !returnView))openSectionFromUrl();
else if(returnView)go(returnView);
else if(view.name==='wave')loadCommunityFeed();
if(useSectionUrls)window.addEventListener('popstate',openSectionFromUrl);
// Back from Stripe checkout.
{
  const params=new URLSearchParams(location.search);
  const shopReturn=params.get('shop'), paid=params.get('session_id');
  if(shopReturn) {
    params.delete('shop');params.delete('session_id');
    history.replaceState(history.state,'',location.pathname+(params.size?'?'+params:'')+location.hash);
    if(shopReturn==='cancel')toast('Оплата отменена — деньги не списаны');
    else if(paid)shop.returned(paid);
  }
  const premiumReturn=params.get('premium');
  if(premiumReturn) {
    params.delete('premium');
    history.replaceState(history.state,'',location.pathname+(params.size?'?'+params:'')+location.hash);
    go('premium',premiumReturn==='success'?'returned':'');
    if(premiumReturn==='cancel')toast('Оплата отменена — деньги не списаны');
  }
}
$$('[data-track-swipe]').forEach(element=>bindTrackSwipe(element,async direction=>{
  playback.swipeDirection=direction;
  try {await advance(-direction);}
  finally {playback.swipeDirection=0;}
}));
if(mediaSession) {
  const handlers={
    play:()=>{
      if(playback.loading)return;
      if(audio.state.mode)audio.resume();
      else togglePlay();
    },
    pause:()=>{if(playback.loading)stopPlayback();else audio.pause();},
    nexttrack:()=>advance(1,{automatic:document.hidden || !appleMobile,mediaControl:true}),
    previoustrack:()=>advance(-1,{automatic:document.hidden || !appleMobile,mediaControl:true}),
    seekto:({seekTime})=>seekCurrent(seekTime)
  };
  if(!appleMobile) {
    handlers.seekbackward=({seekOffset=10})=>seekCurrent(audio.state.time-seekOffset);
    handlers.seekforward=({seekOffset=10})=>seekCurrent(audio.state.time+seekOffset);
  }
  const bindMediaActions=()=>{
    for(const [action,handler] of Object.entries(handlers)) {
      try {mediaSession.setActionHandler(action,details=>{listener.touch();handler(details);});} catch {}
    }
  };
  bindMediaActions();
  if(appleMobile) {
    const restoreNativeActions=()=>{
      if(!['direct','sc-direct','local'].includes(audio.state.mode) ||
        !primaryAudio.currentSrc || primaryAudio.readyState<2 || primaryAudio.ended)return;
      // WebKit can create (or recreate) its Now Playing listener after page startup.
      bindMediaActions();
    };
    primaryAudio.addEventListener('playing',restoreNativeActions);
    document.addEventListener('visibilitychange',restoreNativeActions);
    window.addEventListener('pageshow',restoreNativeActions);
  }
}
// Приложение для Windows скачало новую версию: окно по центру, как на телефоне. «Позже» — больше не мешаем до следующего
// запуска, обновление всё равно поставится при выходе.
function offerDesktopUpdate(version) {
  if(dialog.open){dialog.addEventListener('close',()=>setTimeout(offerDesktopUpdate,400,version),{once:true});return;}
  modal('Обновление Seele готово','<div class="update-box"><span class="update-icon">'+icon('download')+'</span>'+
    '<p><b>Seele '+esc(version)+'</b><span data-update-note>Seele закроется на несколько секунд и откроется уже новым.</span></p></div>'+
    '<div class="form-actions">'+btn('Позже','close-dialog','')+'<button type="button" class="primary-button" id="install-update">Обновить сейчас</button></div>');
  dialog.classList.add('update-dialog');
  const button=$('#install-update'), note=dialog.querySelector('[data-update-note]');
  button.focus();
  button.addEventListener('click',async()=>{
    button.disabled=true;
    note.textContent='Обновляем…';
    let started=false;
    try {started=await window.seeleDesktop.installUpdate();} catch {}
    // Если всё хорошо, Seele уже закрылся и сюда не дойдёт.
    setTimeout(()=>{button.disabled=false;note.textContent='Не удалось обновить. Попробуй ещё раз.';},started?15000:0);
  });
}
// Приложение Seele для Windows: кнопки в трее управляют плеером; приложение запоминает профиль и язык,
// чтобы без интернета открыть встроенную копию плеера с настройками человека.
if(window.seeleDesktop) {
  try {
    window.seeleDesktop.setProfile(browserProfile||'',document.documentElement.lang||'ru');
    window.seeleDesktop.onCommand(name=>{
      listener.touch();
      if(name==='toggle')togglePlay();
      else if(name==='next')advance(1,{automatic:true,mediaControl:true});
      else if(name==='previous')advance(-1,{automatic:true,mediaControl:true});
    });
    window.seeleDesktop.onUpdate?.(version=>{
      // sessionStorage живёт до закрытия приложения: перезагрузка страницы окно не вернёт.
      try {
        if(sessionStorage.getItem('seele.update-offered')===version)return;
        sessionStorage.setItem('seele.update-offered',version);
      } catch {}
      offerDesktopUpdate(version);
    });
  } catch {}
}
// Приложение Android 4.0+: запоминает профиль и язык для режима без интернета.
if(typeof window.SeeleNative?.setProfile==='function' && !document.querySelector('meta[name="seele-offline"]')) {
  try {window.SeeleNative.setProfile(browserProfile||'',document.documentElement.lang||'ru');} catch {}
}
// Без интернета приложение открывает встроенную копию плеера — сразу показываем «Мои файлы».
if(document.querySelector('meta[name="seele-offline"]')) {
  go('files');
  toast('Нет интернета — играют «Мои файлы»');
}
