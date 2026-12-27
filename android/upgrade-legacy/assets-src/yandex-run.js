// Выполняется на странице music.yandex.ru в окне входа. Чтение списков общее с приложением для Windows:
// вместо строки ниже приложение подставляет desktop/yandex-import.cjs.
(()=>{
  const key='__KEY__';
  if(window[key])return;
  const state=window[key]={status:'wait',done:0,total:0,result:'',authorization:__AUTH__};
  const module={exports:{}};
  (()=>{
  /*LIBRARY*/
  })();
  const {readLibrary}=module.exports;
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const fail=code=>Object.assign(new Error(code),{code});
  const request=async(path,form)=>{
    for(let attempt=0;;attempt++) {
      let status=0, text='';
      try {
        const response=await fetch('https://api.music.yandex.ru/'+path,{credentials:'include',signal:AbortSignal.timeout(30000),
          headers:{'X-Yandex-Music-Client':'YandexMusicWebNext/1.0.0',...(state.authorization?{Authorization:state.authorization}:{})},
          ...(form?{method:'POST',body:new URLSearchParams(form)}:{})});
        status=response.status;text=await response.text();
      } catch {}
      if(status===451)throw fail('region');
      if(status===200) {
        try {const body=JSON.parse(text);return body?.result??body;} catch {throw fail('answer');}
      }
      if(attempt>=2 || ![0,429,500,502,503,504].includes(status))throw fail('answer');
      await pause(1500*(attempt+1));
    }
  };
  (async()=>{
    let uid='';
    while(!uid) {
      try {
        const id=String((await request('account/status'))?.account?.uid??'');
        if(/^\d{1,30}$/.test(id)){uid=id;break;}
      } catch(error) {if(error.code==='region'){state.status='region';return;}}
      await pause(4000);
    }
    state.status='reading';
    try {
      state.result=JSON.stringify(await readLibrary(request,uid,(done,total)=>{state.done=done;state.total=total;}));
      state.status='ok';
    } catch(error) {state.status=error.code==='region'?'region':'failed';}
  })();
})();
