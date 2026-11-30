// «Устройства»: all tabs and apps of one account see each other and can hand playback over.
const ID_KEY = 'ongaku-device-id', NAME_KEY = 'ongaku-device-name';
const read = key => { try { return localStorage.getItem(key) || ''; } catch { return ''; } };
const write = (key, value) => { try { localStorage.setItem(key, value); } catch {} };

function deviceKind() {
  const ua = navigator.userAgent;
  if (/OngakuAndroid|; wv\)/.test(ua)) return 'app';
  if (/iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) return 'tablet';
  if (/Android|iPhone|Mobile/.test(ua)) return 'phone';
  return 'computer';
}
function defaultName(kind) {
  const ua = navigator.userAgent;
  const system = /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) && !/iPhone|iPad/.test(ua) ? 'Mac' : /iPhone/.test(ua) ? 'iPhone' :
    /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Linux/.test(ua) ? 'Linux' : '';
  const base = kind === 'computer' ? 'Компьютер' : kind === 'tablet' ? 'Планшет' : 'Телефон';
  return system ? base + ' · ' + system : base;
}

export function createDevices({onDevices, onState, onCommand, onError}) {
  let id = read(ID_KEY);
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
    id = 'd' + crypto.randomUUID().replace(/-/g, '').slice(0, 20);
    write(ID_KEY, id);
  }
  const kind = deviceKind();
  let name = read(NAME_KEY) || defaultName(kind);
  let socket = null, retry = 0, retryTimer = 0, pingTimer = 0, stopped = false;
  let devices = [], lastState = null, stateTimer = 0, pendingState;

  function connect() {
    if (stopped || socket || typeof WebSocket !== 'function') return;
    const url = new URL('/api/devices/socket', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    url.search = new URLSearchParams({device: id, name, kind}).toString();
    let ws;
    try { ws = new WebSocket(url); } catch { schedule(); return; }
    socket = ws;
    ws.onopen = () => {
      retry = 0;
      ws.send(JSON.stringify({type: 'hello'}));
      if (lastState) ws.send(JSON.stringify({type: 'state', state: lastState}));
      clearInterval(pingTimer);
      pingTimer = setInterval(() => { try { ws.send('ping'); } catch {} }, 45000);
    };
    ws.onmessage = event => {
      if (event.data === 'pong') return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message.type === 'devices') {
        devices = (message.devices || []).filter(device => device && typeof device.id === 'string');
        onDevices?.(list());
      } else if (message.type === 'state') {
        const device = devices.find(item => item.id === message.from);
        if (device) device.state = message.state;
        onState?.(message.from, message.state);
      } else if (message.type === 'command' && message.command) {
        onCommand?.(message.command, {id: message.from, name: message.fromName});
      } else if (message.type === 'error') onError?.(message.error, message.to);
    };
    ws.onclose = event => {
      if (socket === ws) socket = null;
      clearInterval(pingTimer);
      if (event.code === 4000) return; // the same device connected again elsewhere (another tab)
      schedule();
    };
    ws.onerror = () => { try { ws.close(); } catch {} };
  }
  function schedule() {
    if (stopped) return;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, Math.min(30000, 1000 * 2 ** retry++));
  }
  function send(message) {
    if (socket?.readyState !== 1) return false;
    socket.send(JSON.stringify(message));
    return true;
  }
  function list() {
    return devices.map(device => ({...device, self: device.id === id}));
  }
  // Playback state is sent at most once a second.
  function report(state) {
    pendingState = state;
    if (stateTimer) return;
    const flush = () => {
      stateTimer = 0;
      const next = pendingState;
      if (JSON.stringify(next) === JSON.stringify(lastState)) return;
      lastState = next;
      send({type: 'state', state: next});
    };
    stateTimer = setTimeout(flush, 900);
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !socket) { retry = 0; connect(); }
  });
  window.addEventListener('online', () => { retry = 0; connect(); });
  return {
    start() { stopped = false; connect(); },
    stop() { stopped = true; clearTimeout(retryTimer); try { socket?.close(); } catch {} },
    id: () => id,
    name: () => name,
    kind,
    rename(next) {
      name = String(next || '').trim().slice(0, 40) || defaultName(kind);
      write(NAME_KEY, name);
      try { socket?.close(); } catch {}
      socket = null;
      retry = 0;
      connect();
    },
    list,
    connected: () => socket?.readyState === 1,
    report,
    command(to, command) { return send({type: 'command', to, command}); },
  };
}
