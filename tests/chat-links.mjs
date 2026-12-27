// Ссылки в личных чатах и группах
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {withLinks} from '../dist/chat-links.js';
const links=text=>[...withLinks(text,['seele-music.cc']).matchAll(/<(?:a|button) [^>]*?(?:href|data-code|data-id)="([^"]*)"[^>]*>([^<]*)</g)].map(m=>[m[1],m[2]]);
assert.deepEqual(links('смотри https://youtu.be/abc?t=1&x=2, круто'),[['https://youtu.be/abc?t=1&amp;x=2','https://youtu.be/abc?t=1&amp;x=2']]);
assert.deepEqual(links('(t.me/seelevcp).'),[['https://t.me/seelevcp','t.me/seelevcp']]);
assert.deepEqual(links('http://a.ru и www.b.com!').map(l=>l[0]),['https://a.ru/','https://www.b.com/']);
assert.deepEqual(links('https://ru.wikipedia.org/wiki/A_(b)').map(l=>l[1]),['https://ru.wikipedia.org/wiki/A_(b)']);
for(const text of ['почта me@example.com','привет.как дела','версия 3.5.1','javascript:alert(1)','https://google.com@evil.com/','file.commit','https://localhost/x'])assert.deepEqual(links(text),[],text);
assert.equal(withLinks('<img src=x onerror=1> "\''),'&lt;img src=x onerror=1&gt; &quot;&#39;');
assert.ok(!/<a[^>]* onclick/.test(withLinks('https://a.ru/"onclick="x')));
assert.deepEqual(links('https://seele-music.cc/?room=abcdefgh'),[['abcdefgh','https://seele-music.cc/?room=abcdefgh']]);
assert.deepEqual(links('https://seele-music.cc/user/alex_v'),[['@alex_v','https://seele-music.cc/user/alex_v']]);
// Общий чат выводит только простой текст
const chat=readFileSync(new URL('../dist/chat.js',import.meta.url),'utf8'), publicPart=chat.slice(chat.indexOf('function globalView'),chat.indexOf('const inviteCard'));
assert.ok(publicPart.includes('esc(entry.text)') && !/linked\(entry|withLinks\(entry/.test(publicPart));
console.log('chat links ok');
