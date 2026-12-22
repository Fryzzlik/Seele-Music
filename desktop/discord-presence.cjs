const { createConnection } = require('node:net');
const { randomUUID } = require('node:crypto');

const frameLimit = 64 * 1024;
const retryDelay = 15000;
const sourceNames = new Map([
  ['youtube', 'YouTube'], ['soundcloud', 'SoundCloud'], ['spotify', 'Spotify'],
  ['seele', 'Seele'], ['local', 'Local files']
]);
const appIcon = 'https://seele-music.cc/assets/icon-192.png';
const imageDomains = ['ytimg.com', 'googleusercontent.com', 'sndcdn.com', 'scdn.co', 'spotifycdn.com'];

function discordApplicationId(value) {
  return typeof value === 'string' && /^\d{17,20}$/.test(value.trim()) ? value.trim() : '';
}

const site = 'https://seele-music.cc';
// Обложка песни, которую загрузили в Seele. Номер ?v= оставляем: иначе Discord показывал бы старую картинку после замены.
const uploadedCover = /^\/api\/community\/tracks\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/cover(?:\?v=\d+)?$/;

function publicCover(value) {
  if (typeof value !== 'string' || value.length > 1024) return appIcon;
  if (uploadedCover.test(value)) return site + value;
  if (!URL.canParse(value)) return appIcon;
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    imageDomains.some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain))
    ? url.origin + url.pathname : appIcon;
}

function activityFor(player) {
  if (!player?.playing || !player.title || !sourceNames.has(player.source)) return null;
  const title = player.title.slice(0, 128).padEnd(2, ' ');
  const source = sourceNames.get(player.source);
  const state = player.artist ? player.artist.slice(0, 120 - source.length) + ' · ' + source : source;
  return {
    type: 2,
    details: title,
    state,
    assets: {
      large_image: publicCover(player.cover),
      large_text: title,
      small_image: appIcon,
      small_text: 'Seele'
    }
  };
}

function encode(opcode, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  const frame = Buffer.alloc(8 + body.length);
  frame.writeUInt32LE(opcode);
  frame.writeUInt32LE(body.length, 4);
  body.copy(frame, 8);
  return frame;
}

function createDiscordPresence({ connect = index => createConnection('\\\\?\\pipe\\discord-ipc-' + index) } = {}) {
  let socket, retry, handshake, ready = false, clientId = '', desired = null, sent;
  let nextIndex = 0;

  function disconnect() {
    clearTimeout(retry);
    clearTimeout(handshake);
    retry = handshake = null;
    const connection = socket;
    socket = null;
    ready = false;
    sent = undefined;
    connection?.destroy();
  }

  function publish() {
    if (!ready) return;
    const key = JSON.stringify(desired);
    if (key === sent) return;
    sent = key;
    socket.write(encode(1, {
      cmd: 'SET_ACTIVITY',
      args: { pid: process.pid, activity: desired },
      nonce: randomUUID()
    }));
  }

  function attach() {
    retry = null;
    if (!clientId || !desired || socket) return;
    let input = Buffer.alloc(0);
    const connection = connect(nextIndex);
    socket = connection;
    handshake = setTimeout(() => connection.destroy(), 5000);
    connection.on('connect', () => {
      connection.write(encode(0, { v: 1, client_id: clientId }));
    });
    connection.on('error', () => {});
    connection.on('close', () => {
      if (socket !== connection) return;
      const wasReady = ready;
      disconnect();
      if (!clientId || !desired) return;
      nextIndex = wasReady ? 0 : (nextIndex + 1) % 10;
      retry = setTimeout(attach, nextIndex ? 100 : retryDelay);
    });
    connection.on('data', chunk => {
      if (socket !== connection) return;
      input = Buffer.concat([input, chunk]);
      while (input.length >= 8) {
        const opcode = input.readUInt32LE();
        const length = input.readUInt32LE(4);
        if (length > frameLimit || opcode === 2) { connection.destroy(); return; }
        if (input.length < 8 + length) return;
        const body = input.subarray(8, 8 + length);
        input = input.subarray(8 + length);
        if (opcode === 3) {
          const pong = Buffer.alloc(8);
          pong.writeUInt32LE(4);
          pong.writeUInt32LE(length, 4);
          connection.write(Buffer.concat([pong, body]));
        }
        if (opcode !== 1) continue;
        let message;
        try { message = JSON.parse(body); } catch { connection.destroy(); return; }
        if (!ready && message?.cmd === 'DISPATCH' && message.evt === 'READY') {
          clearTimeout(handshake);
          ready = true;
          publish();
        }
      }
    });
  }

  function configure(enabled, id) {
    const next = enabled ? discordApplicationId(id) : '';
    if (clientId === next) return;
    desired = null;
    if (ready) {
      publish();
      socket.end();
      socket = null;
    }
    disconnect();
    clientId = next;
    nextIndex = 0;
  }

  return {
    configure,
    update(player) {
      if (!clientId) return;
      desired = activityFor(player);
      if (ready) publish();
      else if (!desired) disconnect();
      else if (!retry && !socket) attach();
    },
    close() { configure(false); }
  };
}

module.exports = { createDiscordPresence, discordApplicationId };
