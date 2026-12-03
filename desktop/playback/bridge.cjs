const {createServer} = require('node:http');
const {randomBytes} = require('node:crypto');
const {create: createExtractor} = require('./extractor.cjs');
const {create: createStream} = require('./stream.cjs');
const {publicTrack} = require('./track.cjs');

const scheme = 'seele-audio';
const mediaPath = /^\/stream\/[a-f0-9]{48}\/[a-f0-9]{40}$/;

function createPlayback({bin, dir, profile, site}) {
  const extractor = createExtractor(bin);
  if (!extractor.available()) return null;
  const stream = createStream({extractor, dir});
  const key = randomBytes(24).toString('hex');
  const recent = new Map();
  const proxy = createServer((request, response) => {
    if (request.headers['x-seele-media'] !== key || request.method !== 'GET' || !mediaPath.test(request.url)) {
      response.writeHead(404).end();
      return;
    }
    stream.serve(request,response,request.url);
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
      return new Response(response.body,{status:response.status,headers:output});
    } catch {return new Response(null,{status:502});}
  });

  async function prepare(input) {
    const track = publicTrack(input);
    if (!track) return null;
    try {
      await origin;
      recent.delete(track.id);
      recent.set(track.id,track);
      if (recent.size>2) recent.delete(recent.keys().next().value);
      stream.keep([...recent.values()]);
      const path = await stream.prepare(track);
      return recent.has(track.id) ? `${scheme}://media${path}` : null;
    } catch {return null;}
  }

  return {
    prepare,
    warm(input) {
      const track=publicTrack(input);
      if(track)stream.warm(track);
    },
    dispose() {
      stream.cancelWarm();
      stream.stop();
      extractor.dispose();
      proxy.close();
      proxy.closeAllConnections();
    }
  };
}

module.exports = {createPlayback, scheme};
