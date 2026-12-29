// Хранение файлов плеера в браузере. Файл с номером версии (/app-304.js, ./ui.js?v=50) браузер держит у себя сутки
// и не спрашивает о нём сервер, а ещё неделю показывает сразу и обновляет в фоне. На медленной связи (VPN) это главное ускорение.
// Файлы без номера версии проверяются при каждом открытии, как раньше.
// Защита: cache-released.json помнит, что лежало под каждым адресом на сайте. Если содержимое изменилось,
// а номер версии прежний, сборка останавливается: иначе у людей остался бы старый файл.
import {createHash} from 'node:crypto';
import {readFile,readdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const releasedFile=new URL('./cache-released.json',import.meta.url);
const pendingFile=new URL('./dist/server/cache-pending.json',import.meta.url);
const longCache='public, max-age=86400, stale-while-revalidate=604800';
const text=entry=>Buffer.from(entry[1],'base64').toString('utf8');

// Все статические импорты плеера: браузер узнаёт о них сразу, а не по цепочке.
export function moduleGraph(assets,entry) {
  const found=new Set(), queue=[entry];
  while(queue.length) {
    const address=queue.shift();
    if(found.has(address))continue;
    const file=assets['/'+address.split('?')[0]];
    if(!file)throw new Error('Нет файла для импорта: '+address);
    found.add(address);
    for(const [,next] of text(file).matchAll(/(?:^|\n|;)\s*(?:import|export)\b[^'"();]*?(?:from\s*)?['"]\.\/([^'"]+)['"]/g))queue.push(next);
  }
  return [...found];
}
export function withPreload(assets) {
  const [type]=assets['/index.html'], html=text(assets['/index.html']);
  const script=/<script type="module" src="\.\/(app-\d+\.js)"><\/script>/.exec(html);
  if(!script)throw new Error('В index.html не найден app-N.js');
  const links=moduleGraph(assets,script[1]).map(address=>'<link rel="modulepreload" href="./'+address+'">').join('\n  ');
  return [type,Buffer.from(html.replace(script[0],()=>links+'\n  '+script[0])).toString('base64')];
}
// Адреса, у которых в каждом месте кода указана версия.
export function versionedAddresses(sources) {
  const seen=new Map();
  for(const source of sources)for(const [,before,name,version=''] of source.matchAll(/(\.\/|="\/|'\/)([\w-]+\.(?:js|css))(\?v=\d+)?(?=['"`)])/g)) {
    // '/name.js' без версии — не загрузка файла, а список открытых адресов на сервере.
    if(before==="'/" && !version)continue;
    if(!seen.has(name))seen.set(name,new Set());
    seen.get(name).add(version);
  }
  const result=new Map();
  for(const [name,versions] of seen) {
    if(name==='service-worker.js')continue;
    if(versions.has('')?/-\d+\.(?:js|css)$/.test(name) && versions.size===1:true)result.set(name,[...versions].map(version=>name+version));
  }
  return result;
}
export function changedAddresses(released,current) {
  return Object.keys(current).filter(address=>Object.hasOwn(released,address) && released[address]!==current[address]);
}
export async function cacheHeaders(assets,localized) {
  const dist=new URL('./dist/',import.meta.url), sources=[];
  for(const name of await readdir(dist))if(/\.(?:js|css|html)$/.test(name))sources.push(await readFile(new URL(name,dist),'utf8'));
  for(const name of ['access-pages.mjs','worker.mjs'])sources.push(await readFile(new URL('./'+name,import.meta.url),'utf8'));
  const files=new Map([...versionedAddresses(sources)].filter(([name])=>assets['/'+name]));
  for(const path of Object.keys(assets))if(path.endsWith('.woff2'))files.set(path.slice(1),[path.slice(1)]);
  const current={};
  for(const [name,addresses] of files) {
    const hash=createHash('sha256');
    for(const variant of [assets,localized.en,localized.de]) {
      const entry=variant['/'+name]??assets['/'+name];
      hash.update(name.endsWith('.woff2')?entry[1]:text(entry).replaceAll('\r\n','\n')).update('\0');
    }
    const digest=hash.digest('hex').slice(0,24);
    for(const address of addresses)current[address]=digest;
  }
  const released=JSON.parse(await readFile(releasedFile,'utf8').catch(()=>'{}'));
  const changed=changedAddresses(released,current);
  if(changed.length)throw new Error('Файл изменился, а номер версии прежний. Подними версию во всех импортах: '+changed.join(', '));
  if(files.size>100)throw new Error('Cloudflare разрешает не больше 100 правил в _headers, а нужно '+files.size);
  return {headers:[...files.keys()].map(name=>'/_/:language/'+name+'\n  Cache-Control: '+longCache+'\n').join(''),current};
}
export const rememberBuild=current=>writeFile(pendingFile,JSON.stringify(current,null,1));

// После удачной выкладки: node cache-files.mjs --released
if(process.argv[1]===fileURLToPath(import.meta.url) && process.argv.includes('--released')) {
  const released=JSON.parse(await readFile(releasedFile,'utf8').catch(()=>'{}'));
  await writeFile(releasedFile,JSON.stringify({...released,...JSON.parse(await readFile(pendingFile,'utf8'))},null,1)+'\n');
  console.log('Версии файлов запомнены.');
}
