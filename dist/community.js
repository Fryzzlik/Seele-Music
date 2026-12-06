export function communityAudioUrl(track) {
  const id=typeof track?.id==='string' && /^seele:([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.exec(track.id);
  return track?.platform==='seele' && id?location.origin+'/api/community/tracks/'+id[1]+'/audio':'';
}
export const isCommunityCover = path => /^\/api\/community\/tracks\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/cover(?:\?v=\d+)?$/.test(path||'');

export async function prepareCommunityCover(file) {
  if(file.size>12*1024*1024 || !/^image\/(?:jpeg|png|webp)$/.test(file.type))throw new Error('invalid_cover');
  const url=URL.createObjectURL(file);
  try {
    const image=new Image();
    image.src=url;
    await image.decode();
    const side=Math.min(image.naturalWidth,image.naturalHeight);
    if(!side)throw new Error('invalid_cover');
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=Math.min(640,side);
    const context=canvas.getContext('2d',{alpha:false});
    context.drawImage(image,(image.naturalWidth-side)/2,(image.naturalHeight-side)/2,side,side,0,0,canvas.width,canvas.height);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.84));
    if(!blob || blob.size>384*1024)throw new Error('invalid_cover');
    return blob;
  } catch {throw new Error('invalid_cover');}
  finally {URL.revokeObjectURL(url);}
}

export async function communityRequest(path,{method='GET',body,signal}={}) {
  const json=body!==undefined && !(body instanceof Blob);
  const response=await fetch('/api/community/'+path,{method,signal,
    ...(body===undefined?{}:{body:json?JSON.stringify(body):body}),
    ...(json?{headers:{'Content-Type':'application/json'}}:{})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(result.error||'community_unavailable');
  return result;
}

export async function uploadCommunityTrack(file,details,signal,onProgress,cover) {
  const {id,chunkSize}=await communityRequest('tracks',{method:'POST',body:{...details,size:file.size},signal});
  try {
    for(let offset=0;offset<file.size;offset+=chunkSize) {
      const body=file.slice(offset,offset+chunkSize);
      await communityRequest('tracks/'+id+'/'+offset/chunkSize,{method:'PUT',body,signal});
      onProgress(Math.round((offset+body.size)/file.size*100));
    }
    if(cover)await communityRequest('tracks/'+id+'/cover',{method:'PUT',body:cover,signal});
    const result=await communityRequest('tracks/'+id+'/publish',{method:'POST',signal});
    return result.track;
  } catch(error) {
    await communityRequest('tracks/'+id,{method:'DELETE',signal:AbortSignal.timeout(5000)}).catch(()=>{});
    throw error;
  }
}
