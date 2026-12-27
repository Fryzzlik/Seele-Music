// Для «Моих файлов» офлайн-копия использует тот же origin и профиль Chromium, что и живой сайт.
const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, session, shell, Notification, protocol } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const {createPlayback, scheme:audioScheme}=require('./playback/bridge.cjs');
const {createDiscordPresence}=require('./discord-presence.cjs');
const {createYandexImport}=require('./yandex-import.cjs');
const discordPresence=createDiscordPresence();
const discordAppId='1578118832348991519';
protocol.registerSchemesAsPrivileged([{scheme:audioScheme,privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true,stream:true}}]);

const site = 'https://seele-music.cc';
const siteHost = 'seele-music.cc';
const offlinePath = '/__seele_offline__';
const bundle = app.isPackaged ? path.join(process.resourcesPath, 'seele-ui') : path.join(__dirname, '../dist/public/_');
const pages = app.isPackaged ? path.join(process.resourcesPath, 'seele-pages') : path.join(__dirname, '../dist/app-pages');
const iconPath = app.isPackaged ? path.join(process.resourcesPath, 'icon.png') : path.join(__dirname, '../dist/assets/icon-192-round.png');
const fallbackScreens = path.join(__dirname, 'screens');
const settingsFile = () => path.join(app.getPath('userData'), 'seele-settings.json');
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json'
};

let win = null, tray = null, profile = null, quitting = false, offline = false, loadTimer = null;
let navigation = 0;
let settings = { dns: false, closeToTray: true, trayHintShown: false, account: '', language: 'ru' };
let player = { title: '', artist: '', playing: false };
let translations={};
const translate=key=>translations[settings.language]?.[key]??key;
let nativePlayback = null;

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
function bundledFile(language, pathname) {
  const clean = decodeURIComponent(pathname).replace(/^\/_\/(ru|en|de)\//, '/');
  if (clean !== '/' && (clean.includes('..') || !/^\/(?:assets\/)?[\w.-]+$/.test(clean))) return null;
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
  const isPage = [offlinePath, '/', '/index.html', '/login', '/connect'].includes(url.pathname);
  try {
    const file = bundledFile(language, isPage ? '/' : url.pathname);
    if (!file) return new Response(null, { status: 404 });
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
function setOffline(on) {
  if (on === offline) return;
  if (on) profile.protocol.handle('https', offlineResponse);
  else profile.protocol.unhandle('https');
  offline = on;
}

// ---------- Окно ----------
function showScreen(name, query = {}) {
  clearTimeout(loadTimer);
  const language=['ru','en','de'].includes(settings.language)?settings.language:'ru';
  const file=name+'.html';
  return win.loadFile(path.join(pages,language,file),{query})
    .catch(()=>win?.loadFile(path.join(fallbackScreens,file),{query})).catch(()=>{});
}
async function openSite() {
  const attempt = ++navigation;
  setOffline(false);
  await showScreen('start');
  if (attempt !== navigation || !win || win.isDestroyed()) return;
  loadTimer = setTimeout(() => { if (attempt === navigation) openOffline(); }, 20000);
  win.loadURL(site + '/').catch(() => { if (attempt === navigation && !offline) openOffline(); });
}
async function openOffline() {
  if (!win || win.isDestroyed()) return;
  if (offline && win.webContents.getURL() === site + offlinePath) return;
  const attempt = ++navigation;
  clearTimeout(loadTimer);
  try {
    setOffline(true);
    // У старого service worker запасная страница настроена на /, /login и /connect.
    // Отдельный путь сохраняет доступ к IndexedDB, минуя этот перехват.
    await win.loadURL(site + offlinePath);
    if (attempt !== navigation) return;
    const ready = await win.webContents.executeJavaScript(`!!document.querySelector('meta[name="seele-offline"]')`);
    if (!ready && attempt === navigation) showScreen('offline', { reason: 'bundle' });
  } catch {
    if (attempt === navigation && win && !win.isDestroyed()) showScreen('offline', { reason: 'bundle' });
  }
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
  win.webContents.on('did-finish-load', async () => {
    const url = win.webContents.getURL();
    if (!url.startsWith(site + '/')) return;
    clearTimeout(loadTimer);
    if (offline) return;
    const attempt = navigation;
    const fallback = await win.webContents.executeJavaScript(`
      ['Нет подключения · Seele','Offline · Seele'].includes(document.title.trim()) &&
      !!document.querySelector('main > a[href="/"]')
    `).catch(() => false);
    if (fallback && attempt === navigation && win.webContents.getURL() === url) openOffline();
  });
  win.webContents.on('did-fail-load', (event, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === -3 /* ERR_ABORTED */ || !String(url).startsWith(site + '/') || offline) return;
    openOffline();
  });
  win.webContents.on('render-process-gone', () => showScreen('offline', { reason: 'crash' }));
  win.webContents.on('will-attach-webview', event => event.preventDefault());
  win.on('close', event => {
    if (quitting || !settings.closeToTray) return;
    event.preventDefault();
    win.hide();
    if (!settings.trayHintShown && Notification.isSupported()) {
      new Notification({ title: translate('Seele работает в трее'), body: translate('Музыка продолжает играть. Значок Seele — справа внизу, у часов.'), icon: iconPath }).show();
      settings.trayHintShown = true; saveSettings();
    }
  });
  const clearPresence=()=>{player={...player,playing:false};discordPresence.update(null);};
  win.webContents.on('did-start-navigation',(_,url,isInPlace,isMainFrame)=>{
    if(isMainFrame && !isInPlace){clearPresence();updateShown=false;}
  });
  win.webContents.on('render-process-gone',clearPresence);
  win.webContents.on('destroyed',clearPresence);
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
    { label: player.playing ? translate('Пауза') : translate('Играть'), click: () => command('toggle') },
    { label: translate('Следующий трек'), click: () => command('next') },
    { label: translate('Предыдущий трек'), click: () => command('previous') },
    { type: 'separator' },
    { label: translate('Открыть Seele'), click: showWindow },
    { label: translate('Запускать вместе с Windows'), type: 'checkbox', checked: startup,
      click: item => { app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] }); refreshTray(); } },
    { label: translate('Закрывать в трей'), type: 'checkbox', checked: settings.closeToTray,
      click: item => { settings.closeToTray = item.checked; saveSettings(); } },
    { label: translate('DNS для России (Comss.one)'), type: 'checkbox', checked: settings.dns,
      click: item => { settings.dns = item.checked; saveSettings(); applyDns(); openSite(); } },
    updateReady
      ? { label: translate('Установить обновление и перезапустить'), click: installUpdate }
      : { label: translate('Проверить обновления'), click: () => checkUpdates(true) },
    { type: 'separator' },
    { label: translate('Выход'), click: () => { quitting = true; app.quit(); } }
  ]));
}

// ---------- Автообновление: новые версии берутся из релизов GitHub (Fryzzlik/Seele-Music) ----------
let updater = null;
let updateReady = false;
let updateVersion = '';
let updateShown = false; // страница уже показывает окно с кнопкой «Обновить»
let updateCheck = null;
function notifyUpdate(body, title = 'Seele') {
  if (!Notification.isSupported()) return;
  const notice = new Notification({title,body,icon:iconPath});
  notice.show();
  return notice;
}
// Seele закрывается, установщик ставит новую версию и сам открывает её снова.
function installUpdate() {
  if (!updateReady) return false;
  try { updater.quitAndInstall(false, true); return true; }
  catch (error) { console.warn('Seele updater:', error.message); return false; }
}
function checkUpdates(manual = false) {
  if (!app.isPackaged || updateReady) return;
  try {
    if (!updater) {
      updater = require('electron-updater').autoUpdater;
      updater.autoDownload = true;
      updater.autoInstallOnAppQuit = true;
      updater.on('error', error => console.warn('Seele updater:', error.message));
      updater.on('update-downloaded', info => {
        updateReady = true;
        updateVersion = String(info.version);
        refreshTray();
        win?.webContents.send('seele-update', updateVersion);
        // Окно плеера свёрнуто, спрятано в трей или открыта страница входа — напоминаем ещё и уведомлением.
        if (updateShown && win?.isVisible() && !win.isMinimized()) return;
        const notice = notifyUpdate(updateShown ? translate('Нажмите, чтобы открыть Seele и обновить.') :
          translate('Установится, когда вы закроете Seele через «Выход» в трее.'),
          translate('Обновление Seele готово') + ' · ' + updateVersion);
        notice?.on('click',showWindow);
      });
    }
    updateCheck ??= updater.checkForUpdates().finally(() => { updateCheck = null; });
    if (manual) {
      updateCheck.then(result => {
        if (!result?.isUpdateAvailable) notifyUpdate(translate('У вас последняя версия') + ' · ' + app.getVersion());
      }).catch(() => notifyUpdate(translate('Не удалось проверить обновления.')));
    } else updateCheck.catch(() => {});
  } catch (error) {
    console.warn('Seele updater:', error.message);
    if (manual) notifyUpdate(translate('Не удалось проверить обновления.'));
  }
}

// ---------- Связь со страницей (preload.cjs) ----------
ipcMain.on('seele-state', (event, state) => {
  if (!fromPlayer(event) || !state || typeof state !== 'object') return;
  player = {
    title: typeof state.title==='string' ? state.title.slice(0,200) : '',
    artist: typeof state.artist==='string' ? state.artist.slice(0,200) : '',
    playing: state.playing===true,
    source: state.source,
    cover: state.cover
  };
  discordPresence.update(player);
  refreshTray();
});
ipcMain.on('seele-profile', (event, { account, language } = {}) => {
  // Запоминаем профиль и язык — без интернета откроются его настройки и «Мои файлы».
  if (event.sender.getURL().startsWith(site) && !offline) {
    if (typeof account === 'string' && account !== settings.account) { settings.account = account.slice(0, 120); saveSettings(); }
    if (['ru', 'en', 'de'].includes(language) && language !== settings.language) { settings.language = language; saveSettings(); refreshTray(); }
  }
});
ipcMain.on('seele-screen', (event, action) => {
  if (action === 'retry') openSite();
  else if (action === 'offline') openOffline();
  else if (action === 'dns-on' || action === 'dns-off') { settings.dns = action === 'dns-on'; saveSettings(); applyDns(); refreshTray(); openSite(); }
});
ipcMain.on('seele-update-listen', event => {
  if (!fromPlayer(event)) return;
  updateShown = true;
  if (updateReady) event.sender.send('seele-update', updateVersion);
});
ipcMain.handle('seele-update-install', event => fromPlayer(event) && installUpdate());
ipcMain.handle('seele-info', () => ({ version: app.getVersion(), dns: settings.dns, offline }));
function fromPlayer(event) {
  const frame=event.senderFrame;
  return frame && !frame.parent && event.sender===win?.webContents &&
    URL.canParse(frame.url) && new URL(frame.url).origin===site;
}
function discordSettings() {
  return {enabled:settings.discordPresenceEnabled!==false};
}
ipcMain.handle('seele-discord-settings',(event,input)=>{
  if(!fromPlayer(event))return null;
  if(input && typeof input.enabled==='boolean') {
    settings.discordPresenceEnabled=input.enabled;
    saveSettings();
    discordPresence.configure(input.enabled,discordAppId);
    discordPresence.update(player);
  }
  return discordSettings();
});
let yandexImport=null;
ipcMain.handle('seele-yandex-import',event=>{
  if(!fromPlayer(event) || offline)return {status:'failed'};
  yandexImport??=createYandexImport({BrowserWindow,session,icon:iconPath,translate,
    userAgent:app.userAgentFallback.replace(/\sElectron\/[^ ]+/i,'')});
  const page=event.sender;
  return yandexImport.start(win,(done,total)=>{if(!page.isDestroyed())page.send('seele-yandex-progress',{done,total});});
});
ipcMain.on('seele-yandex-cancel',event=>{if(fromPlayer(event))yandexImport?.cancel();});
function canUseNativePlayback(event) {
  return !!nativePlayback && !offline && fromPlayer(event);
}
ipcMain.handle('seele-prepare-audio', (event,track,operation) =>
  canUseNativePlayback(event)?nativePlayback.prepare(track,operation):null);
ipcMain.on('seele-activate-audio', (event,track) => {if(canUseNativePlayback(event))nativePlayback.activate(track);});
ipcMain.on('seele-warm-audio', (event,track) => {if(canUseNativePlayback(event))nativePlayback.warm(track);});

// ---------- Запуск ----------
// Для проверки разработчиком: отдельная папка данных, чтобы не мешать установленному Seele.
if (!app.isPackaged && process.env.SEELE_USER_DATA) app.setPath('userData', process.env.SEELE_USER_DATA);
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.setAppUserModelId('cc.seele.music');
  app.on('second-instance', showWindow);
  app.on('before-quit', () => { quitting = true; discordPresence.close(); nativePlayback?.dispose(); nativePlayback=null; });
  app.whenReady().then(async () => {
    await loadSettings();
    try { translations=JSON.parse(await fs.readFile(path.join(pages,'translations.json'),'utf8')); } catch {}
    const discord=discordSettings();
    discordPresence.configure(discord.enabled,discordAppId);
    applyDns();
    profile = session.fromPartition('persist:seele');
    try {
      nativePlayback=createPlayback({profile,site,bin:app.isPackaged?path.join(process.resourcesPath,'playback-bin'):path.join(__dirname,'playback-bin'),
        dir:path.join(app.getPath('userData'),'seele-stream-cache')});
    } catch (error) { console.warn('Seele playback engine unavailable',error.message); }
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
