const {createServer} = require('node:http');
const {createHash,randomBytes} = require('node:crypto');
const path = require('node:path');
const {create: createExtractor} = require('./extractor.cjs');
const {create: createStream} = require('./stream.cjs');
const {create: createAudioFile} = require('./audio-file.cjs');
const {publicTrack} = require('./track.cjs');

const scheme = 'seele-audio';
const mediaPath = /^\/stream\/[a-f0-9]{48}\/[a-f0-9]{40}$/;

function createPlayback({bin, dir, profile, site}) {
  const extractor = createExtractor(bin);
  if (!extractor.available()) return null;
  const stream = createStream({extractor, dir});
  const fileAudio = createAudioFile(extractor,path.join(path.dirname(dir),'seele-audio-file-cache'));
  const key = randomBytes(24).toString('hex');
  const fileToken = randomBytes(24).toString('hex');
  const fileRoutes = new Map();
  const recent = new Map();
  let activeId = null;
  let outgoingId = null;
  const proxy = createServer((request, response) => {
    if (request.headers['x-seele-media'] !== key || request.method !== 'GET' || !mediaPath.test(request.url)) {
      response.writeHead(404).end();
      return;
    }
    const fileRoute=fileRoutes.get(request.url);
    if(fileRoute)fileAudio.serve(request,response,fileRoute.url);
    else stream.serve(request,response,request.url);
  });
  const origin = new Promise((resolve,reject) => {
    proxy.once('error',reject);
    proxy.listen(0,'127.0.0.1',() => resolve('http://127.0.0.1:'+proxy.address().port));
  });
  origin.catch(()=>{});

  profile.protocol.handle(scheme, async request => {
    const url = new URL(request.url);
    const from = request.headers.get('Origin');
    if (request.method !== 'GET' || (from && from !== site) || url.hostname !== 'media' ||
        url.search || !mediaPath.test(url.pathname))return new Response(null,{status:404});
    try {
      const headers = {'x-seele-media':key};
      const range = request.headers.get('Range');
      if (range) headers.Range=range;
      const response = await fetch((await origin)+url.pathname,{headers,signal:request.signal});
      const output = new Headers(response.headers);
      output.set('Access-Control-Allow-Origin',site);
      output.set('Cache-Control','no-store');
      output.delete('Cross-Origin-Resource-Policy');
      return new Response(response.body,{status:response.status,headers:output});
    } catch {return new Response(null,{status:502});}
  });

  function activate(trackId) {
    if(trackId===activeId)return;
    fileAudio.stop();
    outgoingId=activeId;
    activeId=trackId;
  }

  async function prepareFile(track) {
    const id = createHash('sha256').update(track.id).digest('hex').slice(0,40);
    const route = `/stream/${fileToken}/${id}`;
    const file = await fileAudio.prepare(track);
    if(!recent.has(track.id))return null;
    fileRoutes.set(route,{id:track.id,url:file.url});
    return `${scheme}://media${route}`;
  }

  async function prepare(input, operation) {
    const track = publicTrack(input);
    if (!track) return null;
    const background=operation==='next';
    const refresh=operation==='refresh';
    try {
      await origin;
      if(!background) {
        if(refresh && activeId!==track.id)return null;
        activate(track.id);
      }
      recent.set(track.id,track);
      // Keep the outgoing deck through the fade, the active deck, and the next one.
      for(const id of recent.keys()) {
        if(id!==activeId && id!==outgoingId && id!==track.id)recent.delete(id);
      }
      for(const [route,file] of fileRoutes)if(!recent.has(file.id))fileRoutes.delete(route);
      stream.keep([...recent.values()]);
      if(operation==='file')return await prepareFile(track);
      try {
        const prepared = await stream.prepare(track,{background,refresh});
        return recent.has(track.id) ? `${scheme}://media${prepared.url}` : null;
      } catch(error) {
        if(background || !recent.has(track.id) || ['cancelled','preview','restricted','unavailable'].includes(error?.code))return null;
        return await prepareFile(track);
      }
    } catch {return null;}
  }

  return {
    prepare,
    activate(input) {
      const track=publicTrack(input);
      if(track && recent.has(track.id))activate(track.id);
    },
    warm(input) {
      const track=publicTrack(input);
      if(track)stream.warm(track);
    },
    dispose() {
      stream.cancelWarm();
      stream.stop();
      fileAudio.stop();
      fileRoutes.clear();
      extractor.dispose();
      proxy.close();
      proxy.closeAllConnections();
    }
  };
}

module.exports = {createPlayback, scheme};
