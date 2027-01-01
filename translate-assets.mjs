import {parse} from 'acorn';
import {readFile} from 'node:fs/promises';
import {localeTags,localizeMarkup,localizePhrases} from './localization.mjs';

export const localizedAssets=[
  '/index.html','/offline.html','/app.js','/access-ui.js','/audio.js','/catalog-search.js','/winter.js',
  '/design.js','/listener-ui.js','/premium-ui.js','/premium-bulk.js','/people-admin.js','/hours-notice.js','/shop.js','/crop.js','/year-review.js','/recap.js','/credentials.js','/lyrics.js','/music.js','/phone.css','/phone.js','/pwa.js','/taste.js','/ui.js','/effects.js','/devices.js','/rooms.js','/chat.js','/group-photo.js','/accounts.js','/privacy.js','/settings-menu.js','/notify.js'
];

export async function readTranslations() {
  const contents=await readFile(new URL('./translations.psv',import.meta.url),'utf8');
  const translations={en:{},de:{}};
  for(const line of contents.split(/\r?\n/)) {
    if(!line || line.startsWith('#'))continue;
    const [original,english,german]=line.split('|');
    if(!original || !english || !german)throw new Error('Incomplete translation: '+line);
    if(Object.hasOwn(translations.en,original))throw new Error('Duplicate translation: '+original);
    translations.en[original]=english;
    translations.de[original]=german;
  }
  return translations;
}

export function translateAsset(path,source,dictionary,language) {
  if(path.endsWith('.html'))return localizeMarkup(source,dictionary,language);
  if(!path.endsWith('.js'))return localizePhrases(source,dictionary);
  const program=parse(source,{ecmaVersion:'latest',sourceType:'module'});
  const edits=[];
  function translate(text) {
    return text==='ru-RU'?localeTags[language]:localizePhrases(text,dictionary);
  }
  function visit(node) {
    if(node.type==='Literal' && typeof node.value==='string') {
      const translated=translate(node.value);
      if(translated!==node.value)edits.push([node.start,node.end,JSON.stringify(translated)]);
    } else if(node.type==='TemplateElement' && typeof node.value.cooked==='string') {
      const translated=translate(node.value.cooked);
      if(translated!==node.value.cooked) {
        const escaped=JSON.stringify(translated).slice(1,-1).replace(/`/g,'\\`').replace(/\$\{/g,'\\${');
        edits.push([node.start,node.end,escaped]);
      }
    }
    for(const value of Object.values(node)) {
      if(Array.isArray(value))value.forEach(child=>{if(child?.type)visit(child);});
      else if(value?.type)visit(value);
    }
  }
  visit(program);
  for(const [start,end,value] of edits.sort((a,b)=>b[0]-a[0])) {
    source=source.slice(0,start)+value+source.slice(end);
  }
  return source;
}
