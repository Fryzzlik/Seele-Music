// Перенос из Яндекс Музыки. Человек сам входит на настоящем сайте Яндекса в отдельном окне,
// а Seele забирает только названия песен из его лайков и плейлистов.
// Пароль сюда не попадает. Вход живёт в памяти и стирается сразу после переноса: ни на диск, ни на сервер Seele он не уходит.
const home = 'https://music.yandex.ru/';
const login = 'https://passport.yandex.ru/auth?retpath=' + encodeURIComponent(home);
const api = 'https://api.music.yandex.ru/';
const batchSize = 100, playlistLimit = 300, songLimit = 10000;
const world = 517; // отдельный мир скриптов: страница Яндекса его не видит и подменить не может

const clip = (value, most = 300) => typeof value === 'string' || typeof value === 'number' ? String(value).replace(/\s+/g, ' ').trim().slice(0, most) : '';
const failure = code => Object.assign(new Error(code), { code });

function yandexHost(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password &&
      /(?:^|\.)(?:yandex\.(?:ru|com|net|by|kz|uz)|ya\.ru)$/.test(url.hostname);
  } catch { return false; }
}
function musicPage(value) {
  try { const url = new URL(value); return url.protocol === 'https:' && url.hostname === 'music.yandex.ru'; } catch { return false; }
}
function cleanTrack(raw) {
  const id = clip(raw?.id, 80), title = clip(raw?.title);
  if (!/^[\w-]+$/.test(id) || !title) return null;
  const version = clip(raw.version, 100);
  const artist = clip((Array.isArray(raw.artists) ? raw.artists : []).map(item => clip(item?.name)).filter(Boolean).join(', '));
  const album = clip(raw.albums?.[0]?.title);
  const duration = Number(raw.durationMs) / 1000;
  const cover = /^avatars\.(?:mds\.)?yandex\.net\/[\w./-]+\/%%$/.exec(raw.coverUri || '')?.[0];
  return {
    id: 'yandex:' + id, title: version && !title.toLowerCase().includes(version.toLowerCase()) ? title + ' (' + version + ')' : title, artist, platform: 'yandex',
    ...(album ? { album } : {}), ...(duration > 0 && duration < 18000 ? { duration: Math.round(duration) } : {}),
    ...(cover ? { cover: 'https://' + cover.replace('%%', '200x200') } : {}),
    ...(/^\d+$/.test(id) ? { url: 'https://music.yandex.ru/track/' + id } : {})
  };
}
const trackId = item => clip(item?.id ?? item?.track?.id, 80).split(':')[0];

// request(path, form) возвращает содержимое ответа Яндекса; progress(done, total) — для строки состояния.
async function readLibrary(request, uid, progress = () => {}) {
  const known = new Map(), sources = [];
  let budget = songLimit;
  const take = items => {
    const ids = [...new Set((Array.isArray(items) ? items : []).map(item => {
      const id = trackId(item);
      if (id && item?.track?.title) known.set(id, item.track);
      return id;
    }).filter(id => /^[\w-]+$/.test(id)))].slice(0, budget);
    budget -= ids.length;
    return ids;
  };
  const likes = await request('users/' + uid + '/likes/tracks');
  sources.push({ name: '', likes: true, ids: take(likes?.library?.tracks) });
  const all = await request('users/' + uid + '/playlists/list');
  let failed = 0;
  for (const item of (Array.isArray(all) ? all : []).slice(0, playlistLimit)) {
    const kind = clip(item?.kind, 30);
    if (!/^\d+$/.test(kind) || kind === '3' || !item.trackCount) continue; // 3 — это сами «Мне нравится»
    try {
      const full = await request('users/' + uid + '/playlists/' + kind + '?rich-tracks=true');
      sources.push({ name: clip(item.title, 60), likes: false, ids: take(full?.tracks) });
    } catch (error) {
      if (['closed', 'region'].includes(error.code)) throw error;
      failed++;
    }
  }
  const wanted = [...new Set(sources.flatMap(source => source.ids))], missing = wanted.filter(id => !known.has(id));
  progress(wanted.length - missing.length, wanted.length);
  for (let at = 0; at < missing.length; at += batchSize) {
    const found = await request('tracks', { 'track-ids': missing.slice(at, at + batchSize).join(','), 'with-positions': 'false' });
    for (const track of Array.isArray(found) ? found : []) if (track?.id !== undefined) known.set(String(track.id), track);
    progress(wanted.length - missing.length + Math.min(at + batchSize, missing.length), wanted.length);
  }
  const lists = sources.map(({ name, likes, ids }) => {
    const tracks = ids.map(id => cleanTrack(known.get(id))).filter(Boolean);
    return { name, likes, tracks, skipped: ids.length - tracks.length };
  }).filter(list => list.tracks.length);
  return { lists, failed };
}

// Код запроса, который выполняется на странице music.yandex.ru: туда Яндекс пускает так же, как свой сайт.
function requestCode(path, form, authorization) {
  const options = {
    credentials: 'include',
    headers: { 'X-Yandex-Music-Client': 'YandexMusicWebNext/1.0.0', ...(authorization ? { Authorization: authorization } : {}) },
    ...(form ? { method: 'POST' } : {})
  };
  return `(async()=>{try{
    const options=${JSON.stringify(options)}, form=${JSON.stringify(form || null)};
    if(form)options.body=new URLSearchParams(form);
    options.signal=AbortSignal.timeout(30000);
    const response=await fetch(${JSON.stringify(api + path)},options);
    return {status:response.status,text:await response.text()};
  }catch{return {status:0,text:''};}})()`;
}

function createYandexImport({ BrowserWindow, session, icon, userAgent, translate = text => text }) {
  let current = null;
  async function run(parent, progress) {
    const store = session.fromPartition('seele-yandex', { cache: false }); // без «persist:» — только в памяти
    await store.clearStorageData();
    let authorization = '';
    store.webRequest.onBeforeSendHeaders({ urls: [api + '*'] }, (details, done) => {
      const value = Object.entries(details.requestHeaders).find(([name]) => name.toLowerCase() === 'authorization')?.[1];
      if (value) authorization = value;
      done({ requestHeaders: details.requestHeaders });
    });
    store.setPermissionRequestHandler((contents, permission, callback) => callback(false));
    store.on('will-download', event => event.preventDefault());
    const view = new BrowserWindow({
      width: 520, height: 760, minWidth: 400, minHeight: 520, parent, title: translate('Вход в Яндекс Музыку'), icon, autoHideMenuBar: true, backgroundColor: '#ffffff',
      webPreferences: { session: store, sandbox: true, contextIsolation: true, nodeIntegration: false }
    });
    current = view;
    view.removeMenu();
    const contents = view.webContents;
    contents.setUserAgent(userAgent);
    contents.setAudioMuted(true);
    const guard = (event, url) => { if (!yandexHost(url)) event.preventDefault(); };
    contents.on('will-navigate', guard);
    contents.on('will-redirect', (event, url, inPlace, mainFrame) => { if (mainFrame) guard(event, url); });
    contents.setWindowOpenHandler(({ url }) => { if (yandexHost(url)) contents.loadURL(url).catch(() => {}); return { action: 'deny' }; });
    // Адресной строки в окне нет, поэтому показываем адрес сайта в заголовке.
    const caption = () => { try { view.setTitle(translate('Вход в Яндекс Музыку') + ' · ' + new URL(contents.getURL()).hostname); } catch {} };
    view.on('page-title-updated', event => event.preventDefault());
    contents.on('did-navigate', caption);

    const closed = new Promise((resolve, reject) => view.once('closed', () => reject(failure('closed'))));
    closed.catch(() => {});
    const request = async (path, form) => {
      for (let attempt = 0; ; attempt++) {
        if (view.isDestroyed()) throw failure('closed');
        const answer = await Promise.race([contents.executeJavaScriptInIsolatedWorld(world, [{ code: requestCode(path, form, authorization) }]), closed]);
        if (answer?.status === 451) throw failure('region');
        if (answer?.status === 200) {
          try { const body = JSON.parse(answer.text); return body?.result ?? body; } catch { throw failure('answer'); }
        }
        if (attempt >= 2 || ![0, 429, 500, 502, 503, 504].includes(answer?.status)) throw failure('answer');
        await Promise.race([new Promise(resolve => setTimeout(resolve, 1500 * (attempt + 1))), closed]);
      }
    };
    try {
      // Ждём, пока человек войдёт и Яндекс вернёт его на сайт Музыки.
      const uid = await Promise.race([closed, new Promise((resolve, reject) => {
        let busy = false;
        const check = async () => {
          if (busy || view.isDestroyed() || !musicPage(contents.getURL())) return;
          busy = true;
          try {
            const status = await request('account/status');
            const id = clip(status?.account?.uid, 30);
            if (/^\d+$/.test(id)) resolve(id);
          } catch (error) { if (error.code === 'region') reject(error); }
          finally { busy = false; }
        };
        contents.on('did-finish-load', check);
        const timer = setInterval(check, 4000);
        view.once('closed', () => clearInterval(timer));
        contents.on('did-fail-load', (event, code, text, url, mainFrame) => { if (mainFrame && code !== -3) reject(failure('network')); });
        contents.loadURL(login).catch(() => {});
      })]);
      // Дальше окно не нужно: прячем его, чтобы человек видел Seele, и читаем списки.
      view.hide();
      progress(0, 0);
      return { status: 'ok', ...await Promise.race([readLibrary(request, uid, progress), closed]) };
    } finally {
      authorization = '';
      if (!view.isDestroyed()) view.destroy();
      current = null;
      store.webRequest.onBeforeSendHeaders(null);
      await store.clearStorageData().catch(() => {});
    }
  }
  return {
    async start(parent, progress = () => {}) {
      if (current && !current.isDestroyed()) { current.show(); current.focus(); return { status: 'busy' }; }
      try { return await run(parent, progress); }
      catch (error) { return { status: ['closed', 'region', 'network'].includes(error.code) ? error.code : 'failed' }; }
    },
    cancel() { if (current && !current.isDestroyed()) current.destroy(); }
  };
}
module.exports = { createYandexImport, readLibrary, cleanTrack, yandexHost };
