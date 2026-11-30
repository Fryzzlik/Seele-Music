const names={ru:'Русский',en:'English',de:'Deutsch'};

export function languagePicker(label) {
  const language=document.documentElement.lang;
  const options=Object.entries(names).map(([code,name])=>
    '<option value="'+code+'"'+(language===code?' selected':'')+'>'+name+'</option>').join('');
  return '<label class="language-picker"><span>'+label+'</span><select data-ongaku-language>'+options+'</select></label>';
}

document.addEventListener('change',event=>{
  const select=event.target.closest?.('select[data-ongaku-language]');
  const language=select?.value;
  if(!language || !Object.hasOwn(names,language) || language===document.documentElement.lang)return;
  const view=document.documentElement.dataset.view;
  if(view==='settings' || view==='profile') {
    try {sessionStorage.setItem('ongaku.language.return',view);} catch {}
  }
  document.cookie='ongaku_language='+language+'; Path=/; Max-Age=31536000; SameSite=Lax'+
    (location.protocol==='https:'?'; Secure':'');
  navigator.serviceWorker?.controller?.postMessage('ongaku-language');
  location.reload();
});

export function languageReturnView() {
  try {
    const view=sessionStorage.getItem('ongaku.language.return');
    sessionStorage.removeItem('ongaku.language.return');
    return ['settings','profile'].includes(view)?view:null;
  } catch {return null;}
}
