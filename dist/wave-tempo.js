const estimates=new Map();

export function estimateBpm(samples,sampleRate) {
  const step=Math.round(sampleRate/100);
  const frames=Math.min(2400,Math.floor(samples.length/step));
  if(frames<800)return 0;
  const onsets=[];
  let previous=0;
  for(let frame=0;frame<frames;frame++) {
    let energy=0;
    for(let offset=0;offset<step;offset+=2) {
      const sample=samples[frame*step+offset];
      energy+=sample*sample;
    }
    const level=Math.log1p(120*Math.sqrt(energy/(step/2)));
    onsets.push(Math.max(0,level-previous));
    previous=level;
  }
  const envelope=onsets.map((value,i)=>value*2+(onsets[i-1]||0)+(onsets[i+1]||0));
  const mean=envelope.reduce((sum,value)=>sum+value,0)/envelope.length;
  const peaks=[];
  for(let lag=31;lag<=133;lag++) {
    let sum=0,left=0,right=0;
    for(let i=lag;i<envelope.length;i++) {
      const a=envelope[i]-mean,b=envelope[i-lag]-mean;
      sum+=a*b;left+=a*a;right+=b*b;
    }
    peaks.push({lag,score:left&&right?sum/Math.sqrt(left*right):0});
  }
  const ranked=peaks.filter((peak,index)=>peak.score>(peaks[index-1]?.score||0) && peak.score>=(peaks[index+1]?.score||0));
  ranked.sort((a,b)=>(b.score-a.score)+(a.lag-b.lag)*.001);
  const strongest=ranked[0];
  if(!strongest || strongest.score<.22)return 0;
  const peak=ranked.filter(candidate=>{
    const multiple=Math.round(strongest.lag/candidate.lag);
    return multiple>=1 && multiple<=3 && Math.abs(strongest.lag-multiple*candidate.lag)<=2 &&
      candidate.score>=strongest.score*.72;
  }).reduce((shortest,candidate)=>candidate.lag<shortest.lag?candidate:shortest,strongest);
  const before=peaks[peak.lag-32]?.score||0,after=peaks[peak.lag-30]?.score||0;
  const curve=before-2*peak.score+after;
  const adjustment=curve<0?Math.max(-.5,Math.min(.5,(before-after)/(2*curve))):0;
  return Math.round(60*sampleRate/(step*(peak.lag+adjustment)));
}

export async function previewBpm(url,signal) {
  if(!url || signal.aborted || typeof OfflineAudioContext!=='function')return 0;
  if(estimates.has(url))return estimates.get(url);
  try {
    const response=await fetch(url,{signal});
    if(!response.ok || Number(response.headers.get('Content-Length'))>3_000_000)return 0;
    const bytes=await response.arrayBuffer();
    if(bytes.byteLength>3_000_000 || signal.aborted)return 0;
    const decoded=await new OfflineAudioContext(1,1,22050).decodeAudioData(bytes);
    const bpm=estimateBpm(decoded.getChannelData(0),decoded.sampleRate);
    if(estimates.size>=96)estimates.delete(estimates.keys().next().value);
    estimates.set(url,bpm);
    return bpm;
  } catch {
    return 0;
  }
}
