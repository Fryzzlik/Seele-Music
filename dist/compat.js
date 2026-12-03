// Заменители новых функций браузера для старых телефонов (iOS 15 и ниже, старые Android WebView).
// Без них регистрация и плеер падали с «Нет связи с сайтом». Обычный скрипт, грузится раньше модулей.
(function(){
  var A=window.AbortSignal;
  function timeoutError(){
    try{return new DOMException('signal timed out','TimeoutError');}
    catch(e){var error=new Error('signal timed out');error.name='TimeoutError';return error;}
  }
  if(A && !A.timeout)A.timeout=function(ms){
    var controller=new AbortController();
    setTimeout(function(){controller.abort(timeoutError());},ms);
    return controller.signal;
  };
  if(A && !A.prototype.throwIfAborted)A.prototype.throwIfAborted=function(){
    if(this.aborted)throw this.reason||new DOMException('Aborted','AbortError');
  };
  if(window.crypto && !window.crypto.randomUUID && window.crypto.getRandomValues)window.crypto.randomUUID=function(){
    var bytes=window.crypto.getRandomValues(new Uint8Array(16));
    bytes[6]=(bytes[6]&15)|64;
    bytes[8]=(bytes[8]&63)|128;
    var hex=Array.prototype.map.call(bytes,function(byte){return ('0'+byte.toString(16)).slice(-2);}).join('');
    return hex.slice(0,8)+'-'+hex.slice(8,12)+'-'+hex.slice(12,16)+'-'+hex.slice(16,20)+'-'+hex.slice(20);
  };
  if(A && !A.any)A.any=function(signals){
    var controller=new AbortController();
    function stop(signal){controller.abort(signal.reason);}
    for(var i=0;i<signals.length;i++){
      var signal=signals[i];
      if(signal.aborted){stop(signal);break;}
      signal.addEventListener('abort',stop.bind(null,signal),{once:true});
    }
    return controller.signal;
  };
  if(!Object.hasOwn)Object.hasOwn=function(object,key){return Object.prototype.hasOwnProperty.call(object,key);};
  function at(index){
    index=Math.trunc(index)||0;
    if(index<0)index+=this.length;
    return index<0||index>=this.length?undefined:this[index];
  }
  if(!Array.prototype.at)Object.defineProperty(Array.prototype,'at',{value:at,writable:true,configurable:true});
  if(!String.prototype.at)Object.defineProperty(String.prototype,'at',{value:at,writable:true,configurable:true});
  // Seele нужен браузер с современным JavaScript (iOS 14+, свежий Chrome/Firefox/Edge). На старом скрипты
  // входа и плеера не запускаются вовсе и кнопки молчат — поэтому прямо говорим человеку, в чём дело.
  // Проверяем по встроенным функциям, а не через new Function: на странице входа это запрещено защитой (CSP).
  // Promise.any и replaceAll появились вместе с нужным плееру JavaScript (Safari/iOS 14, Chrome 85, Firefox 79).
  var modern=typeof Promise!=='undefined' && typeof Promise.any==='function' && typeof String.prototype.replaceAll==='function';
  window.seeleModern=modern;
  var oldText='Твой браузер слишком старый для Seele. Нужен iPhone с iOS 14 или новее, либо свежий Chrome, Firefox или Edge. Обнови систему или открой Seele в другом браузере.';
  function notice(text,inForm) {
    var box=inForm&&document.getElementById('login-error');
    if(box){box.textContent=text;box.hidden=false;box.className+=' error';return;}
    if(document.getElementById('seele-old-browser'))return;
    var bar=document.createElement('div');
    bar.id='seele-old-browser';
    bar.setAttribute('role','alert');
    bar.style.cssText='position:fixed;left:0;right:0;top:0;z-index:99999;padding:14px 16px;background:#3a1420;color:#fff;font:15px/1.45 system-ui,sans-serif;text-align:center';
    bar.textContent=text;
    document.body.appendChild(bar);
  }
  if(!modern)document.addEventListener('DOMContentLoaded',function(){notice(oldText,false);});
  // Форма входа без скрипта отправилась бы обычной ссылкой — с почтой и паролем в адресной строке. Не даём.
  document.addEventListener('submit',function(event){
    var form=event.target;
    if(!form || form.id!=='password-auth' || window.seeleAuthReady)return;
    event.preventDefault();
    notice(modern?'Страница входа не догрузилась. Обнови её и попробуй ещё раз.':oldText,true);
  },true);
  if(!Array.prototype.findLastIndex)Object.defineProperty(Array.prototype,'findLastIndex',{value:function(test,self){
    for(var i=this.length-1;i>=0;i--)if(test.call(self,this[i],i,this))return i;
    return -1;
  },writable:true,configurable:true});
})();
