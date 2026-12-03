// Seele для Windows 5.0 (Electron).
// Главное отличие от 4.x: окно никогда не остаётся чёрным. Сначала заставка, если сайт не открылся —
// экран «Нет связи» с кнопками; без интернета плеер открывается из копии, встроенной в приложение,
// и играют «Мои файлы». Плюс трей, медиаклавиши (через систему Windows), автозапуск, DNS и автообновление.
const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, session, shell, Notification } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

const site = 'https://seele-music.cc';
const siteHost = 'seele-music.cc';
const bundle = app.isPackaged ? path.join(process.resourcesPath, 'seele-ui') : path.join(__dirname, '../dist/public/_');
const pages = app.isPackaged ? path.join(process.resourcesPath, 'seele-pages') : path.join(__dirname, '../dist/app-pages');
const iconPath = app.isPackaged ? path.join(process.resourcesPath, 'icon.png') : path.join(__dirname, '../dist/assets/icon-192-round.png');
const screens = path.join(__dirname, 'screens');
const settingsFile = () => path.join(app.getPath('userData'), 'seele-settings.json');
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json'
};

let win = null, tray = null, profile = null, quitting = false, offline = false, loadTimer = null;
let settings = { dns: false, closeToTray: true, trayHintShown: false, account: '', language: 'ru' };
let player = { title: '', artist: '', playing: false };

async function loadSettings() {
  try { settings = { ...settings, ...JSON.parse(await fs.readFile(settingsFile(), 'utf8')) }; } catch {}
}
function saveSettings() {
  fs.mkdir(path.dirname(settingsFile()), { recursive: true })
    .then(() => fs.writeFile(settingsFile(), JSON.stringify(settings, null, 2))).catch(() => {});
}

function openExternal(url) {
  try {
    const target = new URL(url);
    if (target.protocol === 'https:' && !target.username && !target.password) shell.openExternal(target.href).catch(() => {});
  } catch {}
}

// ---------- DNS (Comss.one) — помогает, когда провайдер мешает открыть сайт ----------
function applyDns() {
  app.configureHostResolver(settings.dns
    ? { secureDnsMode: 'secure', secureDnsServers: ['https://dns.comss.one/dns-query'] }
    : { secureDnsMode: 'automatic' });
}

// ---------- Работа без интернета: плеер из копии, встроенной в приложение ----------
// Включается только когда сайт недоступен и человек нажал «Открыть без интернета». Запросы к seele-music.cc
// тогда обслуживаются из встроенной копии; /api/... отвечает «нет связи». Когда связь вернётся — обычный сайт.
function bundledFile(language, pathname) {
  const clean = decodeURIComponent(pathname).replace(/^\/_\/(ru|en|de)\//, '/');
  if (clean.includes('..')) return null;
  const lang = /^\/_\/(ru|en|de)\//.exec(pathname)?.[1] || language;
  return clean === '/' ? path.join(pages, lang, 'index.html') : path.join(bundle, lang, clean);
}
async function offlineResponse(request) {
  const url = new URL(request.url);
  if (url.hostname !== siteHost && url.hostname !== 'www.' + siteHost)
    return new Response(null, { status: 502 });
  if (url.pathname.startsWith('/api/'))
    return Response.json({ error: 'offline' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const language = ['ru', 'en', 'de'].includes(settings.language) ? settings.language : 'ru';
  const isPage = ['/', '/index.html', '/login', '/connect'].includes(url.pathname);
  const file = bundledFile(language, isPage ? '/' : url.pathname);
  if (!file) return new Response(null, { status: 404 });
  try {
    let body = await fs.readFile(file);
    if (isPage) {
      // Как на сайте: скрипты и стили — из папки языка; плюс отметка «без интернета» и профиль человека,
      // чтобы открылись его настройки и «Мои файлы».
      let html = body.toString('utf8')
        .replace(/((?:href|src)=")\.\/([^"]+\.(?:css|js)(?:\?[^"]*)?")/g, '$1./_/' + language + '/$2')
        .replace('<meta charset="utf-8">', '<meta charset="utf-8"><meta name="seele-offline" content="1">' +
          (/^[\w:.-]{1,120}$/.test(settings.account) ? '<meta name="volna-profile" content="' + settings.account + '">' : ''));
      body = Buffer.from(html, 'utf8');
    }
    return new Response(body, { headers: { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' } });
  } catch { return new Response(null, { status: 404 }); }
}
async function setOffline(on) {
  if (on === offline) return;
  offline = on;
  if (on) profile.protocol.handle('https', offlineResponse);
  else profile.protocol.unhandle('https');
}

// ---------- Окно ----------
function showScreen(name, query = {}) {
  clearTimeout(loadTimer);
  win.loadFile(path.join(screens, name + '.html'), { query }).catch(() => {});
}
async function openSite() {
  await setOffline(false);
  showScreen('start');
  // Сайт грузится в фоне за заставкой; не открылся за 20 секунд — показываем «Нет связи».
  setTimeout(() => {
    win.loadURL(site + '/').catch(() => {});
    loadTimer = setTimeout(() => showScreen('offline', { reason: 'timeout' }), 20000);
  }, 50);
}
async function openOffline() {
  await setOffline(true);
  clearTimeout(loadTimer);
  win.loadURL(site + '/').catch(() => showScreen('offline', { reason: 'bundle' }));
}

function createWindow(hidden) {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 440, minHeight: 540, show: false,
    title: 'Seele', icon: iconPath, backgroundColor: '#09080f', autoHideMenuBar: true,
    webPreferences: {
      session: profile, sandbox: true, contextIsolation: true, nodeIntegration: false,
      preload: path.join(__dirname, 'preload.cjs'),
      backgroundThrottling: false // музыка не «засыпает», когда окно свёрнуто или в трее
    }
  });
  win.removeMenu();
  win.webContents.setUserAgent(app.userAgentFallback.replace(/\sElectron\/[^ ]+/i, '') + ' SeeleDesktop/' + app.getVersion());
  win.once('ready-to-show', () => { if (!hidden) win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (event, url) => {
    const target = new URL(url);
    if (target.origin === site || target.protocol === 'file:') return;
    event.preventDefault();
    if (target.protocol === 'seele:' && target.host === 'dns') {
      settings.dns = target.pathname === '/on'; saveSettings(); applyDns(); refreshTray(); openSite();
    } else openExternal(url);
  });
  win.webContents.on('did-finish-load', () => {
    const url = win.webContents.getURL();
    if (url.startsWith(site)) clearTimeout(loadTimer);
  });
  win.webContents.on('did-fail-load', (event, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === -3 /* ERR_ABORTED */ || !String(url).startsWith(site)) return;
    showScreen('offline', { reason: String(code) });
  });
  win.webContents.on('render-process-gone', () => showScreen('offline', { reason: 'crash' }));
  win.webContents.on('will-attach-webview', event => event.preventDefault());
  win.on('close', event => {
    if (quitting || !settings.closeToTray) return;
    event.preventDefault();
    win.hide();
    if (!settings.trayHintShown && Notification.isSupported()) {
      new Notification({ title: 'Seele работает в трее', body: 'Музыка продолжает играть. Значок Seele — справа внизу, у часов.', icon: iconPath }).show();
      settings.trayHintShown = true; saveSettings();
    }
  });
  openSite();
}
function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
function command(name) { win?.webContents.send('seele-command', name); }

// ---------- Трей ----------
function refreshTray() {
  if (!tray) return;
  const startup = app.getLoginItemSettings().openAtLogin;
  tray.setToolTip(player.title ? (player.playing ? '▶ ' : '⏸ ') + player.title + (player.artist ? ' — ' + player.artist : '') : 'Seele');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: player.title ? player.title.slice(0, 48) : 'Seele', enabled: false },
    { type: 'separator' },
    { label: player.playing ? 'Пауза' : 'Играть', click: () => command('toggle') },
    { label: 'Следующий трек', click: () => command('next') },
    { label: 'Предыдущий трек', click: () => command('previous') },
    { type: 'separator' },
    { label: 'Открыть Seele', click: showWindow },
    { label: 'Запускать вместе с Windows', type: 'checkbox', checked: startup,
      click: item => { app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] }); refreshTray(); } },
    { label: 'Закрывать в трей', type: 'checkbox', checked: settings.closeToTray,
      click: item => { settings.closeToTray = item.checked; saveSettings(); } },
    { label: 'DNS для России (Comss.one)', type: 'checkbox', checked: settings.dns,
      click: item => { settings.dns = item.checked; saveSettings(); applyDns(); openSite(); } },
    { label: 'Проверить обновления', click: () => checkUpdates(true) },
    { type: 'separator' },
    { label: 'Выход', click: () => { quitting = true; app.quit(); } }
  ]));
}

// ---------- Автообновление: новые версии берутся из релизов GitHub (Fryzzlik/Seele-Music) ----------
let updater = null;
function checkUpdates(manual = false) {
  if (!app.isPackaged) return;
  try {
    updater ??= require('electron-updater').autoUpdater;
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.removeAllListeners();
    updater.on('update-downloaded', info => {
      if (Notification.isSupported()) new Notification({ title: 'Обновление Seele ' + info.version + ' готово',
        body: 'Установится, когда вы закроете Seele через «Выход» в трее.', icon: iconPath }).show();
    });
    if (manual) updater.once('update-not-available', () => {
      if (Notification.isSupported()) new Notification({ title: 'Seele', body: 'У вас последняя версия ' + app.getVersion() + '.', icon: iconPath }).show();
    });
    updater.checkForUpdates().catch(() => {});
  } catch {}
}

// ---------- Связь со страницей (preload.cjs) ----------
ipcMain.on('seele-state', (event, state) => {
  if (!state || typeof state !== 'object') return;
  player = { title: String(state.title || '').slice(0, 200), artist: String(state.artist || '').slice(0, 200), playing: !!state.playing };
  refreshTray();
});
ipcMain.on('seele-profile', (event, { account, language } = {}) => {
  // Запоминаем профиль и язык — без интернета откроются его настройки и «Мои файлы».
  if (event.sender.getURL().startsWith(site) && !offline) {
    if (typeof account === 'string' && account !== settings.account) { settings.account = account.slice(0, 120); saveSettings(); }
    if (['ru', 'en', 'de'].includes(language) && language !== settings.language) { settings.language = language; saveSettings(); }
  }
});
ipcMain.on('seele-screen', (event, action) => {
  if (action === 'retry') openSite();
  else if (action === 'offline') openOffline();
  else if (action === 'dns-on' || action === 'dns-off') { settings.dns = action === 'dns-on'; saveSettings(); applyDns(); refreshTray(); openSite(); }
});
ipcMain.handle('seele-info', () => ({ version: app.getVersion(), dns: settings.dns, offline }));

// ---------- Запуск ----------
// Для проверки разработчиком: отдельная папка данных, чтобы не мешать установленному Seele.
if (!app.isPackaged && process.env.SEELE_USER_DATA) app.setPath('userData', process.env.SEELE_USER_DATA);
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.setAppUserModelId('cc.seele.music');
  app.on('second-instance', showWindow);
  app.on('before-quit', () => { quitting = true; });
  app.whenReady().then(async () => {
    await loadSettings();
    applyDns();
    profile = session.fromPartition('persist:seele');
    profile.setPermissionRequestHandler((contents, permission, callback, details) => {
      const origin = details.requestingUrl || contents?.getURL() || '';
      callback(['mediaKeySystem', 'notifications'].includes(permission) && origin.startsWith(site + '/'));
    });
    tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 }));
    tray.on('click', showWindow);
    refreshTray();
    createWindow(process.argv.includes('--hidden'));
    checkUpdates();
    setInterval(() => checkUpdates(), 6 * 3600 * 1000);
  }).catch(error => { console.error(error); app.exit(1); });
  app.on('window-all-closed', () => { if (quitting) app.quit(); });
}
