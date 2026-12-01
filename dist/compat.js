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
  if(!Array.prototype.findLastIndex)Object.defineProperty(Array.prototype,'findLastIndex',{value:function(test,self){
    for(var i=this.length-1;i>=0;i--)if(test.call(self,this[i],i,this))return i;
    return -1;
  },writable:true,configurable:true});
})();
