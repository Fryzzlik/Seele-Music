// Обложки песен, перенесённых из Spotify: в архиве их нет. Берём у самого Spotify прямо из браузера
// и только для тех песен, которые видны на экране.
export function createSpotifyCovers(found) {
  const known=new Map(), queue=new Set(), tried=new Set();
  let active=0, pause=0, frame=0;
  const observer=new IntersectionObserver(entries=>{
    for(const {isIntersecting,target} of entries) {
      if(!isIntersecting)continue;
      observer.unobserve(target);
      ask(target.dataset.spotifyCover);
    }
  },{rootMargin:'200px'});
  function ask(id) {
    if(known.has(id)){show(id);return;}
    if(!id || tried.has(id))return;
    tried.add(id);queue.add(id);
    next();
  }
  function next() {
    while(active<4 && queue.size && Date.now()>=pause) {
      const [id]=queue;
      queue.delete(id);active++;
      load(id).finally(()=>{active--;next();});
    }
  }
  async function load(id) {
    try {
      const response=await fetch('https://open.spotify.com/oembed?url='+encodeURIComponent('https://open.spotify.com/track/'+id),
        {credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9000)});
      if(response.status===429 || response.status>=500) {
        // Spotify просит подождать: песня останется в очереди.
        tried.add(id);queue.add(id);pause=Date.now()+30000;
        setTimeout(next,30500);
        return;
      }
      const url=response.ok?(await response.json()).thumbnail_url:'';
      if(!/^https:\/\/[a-z0-9.-]+\.(?:spotifycdn\.com|scdn\.co)\//.test(url||''))return;
      known.set(id,url);
      show(id);
      found(id,url);
    } catch {tried.delete(id);}
  }
  function show(id) {
    for(const holder of document.querySelectorAll('[data-spotify-cover="'+id+'"]')) {
      delete holder.dataset.spotifyCover;
      const image=new Image();
      image.alt='';image.src=known.get(id);
      holder.querySelector('svg')?.after(image);
    }
  }
  const idOf=track=>!track?.cover && track?.platform==='spotify' && /^spotify:([0-9A-Za-z]{22})$/.exec(track.id)?.[1]||'';
  return {
    // Для разметки обложки: дописывает уже известную картинку или просит найти её, когда песня появится на экране.
    mark(track) {
      const id=idOf(track);
      if(!id)return '';
      if(known.has(id)){track.cover=known.get(id);return '';}
      frame||=requestAnimationFrame(()=>{
        frame=0;
        document.querySelectorAll('[data-spotify-cover]').forEach(holder=>observer.observe(holder));
      });
      return ' data-spotify-cover="'+id+'"';
    },
    want(track) {const id=idOf(track);if(id)ask(id);}
  };
}
