export function playlistCoverStorage(profile) {
  let connection;
  function run(mode, operation) {
    connection ??= new Promise((resolve,reject)=>{
      const request=indexedDB.open('seele-playlist-covers',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('covers');
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    }).catch(error=>{connection=null;throw error;});
    return connection.then(db=>new Promise((resolve,reject)=>{
      const tx=db.transaction('covers',mode);
      const request=operation(tx.objectStore('covers'));
      tx.oncomplete=()=>resolve(request.result);
      tx.onabort=()=>reject(tx.error);
    }));
  }
  return {
    list:()=>run('readonly',store=>store.getAll(IDBKeyRange.bound([profile],[profile,[]]))),
    set:(url,image)=>run('readwrite',store=>image?store.put({url,image},[profile,url]):store.delete([profile,url]))
  };
}
