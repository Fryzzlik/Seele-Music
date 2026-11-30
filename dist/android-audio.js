export function createAndroidAudio() {
  let port, observer, controls, ready, enhanced=false, keepsVideo=false, picksFiles=false;
  function send(type,body={}) {
    if(!port)return false;
    try {
      port.postMessage(JSON.stringify({type,...body}));
      return true;
    } catch {
      port=null;
      return false;
    }
  }
  window.addEventListener('message',event=>{
    if(!['volna-native:v1','volna-native:v2','volna-native:v3','volna-native:v4'].includes(event.data) ||
      !event.ports[0] || (event.source && event.source!==window))return;
    port?.close();
    port=event.ports[0];
    enhanced=event.data!=='volna-native:v1';
    keepsVideo=event.data==='volna-native:v3' || event.data==='volna-native:v4';
    // v4 (приложение 2.6+) умеет открывать выбор картинки.
    picksFiles=event.data==='volna-native:v4';
    port.onmessage=event=>{
      let status;
      try {status=JSON.parse(event.data);} catch {return;}
      if(status?.event==='control')controls?.(status);
      else observer?.(status);
    };
    send('language',{value:document.documentElement.lang});
    send('sync');
    ready?.();
  });
  return {
    send,available:()=>!!port,supportsControls:()=>!!port&&enhanced,keepsVideo:()=>!!port&&keepsVideo,oldAppWithoutFiles:()=>!!port&&!picksFiles,
    observe:listener=>{observer=listener;},
    onControl:listener=>{controls=listener;},
    onReady:listener=>{ready=listener;}
  };
}
