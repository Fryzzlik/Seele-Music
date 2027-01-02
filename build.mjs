import {readdir, readFile, mkdir, writeFile} from 'node:fs/promises';
import {extname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {localizedAssets,readTranslations,translateAsset} from './translate-assets.mjs';
import {cacheHeaders,rememberBuild,withPreload} from './cache-files.mjs';
const root = fileURLToPath(new URL('./dist/',import.meta.url));
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8','.webmanifest':'application/manifest+json; charset=utf-8'};
const assets = {};
async function scan(directory, prefix='') {
  for (const entry of await readdir(directory,{withFileTypes:true})) {
    const path = join(directory,entry.name);
    if (entry.isDirectory()) {if (entry.name === 'assets') await scan(path,prefix+entry.name+'/');continue;}
    const type = types[extname(entry.name)];
    if (type) assets['/'+prefix+entry.name] = [type,(await readFile(path)).toString('base64')];
  }
}
await scan(root);
const hlsRoot = new URL('./node_modules/hls.js/',import.meta.url);
for(const [target,source] of [['/hls-player.js','dist/hls.light.min.mjs'],['/hls-player-license.txt','LICENSE']]) {
  const contents=await readFile(new URL(source,hlsRoot));
  assets[target]=[types[extname(target)],contents.toString('base64')];
}
const translations=await readTranslations();
const localized={en:{},de:{}};
for(const language of Object.keys(localized)) {
  for(const path of localizedAssets) {
    const [type,contents]=assets[path];
    const translated=translateAsset(path,Buffer.from(contents,'base64').toString('utf8'),translations[language],language);
    localized[language][path]=[type,Buffer.from(translated).toString('base64')];
  }
}
// Cloudflare can retain static scripts by path even after their query version changes.
assets['/now-216.css']=assets['/now.css'];
assets['/now-217.css']=assets['/now.css'];
assets['/now-218.css']=assets['/now.css'];
assets['/now-219.css']=assets['/now.css'];
assets['/now-220.css']=assets['/now.css'];
assets['/transport-220.css']=assets['/transport.css'];
assets['/rooms-2.css']=assets['/rooms.css'];
assets['/rooms-3.css']=assets['/rooms.css'];
assets['/rooms-4.css']=assets['/rooms.css'];
assets['/rooms-5.css']=assets['/rooms.css'];
assets['/rooms-6.css']=assets['/rooms.css'];
assets['/rooms-7.css']=assets['/rooms.css'];
assets['/rooms-8.css']=assets['/rooms.css'];
assets['/rooms-9.css']=assets['/rooms.css'];
assets['/rooms-10.css']=assets['/rooms.css'];
assets['/rooms-11.css']=assets['/rooms.css'];
assets['/rooms-12.css']=assets['/rooms.css'];
assets['/rooms-13.css']=assets['/rooms.css'];
assets['/rooms-14.css']=assets['/rooms.css'];
assets['/rooms-15.css']=assets['/rooms.css'];
assets['/rooms-16.css']=assets['/rooms.css'];
assets['/rooms-17.css']=assets['/rooms.css'];
assets['/rooms-18.css']=assets['/rooms.css'];
assets['/rooms-19.css']=assets['/rooms.css'];
assets['/routes-4.js']=assets['/routes.js'];
assets['/routes-5.js']=assets['/routes.js'];
assets['/chat-crypto-2.js']=assets['/chat-crypto.js'];
assets['/chat-crypto-3.js']=assets['/chat-crypto.js'];
for(const [name,version] of [['/app.js',224],['/app.js',225],['/app.js',226],['/app.js',227],['/app.js',228],['/app.js',229],['/app.js',230],['/app.js',231],['/app.js',232],['/app.js',233],['/app.js',234],['/app.js',235],['/app.js',236],['/app.js',237],['/app.js',238],['/app.js',239],['/app.js',240],['/app.js',241],['/app.js',242],['/app.js',243],['/app.js',244],['/app.js',245],['/app.js',246],['/app.js',247],['/app.js',248],['/app.js',249],['/app.js',250],['/app.js',251],['/app.js',252],['/app.js',253],['/app.js',254],['/app.js',255],['/app.js',256],['/app.js',257],['/app.js',258],['/app.js',259],['/app.js',260],['/app.js',261],['/app.js',262],['/app.js',263],['/app.js',264],['/app.js',265],['/app.js',266],['/app.js',267],['/app.js',268],['/app.js',269],['/app.js',270],['/app.js',271],['/app.js',272],['/app.js',273],['/app.js',274],['/app.js',275],['/app.js',276],['/app.js',277],['/app.js',278],['/app.js',279],['/app.js',280],['/app.js',281],['/app.js',282],['/app.js',283],['/app.js',284],['/app.js',285],['/app.js',286],['/app.js',287],['/app.js',288],['/app.js',289],['/app.js',290],['/app.js',291],['/app.js',292],['/app.js',293],['/app.js',294],['/app.js',295],['/app.js',296],['/app.js',297],['/app.js',298],['/app.js',299],['/app.js',300],['/app.js',301],['/app.js',303],['/app.js',304],['/app.js',305],['/app.js',306],['/downloads.js',209],['/downloads.js',210],['/rooms.js',12],['/rooms.js',13],['/rooms.js',14],['/rooms.js',15],['/rooms.js',16],['/rooms.js',17],['/rooms.js',18],['/rooms.js',19],['/rooms.js',20],['/rooms.js',21],['/rooms.js',22],['/rooms.js',23],['/rooms.js',24],['/rooms.js',25],['/rooms.js',26],['/rooms.js',27],['/rooms.js',28],['/rooms.js',29],['/rooms.js',31],['/rooms.js',32],['/chat.js',9],['/chat.js',10],['/chat.js',11],['/chat.js',12],['/chat.js',13],['/chat.js',14],['/chat.js',15],['/chat.js',16],['/chat.js',17],['/chat.js',18],['/chat.js',19],['/chat.js',20],['/chat.js',21],['/chat.js',22],['/chat.js',23],['/chat.js',24],['/chat.js',25],['/chat.js',27],['/chat.js',28],['/rooms.js',11],['/chat.js',8],['/rooms.js',10],['/rooms.js',9],['/chat.js',7],['/access-ui.js',201],['/access-ui.js',202],['/access-ui.js',203],['/access-ui.js',204],['/rooms.js',8],['/chat.js',6],['/settings-menu.js',2],['/settings-menu.js',3],['/settings-menu.js',4],['/settings-menu.js',5],['/settings-menu.js',6],['/settings-menu.js',7],['/design.js',26],['/design.js',27],['/design.js',28],['/design.js',29],['/design.js',30],['/design.js',31],['/design.js',32],['/privacy.js',2],['/privacy.js',3],['/privacy.js',4],['/privacy.js',5],['/privacy.js',6],['/privacy.js',7],['/privacy.js',8],['/privacy.js',9],['/rooms.js',2],['/rooms.js',3],['/rooms.js',4],['/rooms.js',5],['/rooms.js',6],['/rooms.js',7],['/chat.js',2],['/chat.js',3],['/chat.js',4],['/chat.js',5],['/access-ui.js',196],['/access-ui.js',197],['/access-ui.js',198],['/access-ui.js',199],['/access-ui.js',200],['/audio.js',224],['/audio.js',225],['/music.js',208],['/music.js',214],['/downloads.js',208],['/listener-ui.js',194],['/listener-ui.js',195],['/listener-ui.js',196],['/listener-ui.js',197],['/listener-ui.js',198],['/listener-ui.js',199],['/listener-ui.js',200],['/listener-ui.js',201],['/listener-ui.js',202],['/listener-ui.js',203],['/listener-ui.js',204],['/listener-ui.js',205],['/listener-ui.js',206],['/listener-ui.js',207],['/listener-ui.js',208],['/listener-ui.js',209],['/listener-ui.js',210],['/listener-ui.js',211],['/listener-ui.js',212],['/listener-ui.js',213],['/listener-ui.js',214],['/listener-ui.js',215],['/listener-ui.js',216],['/listener-ui.js',217],['/premium-ui.js',194],['/premium-ui.js',195],['/premium-ui.js',196],['/premium-ui.js',197],['/premium-ui.js',198],['/premium-ui.js',199],['/premium-ui.js',200],['/premium-ui.js',201],['/premium-ui.js',202],['/premium-ui.js',203],['/premium-ui.js',204],['/premium-ui.js',205],['/premium-ui.js',206],['/premium-ui.js',207],['/premium-ui.js',208],['/privacy.js',10],['/privacy.js',11],['/privacy.js',12],['/privacy.js',13],['/listener-ui.js',218],['/listener-ui.js',219],['/listener-ui.js',220],['/listener-ui.js',221],['/listener-ui.js',222],['/chat.js',29],['/chat.js',30],['/chat.js',31],['/chat.js',32],['/rooms.js',33],['/rooms.js',34],['/rooms.js',35],['/rooms.js',36],['/rooms.js',37],['/settings-menu.js',8],['/settings-menu.js',9],['/app.js',307],['/app.js',308],['/app.js',309],['/app.js',310],['/app.js',311],['/app.js',312],['/app.js',313],['/app.js',314],['/premium-ui.js',209],['/privacy.js',14],['/rooms.js',38],['/chat.js',33],['/listener-ui.js',223],['/app.js',315]]) {
  const versioned=name.replace('.js','-'+version+'.js');
  assets[versioned]=assets[name];
  for(const variant of Object.values(localized))variant[versioned]=variant[name];
  localizedAssets.push(versioned);
}
// Страница сразу перечисляет все модули плеера: браузер качает их вместе, а не по цепочке.
assets['/index.html']=withPreload(assets);
for(const language of Object.keys(localized))localized[language]['/index.html']=withPreload({...assets,'/index.html':localized[language]['/index.html']});
// Static copies served by Cloudflare directly (free, no Worker request):
// /_/<language>/… holds every file in that language; the root holds only files that are never translated.
// index.html and offline.html stay in the Worker (sign-in check, profile tag, language).
const publicRoot=new URL('./dist/public/',import.meta.url);
const {rm}=await import('node:fs/promises');
await rm(publicRoot,{recursive:true,force:true});
const writeStatic=async(path,contents)=>{
  const target=new URL('.'+path,publicRoot);
  await mkdir(new URL('./',target),{recursive:true});
  await writeFile(target,Buffer.from(contents,'base64'));
};
for(const [path,[,contents]] of Object.entries(assets)) {
  if(path.endsWith('.html'))continue;
  if(!localizedAssets.includes(path))await writeStatic(path,contents);
  for(const language of ['ru','en','de']) {
    await writeStatic('/_/'+language+path,localized[language]?.[path]?.[1]??contents);
  }
}
const {headers:cacheRules,current:cacheAddresses}=await cacheHeaders(assets,localized);
await writeFile(new URL('_headers',publicRoot),cacheRules);
// Копия страницы плеера для приложения Windows: без интернета оно открывает плеер отсюда (на сайт не выкладывается).
const appPages=new URL('./dist/app-pages/',import.meta.url);
await rm(appPages,{recursive:true,force:true});
for(const language of ['ru','en','de']) {
  const [,contents]=localized[language]?.['/index.html'] ?? assets['/index.html'];
  await mkdir(new URL(language+'/',appPages),{recursive:true});
  const target=new URL(language+'/',appPages);
  await writeFile(new URL('index.html',target),Buffer.from(contents,'base64'));
  for(const name of ['start','offline']) {
    const screen=await readFile(new URL('./desktop/screens/'+name+'.html',import.meta.url),'utf8');
    const page=language==='ru'?screen:translateAsset('/'+name+'.html',screen,translations[language],language);
    await writeFile(new URL(name+'.html',target),page);
  }
}
await writeFile(new URL('translations.json',appPages),JSON.stringify(translations));
const index = new URL('./dist/server/index.js',import.meta.url);
await mkdir(new URL('./dist/server/',import.meta.url),{recursive:true});
const provider = await readFile(new URL('./providers.mjs',import.meta.url),'utf8');
const account = await readFile(new URL('./account.mjs',import.meta.url),'utf8');
const access = await readFile(new URL('./access.mjs',import.meta.url),'utf8') + '\n' + await readFile(new URL('./auth.mjs',import.meta.url),'utf8');
const pages = await readFile(new URL('./access-pages.mjs',import.meta.url),'utf8');
const listeners = await readFile(new URL('./listeners.mjs',import.meta.url),'utf8');
const localization = await readFile(new URL('./localization.mjs',import.meta.url),'utf8');
// Файлы старых версий (/app-224.js…) — те же самые файлы под другим именем. В сервер кладём каждый файл один раз,
// а старые имена ссылаются на него: иначе копии занимают десятки мегабайт, и Cloudflare не принимает выкладку (предел 64 МБ).
function packed(name,files) {
  const first=new Map(), unique={}, same={};
  for(const [path,entry] of Object.entries(files)) {
    if(!entry)continue; // файл без перевода
    if(first.has(entry))same[path]=first.get(entry);
    else {first.set(entry,path);unique[path]=entry;}
  }
  return 'const '+name+'='+JSON.stringify(unique)+';\nfor(const [path,source] of Object.entries('+JSON.stringify(same)+'))'+name+'[path]='+name+'[source];\n';
}
const blob = packed('bundled',assets);
const worker = [
  provider,account,access,pages,listeners,localization,blob,
  await readFile(new URL('./community.mjs',import.meta.url),'utf8'),
  await readFile(new URL('./playlists.mjs',import.meta.url),'utf8'),
  (await readFile(new URL('./dist/routes.js',import.meta.url),'utf8')).replace(/^export /gm,''),
  packed('localizedEn',localized.en)+packed('localizedDe',localized.de)+'const localized={en:localizedEn,de:localizedDe};\nconst translations='+JSON.stringify(translations)+';',
  await readFile(new URL('./premium.mjs',import.meta.url),'utf8'),
  await readFile(new URL('./shop.mjs',import.meta.url),'utf8'),
  await readFile(new URL('./devices.mjs',import.meta.url),'utf8'),
  await readFile(new URL('./rooms.mjs',import.meta.url),'utf8'),
  await readFile(new URL('./privacy.mjs',import.meta.url),'utf8'),
  (await readFile(new URL('./push.mjs',import.meta.url),'utf8')).replace(/^export /gm,''),
  await readFile(new URL('./chat.mjs',import.meta.url),'utf8'),
  await readFile(new URL('./worker.mjs',import.meta.url),'utf8')
].join('\n');
await writeFile(index,worker);
await rememberBuild(cacheAddresses);

