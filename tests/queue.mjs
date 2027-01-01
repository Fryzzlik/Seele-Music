// «Добавить в очередь»: трек играет сразу после текущего, а список потом продолжается с того же места.
import assert from 'node:assert/strict';
import {placeNext} from '../dist/transport.js';
const same=(a,b)=>a===b, put=(queue,index,list)=>placeNext([...queue],index,list,same);
assert.deepEqual(put('abcd',0,['x']),{queue:[...'axbcd'],index:0},'новый трек — следующим, а не в конец');
assert.deepEqual(put('abcd',0,['d']),{queue:[...'adbc'],index:0},'трек из этого же списка переезжает');
assert.deepEqual(put('abcd',2,['a']),{queue:[...'bcad'],index:1},'уже сыгранный трек: текущий остаётся текущим');
assert.deepEqual(put('abcd',1,['x','y']),{queue:[...'abxycd'],index:1},'несколько — по порядку добавления');
assert.equal(put('abxycd',1,['x','y']),null,'повторная проверка ничего не двигает');
assert.equal(put('abcd',1,[]),null);
assert.deepEqual(put('',0,['x']),{queue:['x'],index:-1},'пустая очередь');
console.log('queue ok');
