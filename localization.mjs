const phraseParts = /[^<>"'=\r\n]+/g;
const cyrillic = /[А-Яа-яЁё]/;
const localeTags = {ru:'ru-RU',en:'en-GB',de:'de-DE'};

function localizePhrases(text,dictionary) {
  return text.replace(phraseParts,part=>{
    const key=part.trim();
    if(!cyrillic.test(key) || !Object.hasOwn(dictionary,key))return part;
    const index=part.indexOf(key);
    return part.slice(0,index)+dictionary[key]+part.slice(index+key.length);
  });
}

function localizeMarkup(html,dictionary,language) {
  return localizePhrases(html,dictionary).replace('<html lang="ru">','<html lang="'+language+'">');
}

function selectedLanguage(request) {
  const cookie=request.headers.get('Cookie')||'';
  const language=cookie.match(/(?:^|;\s*)ongaku_language=(ru|en|de)(?:;|$)/)?.[1];
  return language||'ru';
}

export {localizePhrases,localizeMarkup,selectedLanguage,localeTags};
