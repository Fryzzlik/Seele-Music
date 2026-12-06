if ('serviceWorker' in navigator && window.top === window) {
  navigator.serviceWorker.register('/service-worker.js',{type:'module'}).then(()=>{
    navigator.serviceWorker.ready.then(registration=>registration.active?.postMessage('ongaku-language'));
  }).catch(error=>console.warn('Seele: не удалось включить автономный экран.',error));
}
