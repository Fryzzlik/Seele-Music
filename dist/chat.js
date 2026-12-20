// «Общение»: общий чат Seele и личные сообщения со сквозным шифрованием.
// Общий чат — только текст. Личные сообщения шифруются здесь, в браузере (см. chat-crypto.js), сервер видит только шифр.
import {icon, escape as esc} from './ui.js?v=43';
import {createDeviceKeys, sealMessage, openMessage, safetyCode} from './chat-crypto.js';

const timeOf = at => { try { return new Date(at).toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'}); } catch { return ''; } };
const dayOf = at => { try { return new Date(at).toLocaleDateString('ru-RU', {day: 'numeric', month: 'short'}); } catch { return ''; } };
const errors = {
  banned: 'Владелец закрыл тебе доступ к общему чату',
  slow_down: 'Не так быстро',
  not_allowed: 'Это может только владелец',
  blocked: 'Собеседник ограничил тебе личные сообщения',
  bad_message: 'Сообщение не отправлено',
};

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
      keys = {...await createDeviceKeys(), device: 'k' + crypto.randomUUID().replace(/-/g, '').slice(0, 22)};
      await new Promise((resolve, reject) => {
        const request = db.transaction('keys', 'readwrite').objectStore('keys').put(keys, name);
        request.onsuccess = resolve;
        request.onerror = () => reject(request.error);
      });
    }
    return {...keys, stored: true};
  } catch {
    // Без IndexedDB (например, приватный режим) ключ живёт до закрытия вкладки.
    return {...await createDeviceKeys(), device: 'k' + crypto.randomUUID().replace(/-/g, '').slice(0, 22), stored: false};
  }
}

export function createChat({toast, changed, visible}) {
  let socket = null, retry = 0, retryTimer = 0, pingTimer = 0, started = false;
  let me = '', admin = false, banned = false, online = 0, connected = false;
  let global = [], globalUnread = 0, menu = '';
  let threads = {}, blocked = [], open = null, history = [], loadingHistory = false, code = '';
  let query = '', found = [], searching = false, searchTimer = 0, searchToken = 0;
  // Поиск людей по нику или @юзернейму — тот же поиск, что на странице «Поиск».
  function search(value) {
    query = String(value || '').slice(0, 40);
    clearTimeout(searchTimer);
    const text = query.trim();
    if (!text) { found = []; searching = false; changed(); return; }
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
  let keys = null, keyRequests = new Map(), keyRef = 0;
  const avatar = person =>
    '<span class="room-avatar">' + (person?.avatar ? '<img src="' + esc(person.avatar) + '" alt="" loading="lazy">' : esc((person?.name || '?').slice(0, 1).toUpperCase())) + '</span>';

  function connect() {
    if (socket || typeof WebSocket !== 'function') return;
    const url = new URL('/api/chat/socket', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws;
    try { ws = new WebSocket(url); } catch { schedule(); return; }
    socket = ws;
    ws.onopen = () => {
      retry = 0; connected = true;
      clearInterval(pingTimer);
      pingTimer = setInterval(() => { try { ws.send('ping'); } catch {} }, 45000);
      send({type: 'threads'});
      if (open) send({type: 'history', with: open.id});
    };
    ws.onmessage = event => {
      if (event.data === 'pong') return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      receive(message);
    };
    ws.onclose = () => {
      if (socket === ws) socket = null;
      connected = false;
      clearInterval(pingTimer);
      schedule();
      changed();
    };
    ws.onerror = () => { try { ws.close(); } catch {} };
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
        prepareKeys();
        changed();
        break;
      case 'message':
        global.push(message.message);
        if (global.length > 200) global.splice(0, global.length - 200);
        if (message.message.from !== me && !visible('global')) globalUnread++;
        changed();
        break;
      case 'deleted':
        global = global.filter(entry => entry.id !== message.id);
        changed();
        break;
      case 'banned': banned = true; toast(errors.banned); changed(); break;
      case 'error': toast(errors[message.error] || 'Не получилось'); break;
      case 'keys': keyRequests.get(message.ref)?.(message.keys); keyRequests.delete(message.ref); break;
      case 'resolved': {
        const person = message.person;
        if (message.self) toast('Это ты');
        else if (!person) toast('Этот человек ещё не заходил в «Общение» после обновления. Написать ему лично можно будет, когда он зайдёт.');
        else { openDirect(person); changed(); }
        break;
      }
      case 'threads':
        threads = message.threads || {};
        blocked = message.blocked || [];
        changed();
        break;
      case 'history':
        if (open?.id !== message.with) return;
        history = await Promise.all((message.messages || []).map(decrypt));
        loadingHistory = false;
        changed();
        break;
      case 'dm': {
        const entry = message.message;
        const other = entry.from === me ? entry.to : entry.from;
        if (open?.id === other) {
          history.push(await decrypt(entry));
          if (history.length > 120) history.splice(0, history.length - 120);
          if (entry.from !== me && visible('direct')) send({type: 'read', with: other});
          else if (entry.from !== me) bump(other);
        } else if (entry.from !== me) bump(other);
        if (threads[other]) threads[other].at = entry.at;
        else send({type: 'threads'});
        changed();
        break;
      }
    }
  }
  function bump(other) {
    if (threads[other]) threads[other].unread = (threads[other].unread || 0) + 1;
    else send({type: 'threads'});
  }
  async function prepareKeys() {
    if (!me || !crypto?.subtle) return;
    if (!keys || keys.owner !== me) keys = {...await deviceKeys(me), owner: me};
    send({type: 'key', device: keys.device, pub: keys.pub});
  }
  async function decrypt(entry) {
    const text = keys ? await openMessage(entry, keys) : null;
    return {id: entry.id, from: entry.from, at: entry.at, text, pub: entry.pub};
  }
  function requestKeys(ids) {
    return new Promise(resolve => {
      const ref = ++keyRef;
      keyRequests.set(ref, resolve);
      if (!send({type: 'keys', ids, ref})) { keyRequests.delete(ref); resolve(null); }
      setTimeout(() => { if (keyRequests.has(ref)) { keyRequests.delete(ref); resolve(null); } }, 8000);
    });
  }
  async function sendDirect(text) {
    if (!open || !keys) return false;
    const found = await requestKeys([open.id, me]);
    if (!found) { toast('Нет связи'); return false; }
    const theirs = found[open.id] || [];
    if (!theirs.length) { toast('Собеседник ещё не заходил в Seele после обновления. Личное сообщение можно будет отправить, когда он зайдёт.'); return false; }
    const mine = [{device: keys.device, pub: keys.pub}, ...(found[me] || [])];
    const boxes = await sealMessage(text, keys, [...theirs, ...mine], me, open.id);
    return send({type: 'dm', to: open.id, device: keys.device, pub: keys.pub, boxes, person: {name: open.name, avatar: open.avatar || null}});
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
    open = {id: person.id, name: person.name || threads[person.id]?.name || '', avatar: person.avatar || threads[person.id]?.avatar || null};
    history = []; loadingHistory = true; code = '';
    if (threads[person.id]) threads[person.id].unread = 0;
    send({type: 'history', with: person.id});
    changed();
  }

  // ---------- интерфейс ----------
  const head = (title, subtitle, extra = '') => '<header class="room-head"><div><h2>' + title + '</h2><p>' + subtitle + '</p></div>' + extra +
    '<button class="icon-button soft" data-room="close" aria-label="Закрыть">' + icon('x') + '</button></header>';
  function globalView() {
    globalUnread = 0;
    let day = '';
    const lines = global.map(entry => {
      const mine = entry.from === me;
      const date = dayOf(entry.at);
      const divider = date !== day ? '<p class="room-day">' + esc(date) + '</p>' : '';
      day = date;
      const tools = (mine || admin) ? '<button type="button" class="room-message-tool" data-chat="delete" data-id="' + esc(entry.id) + '" aria-label="Удалить сообщение">' + icon('x') + '</button>' : '';
      // Нажатие на имя или аватарку открывает профиль человека (data-view="user" ловит сам плеер).
      const profile = entry.key ? ' data-view="user" data-id="' + esc(entry.key) + '"' : ' data-chat="person" data-msg="' + esc(entry.id) + '"';
      const who = '<button type="button" class="room-name"' + profile + ' title="Открыть профиль">' + esc(entry.name) + '</button>';
      const face = '<button type="button" class="room-face"' + profile + ' aria-label="Открыть профиль">' + avatar(entry) + '</button>';
      const more = mine ? '' : '<button type="button" class="room-message-tool" data-chat="person" data-msg="' + esc(entry.id) + '" aria-label="Ещё">' + icon('more') + '</button>';
      const actions = menu === entry.id ? '<div class="room-menu">' +
        (entry.key ? '<button type="button" data-view="user" data-id="' + esc(entry.key) + '">' + icon('person') + '<span>Профиль</span></button>' : '') +
        '<button type="button" data-chat="write" data-id="' + esc(entry.from) + '" data-name="' + esc(entry.name) + '" data-avatar="' + esc(entry.avatar || '') + '">' + icon('room') + '<span>Написать лично</span></button>' +
        (admin ? '<button type="button" class="danger" data-chat="ban" data-id="' + esc(entry.from) + '" data-name="' + esc(entry.name) + '">' + icon('x') + '<span>Закрыть доступ к общему чату</span></button>' : '') + '</div>' : '';
      return divider + '<div class="room-message' + (mine ? ' mine' : '') + '">' + face + '<div><p class="room-message-meta">' + who +
        (entry.admin ? ' <span class="room-tag">Seele</span>' : '') + ' <time>' + timeOf(entry.at) + '</time>' + more + tools + '</p><p class="room-text">' + esc(entry.text) + '</p>' +
        actions + '</div></div>';
    }).join('');
    return head('Общий чат', '<span>Все слушатели Seele</span>' + (online ? ' · <span>в сети:</span> ' + online : '') + (connected ? '' : ' · <span>нет связи</span>')) +
      '<div class="room-chat" data-room-scroll>' + (lines || '<p class="room-empty">Сообщений пока нет. Напиши первым!</p>') + '</div>' +
      (banned ? '<p class="room-note">Владелец закрыл тебе доступ к общему чату</p>' :
        '<form class="room-compose" data-room-form="global"><input name="global-message" maxlength="500" placeholder="Сообщение для всех" autocomplete="off" aria-label="Сообщение для всех">' +
        '<button type="submit" class="icon-button" aria-label="Отправить">' + icon('send') + '</button></form><p class="room-hint">Только текст. Будь вежлив: сообщения видят все.</p>');
  }
  function directView() {
    if (open) return conversationView();
    const list = Object.entries(threads).sort((a, b) => b[1].at - a[1].at);
    const rows = list.map(([id, thread]) => '<button type="button" class="room-thread" data-chat="open" data-id="' + esc(id) + '" data-name="' + esc(thread.name) + '" data-avatar="' + esc(thread.avatar || '') + '">' +
      avatar(thread) + '<span><b>' + esc(thread.name || 'Слушатель') + '</b><small>' + (blocked.includes(id) ? '<span>Заблокирован</span>' : timeOf(thread.at) + ' · ' + dayOf(thread.at)) + '</small></span>' +
      (thread.unread ? '<i class="room-count">' + thread.unread + '</i>' : '') + '</button>').join('');
    const people = found.map(person => '<div class="room-thread room-found">' +
      '<button type="button" class="room-face" data-view="user" data-id="' + esc(person.key) + '" aria-label="Открыть профиль">' + avatar({name: person.nickname, avatar: person.avatar}) + '</button>' +
      '<span><b>' + esc(person.nickname) + '</b><small>' + (person.handle ? '@' + esc(person.handle) : '') + '</small></span>' +
      '<button type="button" class="room-secondary small" data-view="user" data-id="' + esc(person.key) + '">Профиль</button>' +
      '<button type="button" class="room-secondary small" data-chat="find-write" data-key="' + esc(person.key) + '" data-name="' + esc(person.nickname) + '" data-avatar="' + esc(person.avatar || '') + '">Написать</button></div>').join('');
    const results = query.trim() ? '<div class="room-threads">' + (people || '<p class="room-empty">' + (searching ? 'Ищем…' : 'Никого не нашли') + '</p>') + '</div>' : '';
    return head('Личные сообщения', '<span>Защищены сквозным шифрованием</span>') +
      '<label class="room-search">' + icon('search') + '<input name="people-search" type="search" placeholder="Найти человека по нику или @юзернейму" autocomplete="off" aria-label="Найти человека" value="' + esc(query) + '"></label>' + results +
      '<p class="room-lock">' + icon('shield') + '<span>Личные сообщения шифруются на твоём устройстве. Прочитать их можете только вы двое — даже Seele их не видит.</span></p>' +
      (query.trim() ? '' : '<div class="room-threads">' + (rows || '<p class="room-empty">Переписок пока нет. Найди человека по нику выше или нажми «Написать» у участника комнаты.</p>') + '</div>');
  }
  function conversationView() {
    const isBlocked = blocked.includes(open.id);
    let day = '';
    const lines = history.map(entry => {
      const mine = entry.from === me;
      const date = dayOf(entry.at);
      const divider = date !== day ? '<p class="room-day">' + esc(date) + '</p>' : '';
      day = date;
      return divider + '<div class="room-bubble' + (mine ? ' mine' : '') + '"><p>' +
        (entry.text === null ? '<em>Сообщение зашифровано для другого устройства</em>' : esc(entry.text)) + '</p><time>' + timeOf(entry.at) + '</time></div>';
    }).join('');
    return '<header class="room-head"><button class="icon-button soft" data-chat="back" aria-label="Назад">' + icon('chevron') + '</button>' + avatar(open) +
      '<div><h2 class="room-dm-title">' + esc(open.name || 'Слушатель') + '</h2><p>' + icon('shield') + '<span>Сквозное шифрование</span></p></div>' +
      '<button class="icon-button soft" data-room="close" aria-label="Закрыть">' + icon('x') + '</button></header>' +
      '<div class="room-dm-tools"><button type="button" class="room-secondary small" data-chat="code">' + icon('shield') + '<span>Код безопасности</span></button>' +
      '<button type="button" class="room-danger small" data-chat="block">' + (isBlocked ? '<span>Разблокировать</span>' : '<span>Заблокировать</span>') + '</button></div>' +
      (code ? '<p class="room-code"><span>Сравни этот код с собеседником (например, при встрече). Если коды совпадают, никто не подменил ключи шифрования.</span><b>' + esc(code) + '</b></p>' : '') +
      '<div class="room-chat room-dm" data-room-scroll>' + (loadingHistory ? '<p class="room-empty">Загружаем…</p>' : lines || '<p class="room-empty">Напиши первое сообщение. Его увидите только вы двое.</p>') + '</div>' +
      (keys && !keys.stored ? '<p class="room-note">Браузер не сохраняет ключи (приватный режим): после закрытия вкладки эту переписку здесь будет не прочитать.</p>' : '') +
      (isBlocked ? '<p class="room-note">Ты заблокировал этого человека</p>' :
        '<form class="room-compose" data-room-form="dm"><input name="dm-message" maxlength="2000" placeholder="Личное сообщение" autocomplete="off" aria-label="Личное сообщение">' +
        '<button type="submit" class="icon-button" aria-label="Отправить">' + icon('send') + '</button></form>');
  }

  return {
    start() { if (started) return; started = true; connect(); },
    me: () => me,
    unread: () => globalUnread + Object.values(threads).reduce((sum, thread) => sum + (thread.unread || 0), 0),
    globalUnread: () => globalUnread,
    directUnread: () => Object.values(threads).reduce((sum, thread) => sum + (thread.unread || 0), 0),
    globalView, directView, openDirect, search,
    seen(section) {
      if (section === 'global') globalUnread = 0;
      if (section === 'direct' && open && threads[open.id]?.unread) { threads[open.id].unread = 0; send({type: 'read', with: open.id}); }
    },
    click(target) {
      const action = target.dataset.chat, id = target.dataset.id;
      const person = {id, name: target.dataset.name || '', avatar: target.dataset.avatar || null};
      switch (action) {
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
        case 'open': openDirect(person); return 'stay';
        case 'back': open = null; history = []; code = ''; send({type: 'threads'}); changed(); return 'stay';
        case 'delete': send({type: 'delete', id}); return 'stay';
        case 'ban':
          if (window.confirm('Закрыть доступ к общему чату?' + '\n' + person.name)) send({type: 'ban', id});
          menu = ''; changed(); return 'stay';
        case 'block': {
          const now = blocked.includes(open.id);
          if (!now && !window.confirm('Заблокировать? Этот человек не сможет писать тебе лично.')) return 'stay';
          send({type: 'block', id: open.id, blocked: !now});
          return 'stay';
        }
        case 'code': if (code) { code = ''; changed(); } else showCode(); return 'stay';
      }
      return 'stay';
    },
    async submit(kind, form) {
      if (kind === 'global') {
        const input = form.querySelector('[name="global-message"]');
        const text = input.value.trim();
        if (text && send({type: 'say', text})) input.value = '';
        else if (text) toast('Нет связи');
      } else if (kind === 'dm') {
        const input = form.querySelector('[name="dm-message"]');
        const text = input.value.trim();
        if (!text) return;
        input.disabled = true;
        try { if (await sendDirect(text)) input.value = ''; } finally { input.disabled = false; input.focus(); }
      }
    },
  };
}
