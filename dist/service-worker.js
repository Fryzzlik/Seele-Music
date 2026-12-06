import {playerRoute} from './routes.js?v=3';

const offlineCache='seele-connection-page-v1';
const offlinePage='/offline.html';

self.addEventListener('install',event=>{
  event.waitUntil(caches.open(offlineCache).then(cache=>cache.add(offlinePage)).then(()=>self.skipWaiting()));
});

self.addEventListener('activate',event=>{
  // seele-offline-player-* — копия плеера из отменённой версии v129: удаляем, чтобы не было смеси версий.
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>(key.startsWith('volna-offline-')||key.startsWith('seele-offline-player'))&&key!==offlineCache)
    .map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});

self.addEventListener('message',event=>{
  if(event.data==='ongaku-language')event.waitUntil(
    caches.open(offlineCache).then(cache=>cache.add(offlinePage)).catch(()=>{})
  );
});

self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET' || event.request.mode!=='navigate' || url.origin!==self.location.origin ||
    !(playerRoute(url.pathname) || ['/login','/connect'].includes(url.pathname)))return;
  event.respondWith(fetch(event.request).catch(async()=>{
    const cache=await caches.open(offlineCache);
    return await cache.match(offlinePage) || Response.error();
  }));
});
