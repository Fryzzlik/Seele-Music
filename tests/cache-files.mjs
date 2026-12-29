// Хранение файлов в браузере: долго лежат только адреса с версией, а забытый номер версии останавливает сборку.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {changedAddresses,moduleGraph,versionedAddresses} from '../cache-files.mjs';
const found=versionedAddresses([`import a from './ui.js?v=50';import b from './plain.js';/* (note.css) */`,
  `import c from './ui.js?v=38';import d from './plain.js?v=2';import e from './app-304.js';`,`const open=new Set(['/note.css']);`,
  `<link rel="stylesheet" href="./note.css?v=3"><script src="/pwa.js"></script><script src="./pwa.js?v=2"></script>`]);
assert.deepEqual(found.get('ui.js'),['ui.js?v=50','ui.js?v=38']);
assert.deepEqual(found.get('app-304.js'),['app-304.js']);
assert.deepEqual(found.get('note.css'),['note.css?v=3']);
assert.equal(found.has('plain.js'),false);
assert.equal(found.has('pwa.js'),false);
assert.deepEqual(changedAddresses({'ui.js?v=50':'a','old.js?v=1':'x'},{'ui.js?v=50':'b','ui.js?v=51':'b'}),['ui.js?v=50']);
assert.deepEqual(changedAddresses({'ui.js?v=50':'a'},{'ui.js?v=50':'a','new.js?v=1':'c'}),[]);
const file=source=>['text/javascript',Buffer.from(source).toString('base64')];
assert.deepEqual(moduleGraph({'/app-1.js':file(`import {a} from './a.js?v=2';\nimport './b.js';`),'/a.js':file(`import {b} from './b.js';`),'/b.js':file('')},'app-1.js'),['app-1.js','a.js?v=2','b.js']);
// Страница перечисляет модули, а правила не касаются запросов к серверу и самой страницы.
const rules=readFileSync(new URL('../dist/public/_headers',import.meta.url),'utf8').match(/^\/.*$/gm);
assert.ok(rules.every(rule=>/^\/_\/:language\/(?:assets\/)?[\w-]+\.(?:js|css|woff2)$/.test(rule)));
assert.ok(!rules.some(rule=>rule.includes('service-worker')));
assert.match(readFileSync(new URL('../dist/app-pages/ru/index.html',import.meta.url),'utf8'),/rel="modulepreload" href="\.\/app-\d+\.js"/);
console.log('cache files ok');
