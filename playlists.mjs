// Личные плейлисты в аккаунте: одни и те же на телефоне, в браузере и в приложении для компьютера.
// Каждая запись хранит номер версии. Устройство присылает версию, от которой правило; если на сервере
// уже новее, получает 409, забирает свежую и объединяет, поэтому правки двух устройств не затирают друг друга.
const accountPlaylistId=/^[a-zA-Z0-9_-]{1,100}$/;
const accountPlaylistMost=80, accountPlaylistTracks=4000, accountPlaylistBytes=6000000;
const accountCoverOwnerLimit=100*1024*1024, accountCoverTotalLimit=3*1024*1024*1024;
// 4000 треков текстом не помещаются в одну ячейку базы (2 МБ), а сжатые занимают в разы меньше.
const packText=text=>new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
const unpackText=bytes=>new Response(new Blob([Uint8Array.from(bytes)]).stream().pipeThrough(new DecompressionStream('gzip'))).text();

async function accountPlaylists(request,url,db,account) {
  if(!db)return replyAccount({error:'storage_unavailable'},503);
  const [,,,,id='',section='',...rest]=url.pathname.split('/');
  const {method}=request, me=account.id;
  if(rest.length || section && section!=='cover' || id && !accountPlaylistId.test(id))return replyAccount({error:'not_found'},404);
  if(url.searchParams.get('account')!==me)return replyAccount({error:'account_changed'},409);
  if(method!=='GET' && request.headers.get('Origin')!==url.origin)return replyAccount({error:'invalid_origin'},403);
  const view=db.withSession?db.withSession('first-primary'):db;
  if(!id) {
    if(method!=='GET')return replyAccount({error:'method_not_allowed'},405);
    const rows=await view.prepare('SELECT id,revision,deleted,cover_version FROM seele_account_playlists WHERE account_id=? ORDER BY updated').bind(me).all();
    return replyAccount({playlists:rows.results.map(row=>({id:row.id,revision:row.revision,deleted:!!row.deleted,cover:row.cover_version}))});
  }
  const row=await view.prepare('SELECT * FROM seele_account_playlists WHERE account_id=? AND id=?').bind(me,id).first();
  if(section)return accountPlaylistCover(request,db,me,row);
  if(method==='GET') {
    if(!row || row.deleted)return replyAccount({error:'not_found'},404);
    return replyAccount({revision:row.revision,name:row.name,publicId:row.public_id,published:!!row.published,tracks:JSON.parse(await unpackText(row.tracks))});
  }
  if(method==='DELETE') {
    // Отметка об удалении остаётся, чтобы другие устройства тоже убрали плейлист, а не вернули его обратно.
    await db.batch([
      db.prepare("UPDATE seele_account_playlists SET deleted=1,tracks=NULL,name='',public_id='',published=0,revision=revision+1,updated=?,cover_version=0,cover_size=0 WHERE account_id=? AND id=? AND deleted=0")
        .bind(Date.now(),me,id),
      db.prepare('DELETE FROM seele_account_playlist_covers WHERE account_id=? AND playlist=?').bind(me,id)
    ]);
    return replyAccount({ok:true});
  }
  if(method!=='PUT')return replyAccount({error:'method_not_allowed'},405);
  const body=await readAccountBody(request,accountPlaylistBytes).catch(()=>null);
  const name=typeof body?.name==='string'?body.name.trim().slice(0,60):'';
  if(!name || !Array.isArray(body.tracks) || body.tracks.length>accountPlaylistTracks || !Number.isSafeInteger(body.base) || body.base<0)
    return replyAccount({error:'invalid_playlist'},400);
  if(!row || row.deleted) {
    const used=await db.prepare('SELECT count(*) AS total FROM seele_account_playlists WHERE account_id=? AND deleted=0').bind(me).first();
    if(used.total>=accountPlaylistMost)return replyAccount({error:'playlist_limit'},400);
  }
  const publicId=communityId.test(body.publicId||'')?body.publicId:'';
  const tracks=await packText(JSON.stringify(body.tracks.map(storedTrack).filter(Boolean)));
  if(tracks.byteLength>1900000)return replyAccount({error:'invalid_playlist'},400);
  const saved=await db.prepare('INSERT INTO seele_account_playlists(account_id,id,name,public_id,published,tracks,updated) VALUES (?,?,?,?,?,?,?) '+
    'ON CONFLICT(account_id,id) DO UPDATE SET name=excluded.name,public_id=excluded.public_id,published=excluded.published,tracks=excluded.tracks,'+
    'updated=excluded.updated,deleted=0,revision=revision+1 WHERE revision=? RETURNING revision')
    .bind(me,id,name,publicId,publicId && body.published===true?1:0,tracks,Date.now(),body.base).first();
  return saved?replyAccount({revision:saved.revision}):replyAccount({error:'revision_conflict'},409);
}
async function accountPlaylistCover(request,db,me,row) {
  const {method}=request;
  if(!row || row.deleted)return replyAccount({error:'not_found'},404);
  if(method==='GET') {
    if(!row.cover_version)return replyAccount({error:'not_found'},404);
    return storedCoverImage(method,row.cover_size,part=>
      db.prepare('SELECT image FROM seele_account_playlist_covers WHERE account_id=? AND playlist=? AND version=? AND part=?').bind(me,row.id,row.cover_version,part).first());
  }
  if(method!=='PUT' && method!=='DELETE')return replyAccount({error:'method_not_allowed'},405);
  let bytes=null, version=0;
  if(method==='PUT') {
    bytes=await uploadBytes(request,playlistCoverLimit,false);
    if(!playlistCoverValid(bytes))return replyAccount({error:'invalid_cover'},400);
    const used=await db.prepare('SELECT coalesce(sum(cover_size),0) AS total,coalesce(sum(CASE WHEN account_id=? THEN cover_size END),0) AS own FROM seele_account_playlists WHERE NOT (account_id=? AND id=?)')
      .bind(me,me,row.id).first();
    if(used.own+bytes.length>accountCoverOwnerLimit || used.total+bytes.length>accountCoverTotalLimit)return replyAccount({error:'cover_quota'},413);
    version=Math.max(Date.now(),row.cover_version+1);
    for(let part=0;part*uploadChunkSize<bytes.length;part++)
      await db.prepare('INSERT INTO seele_account_playlist_covers(account_id,playlist,version,part,image) VALUES (?,?,?,?,?)')
        .bind(me,row.id,version,part,bytes.slice(part*uploadChunkSize,(part+1)*uploadChunkSize).buffer).run();
  }
  await db.batch([
    db.prepare('UPDATE seele_account_playlists SET cover_version=?,cover_size=? WHERE account_id=? AND id=? AND deleted=0').bind(version,bytes?.length||0,me,row.id),
    db.prepare('DELETE FROM seele_account_playlist_covers WHERE account_id=? AND playlist=? AND version<>?').bind(me,row.id,version)
  ]);
  return replyAccount({cover:version});
}
