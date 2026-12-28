// Страницы с http:// переводятся на https://, а /api/, локальный сайт и https не трогаются.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../worker.mjs',import.meta.url),'utf8');
const code=source.match(/function secureAddress\(request\) \{[\s\S]*?\n\}/)[0];
const secureAddress=new Function(code+';return secureAddress;')();
const go=(url,init)=>secureAddress(new Request(url,init))?.headers.get('Location')??null;
assert.equal(go('http://seele-music.cc/login?next=%2Fa'),'https://seele-music.cc/login?next=%2Fa');
assert.equal(go('http://www.seele-music.cc/'),'https://www.seele-music.cc/');
assert.equal(go('https://seele-music.cc/login'),null);
assert.equal(go('http://seele-music.cc/api/health'),null);
assert.equal(go('http://seele-music.cc/login',{method:'POST'}),null);
assert.equal(go('http://127.0.0.1:4317/login'),null);
console.log('https redirect ok');
