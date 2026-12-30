// «Общение»: общий чат Seele и личные сообщения со сквозным шифрованием.
// Общий чат — только текст. Личные сообщения шифруются здесь, в браузере (см. chat-crypto.js), сервер видит только шифр.
import {icon, iconPaths, escape as esc} from './ui.js?v=50';
import {createNotices} from './notify.js';
import {pickGroupPhoto} from './group-photo.js';
import {createDeviceKeys, sealMessage, openMessage, sealGroup, openGroup, groupSecret, safetyCode} from './chat-crypto-3.js';
import {withLinks} from './chat-links.js';
import {badge} from './premium-ui-204.js';

Object.assign(iconPaths, {
  'bell':'<path d="M6 16V10a6 6 0 0 1 12 0v6l2 2H4Z"/><path d="M10 21h4"/>',
  'bell-off':'<path d="M6 10v6l-2 2h14M8.5 5.1A6 6 0 0 1 18 10v4"/><path d="M10 21h4M3 3l18 18"/>',
  'block':'<circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12"/>',
  'trash':'<path d="M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13M10 11v5m4-5v5"/>',
  'users':'<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1a7 7 0 0 1 14 0v1M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.4A7 7 0 0 1 22 20"/>',
  'camera':'<path d="M4 8h3.5L9 5.5h6L16.5 8H20a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.5"/>',
  'headphones':'<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4.5" height="6.5" rx="2"/><rect x="16.5" y="14" width="4.5" height="6.5" rx="2"/>',
  'archive':'<path d="M4 9h16v11H4ZM3 4h18v5H3Zm7 9h4"/>',
});
// Готовый форматировщик в десятки раз быстрее, чем toLocaleTimeString для каждого сообщения.
const clock = new Intl.DateTimeFormat('ru-RU', {hour: '2-digit', minute: '2-digit'});
const timeOf = at => { try { return clock.format(new Date(at)); } catch { return ''; } };
const calendar = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'short'});
const dayOf = at => { try { return calendar.format(new Date(at)); } catch { return ''; } };
const daysAgo = at => Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86400000);
const dayTitle = at => daysAgo(at) === 0 ? 'Сегодня' : daysAgo(at) === 1 ? 'Вчера' : dayOf(at);
// В списке чатов: сегодня — время, раньше — дата.
const whenOf = at => daysAgo(at) === 0 ? timeOf(at) : daysAgo(at) === 1 ? 'Вчера' : dayOf(at);
const errors = {
  banned: 'Владелец закрыл тебе доступ к общему чату',
  slow_down: 'Не так быстро',
  not_allowed: 'Это может только владелец',
  blocked: 'Собеседник ограничил тебе личные сообщения',
  bad_message: 'Сообщение не отправлено',
  wait_request: 'Запрос отправлен. Подожди, пока человек его примет.',
  too_many_requests: 'Слишком много новых запросов за день. Попробуй завтра.',
  group_name: 'Напиши название группы',
  many_groups: 'У тебя слишком много групп',
  no_group: 'Ты больше не состоишь в этой группе',
  bad_photo: 'Выбери картинку до 12 МБ, которую поддерживает браузер.',
  not_group_owner: 'Это может только создатель группы',
};
const isGroup = id => String(id || '').startsWith('group:');
// Приглашение в комнату — обычное сообщение такого вида. Старые версии Seele покажут его текстом, а код можно ввести вручную.
const invitePattern = /^🎧 (.{1,60}) · ([A-Z2-9]{4})-([A-Z2-9]{4})$/u;
const inviteOf = text => { const found = invitePattern.exec(text || ''); return found ? {name: found[1], code: (found[2] + found[3]).toLowerCase()} : null; };
const inviteText = room => '🎧 ' + (String(room.name || '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Seele') + ' · ' + room.code.toUpperCase().replace(/^(.{4})/, '$1-');
const groupEvents = {created: 'создаёт группу', added: 'добавляет в группу', joined: 'вступает в группу', kicked: 'убирает из группы', renamed: 'меняет название группы на', photo: 'меняет картинку группы', unphoto: 'убирает картинку группы', left: 'выходит из группы'};

// Ключи устройства лежат в IndexedDB браузера. Закрытый ключ нельзя прочитать даже коду сайта.
function keyStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('seele-chat', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('keys');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function deviceKeys(member) {
  const name = 'device:' + member;
  try {
    const db = await keyStore();
    const read = () => new Promise((resolve, reject) => {
      const request = db.transaction('keys').objectStore('keys').get(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    let keys = await read();
    if (!keys?.privateKey) {
      const fresh = {...await createDeviceKeys(), device: 'k' + crypto.randomUUID().replace(/-/g, '').slice(0, 22)};
      // Проверка и запись одной операцией: две вкладки не затрут ключи друг друга, иначе переписка перестанет читаться.
      keys = await new Promise((resolve, reject) => {
        const transaction = db.transaction('keys', 'readwrite'), store = transaction.objectStore('keys');
        let result = fresh;
        const request = store.get(name);
        request.onsuccess = () => { if (request.result?.privateKey) result = request.result; else store.put(fresh, name); };
        transaction.oncomplete = () => resolve(result);
        transaction.onerror = transaction.onabort = () => reject(transaction.error);
      });
    }
    return {...keys, stored: true};
  } catch {
    // Без IndexedDB (например, приватный режим) ключ живёт до закрытия вкладки.
    return {...await createDeviceKeys(), device: 'k' + crypto.randomUUID().replace(/-/g, '').slice(0, 22), stored: false};
  }
}

// Свой цвет у каждого человека: одинаковый для аватарки без фото и для имени.
export const hueOf = name => { let sum = 7; for (const letter of String(name || '')) sum = (sum * 31 + letter.codePointAt(0)) % 3600; return sum % 360; };
// Подряд идущие сообщения одного человека (в пределах пяти минут) склеиваются в одну группу.
export const continues = (before, entry) => !!before && !before.system && before.from === entry.from && Math.abs(new Date(entry.at) - new Date(before.at)) < 300000;

export function createChat({toast, changed, visible, room = () => null, join = () => {}}) {
  // groups — состав открытых групп, pane — страница внутри группы ('info'), pick — выбор людей для новой или своей группы.
  const groups = {}, intents = new Map(), invited = new Set();
  let pane = '', pick = null, awaiting = null;
  // Сколько последних сообщений показано. Остальные добавляются, когда листают вверх: все сразу телефон рисует слишком долго.
  const page = 40;
  let shown = page;
  let socket = null, retry = 0, retryTimer = 0, pingTimer = 0, started = false;
  let me = '', admin = false, banned = false, online = 0, connected = false;
  let global = [], globalUnread = 0, menu = '';
  let threads = {}, blocked = [], open = null, history = [], loadingHistory = false, code = '';
  // folder: '' — обычные переписки, 'archive' или 'requests'. pulled — скрытый архив вытянули вниз.
  let sure = '', sureTimer = 0, heldAt = 0, talkMenu = false, menuUp = false;
  let prefs = {}, folder = '', pulled = false, rowMenu = '', lastDirect = null, wanted = '';
  const notices = createNotices({send: message => send(message), opened: id => openFromNotice(id), changed: () => changed()});
  const quiet = thread => thread.muted || thread.archived;
  const directCount = () => Object.values(threads).reduce((sum, thread) => sum + (quiet(thread) ? 0 : thread.request ? 1 : thread.unread || 0), 0);
  function openFromNotice(id) {
    if (!threads[id]) { wanted = id; send({type: 'threads'}); }
    else openDirect({id, ...threads[id]});
    document.dispatchEvent(new CustomEvent('seele-open-direct'));
  }
  let query = '', found = [], searching = false, searchTimer = 0, searchToken = 0;
  // Поиск людей по нику или @юзернейму — тот же поиск, что на странице «Поиск».
  function search(value, quiet = false) {
    query = String(value || '').slice(0, 40);
    clearTimeout(searchTimer);
    const text = query.trim();
    if (!text) { found = []; searching = false; if (!quiet) changed(); return; }
    searching = true;
    const token = ++searchToken;
    searchTimer = setTimeout(async () => {
      try {
        const response = await fetch('/api/people?q=' + encodeURIComponent(text), {credentials: 'same-origin'});
        const body = await response.json();
        if (token !== searchToken) return;
        found = Array.isArray(body.people) ? body.people.slice(0, 20) : [];
      } catch { if (token === searchToken) found = []; }
      if (token === searchToken) { searching = false; changed(); }
    }, 300);
  }
  let keys = null, keysReady = null, keyRequests = new Map(), keyRef = 0;
  let waiting = [], sharing = false;
  // Отправленное в общий чат, но ещё не подтверждённое сервером.
  let outbox = [], outboxTimer = 0;
  let pongTimer = 0, openTimer = 0;
  const avatar = person =>
    '<span class="room-avatar" style="--hue:' + hueOf(person?.name) + '">' + (person?.avatar ? '<img src="' + esc(person.avatar) + '" alt="" decoding="sync">' : esc((person?.name || '?').slice(0, 1).toUpperCase())) + '</span>';

  function connect() {
    if (socket || typeof WebSocket !== 'function') return;
    const url = new URL('/api/chat/socket', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws;
    try { ws = new WebSocket(url); } catch { schedule(); return; }
    socket = ws;
    clearTimeout(retryTimer);
    clearTimeout(openTimer);
    openTimer = setTimeout(() => { if (socket === ws && ws.readyState === 0) drop(); }, 12000);
    ws.onopen = () => {
      if (socket !== ws) return;
      clearTimeout(openTimer);
      retry = 0; connected = true;
      clearInterval(pingTimer);
      pingTimer = setInterval(check, 30000);
      send({type: 'threads'});
      if (open) send({type: 'history', with: open.id});
    };
    ws.onmessage = event => {
      if (socket !== ws) return;
      clearTimeout(pongTimer); pongTimer = 0;
      if (event.data === 'pong') return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      receive(message);
    };
    ws.onclose = () => {
      if (socket !== ws) return;
      forget();
      schedule();
      changed();
    };
    ws.onerror = () => { try { ws.close(); } catch {} };
  }
  function forget() {
    socket = null; connected = false;
    clearInterval(pingTimer); clearTimeout(openTimer);
    clearTimeout(pongTimer); pongTimer = 0;
  }
  // Соединение умерло молча (телефон спал, сменилась сеть): бросаем его и сразу подключаемся заново.
  function drop() {
    const old = socket;
    forget();
    try { old?.close(); } catch {}
    changed();
    if (retry) schedule(); else { retry = 1; connect(); }
  }
  // Жив ли сервер на том конце: если за 6 секунд ничего не ответил, переподключаемся.
  function check() {
    if (!socket) { connect(); return; }
    if (socket.readyState !== 1) return;
    try { socket.send('ping'); } catch {}
    if (!pongTimer) pongTimer = setTimeout(() => { pongTimer = 0; drop(); }, 6000);
  }
  function wake() {
    if (!started || document.hidden) return;
    if (!socket) retry = 0;
    check();
  }
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('pageshow', wake);
  window.addEventListener('online', wake);
  // Чёрный список изменили в профиле или в настройках.
  document.addEventListener('seele-blocks-change', () => send({type: 'threads'}));
  // Сколько человек в сети — обновляем, пока общий чат открыт.
  setInterval(() => { if (!document.hidden && visible('global')) send({type: 'online'}); }, 20000);
  function flush() {
    clearTimeout(outboxTimer);
    if (!outbox.length) return;
    for (const entry of outbox) send({type: 'say', text: entry.text, cid: entry.cid});
    outboxTimer = setTimeout(() => { if (outbox.length) { if (connected) drop(); else connect(); } }, 8000);
  }
  function delivered(cid) {
    if (!cid) return null;
    const entry = outbox.find(item => item.cid === cid);
    outbox = outbox.filter(item => item !== entry);
    if (!outbox.length) clearTimeout(outboxTimer);
    return entry;
  }
  function schedule() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, Math.min(30000, 1500 * 2 ** retry++));
  }
  function send(message) {
    if (socket?.readyState !== 1) return false;
    socket.send(JSON.stringify(message));
    return true;
  }
  async function receive(message) {
    switch (message.type) {
      case 'hello':
        me = message.you; admin = !!message.admin; banned = !!message.banned; online = message.online || 0;
        global = message.messages || [];
        for (const entry of global) if (entry.from === me) delivered(entry.cid);
        keysReady = prepareKeys();
        notices.ready(message.push);
        flush();
        changed();
        break;
      case 'online':
        if (online !== message.online) { online = message.online || 0; changed(); }
        break;
      case 'message':
        if (message.message.from === me) delivered(message.message.cid);
        if (global.some(entry => entry.id === message.message.id)) { changed(); break; }
        global.push(message.message);
        shown++;
        if (global.length > 200) global.splice(0, global.length - 200);
        if (message.message.from !== me && !blocked.includes(message.message.from) && !visible('global')) globalUnread++;
        changed();
        break;
      case 'deleted':
        global = global.filter(entry => entry.id !== message.id);
        changed();
        break;
      case 'banned': banned = true; toast(errors.banned); changed(); break;
      case 'error': {
        if (pick) pick.sent = 0;
        toast(errors[message.error] || 'Не получилось');
        if (message.dm && lastDirect?.to === message.dm && open?.id === message.dm) {
          const field = document.querySelector('#room-panel [name="dm-message"]');
          if (field && !field.value) field.value = lastDirect.text;
        }
        // Сообщение не приняли: возвращаем текст в поле, чтобы не набирать заново.
        const refused = delivered(message.cid);
        if (refused) {
          changed();
          const field = document.querySelector('#room-panel [name="global-message"]');
          if (field && !field.value) field.value = refused.text;
        }
        break;
      }
      case 'shared':
        if (open?.id === message.with) send({type: 'history', with: open.id});
        break;
      case 'need': helpOwn(message.with); break;
      case 'keys': keyRequests.get(message.ref)?.(message.keys); keyRequests.delete(message.ref); break;
      case 'group': {
        const group = message.group;
        groups[group.id] = group;
        if (open?.id === group.id) open.name = group.name;
        if (threads[group.id]) Object.assign(threads[group.id], {name: group.name, avatar: group.avatar || null, people: group.people.filter(person => !person.pending).length});
        changed();
        break;
      }
      case 'group-ready':
        pick = null; folder = ''; search('');
        openDirect({id: message.id, name: message.name});
        if (message.refused) toast('Не всех получилось добавить');
        else if (message.asked) toast('Группа создана. Незнакомым отправлен запрос.');
        break;
      case 'group-called':
        pick = null; pane = 'info'; search('');
        toast(message.refused ? 'Не всех получилось добавить' : message.asked ? 'Запрос отправлен. Человек появится в группе, когда согласится.' : 'Люди добавлены в группу');
        changed();
        break;
      case 'resolved': {
        const person = message.person, intent = intents.get(message.key);
        intents.delete(message.key);
        if (message.self) toast('Это ты');
        else if (!person) toast('Этот человек ещё не заходил в «Общение» после обновления. Написать ему лично можно будет, когда он зайдёт.');
        else if (intent === 'invite') invite(person);
        else if (intent === 'pick' && pick) { pick.ids.set(person.id, person); search(''); }
        else { openDirect(person); changed(); }
        break;
      }
      case 'person': {
        // Кто-то сменил имя или аватарку.
        const {id, name, avatar: face, key, marks} = message.person;
        const fresh = {name, avatar: face, marks};
        global = global.map(entry => entry.from === id ? {...entry, ...fresh, key: key || entry.key} : entry);
        if (threads[id]) Object.assign(threads[id], fresh);
        if (open?.id === id) Object.assign(open, fresh);
        history = history.map(entry => entry.name && entry.from === id ? {...entry, ...fresh, key: key || entry.key} : entry);
        for (const group of Object.values(groups)) for (const one of group.people) if (one.id === id) Object.assign(one, fresh);
        changed();
        break;
      }
      case 'cleared':
        // Чат удалили на другом своём устройстве.
        delete threads[message.id];
        delete groups[message.id];
        if (open?.id === message.id) { open = null; history = []; code = ''; pane = ''; pick = null; }
        changed();
        break;
      case 'threads':
        threads = message.threads || {};
        blocked = message.blocked || [];
        prefs = message.prefs || {};
        if (wanted) { const id = wanted; wanted = ''; if (threads[id]) openDirect({id, ...threads[id]}); }
        if (open && threads[open.id]) { open.avatar = threads[open.id].avatar || null; open.name = threads[open.id].name || open.name; }
        changed();
        break;
      case 'history': {
        if (message.ref) { keyRequests.get(message.ref)?.(message.messages || []); keyRequests.delete(message.ref); return; }
        const list = await Promise.all((message.messages || []).map(decrypt));
        if (open?.id !== message.with) return;
        history = list;
        loadingHistory = false;
        changed();
        findWaiting(message.messages || [], list);
        needKeys(message.with, list);
        break;
      }
      case 'gm': {
        const entry = message.message, group = entry.to;
        if (open?.id === group) {
          const line = await decrypt(entry);
          history.push(line); shown++;
          if (history.length > 120) history.splice(0, history.length - 120);
          needKeys(group, [line]);
        }
        threads[group] = message.thread;
        if (entry.from !== me && message.thread.unread) {
          if (open?.id === group && visible('direct') && notices.watching()) { threads[group].unread = 0; send({type: 'read', with: group}); }
          else if (!entry.system && !message.thread.muted && !blocked.includes(entry.from)) {
            if (notices.watching()) toast((message.thread.name || 'Группа') + ' · ' + entry.name); else notices.show({id: group, name: message.thread.name}, 'Новое сообщение');
          }
        }
        changed();
        break;
      }
      case 'dm': {
        const entry = message.message;
        const other = entry.from === me ? entry.to : entry.from;
        if (open?.id === other) {
          const line = await decrypt(entry);
          history.push(line); shown++;
          if (history.length > 120) history.splice(0, history.length - 120);
          needKeys(other, [line]);
        }
        // Счётчик и состояние переписки присылает сервер: он знает про архив, запросы и заглушённых.
        if (message.thread) threads[other] = message.thread; else send({type: 'threads'});
        const thread = threads[other];
        if (entry.from !== me && open?.id === other && visible('direct') && notices.watching()) {
          if (thread) thread.unread = 0;
          send({type: 'read', with: other});
        } else if (entry.from !== me && thread && !thread.muted && !(thread.request && thread.count > 1)) {
          const text = thread.request ? 'Хочет тебе написать' : 'Новое сообщение';
          if (notices.watching()) toast((thread.name || 'Слушатель') + ' · ' + text); else notices.show({id: other, name: thread.name}, text);
        }
        changed();
        break;
      }
    }
  }
  async function prepareKeys() {
    if (!me || !crypto?.subtle) return;
    if (!keys || keys.owner !== me) keys = {...await deviceKeys(me), owner: me};
    sendKey();
    noteDevices(await requestKeys([me]));
  }
  const sendKey = () => send({type: 'key', device: keys.device, pub: keys.pub, phone: matchMedia('(pointer: coarse)').matches, temp: !keys.stored});
  // Когда это устройство впервые увидело каждое своё другое устройство. Запись хранится здесь, сервер её подменить не может.
  // Сообщения новее этой отметки и так шифруются для того устройства, поэтому потерянный шифр можно вернуть без вопросов.
  const seenDevices = () => { try { return JSON.parse(localStorage.getItem('seele-chat-devices:' + me)) || {}; } catch { return {}; } };
  function noteDevices(found) {
    const list = found?.[me];
    if (!list) return found;
    const seen = seenDevices(), now = Date.now();
    let fresh = false;
    for (const {device, pub} of list) if (seen[device]?.pub !== pub) { seen[device] = {pub, at: now}; fresh = true; }
    if (fresh) try { localStorage.setItem('seele-chat-devices:' + me, JSON.stringify(Object.fromEntries(Object.entries(seen).sort((a, b) => b[1].at - a[1].at).slice(0, 60)))); } catch {}
    return found;
  }
  const known = (seen, device, entry) => seen[device.device]?.pub === device.pub && entry.at >= seen[device.device].at;
  // Часть сообщений здесь не читается: заново представляемся серверу и просим другие свои устройства помочь.
  const needed = new Map();
  function needKeys(id, list) {
    if (!keys || !list.some(entry => entry.text === null) || Date.now() - (needed.get(id) || 0) < 15000) return;
    needed.set(id, Date.now());
    sendKey();
    send({type: 'need', with: id});
  }
  async function helpOwn(id) {
    await keysReady;
    if (!keys) return;
    const found = noteDevices(await requestKeys([me]));
    const others = (found?.[me] || []).filter(device => device.device !== keys.device);
    const entries = others.length && await ask({type: 'history', with: id, peek: true});
    const seen = seenDevices();
    if (entries) await reseal(id, entries, entry => others.filter(device => known(seen, device, entry)));
  }
  // Новое устройство не может прочитать то, что написали до его первого входа: для него нет шифра.
  // Перешифровать может только другое устройство того же человека, и только после его нажатия.
  async function findWaiting(entries, readable) {
    const found = keys && noteDevices(await requestKeys([me]));
    if (!found) return;
    const seen = seenDevices(), others = (found[me] || []).filter(device => device.device !== keys.device);
    if (open) reseal(open.id, entries, entry => others.filter(device => known(seen, device, entry)));
    const lacking = (found[me] || []).filter(device => device.device !== keys.device &&
      entries.some((entry, index) => { const boxes = entry.boxes || entry.wraps; return boxes && readable[index].text !== null && !boxes[device.device] && !known(seen, device, entry); }));
    if (lacking.map(item => item.device).join() === waiting.map(item => item.device).join()) return;
    waiting = lacking;
    changed();
  }
  // Перешифровывает сообщения переписки для своих устройств, у которых к ним нет шифра. targets(entry) — для каких именно.
  async function reseal(other, entries, targets) {
    let items = [], size = 0, complete = true;
    const push = () => { if (items.length && !send({type: 'share', with: other, pub: keys.pub, items})) complete = false; items = []; size = 0; };
    for (const entry of entries) {
      const boxes = entry.boxes || entry.wraps;
      if (!boxes) continue;
      const missing = targets(entry).filter(device => !boxes[device.device]);
      // В группах каждому устройству передаётся не текст, а ключ сообщения.
      const text = missing.length ? await (entry.wraps ? groupSecret : openMessage)(entry, keys) : null;
      if (text === null) continue;
      const item = {id: entry.id, at: entry.at, boxes: await sealMessage(text, keys, missing, entry.from, entry.to)};
      const length = JSON.stringify(item).length;
      if (size + length > 120000) push();
      items.push(item); size += length;
    }
    push();
    return complete;
  }
  async function shareHistory() {
    if (sharing || !waiting.length || !keys) return;
    const targets = waiting;
    sharing = true; changed();
    let complete = true;
    try {
      for (const other of new Set([open?.id, ...Object.keys(threads)].filter(Boolean))) {
        const entries = await ask({type: 'history', with: other, peek: true});
        if (!entries) { complete = false; break; }
        if (!await reseal(other, entries, () => targets)) complete = false;
      }
    } catch { complete = false; }
    sharing = false;
    if (complete) waiting = [];
    toast(complete ? 'Готово, переписка открыта на другом устройстве' : 'Нет связи');
    changed();
  }
  async function decrypt(entry) {
    await keysReady;
    if (entry.system) return entry;
    const text = keys ? await (entry.wraps ? openGroup : openMessage)(entry, keys) : null;
    if (entry.wraps) return {id: entry.id, from: entry.from, at: entry.at, text, name: entry.name, avatar: entry.avatar, key: entry.key, marks: entry.marks};
    return {id: entry.id, from: entry.from, at: entry.at, text, pub: entry.pub};
  }
  const requestKeys = ids => ask({type: 'keys', ids});
  function ask(message) {
    return new Promise(resolve => {
      const ref = ++keyRef;
      keyRequests.set(ref, resolve);
      if (!send({...message, ref})) { keyRequests.delete(ref); resolve(null); }
      setTimeout(() => { if (keyRequests.has(ref)) { keyRequests.delete(ref); resolve(null); } }, 8000);
    });
  }
  async function sendTo(target, text) {
    if (!target || !keys) return false;
    if (isGroup(target.id)) {
      const all = await ask({type: 'keys', group: target.id});
      if (!all) { toast('Нет связи'); check(); return false; }
      const sealed = await sealGroup(text, keys, [{device: keys.device, pub: keys.pub}, ...Object.values(all).flat()], me, target.id);
      lastDirect = {to: target.id, text};
      return send({type: 'gm', to: target.id, device: keys.device, pub: keys.pub, ...sealed});
    }
    const found = noteDevices(await requestKeys([target.id, me]));
    if (!found) { toast('Нет связи'); check(); return false; }
    const theirs = found[target.id] || [];
    if (!theirs.length) { toast('Собеседник ещё не заходил в Seele после обновления. Личное сообщение можно будет отправить, когда он зайдёт.'); return false; }
    const mine = [{device: keys.device, pub: keys.pub}, ...(found[me] || [])];
    const boxes = await sealMessage(text, keys, [...mine, ...theirs], me, target.id);
    lastDirect = {to: target.id, text};
    return send({type: 'dm', to: target.id, device: keys.device, pub: keys.pub, boxes, person: {name: target.name, avatar: target.avatar || null}});
  }
  // Зовёт человека или группу в комнату, где ты сейчас. target: {id, name, avatar}.
  async function invite(target, where = room()) {
    if (!where?.code || !target?.id) return;
    const mark = target.id + '|' + where.code;
    if (invited.has(mark)) return;
    invited.add(mark);
    changed();
    let sent = false;
    try { sent = await sendTo(target, inviteText(where)); } catch {}
    if (sent) toast('Приглашение отправлено'); else { invited.delete(mark); if (!keys) toast('Нет связи'); }
    changed();
  }
  async function showCode() {
    if (!open) return;
    const found = await requestKeys([open.id, me]);
    if (!found) return;
    const pubs = [...(found[open.id] || []), ...(found[me] || [])].map(entry => entry.pub);
    if (keys && !pubs.includes(keys.pub)) pubs.push(keys.pub);
    code = pubs.length > 1 ? await safetyCode([...new Set(pubs)]) : '';
    changed();
  }
  function openDirect(person) {
    if (!person?.id || person.id === me) return;
    open = {id: person.id, name: person.name || threads[person.id]?.name || '', avatar: person.avatar || threads[person.id]?.avatar || null, marks: person.marks};
    const asked = isGroup(person.id) && threads[person.id]?.request;
    pane = ''; pick = null; shown = page;
    history = []; loadingHistory = !asked; code = ''; waiting = []; rowMenu = sure = ''; talkMenu = false;
    if (threads[person.id]) threads[person.id].unread = 0;
    notices.clear(person.id);
    if (!asked) send({type: 'history', with: person.id});
    if (isGroup(person.id) && !asked) send({type: 'group-info', id: person.id});
    changed();
  }

  // ---------- жесты ----------
  // Долгое нажатие (или правая кнопка мыши) открывает меню переписки, а скрытый архив появляется, если потянуть список вниз.
  function bind(panel) {
    root = panel;
    let timer = 0, start = null, wheel = 0;
    const canPull = () => !open && !folder && !pulled && !query.trim() && prefs.archiveHidden && visible('direct') &&
      hasArchive() && !(panel.querySelector('.room-inner')?.scrollTop > 0);
    // Внизу списка меню открывается вверх, чтобы не уйти за край.
    const placeMenu = target => {
      const row = [...panel.querySelectorAll('[data-hold]')].find(entry => entry.dataset.hold === target), box = panel.querySelector('.room-inner');
      menuUp = !!row && row.getBoundingClientRect().bottom + 165 > box.getBoundingClientRect().bottom && row.getBoundingClientRect().top - 165 > box.getBoundingClientRect().top;
    };
    const hold = target => { heldAt = Date.now(); menuAt = performance.now(); placeMenu(target); rowMenu = rowMenu === target ? '' : target; navigator.vibrate?.(15); sure = ''; changed(); };
    // Нажатие мимо меню закрывает его. По другой переписке — только закрывает, чтобы не открыть её случайно.
    let shown = '';
    document.addEventListener('pointerdown', () => { shown = rowMenu || menu || talkMenu; }, true);
    document.addEventListener('click', event => {
      if (!shown || shown !== (rowMenu || menu || talkMenu) || !event.target.isConnected || event.target.closest('.room-menu,[data-chat=person],[data-chat=talk-menu]')) return;
      dismiss();
      if (event.target.closest('[data-hold]')) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
    panel.addEventListener('pointerdown', event => {
      const target = event.target.closest?.('[data-hold]');
      clearTimeout(timer);
      if (!target || event.button) return;
      start = {x: event.clientX, y: event.clientY};
      timer = setTimeout(hold, 480, target.dataset.hold);
    });
    panel.addEventListener('pointermove', event => { if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 9) clearTimeout(timer); });
    for (const name of ['pointerup', 'pointercancel', 'pointerleave']) panel.addEventListener(name, () => clearTimeout(timer));
    panel.addEventListener('contextmenu', event => {
      const target = event.target.closest?.('[data-hold]');
      if (!target) return;
      event.preventDefault();
      clearTimeout(timer);
      if (Date.now() - heldAt > 800) hold(target.dataset.hold);
    });
    // Отпускание пальца после долгого нажатия не должно открыть переписку.
    panel.addEventListener('click', event => {
      if (Date.now() - swipedAt < 350) { event.stopImmediatePropagation(); event.preventDefault(); return; }
      if (Date.now() - heldAt < 800 && event.target.closest?.('[data-hold]')) { event.stopImmediatePropagation(); event.preventDefault(); heldAt = 0; }
    }, true);
    // Архив как в Telegram: свайп влево по переписке убирает её в архив, а скрытый архив вытягивается за пальцем сверху.
    const ROW = 66, READY = 58;
    const list = () => panel.querySelector('[data-room-threads]');
    let touch = null, mode = '', armed = false, wheelTimer = 0;
    const setPull = height => {
      const pull = panel.querySelector('.room-pull');
      if (!pull) return;
      pull.classList.remove('settle');
      pull.style.height = height + 'px';
      pull.style.setProperty('--grow', Math.min(1, height / READY).toFixed(3));
      const ready = height >= READY;
      if (ready !== armed) { armed = ready; pull.classList.toggle('ready', ready); if (ready) navigator.vibrate?.(12); }
    };
    function endPull(success) {
      const pull = panel.querySelector('.room-pull');
      armed = false;
      if (!pull) { release(); return; }
      pull.classList.add('settle');
      pull.style.height = (success ? ROW : 0) + 'px';
      setTimeout(() => { if (success) pulled = true; release(); }, 220);
    }
    const endPush = hide => {
      const row = panel.querySelector('.room-row[data-swipe=archive]');
      if (!hide || !row) { if (row) { row.classList.add('settle'); row.style.height = ROW + 'px'; row.style.opacity = ''; } setTimeout(release, hide ? 0 : 200); return; }
      fold(row).then(() => { pulled = false; release(); });
    };
    panel.addEventListener('touchstart', event => {
      if (busy || event.touches.length !== 1) { if (mode) finish(true); return; }
      const point = event.touches[0], row = event.target.closest?.('.room-row[data-swipe]');
      // За шапку окно закрывают свайпом (sheet-swipe.js), архив тянут за список.
      touch = visible('direct') && !open && !event.target.closest?.('.room-head,.room-sections') ? {x: point.clientX, y: point.clientY, at: event.timeStamp, row, dx: 0, dy: 0, top: panel.querySelector('.room-inner')?.scrollTop || 0} : null;
      mode = ''; armed = false;
    }, {passive: true});
    panel.addEventListener('touchmove', event => {
      if (!touch) return;
      const dx = event.touches[0].clientX - touch.x, dy = event.touches[0].clientY - touch.y;
      if (!mode) {
        if (Math.hypot(dx, dy) < 6) return;
        if (Math.abs(dx) > Math.abs(dy)) mode = touch.row && dx < 0 ? 'row' : '';
        else if (touch.top <= 0) mode = dy > 0 ? canPull() ? 'pull' : '' : pulled && prefs.archiveHidden && list() ? 'push' : '';
        if (!mode) { touch = null; return; }
        clearTimeout(timer);
        busy = true;
        if (mode === 'row') touch.row.classList.add('moving');
      }
      if (event.cancelable) event.preventDefault();
      touch.dx = dx; touch.dy = dy;
      if (mode === 'row') {
        const width = touch.row.offsetWidth, shift = Math.max(-width, Math.min(0, dx)), ready = -shift > width * .32;
        touch.row.style.setProperty('--swipe', shift + 'px');
        if (ready !== armed) { armed = ready; touch.row.classList.toggle('ready', ready); if (ready) navigator.vibrate?.(12); }
      } else if (mode === 'pull') setPull(Math.max(0, Math.min(96, dy * .55)));
      else {
        const row = panel.querySelector('.room-row[data-swipe=archive]');
        if (row) { const height = Math.max(0, Math.min(ROW, ROW + dy)); row.style.height = height + 'px'; row.style.overflow = 'hidden'; row.style.opacity = height / ROW; }
      }
    }, {passive: false});
    function finish(cancelled, at = 0) {
      const was = mode, now = touch, ready = armed;
      mode = ''; touch = null; armed = false;
      if (!was || !now) return;
      swipedAt = Date.now();
      if (was === 'pull') endPull(ready && !cancelled);
      else if (was === 'push') endPush(!cancelled && now.dy < -24);
      else {
        const quick = now.dx < -40 && at && -now.dx / Math.max(1, at - now.at) > .6;
        const row = now.row, id = row.dataset.swipe;
        row.classList.add('settle');
        if (cancelled || !(ready || quick)) {
          row.style.setProperty('--swipe', '0px');
          setTimeout(() => { row.classList.remove('moving', 'settle', 'ready'); release(); }, 200);
          return;
        }
        row.classList.add('ready');
        row.style.setProperty('--swipe', '-100%');
        setTimeout(() => fold(row).then(() => { busy = false; if (id === 'archive') hideArchive(!prefs.archiveHidden); else archiveThread(id); }), 170);
      }
    }
    panel.addEventListener('touchend', event => finish(false, event.timeStamp));
    panel.addEventListener('touchcancel', () => finish(true));
    // На компьютере то же самое колесом мыши: вниз — архив появляется, вверх — снова прячется.
    let scrolledAt = -1000;
    panel.addEventListener('wheel', event => {
      if (touch || mode || event.ctrlKey || !event.deltaY || !visible('direct') || open || folder) return;
      if (panel.querySelector('.room-inner')?.scrollTop > 0) { scrolledAt = event.timeStamp; return; }
      if (event.deltaY < 0 && !wheel && !busy && pulled && prefs.archiveHidden) {
        // Просто долистали длинный список до верха: архив не прячем, для этого нужно крутнуть ещё раз.
        if (event.timeStamp - scrolledAt < 300) { scrolledAt = event.timeStamp; return; }
        busy = true; endPush(true); return;
      }
      // Пока архив выезжает, сам список стоит на месте.
      if (busy && !wheel) { event.preventDefault(); return; }
      if (!wheel && (event.deltaY < 0 || !canPull())) return;
      event.preventDefault();
      wheel = Math.max(0, wheel + event.deltaY * .22);
      clearTimeout(wheelTimer);
      if (!wheel) { endPull(false); return; }
      busy = true;
      setPull(Math.min(READY + 4, wheel));
      const done = wheel >= READY;
      wheelTimer = setTimeout(() => { wheel = 0; endPull(done); }, done ? 90 : 260);
    }, {passive: false});
  }
  // Пока палец тянет строку или она складывается, окно не перерисовываем: иначе жест оборвётся.
  let busy = false, swipedAt = 0, undo = null, undoTimer = 0, root = null, arrivedAt = 0, menuAt = 0;
  const undoTime = 5000;
  function release() { busy = false; changed(); }
  // Строка плавно складывается, и список под ней поднимается.
  function fold(row) {
    row.style.height = row.offsetHeight + 'px';
    row.classList.add('fold');
    void row.offsetHeight;
    row.style.height = '0px';
    row.style.opacity = '0';
    return new Promise(resolve => setTimeout(resolve, 210));
  }
  function foldThen(id, then) {
    const row = !open && !busy && visible('direct') && [...(root?.querySelectorAll('.room-row[data-swipe]') || [])].find(entry => entry.dataset.swipe === id);
    if (!row) { then(); return; }
    busy = true;
    fold(row).then(() => { busy = false; then(); });
  }
  function offer(text, back) {
    clearTimeout(undoTimer);
    undo = {text, back, at: performance.now()};
    undoTimer = setTimeout(() => { undo = null; changed(); }, undoTime);
  }
  const undoBar = () => '<div class="room-undo" role="status" style="--passed:-' + Math.round(performance.now() - undo.at) + 'ms"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" pathLength="1"/></svg><span>' + undo.text + '</span>' +
    '<button type="button" data-chat="undo">Отменить</button></div>';
  const hasArchive = () => Object.values(threads).some(thread => thread.archived && !thread.request);
  function archiveThread(id, quietly = false) {
    const thread = threads[id];
    if (!thread) { changed(); return; }
    const value = !thread.archived, first = value && !hasArchive();
    if (!send({type: 'flag', id, archived: value})) { toast('Нет связи'); changed(); return; }
    thread.archived = value;
    if (first) arrivedAt = performance.now();
    if (quietly) { clearTimeout(undoTimer); undo = null; }
    else if (open) toast(value ? 'Переписка в архиве' : 'Переписка возвращена из архива');
    else offer(value ? 'Переписка в архиве' : 'Переписка возвращена из архива', () => archiveThread(id, true));
    changed();
  }
  // Закрывает меню переписки или сообщения. false — закрывать было нечего.
  function dismiss() {
    if (!rowMenu && !menu && !talkMenu) return false;
    rowMenu = menu = sure = ''; talkMenu = false; heldAt = 0;
    changed();
    return true;
  }
  function clearThread(id) {
    if (!send({type: 'clear', id})) { toast('Нет связи'); changed(); return; }
    delete threads[id];
    if (open?.id === id) { open = null; history = []; code = ''; }
    notices.clear(id);
    toast('Чат удалён у тебя. У собеседника он остался.');
    changed();
  }
  function hideArchive(hide, quietly = false) {
    if (!send({type: 'prefs', archiveHidden: hide})) { toast('Нет связи'); changed(); return; }
    prefs = {...prefs, archiveHidden: hide}; pulled = false;
    if (!hide && quietly) arrivedAt = performance.now();
    if (quietly) { clearTimeout(undoTimer); undo = null; }
    else if (hide) offer('Архив скрыт. Потяни список вниз, чтобы увидеть его.', () => hideArchive(false, true));
    changed();
  }

  // ---------- интерфейс ----------
  const head = (title, subtitle, extra = '') => '<header class="room-head"><div><h2>' + title + '</h2><p>' + subtitle + '</p></div>' + extra +
    '<button class="icon-button soft" data-room="close" aria-label="Закрыть">' + icon('x') + '</button></header>';
  function globalView() {
    globalUnread = 0; pulled = false; rowMenu = '';
    let day = '', before = null;
    // Сообщения тех, кого ты заблокировал, в общем чате не показываем.
    const lines = global.filter(entry => !blocked.includes(entry.from)).slice(-shown).map(entry => {
      const mine = entry.from === me;
      const date = dayTitle(entry.at);
      const divider = date !== day ? '<p class="room-day">' + esc(date) + '</p>' : '';
      day = date;
      const tools = (mine || admin) ? '<button type="button" class="room-message-tool" data-chat="delete" data-id="' + esc(entry.id) + '" aria-label="Удалить сообщение">' + icon('x') + '</button>' : '';
      // Нажатие на имя или аватарку открывает профиль человека (data-view="user" ловит сам плеер).
      const profile = entry.key ? ' data-view="user" data-id="' + esc(entry.key) + '"' : ' data-chat="person" data-msg="' + esc(entry.id) + '"';
      const who = '<button type="button" class="room-name"' + profile + ' style="--hue:' + hueOf(entry.name) + '" title="Открыть профиль">' + esc(entry.name) + '</button>';
      const face = '<button type="button" class="room-face"' + profile + ' aria-label="Открыть профиль">' + avatar(entry) + '</button>';
      const more = mine ? '' : '<button type="button" class="room-message-tool" data-chat="person" data-msg="' + esc(entry.id) + '" aria-label="Ещё">' + icon('more') + '</button>';
      const actions = menu === entry.id ? '<div class="room-menu">' +
        (entry.key ? '<button type="button" data-view="user" data-id="' + esc(entry.key) + '">' + icon('person') + '<span>Профиль</span></button>' : '') +
        '<button type="button" data-chat="write" data-id="' + esc(entry.from) + '" data-name="' + esc(entry.name) + '" data-avatar="' + esc(entry.avatar || '') + '">' + icon('room') + '<span>Написать лично</span></button>' +
        '<button type="button" class="danger" data-chat="block-person" data-id="' + esc(entry.from) + '">' + icon('shield') + '<span>Заблокировать</span></button>' +
        (admin ? '<button type="button" class="danger" data-chat="ban" data-id="' + esc(entry.from) + '" data-name="' + esc(entry.name) + '">' + icon('x') + '<span>Закрыть доступ к общему чату</span></button>' : '') + '</div>' : '';
      const joined = !divider && continues(before, entry);
      before = entry;
      return divider + '<div class="room-message' + (mine ? ' mine' : '') + (joined ? ' joined' : '') + '">' + (mine ? '' : face) + '<div><div class="room-say">' +
        (mine || joined ? '' : '<p class="room-message-meta">' + who + badge(entry) + (entry.admin ? ' <span class="room-tag">Seele</span>' : '') + '</p>') +
        '<p class="room-text">' + esc(entry.text) + '<span class="room-foot"><time>' + timeOf(entry.at) + '</time>' + more + tools + '</span></p></div>' +
        actions + '</div></div>';
    }).join('');
    const sending = outbox.map(entry => '<div class="room-message mine sending"><div><div class="room-say"><p class="room-text">' + esc(entry.text) + '<span class="room-foot"><span>Отправляется…</span></span></p></div></div></div>').join('');
    return head('Общий чат', '<span>Все слушатели Seele</span>' + (online ? ' · <span>в сети:</span> ' + online : '') + (connected ? '' : ' · <span>нет связи</span>')) +
      '<div class="room-chat" data-room-scroll>' + (lines + sending || '<p class="room-empty">' + icon('room') + 'Сообщений пока нет. Напиши первым!</p>') + '</div>' +
      (banned ? '<p class="room-note">Владелец закрыл тебе доступ к общему чату</p>' :
        '<form class="room-compose" data-room-form="global"><input name="global-message" maxlength="500" placeholder="Сообщение для всех" autocomplete="off" aria-label="Сообщение для всех">' +
        '<button type="submit" class="icon-button" aria-label="Отправить">' + icon('send') + '</button></form><p class="room-hint">Только текст. Будь вежлив: сообщения видят все.</p>');
  }
  // Переход внутри «Личных»: между вкладками, в архив и в переписку. Если посреди него пришло сообщение и окно
  // перерисовалось, движение продолжается с того же места, а не обрывается.
  const slideTime = 280;
  let screen = null, slide = null;
  function moveTo(name, level) {
    if (screen && screen.name !== name)
      slide = {at: performance.now(), way: level < screen.level ? 'left' : 'right', what: level < 2 && screen.level < 2 ? 'tab' : 'page', from: screen.level};
    screen = {name, level};
    if (slide && performance.now() - slide.at >= slideTime) slide = null;
  }
  const slideView = () => slide ? ' data-slide="' + slide.way + '" data-slide-what="' + slide.what + '" style="--passed:-' + Math.round(performance.now() - slide.at) + 'ms"' : '';
  function directView() {
    if (pick) { moveTo(pick.step || 'pick', (open ? 5 : 2.5) + (pick.step ? .2 : 0)); return pick.step ? photoView() : pickView(); }
    if (open && pane === 'info' && groups[open.id]) { moveTo('info', 4); return groupInfoView(groups[open.id]); }
    if (open) { moveTo('talk:' + open.id, 3); return conversationView(); }
    const all = Object.entries(threads).sort((a, b) => b[1].at - a[1].at);
    const archive = all.filter(([, thread]) => thread.archived && !thread.request), requests = all.filter(([, thread]) => thread.request);
    if (folder === 'archive' && !archive.length) folder = '';
    moveTo(folder || 'chats', folder === 'archive' ? 2 : folder === 'requests' ? 1 : 0);
    const list = folder === 'archive' ? archive : folder === 'requests' ? requests : all.filter(([, thread]) => !thread.archived && !thread.request);
    const unread = archive.reduce((sum, [, thread]) => sum + (thread.unread || 0), 0);
    const under = (glyph, text) => '<span class="room-under" aria-hidden="true">' + icon(glyph) + '<span>' + text + '</span></span>';
    const popup = inner => '<div class="room-menu' + (menuUp ? ' up' : '') + '" style="--passed:-' + Math.round(performance.now() - menuAt) + 'ms">' + inner + '</div>';
    const fresh = performance.now() - arrivedAt;
    const folderRow = (id, glyph, title, note, count, muted) => '<div class="room-row' + (arrivedAt && fresh < 260 ? ' arrive" style="--passed:-' + Math.round(fresh) + 'ms' : '') + '" data-swipe="' + id + '">' + under('archive', prefs.archiveHidden ? 'Не скрывать' : 'Скрыть') + '<button type="button" class="room-thread room-folder" data-chat="folder" data-id="' + id + '"' + (id === 'archive' ? ' data-hold="archive"' : '') + '>' +
      '<span class="room-avatar">' + icon(glyph) + '</span><span><b>' + title + '</b><small>' + note + '</small></span>' + (count ? '<i class="room-count' + (muted ? ' muted' : '') + '">' + count + '</i>' : '') + '</button>' +
      (rowMenu === id ? popup('<button type="button" data-chat="archive-hide">' + icon('archive') + '<span>' + (prefs.archiveHidden ? 'Не скрывать' : 'Скрыть') + '</span></button>') : '') + '</div>';
    const names = list => esc(list.slice(0, 3).map(([, thread]) => thread.name || '').filter(Boolean).join(', '));
    const folders = folder || query.trim() ? '' : (archive.length && (!prefs.archiveHidden || pulled) ? folderRow('archive', 'archive', 'Архив', names(archive), unread, true) :
      archive.length ? '<div class="room-pull" aria-hidden="true"><i>' + icon('chevron') + '</i><span><b>Потяни, чтобы открыть архив</b><b>Отпусти, чтобы открыть архив</b></span></div>' : '');
    const rows = list.map(([id, thread]) => '<div class="room-row"' + (thread.request ? '>' : ' data-swipe="' + esc(id) + '">' + under('archive', thread.archived ? 'Вернуть из архива' : 'В архив')) + '<button type="button" class="room-thread' + (thread.unread && !quiet(thread) ? ' fresh' : '') + '" data-hold="' + esc(id) + '" data-chat="open" data-id="' + esc(id) + '" data-name="' + esc(thread.name) + '" data-avatar="' + esc(thread.avatar || '') + '">' +
      face(id, thread) + '<span><b><span>' + esc(thread.name || 'Слушатель') + '</span>' + badge(thread) + (thread.muted ? icon('bell-off') : '') + '</b>' + (thread.group ? '<small>' + (thread.request ? '<span>Тебя зовёт в группу</span> ' + esc(thread.by || '') : '<span>Участников:</span> ' + Number(thread.people || 1)) + '</small>' : '') + (blocked.includes(id) ? '<small>Заблокирован</small>' : '') + '</span>' +
      '<i class="room-when"><time>' + whenOf(thread.at) + '</time>' + (thread.unread ? '<i class="room-count' + (quiet(thread) ? ' muted' : '') + '">' + thread.unread + '</i>' : '') + '</i></button>' +
      (rowMenu === id && !thread.request ? popup(flagButtons(id, thread)) : '') + '</div>').join('');
    const people = found.map(person => '<div class="room-thread room-found">' +
      '<button type="button" class="room-face" data-view="user" data-id="' + esc(person.key) + '" aria-label="Открыть профиль">' + avatar({name: person.nickname, avatar: person.avatar}) + '</button>' +
      '<span><b><span>' + esc(person.nickname) + '</span>' + badge(person) + '</b><small>' + (person.handle ? '@' + esc(person.handle) : '') + '</small></span>' +
      '<button type="button" class="room-secondary small" data-view="user" data-id="' + esc(person.key) + '">Профиль</button>' +
      '<button type="button" class="room-secondary small" data-chat="find-write" data-key="' + esc(person.key) + '" data-name="' + esc(person.nickname) + '" data-avatar="' + esc(person.avatar || '') + '">Написать</button></div>').join('');
    const results = query.trim() ? '<div class="room-threads">' + (people || '<p class="room-empty">' + (searching ? 'Ищем…' : 'Никого не нашли') + '</p>') + '</div>' : '';
    if (folder === 'archive') return '<header class="room-head"><button class="icon-button soft" data-chat="folder" data-id="" aria-label="Назад">' + icon('chevron') + '</button><div><h2 class="room-dm-title">Архив</h2></div><button class="icon-button soft" data-room="close" aria-label="Закрыть">' + icon('x') + '</button></header>' +
      '<div class="room-threads">' + rows + '</div>' + (undo ? undoBar() : '');
    const bell = notices.state(), on = bell === 'on';
    const switcher = ['none', 'home'].includes(bell) ? '' : '<button type="button" class="icon-button soft" data-chat="notify" aria-pressed="' + on + '" aria-label="' + (on ? 'Выключить уведомления' : 'Включить уведомления') + '" title="' + (on ? 'Выключить уведомления' : 'Включить уведомления') + '">' + icon(on ? 'bell' : 'bell-off') + '</button>';
    const hint = !notices.hint() || folder || query.trim() ? '' : '<div class="room-notice">' + icon('bell') + '<span>' + (bell === 'home' ? 'Чтобы получать уведомления на iPhone, добавь Seele на экран «Домой» и открой оттуда.' : 'Узнавай о новых сообщениях, даже когда Seele закрыт') + '</span>' +
      (bell === 'home' ? '' : '<button type="button" class="room-primary small" data-chat="notify">Включить</button>') + '<button type="button" class="icon-button soft" data-chat="notify-hide" aria-label="Скрыть">' + icon('x') + '</button></div>';
    const tab = (id, title, count) => '<button type="button" role="tab" data-chat="folder" data-id="' + id + '" aria-selected="' + (folder === id) + '"><span>' + title + '</span>' + (count ? '<i class="room-count">' + count + '</i>' : '') + '</button>';
    const tabs = query.trim() ? '' : '<div class="room-dm-tabs" role="tablist" aria-label="Личные сообщения" style="--at:' + screen.level + (slide?.what === 'tab' ? ';--from:' + slide.from + '" data-move' : '"') + '>' + tab('', 'Мои чаты', 0) + tab('requests', 'Запросы', requests.length) + '</div>';
    const empty = folder === 'requests' ? icon('user-plus') + 'Запросов нет. Если тебе напишет незнакомый человек, его сообщение появится здесь.' :
      icon('person') + 'Переписок пока нет. Найди человека по нику выше или нажми «Написать» у участника комнаты.';
    return head('Личные сообщения', '<span>Защищены сквозным шифрованием</span>', switcher) +
      '<div class="room-dm-top"><label class="room-search">' + icon('search') + '<input name="people-search" type="search" placeholder="Ник или @юзернейм" autocomplete="off" aria-label="Найти человека" value="' + esc(query) + '"></label>' + tabs + '</div>' + hint + results +
      (query.trim() ? '' : '<div class="room-threads" data-room-threads>' + (folder ? '' : '<button type="button" class="room-new-group" data-chat="group-new">' + icon('users') + '<span>Создать группу</span></button>') + folders + (rows || archive.length && (!prefs.archiveHidden || pulled) && '<i></i>' || '<p class="room-empty">' + empty + '</p>') + '</div>') +
      (undo ? undoBar() : '');
  }
  // У группы вместо буквы — значок с людьми.
  const face = (id, person) => isGroup(id) ? '<span class="room-avatar room-group-face" style="--hue:' + hueOf(person?.name) + '">' + (person?.avatar ? '<img src="' + esc(person.avatar) + '" alt="" decoding="sync">' : icon('users')) + '</span>' : avatar(person);
  // Большой круг с картинкой группы: нажатие открывает выбор фото.
  const photoButton = (name, photo) => '<button type="button" class="room-photo" data-chat="group-photo" aria-label="' + (photo ? 'Сменить картинку' : 'Выбрать картинку') + '">' + face('group:', {name, avatar: photo}) + '<i>' + icon('camera') + '</i></button>';
  const photoTools = photo => '<div class="room-photo-tools"><button type="button" class="room-secondary small" data-chat="group-photo">' + (photo ? 'Сменить картинку' : 'Выбрать картинку') + '</button>' +
    (photo ? '<button type="button" class="room-secondary small" data-chat="group-unphoto">Убрать картинку</button>' : '') + '</div>';
  // Второй шаг создания группы. Картинку можно не выбирать и просто нажать «Далее».
  const photoView = () => '<header class="room-head">' + backButton('pick-back') + '<div><h2 class="room-dm-title">Картинка группы</h2></div>' + closeButton + '</header>' +
    '<form id="room-group-form" class="room-group-form" data-room-form="group"></form>' +
    '<div class="room-photo-step">' + photoButton(pick.name, pick.photo) + '<h3>' + esc(pick.name) + '</h3>' + photoTools(pick.photo) +
    (pick.photo ? '' : '<p>Картинку можно добавить и потом</p>') + '</div>' +
    '<button type="submit" form="room-group-form" class="room-primary">Далее</button>';
  const closeButton = '<button class="icon-button soft" data-room="close" aria-label="Закрыть">' + icon('x') + '</button>';
  const backButton = action => '<button class="icon-button soft" data-chat="' + action + '" aria-label="Назад">' + icon('chevron') + '</button>';
  const searchField = (hint = 'Ник или @юзернейм') => '<label class="room-search">' + icon('search') + '<input name="people-search" type="search" placeholder="' + hint + '" autocomplete="off" aria-label="Найти человека" value="' + esc(query) + '"></label>';
  // Свои переписки, подходящие под поиск, и люди, найденные по нику.
  function matches(withGroups) {
    const text = query.trim().toLowerCase().replace(/^@/, '');
    const own = Object.entries(threads).filter(([id, thread]) => !thread.request && !thread.pending && (withGroups || !isGroup(id)) && !blocked.includes(id) && (!text || String(thread.name || '').toLowerCase().includes(text)))
      .sort((a, b) => b[1].at - a[1].at);
    const names = new Set(own.map(([, thread]) => thread.name));
    return {own, others: text ? found.filter(person => !names.has(person.nickname)) : []};
  }
  const nobody = () => '<p class="room-empty">' + (query.trim() ? searching ? 'Ищем…' : 'Никого не нашли' : icon('person') + 'Найди человека по нику выше') + '</p>';
  // Кого позвать в комнату.
  function inviteView(where) {
    const {own, others} = matches(true);
    const row = (look, name, note, action, done) => '<div class="room-thread room-found">' + look + '<span><b><span>' + esc(name) + '</span></b>' + (note ? '<small>' + note + '</small>' : '') + '</span>' +
      (done ? '<span class="room-done">' + icon('check') + '<span>Отправлено</span></span>' : '<button type="button" class="room-secondary small" ' + action + '>Позвать</button>') + '</div>';
    const list = own.map(([id, thread]) => row(face(id, thread), thread.name || 'Слушатель', isGroup(id) ? 'Группа' : '', 'data-chat="invite" data-id="' + esc(id) + '"', invited.has(id + '|' + where.code))).join('') +
      others.map(person => row(avatar({name: person.nickname, avatar: person.avatar}), person.nickname, person.handle ? '@' + esc(person.handle) : '', 'data-chat="invite-key" data-key="' + esc(person.key) + '"', false)).join('');
    return '<header class="room-head"><button class="icon-button soft" data-room="invite-close" aria-label="Назад">' + icon('chevron') + '</button><div><h2 class="room-dm-title">Позвать в комнату</h2><p>' + esc(where.name || '') + '</p></div>' + closeButton + '</header>' +
      searchField() + '<div class="room-threads">' + (list || nobody()) + '</div>' +
      '<button type="button" class="room-secondary" data-room="invite-link">' + icon('link') + 'Скопировать ссылку</button>';
  }
  // Выбор людей: для новой группы или чтобы добавить в свою.
  function pickView() {
    const members = new Set((pick.group ? groups[pick.group]?.people || [] : []).map(person => person.id));
    const {own, others} = matches(false);
    const row = (look, name, note, attrs, on) => '<button type="button" class="room-thread room-pick" ' + attrs + ' aria-pressed="' + on + '">' + look + '<span><b><span>' + esc(name) + '</span></b>' + (note ? '<small>' + note + '</small>' : '') + '</span><i class="room-check">' + (on ? icon('check') : '') + '</i></button>';
    const chosen = [...pick.ids.values()].filter(person => !own.some(([id]) => id === person.id));
    const list = chosen.map(person => row(avatar(person), person.name || 'Слушатель', '', 'data-chat="pick" data-id="' + esc(person.id) + '"', true)).join('') +
      own.filter(([id]) => !members.has(id)).map(([id, thread]) => row(avatar(thread), thread.name || 'Слушатель', '', 'data-chat="pick" data-id="' + esc(id) + '"', pick.ids.has(id))).join('') +
      others.map(person => row(avatar({name: person.nickname, avatar: person.avatar}), person.nickname, person.handle ? '@' + esc(person.handle) : '', 'data-chat="pick-key" data-key="' + esc(person.key) + '"', false)).join('');
    return '<header class="room-head">' + backButton('pick-close') + '<div><h2 class="room-dm-title">' + (pick.group ? 'Добавить людей' : 'Новая группа') + '</h2></div>' + closeButton + '</header>' +
      '<form id="room-group-form" class="room-group-form" data-room-form="group">' + (pick.group ? '' : '<label class="room-field"><span>Название группы</span><input name="group-name" maxlength="40" placeholder="Например, свои люди" autocomplete="off" value="' + esc(pick.name || '') + '"></label>') + '</form>' +
      searchField() + '<div class="room-threads">' + (list || nobody()) + '</div>' +
      '<button type="submit" form="room-group-form" class="room-primary">' + (pick.group ? 'Добавить' : 'Далее') + (pick.ids.size ? ' · ' + pick.ids.size : '') + '</button>';
  }
  function groupInfoView(group) {
    const owner = group.owner === me;
    const people = [...group.people].sort((a, b) => (a.pending ? 1 : 0) - (b.pending ? 1 : 0) || (b.id === group.owner ? 1 : 0) - (a.id === group.owner ? 1 : 0));
    return '<header class="room-head room-talk-head">' + backButton('group-back') + (owner ? '' : face(group.id, group)) + '<div><h2 class="room-dm-title">' + esc(group.name) + '</h2><p><span>Участников:</span> ' + group.people.filter(person => !person.pending).length + '</p></div>' + closeButton + '</header>' +
      (owner ? '<div class="room-photo-step small">' + photoButton(group.name, group.avatar) + photoTools(group.avatar) + '</div><form class="room-inline room-group-form" data-room-form="group-title"><input name="group-title" maxlength="40" value="' + esc(group.name) + '" autocomplete="off" aria-label="Название группы"><button type="submit" class="room-secondary">Сохранить</button></form>' : '') +
      '<button type="button" class="room-secondary" data-chat="group-add">' + icon('user-plus') + 'Добавить людей</button>' +
      '<div class="room-people-list room-group-people">' + people.map(person => '<div class="room-person">' + avatar(person) + '<span><b>' + esc(person.name) + badge(person) + (person.id === me ? ' <span>(вы)</span>' : '') + '</b><small>' +
        (person.pending ? 'Ещё не ответил на приглашение' : person.id === group.owner ? 'Создатель' : 'Участник') + '</small></span>' +
        (person.key && person.id !== me ? '<button type="button" class="room-secondary small" data-view="user" data-id="' + esc(person.key) + '">Профиль</button>' : '') +
        (owner && person.id !== me ? '<button type="button" class="room-danger small" data-chat="group-kick" data-id="' + esc(person.id) + '" data-name="' + esc(person.name) + '">Удалить</button>' : '') + '</div>').join('') + '</div>' +
      '<button type="button" class="room-danger" data-chat="group-leave" data-id="' + esc(group.id) + '">Выйти из группы</button>';
  }
  // Карточка приглашения вместо обычного текста.
  // Пока запрос незнакомого человека не принят, его ссылки остаются простым текстом.
  const linked = text => threads[open?.id]?.request ? esc(text) : withLinks(text, [location.hostname, 'seele-music.cc', 'www.seele-music.cc']);
  const inviteCard = (call, mine) => '<button type="button" class="room-call" data-chat="join" data-code="' + esc(call.code) + '">' + icon('headphones') + '<span><b>' + esc(call.name) + '</b><small>' +
    (mine ? 'Приглашение отправлено' : 'Зовёт слушать вместе') + '</small></span>' + (mine ? '' : '<i>Войти</i>') + '</button>';
  function groupLines() {
    let day = '', before = null;
    return history.filter(entry => !blocked.includes(entry.from)).slice(-shown).map(entry => {
      const date = dayTitle(entry.at), divider = date !== day ? '<p class="room-day">' + esc(date) + '</p>' : '';
      day = date;
      if (entry.system) {
        before = null;
        return divider + '<div class="room-system"><b>' + esc(entry.name) + '</b> ' + (groupEvents[entry.system] || '') + (entry.extra ? ' <b>' + esc(entry.extra) + '</b>' : '') + '</div>';
      }
      const mine = entry.from === me, joined = !divider && continues(before, entry), call = inviteOf(entry.text);
      before = entry;
      const profile = entry.key ? ' data-view="user" data-id="' + esc(entry.key) + '"' : ' disabled';
      return divider + '<div class="room-message' + (mine ? ' mine' : '') + (joined ? ' joined' : '') + '">' + (mine ? '' : '<button type="button" class="room-face"' + profile + ' aria-label="Открыть профиль">' + avatar(entry) + '</button>') + '<div><div class="room-say' + (call ? ' call' : '') + '">' +
        (mine || joined ? '' : '<p class="room-message-meta"><button type="button" class="room-name"' + profile + ' style="--hue:' + hueOf(entry.name) + '">' + esc(entry.name) + '</button>' + badge(entry) + '</p>') + (call ? inviteCard(call, mine) : '') +
        '<p class="room-text">' + (call ? '' : entry.text === null ? '<em>Пришло до входа на этом устройстве</em>' : linked(entry.text)) + '<span class="room-foot"><time>' + timeOf(entry.at) + '</time></span></p></div></div></div>';
    }).join('');
  }
  const blockButton = id => '<button type="button"' + (blocked.includes(id) ? '' : ' class="danger"') + ' data-chat="block" data-id="' + esc(id) + '">' + icon('block') + '<span>' + (blocked.includes(id) ? 'Разблокировать' : 'Заблокировать') + '</span></button>';
  const flagButtons = (id, thread, extra = '') => '<button type="button" data-chat="mute" data-id="' + esc(id) + '">' + icon(thread.muted ? 'bell' : 'bell-off') + '<span>' + (thread.muted ? 'Включить звук' : 'Заглушить') + '</span></button>' +
    '<button type="button" data-chat="archive" data-id="' + esc(id) + '">' + icon('archive') + '<span>' + (thread.archived ? 'Вернуть из архива' : 'В архив') + '</span></button>' + extra + (isGroup(id) ? '<button type="button" class="danger" data-chat="group-leave" data-id="' + esc(id) + '">' + icon('x') + '<span>Выйти из группы</span></button>' : blockButton(id) +
    '<button type="button" class="danger" data-chat="clear" data-id="' + esc(id) + '">' + icon('trash') + '<span>' + (sure === id ? 'Точно удалить чат?' : 'Удалить чат') + '</span></button>');
  function conversationView() {
    const thread = threads[open.id], group = isGroup(open.id);
    const isBlocked = blocked.includes(open.id);
    let day = '', before = null;
    const lines = group ? groupLines() : history.slice(-shown).map(entry => {
      const mine = entry.from === me;
      const date = dayTitle(entry.at);
      const divider = date !== day ? '<p class="room-day">' + esc(date) + '</p>' : '';
      day = date;
      const joined = !divider && continues(before, entry);
      before = entry;
      const call = inviteOf(entry.text);
      if (call) return divider + '<div class="room-bubble call' + (mine ? ' mine' : '') + (joined ? ' joined' : '') + '">' + inviteCard(call, mine) + '<p><time>' + timeOf(entry.at) + '</time></p></div>';
      return divider + '<div class="room-bubble' + (mine ? ' mine' : '') + (joined ? ' joined' : '') + '"><p>' +
        (entry.text === null ? '<em>Пришло до входа на этом устройстве</em>' : linked(entry.text)) + '<time>' + timeOf(entry.at) + '</time></p></div>';
    }).join('');
    const actions = !talkMenu ? '' : '<div class="room-menu room-talk-menu" style="--passed:-' + Math.round(performance.now() - menuAt) + 'ms">' +
      (group ? thread ? flagButtons(open.id, thread, '<button type="button" data-chat="group-open">' + icon('users') + '<span>Участники</span></button>') : '' :
        thread && !thread.request ? flagButtons(open.id, thread, '<button type="button" data-chat="code">' + icon('shield') + '<span>Код безопасности</span></button>') : '<button type="button" data-chat="code">' + icon('shield') + '<span>Код безопасности</span></button>' + blockButton(open.id)) + '</div>';
    return '<header class="room-head room-talk-head"><button class="icon-button soft" data-chat="back" aria-label="Назад">' + icon('chevron') + '</button>' +
      (group && !thread?.request ? '<button type="button" class="room-group-open" data-chat="group-open" title="Участники">' + face(open.id, thread || open) + '<span><b class="room-dm-title">' + esc(open.name || 'Группа') + '</b><small><span>Участников:</span> ' + Number(groups[open.id]?.people.filter(person => !person.pending).length || thread?.people || 1) + '</small></span></button>' :
        face(open.id, group && thread || open) + '<div><h2 class="room-dm-title">' + esc(open.name || 'Слушатель') + badge(thread || open) + '</h2><p>' + (group ? '' : icon('shield') + '<span>Зашифровано</span>') + '</p></div>') +
      (isBlocked || thread?.request || thread?.pending ? '' : '<button class="icon-button soft" data-chat="call" aria-label="Слушать вместе" title="Слушать вместе">' + icon(room() && invited.has(open.id + '|' + room().code) ? 'check' : 'headphones') + '</button>') +
      (group && thread?.request ? '' : '<button class="icon-button soft" data-chat="talk-menu" aria-expanded="' + talkMenu + '" aria-label="Ещё" title="Ещё">' + icon('more') + '</button>') +
      '<button class="icon-button soft" data-room="close" aria-label="Закрыть">' + icon('x') + '</button>' + actions + '</header>' +
      (code ? '<p class="room-code"><span>Сравни этот код с собеседником (например, при встрече). Если коды совпадают, никто не подменил ключи шифрования.</span><b>' + esc(code) + '</b><button type="button" class="room-secondary small" data-chat="code">Скрыть</button></p>' : '') +
      (waiting.length ? '<div class="room-note"><p>' + (waiting.some(device => !device.phone) ? 'Ты вошёл в аккаунт на другом компьютере или в браузере, и старые сообщения там не читаются. Открыть их там?' : 'Ты вошёл в аккаунт на другом телефоне, и старые сообщения там не читаются. Открыть их там?') +
        '</p><p>Если это был не ты, не нажимай и смени пароль.</p><button type="button" class="room-secondary small" data-chat="share"' + (sharing ? ' disabled' : '') + '>' + (sharing ? 'Открываем…' : 'Открыть переписку там') + '</button></div>' : '') +
      (history.some(entry => entry.text === null) ? '<p class="room-note">Чтобы прочитать старые сообщения здесь, открой эту переписку на устройстве, где они видны, и нажми «Открыть переписку там».</p>' : '') +
      '<div class="room-chat room-dm" data-room-scroll>' + (loadingHistory ? '<p class="room-empty">Загружаем…</p>' : lines || group && '<p class="room-empty">' + icon('users') + (thread?.request ? 'Прими приглашение, чтобы читать и писать в группе' : 'Сообщений пока нет. Напиши первым!') + '</p>' || '<p class="room-empty">Напиши первое сообщение. Его увидите только вы двое.</p>') + '</div>' +
      (keys && !keys.stored ? '<p class="room-note">Браузер не сохраняет ключи (приватный режим): после закрытия вкладки эту переписку здесь будет не прочитать.</p>' : '') +
      (isBlocked ? '<p class="room-note">Ты заблокировал этого человека</p>' :
        group && thread?.request ? '<div class="room-ask"><p><b>' + esc(thread.by || '') + '</b> <span>зовёт тебя в эту группу. Участники увидят твой ник и твои сообщения.</span></p><div><button type="button" class="room-secondary" data-chat="decline">Отклонить</button><button type="button" class="room-primary" data-chat="accept">Вступить</button></div></div>' :
        thread?.request ? '<div class="room-ask"><p>Этот человек хочет тебе написать. Пока не примешь запрос, он сможет прислать не больше трёх сообщений.</p><div><button type="button" class="room-secondary" data-chat="decline">Отклонить</button><button type="button" class="room-primary" data-chat="accept">Принять</button></div></div>' :
        thread?.pending && thread.count >= 3 ? '<p class="room-note">Запрос отправлен. Писать дальше можно будет, когда человек его примет.</p>' :
        (thread?.pending ? '<p class="room-note">Запрос отправлен. Пока его не приняли, можно прислать не больше трёх сообщений.</p>' : '') +
        '<form class="room-compose" data-room-form="dm"><input name="dm-message" maxlength="2000" placeholder="' + (group ? 'Сообщение' : 'Личное сообщение') + '" autocomplete="off" aria-label="' + (group ? 'Сообщение' : 'Личное сообщение') + '">' +
        '<button type="submit" class="icon-button" aria-label="Отправить">' + icon('send') + '</button></form>');
  }

  return {
    start() { if (started) return; started = true; connect(); },
    me: () => me,
    unread: () => globalUnread + directCount(),
    globalUnread: () => globalUnread,
    directUnread: directCount,
    bind, openFromNotice, slideView, dismiss,
    busy: () => busy,
    moving: () => !!slide && performance.now() - slide.at < slideTime,
    fewer() { shown = page; },
    more(section) {
      if (shown >= (section === 'global' ? global : open && !pane && !pick ? history : []).length) return false;
      shown += page;
      return true;
    },
    // Тот же список на том же месте: после перерисовки прокрутку сохраняем.
    steady: () => !slide,
    left() { busy = false; pulled = false; rowMenu = ''; folder = open ? folder : ''; awaiting = null; if (query) { query = ''; found = []; } },
    globalView, directView, openDirect, search, inviteView,
    // Кого позвать, как только создастся комната (нажали наушники в переписке, а комнаты ещё нет).
    awaiting: () => awaiting,
    forgetAwaiting() { awaiting = null; },
    deliver(where) { const target = awaiting; awaiting = null; if (target) invite(target, where); },
    profileChanged() { send({type: 'profile'}); },
    seen(section) {
      if (section === 'global') globalUnread = 0;
      if (section === 'direct' && open && threads[open.id]?.unread) { threads[open.id].unread = 0; send({type: 'read', with: open.id}); }
    },
    click(target) {
      heldAt = 0;
      const action = target.dataset.chat, id = target.dataset.id;
      const person = {id, name: target.dataset.name || '', avatar: target.dataset.avatar || null};
      if (talkMenu && !['clear', 'talk-menu'].includes(action)) { talkMenu = false; sure = ''; changed(); }
      switch (action) {
        case 'talk-menu': talkMenu = !talkMenu; sure = ''; menuAt = performance.now(); changed(); return 'stay';
        case 'person':
          menu = menu === target.dataset.msg ? '' : target.dataset.msg || '';
          changed(); return 'stay';
        case 'write': menu = ''; openDirect(person); return 'direct';
        case 'find-write': {
          const key = target.dataset.key;
          if (!key) return 'stay';
          if (!send({type: 'resolve', key})) toast('Нет связи');
          return 'stay';
        }
        case 'invite-key': case 'pick-key': {
          const key = target.dataset.key;
          intents.set(key, action === 'pick-key' ? 'pick' : 'invite');
          if (!send({type: 'resolve', key})) toast('Нет связи');
          return 'stay';
        }
        case 'invite': invite({id, name: threads[id]?.name || '', avatar: threads[id]?.avatar || null}); return 'stay';
        case 'join': join(target.dataset.code); return 'stay';
        case 'call': {
          const where = room();
          if (where && !invited.has(open.id + '|' + where.code)) { invite({...open}); return 'stay'; }
          if (!where) awaiting = {...open};
          return 'room';
        }
        case 'group-new': pick = {ids: new Map()}; rowMenu = ''; search(''); return 'stay';
        case 'group-add': pick = {group: open.id, ids: new Map()}; search(''); return 'stay';
        case 'pick-back': pick.step = ''; changed(); return 'stay';
        case 'group-photo': case 'group-unphoto': {
          const target = pick ? pick : open?.id;
          const save = photo => {
            if (target === pick && pick) { pick.photo = photo; changed(); }
            else if (typeof target === 'string' && !send({type: 'group-photo', id: target, photo: photo ? photo.split(',')[1] : null})) toast('Нет связи');
          };
          if (action === 'group-unphoto') save(null);
          else pickGroupPhoto().then(photo => { if (photo) save(photo); }, () => toast(errors.bad_photo));
          return 'stay';
        }
        case 'pick-close': pick = null; search(''); return 'stay';
        case 'pick':
          if (pick.ids.has(id)) pick.ids.delete(id); else pick.ids.set(id, {id, name: threads[id]?.name || '', avatar: threads[id]?.avatar || null});
          changed(); return 'stay';
        case 'group-open':
          pane = 'info'; send({type: 'group-info', id: open.id});
          changed(); return 'stay';
        case 'group-back': pane = ''; changed(); return 'stay';
        case 'group-kick':
          if (window.confirm('Удалить из группы?' + '\n' + person.name) && !send({type: 'group-kick', id: open.id, who: id})) toast('Нет связи');
          return 'stay';
        case 'group-leave':
          rowMenu = ''; changed();
          if (window.confirm('Выйти из группы?' + '\n' + (threads[id]?.name || '')) && !send({type: 'group-leave', id})) toast('Нет связи');
          return 'stay';
        case 'open': openDirect(person); return 'stay';
        case 'folder': folder = id; rowMenu = ''; changed(); return 'stay';
        case 'archive-hide': {
          const hide = !prefs.archiveHidden;
          rowMenu = '';
          if (hide) foldThen('archive', () => hideArchive(true)); else hideArchive(false);
          return 'stay';
        }
        case 'archive': rowMenu = ''; foldThen(id, () => archiveThread(id)); return 'stay';
        case 'clear':
          // Первое нажатие переспрашивает, второе удаляет.
          clearTimeout(sureTimer);
          if (sure !== id) {
            sure = id;
            sureTimer = setTimeout(() => { if (sure) { sure = ''; changed(); } }, 4000);
            changed();
          } else {
            sure = rowMenu = ''; talkMenu = false;
            if (open) clearThread(id); else foldThen(id, () => clearThread(id));
          }
          return 'stay';
        case 'undo': { const back = undo?.back; undo = null; if (back) back(); else changed(); return 'stay'; }
        case 'mute': {
          const value = !threads[id]?.muted;
          rowMenu = '';
          if (!send({type: 'flag', id, muted: value})) { toast('Нет связи'); return 'stay'; }
          if (threads[id]) threads[id].muted = value;
          toast(isGroup(id) ? value ? 'Уведомления группы выключены' : 'Уведомления группы включены' : value ? 'Уведомления от этого человека выключены' : 'Уведомления от этого человека включены');
          changed(); return 'stay';
        }
        case 'accept': case 'decline':
          if (!send({type: action, id: open.id})) { toast('Нет связи'); return 'stay'; }
          if (isGroup(open.id)) {
            const target = {id: open.id, name: open.name};
            delete threads[open.id].request;
            if (action === 'accept') { folder = ''; openDirect(target); } else { delete threads[open.id]; open = null; history = []; changed(); }
            return 'stay';
          }
          if (action === 'accept') { delete threads[open.id].request; folder = ''; } else { delete threads[open.id]; open = null; history = []; }
          changed(); return 'stay';
        case 'notify':
          if (notices.state() === 'denied') toast('Уведомления запрещены в настройках браузера. Разреши их для seele-music.cc.');
          else if (notices.state() === 'on') notices.disable();
          else notices.enable().then(state => { if (state === 'on') toast('Уведомления включены'); });
          return 'stay';
        case 'notify-hide': notices.hideHint(); return 'stay';
        case 'back': open = null; history = []; code = ''; pane = ''; send({type: 'threads'}); changed(); return 'stay';
        case 'delete': send({type: 'delete', id}); return 'stay';
        case 'ban':
          if (window.confirm('Закрыть доступ к общему чату?' + '\n' + person.name)) send({type: 'ban', id});
          menu = ''; changed(); return 'stay';
        case 'block-person':
          if (window.confirm('Заблокировать? Этот человек не увидит твой профиль, не сможет подписаться и писать тебе лично.')) send({type: 'block', id, blocked: true});
          menu = ''; changed(); return 'stay';
        case 'block': {
          const now = blocked.includes(id);
          rowMenu = sure = ''; changed();
          if (!now && !window.confirm('Заблокировать? Этот человек не увидит твой профиль, не сможет подписаться и писать тебе лично.')) return 'stay';
          if (!send({type: 'block', id, blocked: !now})) toast('Нет связи');
          return 'stay';
        }
        case 'share': shareHistory(); return 'stay';
        case 'code': if (code) { code = ''; changed(); } else showCode(); return 'stay';
      }
      return 'stay';
    },
    async submit(kind, form) {
      if (kind === 'global') {
        const input = form.querySelector('[name="global-message"]');
        const text = input.value.trim();
        if (!text) return;
        // Сообщение видно как «Отправляется…», пока сервер не подтвердит. При обрыве уйдёт само после переподключения.
        outbox.push({cid: crypto.randomUUID().replace(/-/g, '').slice(0, 20), text});
        input.value = '';
        if (connected) { const last = outbox.at(-1); send({type: 'say', text: last.text, cid: last.cid}); clearTimeout(outboxTimer); outboxTimer = setTimeout(() => { if (outbox.length) drop(); }, 8000); }
        else { retry = 0; connect(); }
        changed();
      } else if (kind === 'group-title') {
        const name = form.querySelector('[name="group-title"]').value.trim();
        if (!name) { toast(errors.group_name); return; }
        toast(send({type: 'group-name', id: open.id, name}) ? 'Сохранено' : 'Нет связи');
      } else if (kind === 'group') {
        if (!pick) return;
        const name = pick.step ? pick.name : form.querySelector('[name="group-name"]')?.value.trim();
        if (!pick.group && !name) { toast(errors.group_name); form.querySelector('[name="group-name"]').focus(); return; }
        if (!pick.ids.size) { toast('Выбери хотя бы одного человека'); return; }
        if (!pick.group && !pick.step) { pick.name = name; pick.step = 'photo'; document.activeElement?.blur?.(); changed(); return; }
        // Двойное нажатие не создаёт вторую группу.
        if (Date.now() - (pick.sent || 0) < 5000) return;
        pick.sent = Date.now();
        const ids = [...pick.ids.keys()];
        if (!send(pick.group ? {type: 'group-add', id: pick.group, ids} : {type: 'group-new', name, ids, photo: pick.photo ? pick.photo.split(',')[1] : undefined})) { pick.sent = 0; toast('Нет связи'); }
      } else if (kind === 'dm') {
        const input = form.querySelector('[name="dm-message"]');
        const text = input.value.trim();
        if (!text) return;
        input.disabled = true;
        try { if (await sendTo(open, text)) input.value = ''; } finally { input.disabled = false; input.focus(); }
      }
    },
  };
}
