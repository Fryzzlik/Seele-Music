// «Комнаты»: слушать музыку вместе и переписываться.
// Сервер хранит общую очередь и решает, что играет и с какой секунды. Этот модуль показывает панель комнаты
// и подстраивает плеер под комнату через hooks из app.js (сам звук он не трогает).
import {icon, iconPaths, escape as esc} from './ui.js?v=50';
import {createChat, hueOf, continues} from './chat-32.js';
import {badge} from './premium-ui-208.js';
import {bindSheetSwipe} from './sheet-swipe.js';

Object.assign(iconPaths, {
  'room':'<path d="M4 5h16v10H9l-5 4Z"/><path d="M9 10h.01M12 10h.01M15 10h.01"/>',
  'send':'<path d="m4 12 16-8-6 16-2-7Z"/>',
  'up':'<path d="m6 15 6-6 6 6"/>',
  'down':'<path d="m6 9 6 6 6-6"/>',
  'trash':'<path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  'user-plus':'<circle cx="9" cy="8" r="3.5"/><path d="M2 21v-2a7 7 0 0 1 12-4.9M19 14v6m-3-3h6"/>',
});

const ROOM_KEY = 'seele-room', RECENT_KEY = 'seele-rooms-recent';
const read = key => { try { return localStorage.getItem(key) || ''; } catch { return ''; } };
const write = (key, value) => { try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch {} };
const codePattern = /^[a-z2-9]{8}$/;
const QUEUE_LIMIT = 300; // столько же, сколько на сервере
// Готовый форматировщик в десятки раз быстрее, чем toLocaleTimeString для каждого сообщения.
const clock = new Intl.DateTimeFormat('ru-RU', {hour: '2-digit', minute: '2-digit'});
const timeOf = at => { try { return clock.format(new Date(at)); } catch { return ''; } };
const minutes = value => {
  if (!Number.isFinite(value) || value <= 0) return '';
  const total = Math.round(value);
  return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
};
const errors = {
  not_allowed: 'Это может только ведущий',
  slow_down: 'Не так быстро',
  queue_full: 'Очередь комнаты заполнена',
  bad_track: 'Этот трек нельзя добавить в комнату',
};

export function createRooms(hooks) {
  let socket = null, retry = 0, retryTimer = 0, pingTimer = 0, syncTimer = 0;
  let code = read(ROOM_KEY);
  if (!codePattern.test(code)) code = '';
  let room = null, me = document.querySelector('meta[name="volna-profile"]')?.content || '';
  let offset = 0, chat = [], tab = 'queue', unread = 0, connected = false, failures = 0;
  let following = false, startedKey = '', startedTime = 0, resumeTries = 0, pending = null, picker = false;

  const panel = document.createElement('aside');
  panel.className = 'room-panel';
  panel.id = 'room-panel';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Комната');
  // На телефоне за панелью лежит затемнение: нажатие на него закрывает панель и не попадает на сайт под ним.
  const scrim = document.createElement('div');
  scrim.className = 'room-scrim';
  scrim.hidden = true;
  document.body.append(scrim, panel);
  // Разделы панели: комната, общий чат Seele и личные сообщения.
  let section = 'direct';
  const talk = createChat({toast: hooks.toast, changed: () => render(), visible: which => !panel.hidden && section === which,
    room: () => room ? {code: room.code, name: room.name} : null, join: next => joinInvited(next)});
  // inviting — открыт список «Позвать в комнату», created — код только что созданной здесь комнаты.
  let inviting = false, created = '';
  talk.bind(panel);
  // Пока окно держат пальцем, его не перерисовываем: иначе жест оборвётся.
  const swipe = bindSheetSwipe(panel, {scrim, bar: '.room-head,.room-sections', close: () => close(), settled: () => render()});
  // Нажали на уведомление: открываем личные сообщения.
  document.addEventListener('seele-open-direct', () => { section = 'direct'; if (panel.hidden) open(); else render(); });
  const noticed = /^#chat=(.+)$/.exec(location.hash);
  if (noticed) history.replaceState(history.state, '', location.pathname + location.search);
  const button = document.createElement('button');
  button.className = 'icon-button top-rooms';
  button.type = 'button';
  button.title = 'Общение';
  button.setAttribute('aria-label', 'Общение');
  button.innerHTML = icon('room') + '<span class="room-badge" hidden></span>';
  button.addEventListener('click', () => { if (!panel.hidden) { close(); return; } section = 'direct'; open(); });
  document.querySelector('.topbar .top-profile')?.before(button);

  // ---------- соединение ----------
  function connect() {
    if (!code || socket || typeof WebSocket !== 'function') return;
    const url = new URL('/api/rooms/socket', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    url.search = new URLSearchParams({code}).toString();
    let ws;
    try { ws = new WebSocket(url); } catch { schedule(); return; }
    socket = ws;
    ws.onopen = () => {
      retry = 0; connected = true;
      ws.send(JSON.stringify({type: 'hello'}));
      clearInterval(pingTimer);
      pingTimer = setInterval(() => { try { ws.send('ping'); } catch {} }, 45000);
      render();
    };
    ws.onmessage = event => {
      if (event.data === 'pong') return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      receive(message);
    };
    ws.onclose = event => {
      if (socket === ws) socket = null;
      connected = false;
      clearInterval(pingTimer);
      if (event.code === 4003) { forget(code); leave('Ведущий удалил тебя из комнаты'); return; }
      if (event.code === 4004) { forget(code); leave('Ведущий завершил комнату'); return; }
      if (!code) return;
      failures++;
      // Несколько неудач подряд: проверяем, жива ли комната вообще.
      if (failures >= 2) checkAlive();
      schedule();
      render();
    };
    ws.onerror = () => { try { ws.close(); } catch {} };
  }
  async function checkAlive() {
    const current = code;
    try {
      const response = await fetch('/api/rooms?code=' + encodeURIComponent(current), {credentials: 'same-origin'});
      if (current === code && (response.status === 404 || response.status === 403)) { forget(current); leave('Комната больше не существует'); }
    } catch {}
  }
  function schedule() {
    if (!code) return;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, Math.min(20000, 1000 * 2 ** retry++));
  }
  function send(message) {
    if (socket?.readyState !== 1) { hooks.toast('Нет связи с комнатой'); return false; }
    socket.send(JSON.stringify(message));
    return true;
  }
  function receive(message) {
    if (Number.isFinite(message.now)) offset = message.now - Date.now();
    if (typeof message.you === 'string') me = message.you;
    switch (message.type) {
      case 'room': {
        failures = 0;
        const before = room;
        room = message.room;
        if (!before) hooks.changed?.();
        if (created && created === room.code) { created = ''; talk.deliver({code: room.code, name: room.name}); }
        remember();
        sync(false, before);
        render();
        break;
      }
      case 'chat':
        chat = Array.isArray(message.messages) ? message.messages : [];
        render();
        break;
      case 'message':
        chat.push(message.message);
        if (chat.length > 200) chat.splice(0, chat.length - 200);
        if (message.message.from !== me && (panel.hidden || tab !== 'chat') && !message.message.system) unread++;
        render();
        break;
      case 'error':
        hooks.toast(errors[message.error] || 'Не получилось');
        break;
      case 'kicked': forget(code); leave('Ведущий удалил тебя из комнаты'); break;
      case 'closed': forget(code); leave('Ведущий завершил комнату'); break;
    }
  }

  // ---------- синхронизация плеера ----------
  const item = () => room?.queue?.[room.current] || null;
  const position = () => room ? (room.playing ? room.position + Math.max(0, Date.now() + offset - room.at) / 1000 : room.position) : 0;
  const isHost = () => !!room && room.host === me;
  const can = what => !!room && (isHost() || room.perms?.[what] === true);
  const queueTracks = () => room.queue.slice(room.current).map(entry => entry.track);

  // Пока трек из комнаты только запускается, плеер ещё может показывать прошлый.
  const settled = () => Date.now() - startedTime > 6000;
  function startRoomTrack(entry) {
    const track = hooks.cleanTrack(entry.track);
    startedKey = entry.key;
    startedTime = Date.now();
    resumeTries = 0;
    if (!track) { hooks.toast('Этот трек не играет на этом устройстве'); return; }
    hooks.play(track, queueTracks().map(hooks.cleanTrack).filter(Boolean));
  }
  function sync(force = false, before = null) {
    if (!room || !following) return;
    const entry = item();
    const local = hooks.currentTrack();
    if (!entry) {
      if (startedKey && hooks.isPlaying()) hooks.pause();
      startedKey = '';
      return;
    }
    const sameLocal = local?.id === entry.track.id;
    if (!room.playing) {
      if (sameLocal && hooks.isPlaying()) hooks.pause();
      if (sameLocal && hooks.seekable() && Math.abs(hooks.time() - room.position) > 2.5) hooks.seek(room.position);
      return;
    }
    if (startedKey !== entry.key || !sameLocal) {
      // Свой трек включили вручную — значит, человек вышел из общего прослушивания (сама комната остаётся).
      if (startedKey === entry.key && !force && settled() && before && item()?.key === before.queue?.[before.current]?.key && !hooks.loading()) {
        following = false;
        render();
        return;
      }
      startRoomTrack(entry);
      return;
    }
    if (hooks.loading()) return;
    if (!hooks.isPlaying()) {
      if (resumeTries++ < 2) hooks.resume();
      return;
    }
    if (hooks.seekable() && Math.abs(hooks.time() - position()) > 3) hooks.seek(position());
  }
  function check() {
    if (!room || !following) return;
    const entry = item();
    const local = hooks.currentTrack();
    // Человек включил что-то своё: перестаём подстраивать плеер, пока он не вернётся.
    if (entry && startedKey === entry.key && settled() && local && local.id !== entry.track.id && !hooks.loading()) {
      following = false;
      render();
      return;
    }
    sync();
    renderProgress();
  }
  function follow() {
    if (!room) return;
    hooks.unlock();
    following = true;
    startedKey = '';
    sync(true);
    render();
  }

  // ---------- действия ----------
  function remember() {
    if (!room) return;
    let list = [];
    try { list = JSON.parse(read(RECENT_KEY) || '[]'); } catch {}
    list = [{code: room.code, name: room.name}, ...list.filter(entry => entry?.code !== room.code)].slice(0, 6);
    write(RECENT_KEY, JSON.stringify(list));
  }
  function forget(gone) {
    let list = [];
    try { list = JSON.parse(read(RECENT_KEY) || '[]'); } catch {}
    write(RECENT_KEY, JSON.stringify(list.filter(entry => entry?.code !== gone)));
  }
  function join(next, {listen = true} = {}) {
    if (!codePattern.test(next)) { hooks.toast('Неверная ссылка на комнату'); return; }
    if (code && code !== next) leave('', true);
    code = next;
    write(ROOM_KEY, code);
    chat = []; room = null; tab = 'queue'; unread = 0;
    following = listen;
    startedKey = '';
    if (listen) hooks.unlock();
    connect();
    section = 'room';
    open();
  }
  // Вход по карточке-приглашению из переписки.
  async function joinInvited(next) {
    if (!codePattern.test(next)) return;
    if (next === code) { section = 'room'; render(); return; }
    try {
      const response = await fetch('/api/rooms?code=' + encodeURIComponent(next), {credentials: 'same-origin'});
      if (response.status === 404 || response.status === 403) { hooks.toast('Комната больше не существует'); return; }
      if (!response.ok) throw new Error('failed');
      join(next);
    } catch { hooks.toast('Не удалось открыть комнату'); }
  }
  function leave(message = '', quiet = false) {
    const wasFollowing = following;
    code = ''; write(ROOM_KEY, '');
    clearTimeout(retryTimer);
    const ws = socket; socket = null;
    try { ws?.close(1000, 'leave'); } catch {}
    const had = !!room;
    room = null; chat = []; following = false; startedKey = ''; unread = 0; connected = false;
    shownLink = inviting = false;
    if (had) hooks.changed?.();
    if (wasFollowing && hooks.isPlaying() && !quiet) hooks.pause();
    if (message) hooks.toast(message);
    render();
  }
  async function create(form) {
    const name = form.querySelector('[name="room-name"]').value.trim();
    const perms = {
      add: form.querySelector('[name="perm-add"]').checked,
      reorder: form.querySelector('[name="perm-reorder"]').checked,
      control: form.querySelector('[name="perm-control"]').checked,
    };
    const current = hooks.currentTrack();
    const track = current && current.platform !== 'file' ? current : null;
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    hooks.unlock();
    try {
      const response = await fetch('/api/rooms', {method: 'POST', credentials: 'same-origin',
        headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name, perms, track})});
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !codePattern.test(body.code || '')) throw new Error(body.error || 'failed');
      created = body.code;
      join(body.code);
      if (track) startedKey = ''; // плеер подхватит трек из комнаты с той же секунды
    } catch {
      hooks.toast('Не удалось создать комнату');
    } finally { submit.disabled = false; }
  }
  function link() {
    return location.origin + '/?room=' + (room?.code || code);
  }
  // Код комнаты показываем крупно и без путаницы: ABCD-EFGH. Вводить можно как угодно — с дефисом, пробелами, любыми буквами.
  const prettyCode = value => String(value || '').toUpperCase().replace(/^(.{4})(.{4})$/, '$1-$2');
  const readCode = value => {
    const text = String(value || '').trim();
    const fromLink = text.match(/[?&]room=([a-z2-9]{8})/i)?.[1];
    const plain = (fromLink || text).toLowerCase().replace(/[^a-z0-9]/g, '');
    return codePattern.test(plain) ? plain : '';
  };
  // Копирование: в приложении Seele для Windows браузерный буфер обмена закрыт, а окно prompt() там не показывается.
  // Поэтому есть запасной способ через скрытое поле и «Копировать», а если и он не сработал — ссылка видна в панели.
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    try {
      const field = document.createElement('textarea');
      field.value = text;
      field.setAttribute('readonly', '');
      field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
      document.body.append(field);
      field.select();
      field.setSelectionRange(0, text.length);
      const done = document.execCommand('copy');
      field.remove();
      return done;
    } catch { return false; }
  }
  let shownLink = false;
  async function invite() {
    const url = link();
    if (navigator.share && /Android|iPhone|iPad/.test(navigator.userAgent)) {
      try { await navigator.share({title: room?.name || 'Seele', url}); return; } catch (error) { if (error?.name === 'AbortError') return; }
    }
    if (await copyText(url)) hooks.toast('Ссылка на комнату скопирована');
    else { shownLink = true; render(); hooks.toast('Скопируй ссылку из панели'); }
  }
  async function copyCode() {
    const value = prettyCode(room?.code || code);
    if (await copyText(value)) hooks.toast('Код комнаты скопирован');
    else hooks.toast('Код комнаты:' + ' ' + value);
  }
  function addTracks(tracks, next = false) {
    let list = tracks.filter(track => track && track.platform !== 'file');
    if (!list.length) { hooks.toast('Файлы с устройства нельзя добавить в комнату'); return false; }
    const free = QUEUE_LIMIT - (room?.queue?.length || 0);
    if (free <= 0) { hooks.toast('Очередь комнаты заполнена'); return false; }
    const cut = list.length > free;
    list = list.slice(0, free);
    if (!send(list.length > 1 ? {type: 'add', tracks: list, next} : {type: 'add', track: list[0], next})) return false;
    if (cut) hooks.toast('Очередь комнаты заполнена' + ' · ' + list.length);
    else hooks.toast(list.length > 1 ? 'Треки добавлены в комнату' + ' · ' + list.length : 'Трек добавлен в комнату');
    return true;
  }

  // ---------- интерфейс ----------
  // Панель заканчивается над плеером, где бы он ни был (на разных темах он разной высоты).
  function place() {
    const player = document.querySelector('footer.player');
    const top = player?.getBoundingClientRect().top;
    panel.style.bottom = Number.isFinite(top) && top > 200 && innerWidth > 760 ? Math.max(12, innerHeight - top + 10) + 'px' : '';
  }
  window.addEventListener('resize', () => { if (!panel.hidden) place(); });
  function open() { place(); panel.hidden = scrim.hidden = false; document.documentElement.classList.add('room-open'); if (tab === 'chat') unread = 0; talk.fewer(); render(); openedAt = performance.now(); }
  function close() {
    if (panel.contains(document.activeElement)) document.activeElement.blur();
    panel.hidden = scrim.hidden = true; talk.left(); picker = inviting = false; document.documentElement.classList.remove('room-open'); render();
  }
  // Нажали на пустое место мимо панели: закрываем. Кнопки, треки, плеер и окна сайта работают как обычно, панель при этом остаётся.
  // Нажатие должно и начаться снаружи: иначе панель закрывалась бы, когда выделяешь текст и отпускаешь мышь за её краем.
  const empty = target => target instanceof Element && !target.closest('#room-panel,.top-rooms,dialog,.player,.toast,.sound-panel,.now-view,.vibe-view,' +
    'button,a,input,select,textarea,label,summary,[role="button"],[contenteditable],body [data-action],body [data-view]');
  let pressedOutside = false;
  document.addEventListener('pointerdown', event => { pressedOutside = !panel.hidden && empty(event.target); }, true);
  document.addEventListener('click', event => { if (pressedOutside && !panel.hidden && empty(event.target)) close(); pressedOutside = false; });
  const avatar = (person, size = '') =>
    '<span class="room-avatar' + size + '" style="--hue:' + hueOf(person?.name) + '">' + (person?.avatar ? '<img src="' + esc(person.avatar) + '" alt="" decoding="sync">' : esc((person?.name || '?').slice(0, 1).toUpperCase())) + '</span>';
  const cover = track => {
    const art = track?.cover ? hooks.artUrl(track.cover) : '';
    return '<span class="room-cover">' + (art ? '<img src="' + esc(art) + '" alt="" loading="lazy">' : icon('music')) + '</span>';
  };
  // Размытая обложка на фоне карточки: маленькая картинка, увеличенная в несколько раз, — почти ничего не стоит телефону.
  const glow = track => {
    const art = track?.cover ? hooks.artUrl(track.cover) : '';
    return art ? '<span class="room-glow" aria-hidden="true"><img src="' + esc(art) + '" alt=""></span>' : '';
  };
  function startView() {
    let recent = [];
    try { recent = JSON.parse(read(RECENT_KEY) || '[]').filter(entry => codePattern.test(entry?.code || '')); } catch {}
    const current = hooks.currentTrack();
    return '<header class="room-head"><div><h2>Слушать вместе</h2><p>Комнаты: общая очередь, чат и музыка одновременно у всех</p></div>' +
      '<button class="icon-button soft" data-room="close" aria-label="Закрыть">' + icon('x') + '</button></header>' +
      '<form class="room-create" data-room-form="create"><h3>Новая комната</h3>' +
      (talk.awaiting() ? '<p class="room-await">' + icon('headphones') + '<span><span>Приглашение сразу получит</span> <b>' + esc(talk.awaiting().name || '') + '</b></span></p>' : '') +
      (current && current.platform !== 'file' ? '<div class="room-now">' + glow(current) + cover(current) + '<span><small>Первый трек</small><b>' + esc(current.title || '') + '</b><em>' + esc(current.artist || '') + '</em></span></div>' : '') +
      '<label class="room-field"><span>Название комнаты</span><input name="room-name" maxlength="60" placeholder="Например, для двоих" autocomplete="off"></label>' +
      '<details class="room-perms"><summary><span>Что могут гости</span>' + icon('chevron') + '</summary>' +
      '<label class="room-perm"><span>' + icon('list-music') + 'Добавлять треки</span><input type="checkbox" name="perm-add" checked></label>' +
      '<label class="room-perm"><span>' + icon('sort') + 'Менять порядок и удалять</span><input type="checkbox" name="perm-reorder"></label>' +
      '<label class="room-perm"><span>' + icon('play') + 'Управлять плеером</span><input type="checkbox" name="perm-control"></label></details>' +
      '<button type="submit" class="room-primary">Создать комнату</button></form>' +
      '<form class="room-join" data-room-form="join"><h3>Войти по коду</h3><div class="room-inline"><input name="room-link" placeholder="Код, например ABCD-EFGH, или ссылка" autocomplete="off" autocapitalize="characters" spellcheck="false">' +
      '<button type="submit" class="room-secondary">Войти</button></div></form>' +
      (recent.length ? '<div class="room-recent"><h3>Недавние комнаты</h3>' + recent.map(entry =>
        '<button type="button" class="room-recent-row" data-room="rejoin" data-code="' + esc(entry.code) + '">' + avatar({name: entry.name || entry.code}, ' tile') + '<span>' + esc(entry.name || entry.code) + '</span>' + icon('chevron-right') + '</button>').join('') + '</div>' : '');
  }
  function pendingView() {
    const info = pending;
    return '<header class="room-head"><div><h2>' + esc(info.name || 'Комната') + '</h2><p>Приглашение в комнату</p></div>' +
      '<button class="icon-button soft" data-room="close" aria-label="Закрыть">' + icon('x') + '</button></header>' +
      '<div class="room-invite">' + (info.track ? '<div class="room-now">' + glow(info.track) + cover(info.track) + '<span><small>Сейчас играет</small><b>' + esc(info.track.title) + '</b><em>' + esc(info.track.artist || '') + '</em></span></div>' : '') +
      '<p><span>Ведущий:</span> <b>' + esc(info.hostName || '') + '</b></p><p><span>Сейчас в комнате:</span> <b>' + Number(info.listeners || 0) + '</b></p>' +
      '<button type="button" class="room-primary" data-room="accept" data-code="' + esc(info.code) + '">Войти и слушать вместе</button>' +
      '<button type="button" class="room-secondary" data-room="decline">Не сейчас</button></div>';
  }
  function roomView() {
    if (!room) return '<header class="room-head"><div><h2>Комната</h2><p>' + (connected ? 'Загружаем…' : 'Подключаемся…') + '</p></div>' +
      '<button class="icon-button soft" data-room="close" aria-label="Закрыть">' + icon('x') + '</button></header>' +
      '<div class="room-actions"><button type="button" class="room-danger" data-room="leave">Выйти из комнаты</button></div>';
    if (inviting) return talk.inviteView({code: room.code, name: room.name});
    const entry = item();
    const host = room.people.find(person => person.host);
    const online = room.people.filter(person => person.online);
    const head = '<header class="room-head"><div><h2>' + esc(room.name) + '</h2><p>' + (isHost() ? 'Вы ведущий' : '<span>Ведущий:</span> ' + esc(host?.name || '')) +
      (connected ? '' : ' · <span>нет связи</span>') + '</p></div>' +
      (isHost() ? '<button class="icon-button soft" data-room="settings" aria-label="Настройки комнаты">' + icon('settings') + '</button>' : '') +
      '<button class="icon-button soft" data-room="close" aria-label="Закрыть">' + icon('x') + '</button></header>';
    const now = '<div class="room-player' + (entry ? '' : ' idle') + '">' + (entry ? glow(entry.track) + cover(entry.track) + '<span class="room-player-text"><small>' + (room.playing ? '<i class="room-bars" aria-hidden="true"><i></i><i></i><i></i></i><span>Сейчас играет</span>' : '<span>Пауза</span>') + '</small><b>' + esc(entry.track.title) + '</b><em>' + esc(entry.track.artist || '') + '</em></span>' +
      (can('control') ? '<button type="button" class="room-play" data-room="toggle" aria-label="' + (room.playing ? 'Пауза' : 'Играть') + '">' + icon(room.playing ? 'pause' : 'play') + '</button>' : '') +
      '<span class="room-progress"><i style="width:0%"></i></span>'
      : '<span class="room-cover">' + icon('music') + '</span><span class="room-player-text"><b>' + (room.finished ? 'Очередь закончилась' : 'Пока ничего не играет') + '</b><em>Добавь треки в очередь</em></span>') + '</div>' +
      (following ? '' : '<button type="button" class="room-follow" data-room="follow">' + icon('audio') + '<span>Слушать вместе со всеми</span></button>');
    const people = '<div class="room-share"><div class="room-people"><span class="room-faces">' + online.slice(0, 4).map(person => avatar(person)).join('') + '</span><b>' + online.length + '</b>' +
      '<button type="button" class="room-secondary small" data-room="invite">' + icon('user-plus') + 'Пригласить</button>' +
      (isHost() ? '<button type="button" class="room-danger small" data-room="end">Завершить</button>' : '<button type="button" class="room-danger small" data-room="leave">Выйти</button>') + '</div>' +
      '<div class="room-code-row"><span>Код комнаты</span><b>' + esc(prettyCode(room.code)) + '</b><button type="button" class="room-secondary small" data-room="copy-code">Скопировать</button></div></div>' +
      (shownLink ? '<label class="room-link-field"><span>Ссылка на комнату</span><input readonly value="' + esc(link()) + '" data-room-select></label>' : '');
    const tabs = '<div class="room-tabs" role="tablist">' +
      '<button type="button" role="tab" data-room="tab" data-tab="queue" aria-selected="' + (tab === 'queue') + '"><span>Очередь</span> ' + room.queue.length + '</button>' +
      '<button type="button" role="tab" data-room="tab" data-tab="chat" aria-selected="' + (tab === 'chat') + '"><span>Чат</span>' + (unread && tab !== 'chat' ? ' <i class="room-dot"></i>' : '') + '</button>' +
      '<button type="button" role="tab" data-room="tab" data-tab="people" aria-selected="' + (tab === 'people') + '"><span>Участники</span></button></div>';
    let body = '';
    if (tab === 'queue') body = picker ? pickerView() : queueView();
    else if (tab === 'chat') body = chatView();
    else body = peopleView();
    return head + now + people + tabs + '<div class="room-body room-body-' + tab + '">' + body + '</div>';
  }
  function queueView() {
    const rows = room.queue.map((entry, index) => {
      const mine = entry.by?.id === me;
      return '<div class="room-track' + (index === room.current ? ' current' : '') + (index < room.current ? ' played' : '') + '">' +
        '<button type="button" class="room-track-main" data-room="jump" data-key="' + esc(entry.key) + '"' + (can('control') ? '' : ' disabled') + '>' + cover(entry.track) +
        '<span class="room-track-text"><b>' + esc(entry.track.title) + '</b><em>' + esc(entry.track.artist || '') + '</em><small>' + icon('list-music') + (mine ? '<span>Вы</span>' : esc(entry.by?.name || '')) + '</small></span></button>' +
        '<span class="room-track-side"><small>' + minutes(entry.track.duration) + '</small>' +
        (can('reorder') ? '<button type="button" class="icon-button soft" data-room="move-up" data-key="' + esc(entry.key) + '" aria-label="Выше">' + icon('up') + '</button>' +
          '<button type="button" class="icon-button soft" data-room="move-down" data-key="' + esc(entry.key) + '" aria-label="Ниже">' + icon('down') + '</button>' : '') +
        (can('reorder') || mine ? '<button type="button" class="icon-button soft" data-room="remove" data-key="' + esc(entry.key) + '" aria-label="Убрать из очереди">' + icon('trash') + '</button>' : '') +
        '</span></div>';
    }).join('');
    return '<div class="room-queue">' + (rows || '<p class="room-empty">' + icon('list-music') + 'Очередь пуста</p>') + '</div>' +
      (can('add') ? '<button type="button" class="room-add" data-room="picker">' + icon('plus') + '<span>Добавить треки</span></button>'
        : '<p class="room-note">Треки добавляет ведущий</p>');
  }
  function pickerView() {
    const current = hooks.currentTrack();
    const likes = hooks.likes().filter(track => track.platform !== 'file').slice(0, 300);
    const query = panel.querySelector('[name="room-filter"]')?.value || '';
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const shown = likes.filter(track => words.every(word => ((track.title || '') + ' ' + (track.artist || '')).toLowerCase().includes(word))).slice(0, 80);
    const row = (track, index, source) => '<div class="room-track"><span class="room-track-main">' + cover(track) + '<span class="room-track-text"><b>' + esc(track.title || '') + '</b><em>' + esc(track.artist || '') + '</em></span></span>' +
      '<span class="room-track-side"><button type="button" class="icon-button soft" data-room="pick" data-source="' + source + '" data-index="' + index + '" aria-label="Добавить в комнату">' + icon('plus') + '</button></span></div>';
    const playlists = hooks.playlists?.() || [];
    pickerTracks = {current: current ? [current] : [], likes: shown, all: likes, playlists};
    return '<div class="room-picker"><div class="room-picker-head"><button type="button" class="icon-button soft" data-room="picker-close" aria-label="Назад">' + icon('chevron') + '</button><b>Добавить треки</b></div>' +
      '<p class="room-note">Любой трек можно добавить через меню «⋯» → «Добавить в комнату».</p>' +
      (current && current.platform !== 'file' ? '<h3>Сейчас играет у тебя</h3>' + row(current, 0, 'current') : '') +
      (playlists.length ? '<h3>Мои плейлисты</h3><div class="room-queue">' + playlists.map((playlist, index) =>
        '<div class="room-track"><span class="room-track-main">' + cover(playlist.tracks[0]) + '<span class="room-track-text"><b>' + esc(playlist.name) + '</b><em>' + playlist.tracks.length + ' <span>треков</span></em></span></span>' +
        '<span class="room-track-side"><button type="button" class="room-secondary small" data-room="pick-playlist" data-index="' + index + '">' + icon('plus') + '<span>Все треки</span></button></span></div>').join('') + '</div>' : '') +
      '<div class="room-picker-row"><h3>Мои лайки</h3>' + (likes.length ? '<button type="button" class="room-secondary small" data-room="pick-likes">' + icon('plus') + '<span>Добавить все лайки</span> ' + likes.length + '</button>' : '') + '</div>' +
      '<input class="room-filter" name="room-filter" placeholder="Поиск по лайкам" autocomplete="off" value="' + esc(query) + '">' +
      '<div class="room-queue">' + (shown.map((track, index) => row(track, index, 'likes')).join('') || '<p class="room-empty">Ничего не найдено</p>') + '</div></div>';
  }
  let pickerTracks = {current: [], likes: []};
  const systemText = {joined: 'присоединяется к комнате', added: 'добавляет в очередь', added_many: 'добавляет треки:', kicked: 'удалён из комнаты'};
  function chatView() {
    let before = null;
    const lines = chat.map(message => {
      const joined = !message.system && continues(before, message);
      before = message;
      if (message.system) return '<div class="room-system"><b>' + esc(message.name) + '</b> ' + (systemText[message.text] || '') + (message.extra ? ' <span>' + esc(message.extra) + '</span>' : '') + '</div>';
      const mine = message.from === me;
      return '<div class="room-message' + (mine ? ' mine' : '') + (joined ? ' joined' : '') + '">' + (mine ? '' : '<span class="room-face">' + avatar(message) + '</span>') + '<div><div class="room-say">' +
        (mine || joined ? '' : '<p class="room-message-meta"><b class="room-name" style="--hue:' + hueOf(message.name) + '">' + esc(message.name) + '</b>' + badge(message) + '</p>') +
        '<p class="room-text">' + esc(message.text) + '<span class="room-foot"><time>' + timeOf(message.at) + '</time></span></p></div></div></div>';
    }).join('');
    return '<div class="room-chat" data-room-scroll>' + (lines || '<p class="room-empty">' + icon('room') + 'Сообщений пока нет. Напиши первым!</p>') + '</div>' +
      '<form class="room-compose" data-room-form="chat"><input name="room-message" maxlength="500" placeholder="Сообщение" autocomplete="off" aria-label="Сообщение">' +
      '<button type="submit" class="icon-button" aria-label="Отправить">' + icon('send') + '</button></form>';
  }
  function peopleView() {
    return '<div class="room-people-list">' + room.people.map(person =>
      '<div class="room-person">' + avatar(person, ' large') + '<span><b>' + esc(person.name) + badge(person) + (person.id === me ? ' <span>(вы)</span>' : '') + '</b><small>' +
        (person.host ? 'Ведущий' : 'Гость') + (person.online ? '' : ' · <span>не в сети</span>') + '</small></span>' +
        (person.key ? '<button type="button" class="room-secondary small" data-view="user" data-id="' + esc(person.key) + '">Профиль</button>' : '') +
        (person.id !== me ? '<button type="button" class="room-secondary small" data-room="dm" data-id="' + esc(person.id) + '" data-name="' + esc(person.name) + '" data-avatar="' + esc(person.avatar || '') + '">Написать</button>' : '') +
        (isHost() && !person.host ? '<button type="button" class="room-danger small" data-room="kick" data-id="' + esc(person.id) + '">Удалить</button>' : '') + '</div>').join('') + '</div>' +
      '<div class="room-perms-view"><h3>Что могут гости</h3>' +
      '<p>' + icon(room.perms.add ? 'check' : 'x') + '<span>Добавлять треки</span></p>' +
      '<p>' + icon(room.perms.reorder ? 'check' : 'x') + '<span>Менять порядок и удалять</span></p>' +
      '<p>' + icon(room.perms.control ? 'check' : 'x') + '<span>Управлять плеером</span></p></div>';
  }
  function settingsView() {
    return '<header class="room-head"><div><h2>Настройки комнаты</h2></div><button class="icon-button soft" data-room="settings-close" aria-label="Назад">' + icon('x') + '</button></header>' +
      '<form class="room-create" data-room-form="settings">' +
      '<label class="room-field"><span>Название комнаты</span><input name="room-name" maxlength="60" value="' + esc(room.name) + '" autocomplete="off"></label>' +
      '<fieldset class="room-perms"><legend>Что могут гости</legend>' +
      '<label class="room-perm"><span>' + icon('list-music') + 'Добавлять треки</span><input type="checkbox" name="perm-add"' + (room.perms.add ? ' checked' : '') + '></label>' +
      '<label class="room-perm"><span>' + icon('sort') + 'Менять порядок и удалять</span><input type="checkbox" name="perm-reorder"' + (room.perms.reorder ? ' checked' : '') + '></label>' +
      '<label class="room-perm"><span>' + icon('play') + 'Управлять плеером</span><input type="checkbox" name="perm-control"' + (room.perms.control ? ' checked' : '') + '></label></fieldset>' +
      '<button type="submit" class="room-primary">Сохранить</button></form>';
  }
  let settings = false;
  // Плавный переход между разделами: подсветка вкладки переезжает, а содержимое въезжает с нужной стороны.
  const sectionOrder = ['direct', 'global', 'room'];
  const sectionIcons = {room: 'audio', global: 'room', direct: 'person'};
  let shownSection = null, shownLevel = 0, move = null;
  function sectionsView(from = null) {
    const part = (id, label, count) => '<button type="button" role="tab" data-room="section" data-section="' + id + '" aria-selected="' + (section === id) + '">' + icon(sectionIcons[id]) + '<span>' + label + '</span>' +
      (count && section !== id ? '<i class="room-count">' + (count > 9 ? '9+' : count) + '</i>' : '') + '</button>';
    const at = sectionOrder.indexOf(section);
    return '<div class="room-sections" role="tablist" style="--at:' + at + (from === null ? '' : ';--from:' + from) + '"' + (from === null ? '' : ' data-move') + '>' + part('direct', 'Личные', talk.directUnread()) + part('global', 'Общий чат', talk.globalUnread()) + part('room', 'Комната', unread) + '</div>';
  }
  // Загруженные картинки панели: сайт не разрешает браузеру хранить аватарки, и новая качалась бы заново.
  const pictures = new Map();
  // Аватарки, которые сервер не отдал (человек скрыл свою): сразу рисуем значок, а не пробуем загрузить при каждой перерисовке.
  const hiddenAvatars = new Map();
  panel.addEventListener('error', event => {
    const src = event.target instanceof HTMLImageElement ? event.target.getAttribute('src') || '' : '';
    if (!/^\/api\/(profile\/avatar|chat\/group)\//.test(src) || navigator.onLine === false) return;
    hiddenAvatars.set(src, Date.now());
    if (src.startsWith('/api/chat/') && event.target.isConnected) event.target.outerHTML = icon('users');
  }, true);
  const withoutHidden = html => !hiddenAvatars.size ? html : html.replace(/<img src="(\/api\/(?:profile\/avatar|chat\/group)\/[^"]+)"[^>]*>/g,
    (image, src) => Date.now() - (hiddenAvatars.get(src) || 0) < 600000 ? icon(src.startsWith('/api/chat/') ? 'users' : 'person') : image);
  // Пока идёт анимация, чужие события окно не перерисовывают: на телефоне это заметный рывок. Нажатия рисуем сразу.
  let acting = false, waiting = 0, openedAt = -1000;
  for (const name of ['click', 'submit', 'input', 'keydown']) panel.addEventListener(name, () => { acting = true; setTimeout(() => { acting = false; }, 0); }, true);
  const moving = () => performance.now() - openedAt < 340 || !!move && performance.now() - move.at < 300 || talk.moving();
  panel.addEventListener('scroll', event => {
    if (section !== 'room' && event.target.matches?.('[data-room-scroll]') && event.target.scrollTop < 300 && !moving() && talk.more(section)) render(true);
  }, {capture: true, passive: true});
  function render(older = false) {
    const badge = button.querySelector('.room-badge');
    const total = unread + talk.unread();
    badge.hidden = !total;
    badge.textContent = total > 9 ? '9+' : String(total || '');
    button.classList.toggle('active', !!code);
    if (panel.hidden || swipe.active() || section === 'direct' && talk.busy()) return;
    if (!acting && moving()) { waiting ||= setTimeout(() => { waiting = 0; render(); }, 350); return; }
    clearTimeout(waiting); waiting = 0;
    const listTop = panel.querySelector('.room-inner')?.scrollTop || 0;
    const chatBox = panel.querySelector('[data-room-scroll]');
    const stick = !chatBox || chatBox.scrollTop + chatBox.clientHeight >= chatBox.scrollHeight - 40;
    // Читают старые сообщения: после перерисовки остаёмся на том же месте.
    const place = !stick && shownSection === section ? older ? chatBox.scrollTop - chatBox.scrollHeight : chatBox.scrollTop : null;
    const screenBefore = panel.querySelector('.room-dm-title')?.textContent;
    const focused = document.activeElement?.closest?.('#room-panel') ? document.activeElement.name : '';
    const drafts = {};
    for (const field of panel.querySelectorAll('[name="room-message"],[name="global-message"],[name="dm-message"],[name="room-link"],[name="room-name"],[name="group-name"],[name="group-title"]')) drafts[field.name] = field.value;
    // Переключатели и раскрытый список прав тоже не должны сбрасываться, когда приходит чужое сообщение.
    const checks = [...panel.querySelectorAll('[name^="perm-"]')].map(field => [field.name, field.checked]);
    const unfolded = !!panel.querySelector('details.room-perms')?.open;
    const caretField = document.activeElement?.closest?.('#room-panel') ? document.activeElement : null;
    const caretAt = caretField && typeof caretField.selectionStart === 'number' ? caretField.selectionStart : null;
    const filter = panel.querySelector('[name="room-filter"]');
    const caret = filter?.selectionStart;
    if (code && !room && pending?.code !== code) pending = null;
    if (section !== 'room') talk.seen(section);
    if (shownSection !== section) talk.fewer();
    const body = section === 'global' ? talk.globalView() : section === 'direct' ? talk.directView() :
      pending && !code ? pendingView() : code ? (settings && room && isHost() ? settingsView() : roomView()) : startView();
    // Переход помнит время начала: если окно посреди него перерисуется (пришло сообщение), движение продолжится, а не оборвётся.
    const level = section !== 'room' ? 0 : inviting && room ? 2 : settings || picker ? 1 : 0;
    const changedSection = shownSection !== null && shownSection !== section;
    if (changedSection) move = {at: performance.now(), from: sectionOrder.indexOf(shownSection), way: sectionOrder.indexOf(section) > sectionOrder.indexOf(shownSection) ? 'right' : 'left'};
    else if (shownSection === section && section === 'room' && level !== shownLevel) move = {at: performance.now(), from: null, way: level > shownLevel ? 'right' : 'left'};
    shownSection = section;
    shownLevel = level;
    if (move && performance.now() - move.at >= 300) move = null;
    const before = move ? move.from : null;
    const enter = move ? ' data-enter="' + move.way + '" style="--passed:-' + Math.round(performance.now() - move.at) + 'ms"' : '';
    // Уже загруженные картинки переносим в новую разметку: созданные заново моргали на один кадр.
    for (const image of panel.querySelectorAll('img')) if (image.complete && image.naturalWidth) {
      const key = image.outerHTML, same = pictures.get(key) || [];
      pictures.delete(key);
      if (!same.includes(image)) same.push(image);
      pictures.set(key, same.slice(-20));
    }
    while (pictures.size > 80) pictures.delete(pictures.keys().next().value);
    panel.innerHTML = '<div class="room-inner"' + (enter || (section === 'direct' ? talk.slideView() : '')) + '>' + sectionsView(before) + withoutHidden(body) + '</div>';
    for (const image of panel.querySelectorAll('img')) {
      const ready = pictures.get(image.outerHTML)?.find(item => !item.isConnected);
      if (ready) image.replaceWith(ready);
    }
    for (const [name, value] of Object.entries(drafts)) { const field = panel.querySelector('[name="' + name + '"]'); if (field) field.value = value; }
    for (const [name, value] of checks) { const field = panel.querySelector('[name="' + name + '"]'); if (field) field.checked = value; }
    if (listTop && !move && section === 'direct' && talk.steady()) panel.querySelector('.room-inner').scrollTop = listTop;
    if (unfolded) panel.querySelector('details.room-perms')?.setAttribute('open', '');
    const badgeTotal = unread + talk.unread();
    badge.hidden = !badgeTotal;
    badge.textContent = badgeTotal > 9 ? '9+' : String(badgeTotal || '');
    if (focused) {
      const field = panel.querySelector('[name="' + focused + '"]');
      field?.focus();
      const at = focused === 'room-filter' ? caret : caretAt;
      if (Number.isFinite(at)) try { field.setSelectionRange(at, at); } catch {}
    }
    const box = panel.querySelector('[data-room-scroll]');
    if (box && place !== null && panel.querySelector('.room-dm-title')?.textContent === screenBefore) box.scrollTop = older ? box.scrollHeight + place : place;
    else if (box) box.scrollTop = box.scrollHeight;
    renderProgress();
  }
  function renderProgress() {
    const bar = panel.querySelector('.room-progress i');
    const entry = item();
    if (!bar || !entry) return;
    const total = Number(entry.track.duration) || (hooks.currentTrack()?.id === entry.track.id ? hooks.total() : 0);
    bar.style.width = total > 0 ? Math.min(100, position() / total * 100).toFixed(1) + '%' : '0%';
  }

  panel.addEventListener('click', event => {
    // Кнопка «Профиль» внутри панели: на телефоне закрываем панель, чтобы профиль было видно.
    // Ищем только внутри панели: у самой страницы тоже есть data-view, и раньше любое нажатие закрывало панель.
    const viewLink = event.target.closest('[data-view]');
    if (viewLink && panel.contains(viewLink)) { if (innerWidth <= 760) setTimeout(close, 0); return; }
    const chatTarget = event.target.closest('[data-chat]');
    if (chatTarget && panel.contains(chatTarget)) {
      const next = talk.click(chatTarget);
      if (next === 'direct' || next === 'room') { section = next; settings = false; render(); }
      return;
    }
    const target = event.target.closest('[data-room]');
    if (!target || !panel.contains(target)) return;
    const action = target.dataset.room, key = target.dataset.key;
    switch (action) {
      case 'close': close(); break;
      case 'section': section = target.dataset.section; settings = inviting = false; talk.forgetAwaiting(); talk.search('', true); render(); break;
      case 'dm': section = 'direct'; talk.openDirect({id: target.dataset.id, name: target.dataset.name, avatar: target.dataset.avatar || null}); render(); break;
      case 'tab': tab = target.dataset.tab; picker = false; if (tab === 'chat') unread = 0; render();
        if (tab === 'chat') panel.querySelector('[name="room-message"]')?.focus(); break;
      case 'toggle': send({type: 'toggle', playing: !room.playing, position: position()}); if (!following) follow(); break;
      case 'follow': follow(); break;
      case 'jump': send({type: 'jump', key}); if (!following) follow(); break;
      case 'move-up': send({type: 'move', key, direction: -1}); break;
      case 'move-down': send({type: 'move', key, direction: 1}); break;
      case 'remove': send({type: 'remove', key}); break;
      case 'picker': picker = true; render(); break;
      case 'picker-close': picker = false; render(); break;
      case 'pick': {
        const track = pickerTracks[target.dataset.source]?.[Number(target.dataset.index)];
        if (track && addTracks([track])) { target.disabled = true; target.innerHTML = icon('check'); }
        break;
      }
      case 'pick-likes':
        if (addTracks(pickerTracks.all)) { picker = false; render(); }
        break;
      case 'pick-playlist': {
        const playlist = pickerTracks.playlists[Number(target.dataset.index)];
        if (playlist && addTracks(playlist.tracks)) { picker = false; render(); }
        break;
      }
      case 'invite': inviting = true; talk.search('', true); render(); break;
      case 'invite-close': inviting = false; talk.search('', true); render(); break;
      case 'invite-link': invite(); break;
      case 'copy-code': copyCode(); break;
      case 'leave': leave('Ты вышел из комнаты'); break;
      case 'end':
        if (window.confirm('Завершить комнату для всех?')) send({type: 'end'});
        break;
      case 'kick': {
        const person = room?.people.find(entry => entry.id === target.dataset.id);
        if (person && window.confirm('Удалить из комнаты?' + '\n' + person.name)) send({type: 'kick', id: person.id});
        break;
      }
      case 'settings': settings = true; render(); break;
      case 'settings-close': settings = false; render(); break;
      case 'rejoin': join(target.dataset.code); break;
      case 'accept': pending = null; join(target.dataset.code); break;
      case 'decline': pending = null; close(); break;
    }
  });
  panel.addEventListener('submit', event => {
    const form = event.target.closest('[data-room-form]');
    if (!form) return;
    event.preventDefault();
    const kind = form.dataset.roomForm;
    if (['global', 'dm', 'group', 'group-title'].includes(kind)) { talk.submit(kind, form); return; }
    if (kind === 'create') create(form);
    else if (kind === 'join') {
      const found = readCode(form.querySelector('[name="room-link"]').value);
      if (found) join(found); else hooks.toast('Неверный код комнаты');
    } else if (kind === 'chat') {
      const input = form.querySelector('[name="room-message"]');
      const text = input.value.trim();
      if (text && send({type: 'chat', text})) input.value = '';
    } else if (kind === 'settings') {
      send({type: 'settings', name: form.querySelector('[name="room-name"]').value,
        perms: {add: form.querySelector('[name="perm-add"]').checked, reorder: form.querySelector('[name="perm-reorder"]').checked,
          control: form.querySelector('[name="perm-control"]').checked}});
      settings = false;
      render();
    }
  });
  panel.addEventListener('input', event => {
    if (event.target.name === 'room-filter') render();
    if (event.target.name === 'people-search') talk.search(event.target.value);
  });
  panel.addEventListener('focusin', event => { if (event.target.matches?.('[data-room-select]')) event.target.select(); });
  panel.addEventListener('keydown', event => { if (event.key === 'Escape' && !event.repeat && !event.isComposing) { event.preventDefault(); if (!talk.dismiss()) close(); } event.stopPropagation(); });

  // Ссылка-приглашение: /?room=код
  async function openFromUrl() {
    const params = new URLSearchParams(location.search);
    const invited = params.get('room');
    if (!invited) return;
    params.delete('room');
    history.replaceState(history.state, '', location.pathname + (params.toString() ? '?' + params : '') + location.hash);
    if (!codePattern.test(invited)) { hooks.toast('Неверная ссылка на комнату'); return; }
    if (invited === code) { section = 'room'; open(); return; }
    try {
      const response = await fetch('/api/rooms?code=' + invited, {credentials: 'same-origin'});
      const info = await response.json();
      if (!response.ok) { forget(invited); hooks.toast('Комната больше не существует'); return; }
      pending = info;
      section = 'room';
      open();
    } catch { hooks.toast('Не удалось открыть комнату'); }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && code && !socket) { retry = 0; connect(); } });
  window.addEventListener('online', () => { if (code) { retry = 0; connect(); } });

  return {
    start() {
      // После перезагрузки страницы возвращаемся в комнату, но музыку включаем только по нажатию (браузер не даст без него).
      if (code) { following = false; connect(); }
      talk.start();
      if (noticed) try { talk.openFromNotice(decodeURIComponent(noticed[1])); } catch {}
      clearInterval(syncTimer);
      syncTimer = setInterval(check, 2000);
      openFromUrl();
      render();
    },
    open, close,
    openRoom() { section = 'room'; open(); },
    // Escape: сначала закрываем открытое меню, потом саму панель.
    dismiss: () => talk.dismiss(),
    opened: () => !panel.hidden,
    // Своё имя или аватарка изменились: чат и комната обновят их у всех.
    profileChanged() { talk.profileChanged(); if (code && socket?.readyState === 1) send({type: 'profile'}); },
    active: () => !!code && !!room,
    following: () => !!code && !!room && following,
    addTracks,
    // ▶/⏸ в плеере. true — комната обработала нажатие сама.
    onToggle() {
      if (!this.following()) return false;
      if (can('control')) { send({type: 'toggle', playing: !room.playing, position: hooks.isPlaying() ? hooks.time() : position()}); return true; }
      if (hooks.isPlaying() || hooks.loading()) { following = false; render(); return false; }
      follow();
      return true;
    },
    onSeek(time) {
      if (!this.following()) return false;
      if (can('control')) { send({type: 'seek', position: time}); return false; }
      hooks.toast('Перематывает ведущий');
      return true;
    },
    onAdvance(direction, automatic) {
      if (!this.following()) return false;
      if (automatic) return true; // окончание трека приходит отдельно через onEnded
      if (can('control')) send({type: direction > 0 ? 'next' : 'previous'});
      else hooks.toast('Треки переключает ведущий');
      return true;
    },
    onEnded() {
      if (!this.following()) return false;
      const entry = item();
      if (entry) send({type: 'ended', key: entry.key, total: hooks.total()});
      return true;
    },
  };
}
