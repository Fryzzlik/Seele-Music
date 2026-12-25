// Конфиденциальность: кто видит подписчиков, можно ли найти человека в поиске, блокировка и скрытая от отдельных людей аватарка.
const followersPage=50;
const relationLimit=2000;

async function privacyOf(db,accountId) {
  const row=await listenerView(db).prepare('SELECT followers,searchable,leaderboard FROM seele_privacy WHERE account_id=?').bind(accountId).first();
  return {followers:row?.followers==='me'?'me':'all',searchable:row?.searchable!==0,leaderboard:row?.leaderboard!==0};
}
// Отношения «я ↔ этот человек».
async function relationOf(db,me,other) {
  const row=await listenerView(db).prepare(
    'SELECT EXISTS(SELECT 1 FROM seele_blocks WHERE blocker=? AND blocked=?) AS blocked,'+
    'EXISTS(SELECT 1 FROM seele_blocks WHERE blocker=? AND blocked=?) AS blockedMe,'+
    'EXISTS(SELECT 1 FROM seele_avatar_hidden WHERE account_id=? AND viewer=?) AS avatarHidden'
  ).bind(me,other,other,me,me,other).first();
  return {blocked:row.blocked===1,blockedMe:row.blockedMe===1,avatarHidden:row.avatarHidden===1};
}
// Кого не показываем этому человеку в поиске: кто закрыл поиск и кто его заблокировал.
async function hiddenFromSearch(db,viewer) {
  const rows=await listenerView(db).prepare(
    'SELECT account_id AS id FROM seele_privacy WHERE searchable=0 UNION SELECT blocker FROM seele_blocks WHERE blocked=?'
  ).bind(viewer).all();
  const hidden=new Set((rows.results||[]).map(row=>row.id));
  hidden.delete(viewer);
  return hidden;
}
// Кто убрал себя из таблицы лидеров.
async function hiddenFromLeaders(db) {
  const rows=await listenerView(db).prepare('SELECT account_id AS id FROM seele_privacy WHERE leaderboard=?').bind(0).all();
  return new Set((rows.results||[]).map(row=>row.id));
}
async function setBlocked(db,me,other,blocked) {
  if(!blocked) {
    await db.prepare('DELETE FROM seele_blocks WHERE blocker=? AND blocked=?').bind(me,other).run();
    return;
  }
  // Блокировка снимает подписки в обе стороны.
  await db.batch([
    db.prepare('INSERT INTO seele_blocks(blocker,blocked,created) SELECT ?,?,? WHERE (SELECT count(*) FROM seele_blocks WHERE blocker=?)<? ON CONFLICT DO NOTHING')
      .bind(me,other,Date.now(),me,relationLimit),
    db.prepare('DELETE FROM seele_listener_follows WHERE (followed_id=? AND follower_id=?) OR (followed_id=? AND follower_id=?)').bind(me,other,other,me)
  ]);
}
async function setAvatarHidden(db,me,other,hidden) {
  if(hidden)await db.prepare(
    'INSERT INTO seele_avatar_hidden(account_id,viewer,created) SELECT ?,?,? WHERE (SELECT count(*) FROM seele_avatar_hidden WHERE account_id=?)<? ON CONFLICT DO NOTHING'
  ).bind(me,other,Date.now(),me,relationLimit).run();
  else await db.prepare('DELETE FROM seele_avatar_hidden WHERE account_id=? AND viewer=?').bind(me,other).run();
}
// GET /api/people/<ник>/followers — подписчики человека (me — мои). Закрытый список видит только сам человек.
async function personFollowers(request,url,db,account,ownerId) {
  if(request.method!=='GET')return accessReply({error:'method_not_allowed'},405);
  const key=decodeURIComponent(url.pathname.split('/').at(-2)||'').toLowerCase().replace(/^@/,'');
  const target=key==='me'?account.id:await personAccount(db,key,ownerId);
  if(!target)return accessReply({error:'not_found'},404);
  const self=target===account.id;
  if(!self) {
    const [privacy,relation]=await Promise.all([privacyOf(db,target),relationOf(db,account.id,target)]);
    if(relation.blockedMe)return accessReply({error:'not_found'},404);
    if(privacy.followers==='me')return accessReply({error:'followers_hidden'},403);
  }
  const offset=Math.max(0,Math.min(100000,Number.parseInt(url.searchParams.get('offset')||'0',10)||0));
  const rows=(await listenerView(db).prepare(
    'SELECT f.follower_id AS account_id,p.handle,coalesce(p.nickname,m.name,?) AS nickname,p.avatar_key,p.bio,p.style_json '+
    'FROM seele_listener_follows f LEFT JOIN volna_members m ON m.id=f.follower_id '+
    'LEFT JOIN volna_listener_profiles p ON p.account_id=f.follower_id LEFT JOIN seele_privacy s ON s.account_id=f.follower_id '+
    'WHERE f.followed_id=? AND m.disabled_at IS NULL AND (m.id IS NOT NULL OR f.follower_id=?) '+
    'AND NOT EXISTS (SELECT 1 FROM seele_blocks b WHERE b.blocker=f.follower_id AND b.blocked=?) '+
    'AND (?=1 OR f.follower_id=? OR coalesce(s.searchable,1)=1) '+
    'ORDER BY coalesce(p.listening_ms,0) DESC,f.follower_id LIMIT ? OFFSET ?'
  ).bind('Владелец',target,ownerId||'',account.id,self?1:0,account.id,followersPage+1,offset).all()).results||[];
  return accessReply({people:await peopleCards(db,rows.slice(0,followersPage),ownerId),next:rows.length>followersPage?offset+followersPage:null});
}
async function relatedPeople(db,sql,me) {
  const rows=(await listenerView(db).prepare(
    'SELECT r.id AS account_id,p.handle,coalesce(p.nickname,m.name,?) AS nickname,p.avatar_key,p.bio,p.style_json FROM ('+sql+') r '+
    'LEFT JOIN volna_members m ON m.id=r.id LEFT JOIN volna_listener_profiles p ON p.account_id=r.id '+
    'WHERE m.id IS NOT NULL OR p.account_id IS NOT NULL ORDER BY r.created DESC LIMIT '+relationLimit
  ).bind('Без имени',me).all()).results||[];
  return Promise.all(rows.map(personCard));
}
// Настройки конфиденциальности: GET — всё сразу, POST — изменить followers, searchable, leaderboard или показ одного значка (badge, shown).
async function privacySettings(request,url,db,account,ownerId) {
  if(request.method==='POST') {
    const input=await accessInput(request,url);
    if(input?.badge!==undefined) {
      if(!badgeKinds.includes(input.badge) || typeof input.shown!=='boolean')return accessReply({error:'invalid_request'},400);
      // Переключать можно только свои значки: сама настройка ничего не выдаёт, но и чужого в ней быть не должно.
      if(!(await ownBadges(db,account.id,ownerId)).some(item=>item.kind===input.badge))return accessReply({error:'badge_missing'},403);
      const hidden=((await badgePrefs(db,[account.id])).get(account.id)?.hidden||[]).filter(kind=>kind!==input.badge);
      if(!input.shown)hidden.push(input.badge);
      await db.prepare('INSERT INTO seele_privacy(account_id,hidden_badges) VALUES (?,?) ON CONFLICT(account_id) DO UPDATE SET hidden_badges=excluded.hidden_badges')
        .bind(account.id,hidden.join()).run();
      return accessReply({badges:await ownBadges(db,account.id,ownerId)});
    }
    // Порядок значков: только свои, каждый один раз.
    if(input?.badgeOrder!==undefined) {
      const order=input.badgeOrder, own=(await ownBadges(db,account.id,ownerId)).map(item=>item.kind);
      if(!Array.isArray(order) || order.length!==own.length || own.some(kind=>!order.includes(kind)))return accessReply({error:'invalid_request'},400);
      await db.prepare('INSERT INTO seele_privacy(account_id,badge_order) VALUES (?,?) ON CONFLICT(account_id) DO UPDATE SET badge_order=excluded.badge_order')
        .bind(account.id,order.join()).run();
      return accessReply({badges:await ownBadges(db,account.id,ownerId)});
    }
    const followers=input?.followers, searchable=input?.searchable, leaderboard=input?.leaderboard;
    if(!input || (followers===undefined && searchable===undefined && leaderboard===undefined) || (followers!==undefined && followers!=='all' && followers!=='me') ||
      (searchable!==undefined && typeof searchable!=='boolean') || (leaderboard!==undefined && typeof leaderboard!=='boolean'))return accessReply({error:'invalid_request'},400);
    await db.prepare(
      "INSERT INTO seele_privacy(account_id,followers,searchable,leaderboard) VALUES (?1,coalesce(?2,'all'),coalesce(?3,1),coalesce(?4,1)) "+
      'ON CONFLICT(account_id) DO UPDATE SET followers=coalesce(?2,followers),searchable=coalesce(?3,searchable),leaderboard=coalesce(?4,leaderboard)'
    ).bind(account.id,followers??null,searchable===undefined?null:searchable?1:0,leaderboard===undefined?null:leaderboard?1:0).run();
    return accessReply(await privacyOf(db,account.id));
  }
  if(request.method!=='GET')return accessReply({error:'method_not_allowed'},405);
  const [privacy,blocked,avatarHidden,badges]=await Promise.all([
    privacyOf(db,account.id),
    relatedPeople(db,'SELECT blocked AS id,created FROM seele_blocks WHERE blocker=?',account.id),
    relatedPeople(db,'SELECT viewer AS id,created FROM seele_avatar_hidden WHERE account_id=?',account.id),
    ownBadges(db,account.id,ownerId)
  ]);
  return accessReply({...privacy,blocked,avatarHidden,badges});
}
