if ('serviceWorker' in navigator && window.top === window) {
  navigator.serviceWorker.register('/service-worker.js').then(()=>{
    navigator.serviceWorker.ready.then(registration=>registration.active?.postMessage('ongaku-language'));
  }).catch(error=>console.warn('Seele: не удалось включить автономный экран.',error));
}
