import {normalize, trackKey} from './music.js?v=13';

const unique = values => [...new Set(values.filter(Boolean))];
export function artistOf(track) {
  return (track?.artist || '').split(/\s+(?:feat\.?|ft\.?|featuring|presents)\s+/i)[0].trim();
}
function genreOf(track) {
  return (track?.genre || '').split(/[,;]/)[0].trim();
}
function weighted(tracks, labelOf) {
  const entries = new Map();
  tracks.forEach((track,index) => {
    const label = labelOf(track);
    const key = normalize(label);
    if (!key) return;
    const item = entries.get(key) || {label,key,count:0,weight:0};
    item.count++;
    item.weight += 1 + Math.max(0,1-index/24)*.75;
    entries.set(key,item);
  });
  return [...entries.values()].sort((a,b)=>b.weight-a.weight);
}
export function tasteProfile(likes) {
  const artists = weighted(likes,artistOf);
  const genres = weighted(likes,genreOf).filter(x=>!['music','музыка','other'].includes(x.key));
  const styles = weighted(likes,track=>{
    const tags=[track.genre,track.tags].map(normalize).join(' ');
    return styleLabels[styleTerms.findIndex(pattern=>pattern.test(tags))] || '';
  });
  const sources = weighted(likes,track=>['soundcloud','youtube','spotify'].includes(track.playPlatform)
    ? track.playPlatform : track.platform === 'apple' ? '' : track.platform);
  return {artists,genres,styles,sources};
}
const moodTerms = {
  up:/\b(?:upbeat|uplifting|feel good|disco|funk|dance pop|euphoric)\b|весел|бодр|танцевальн/,
  chill:/\b(?:chill|ambient|lofi|lo fi|downtempo|relaxing|chillhop|calm|dream pop|organic house)\b|чилл|расслабляющ/,
  sad:/\b(?:sad|melanchol\w*|heartbreak|slowcore|emo rap|depressive|somber|sombre|sadcore|mournful)\b|груст|меланхол|печаль|тосклив/,
  phonk:/\b(?:phonk|drift phonk|hardcore|hardstyle|aggressive|industrial techno)\b|фонк|агрессив/
};
const speedTerms = {
  slow:/\b(?:slow|slowed|downtempo|slowcore|ambient|chillhop|lo fi hip hop|lofi hip hop|ballad)\b|медленн|замедлен|баллада/,
  medium:/\b(?:midtempo|mid tempo|moderate tempo|synthpop|trip hop|organic house)\b|средний темп/,
  fast:/\b(?:sped up|speed up|nightcore|high bpm|fast|drum and bass|dnb|hardstyle|hardcore|speedcore|uptempo|eurodance)\b|ускоренн|быстрый темп/
};
const relatedMoodTerms={
  sad:/\b(?:emo|darkwave|coldwave|gothic rock|dark ambient|post punk)\b|пост панк|угрюм/,
  chill:/\b(?:acoustic|instrumental|piano|trip hop|shoegaze|soft rock|atmospheric)\b|акустик|инструментал/
};
const moodQueries = {
  up:['uplifting','feel good'],chill:['chill','calm'],sad:['sad','melancholic'],phonk:['phonk','aggressive phonk']
};
const tempoQueries = {slow:'slow',medium:'midtempo',fast:'fast'};
// Exact recordings provide a fallback when a catalog lists only a broad genre.
const anchors = {
  'sad/slow':[
    ['Daughter','Youth'],['Joji','Slow Dancing in the Dark'],['Cigarettes After Sex','Apocalypse'],
    ['Bon Iver','re: Stacks'],['Sufjan Stevens','Fourth of July'],['Beach House','Space Song'],
    ['Radiohead','True Love Waits'],['Grouper','Heavy Water/I’d Rather Be Sleeping'],
    ['Daughter','Smother'],['Joji','Glimpse of Us'],['Cigarettes After Sex','K.'],['Beach House','On the Sea']
  ],
  'sad/medium':[['London Grammar','Strong']],
  'chill/slow':[['Brian Eno','An Ending (Ascent)'],['Aphex Twin','#3'],['Nils Frahm','Ambre'],['The xx','Intro']],
  'chill/medium':[['ODESZA','A Moment Apart'],['Kiasmos','Looped'],['Tourist','Run']],
  'chill/fast':[['High Contrast','If We Ever'],['London Elektricity','Just One Second']],
  'up/medium':[['Daft Punk','Get Lucky'],['Jungle','Back on 74'],['Parcels','Tieduprightnow']],
  'up/fast':[['Dua Lipa','Physical'],['Avicii','Levels'],['The Chemical Brothers','Go']],
  'phonk/fast':[['Kordhell','Murder In My Mind'],['MoonDeity','NEON BLADE']]
};
function recordingTitle(track) {
  return normalize(track?.title).replace(/\b(?:official(?: music)? (?:video|audio)|lyrics?(?: video)?)\b.*$/,'').trim();
}
export function waveMoodEvidence(track,mood) {
  const tags=[track.genre,track.tags,track.album,recordingTitle(track)].map(normalize).join(' ');
  return moodTerms[mood]?.test(tags)?2:relatedMoodTerms[mood]?.test(tags)?1:0;
}
export function matchesWave(track,{mood,tempo},allowMissing=false) {
  const title=recordingTitle(track);
  const tags=[track.genre,track.tags,track.album,title].map(normalize).filter(Boolean).join(' ');
  const exact=(anchors[mood+'/'+tempo] || []).some(([artist,song])=>
    normalize(artist)===normalize(artistOf(track)) && normalize(song)===title);
  const bpm=track.bpm || Number(tags.match(/\b(\d{2,3}) bpm\b/)?.[1]);
  const measured=bpm>=40 && bpm<=260 ? bpm<=92?'slow':bpm<125?'medium':'fast' : '';
  const conflictingTempo=(tempo!=='fast' && speedTerms.fast.test(tags)) ||
    (!measured && ((tempo!=='slow' && speedTerms.slow.test(tags)) ||
      (tempo!=='medium' && !exact && !speedTerms[tempo]?.test(tags) && speedTerms.medium.test(tags))));
  const conflictingMood=((mood==='sad'||mood==='chill') && (moodTerms.up.test(tags) || moodTerms.phonk.test(tags))) ||
    (mood==='up' && moodTerms.sad.test(tags));
  if(conflictingTempo || conflictingMood || (measured && measured!==tempo))return false;
  if(allowMissing===true)return exact || moodTerms[mood]?.test(tags) ||
    !Object.entries(moodTerms).some(([other,pattern])=>other!==mood && pattern.test(tags));
  const matchingTempo=exact || measured===tempo || speedTerms[tempo]?.test(tags);
  const matchingMood=exact || moodTerms[mood]?.test(tags) || (allowMissing==='mood' && relatedMoodTerms[mood]?.test(tags));
  return matchingTempo && Boolean(matchingMood);
}

export function trackLanguage(track) {
  const tags=normalize(track?.tags);
  if(/\b(?:russian|russkiy)\b|русскоязыч|на русском/.test(tags) || /[а-яё]/i.test(track?.title||''))return 'ru';
  return /[a-z]/i.test(track?.title||'')?'latin':'';
}
export function waveLanguage(likes,playlistTracks,choice='auto',locale='') {
  if(choice==='ru'||choice==='all')return choice==='ru'?'ru':'';
  const samples=(likes.length?likes:playlistTracks).map(track=>
    /[а-яё]/i.test(track.artist||'')?'ru':trackLanguage(track)).filter(Boolean);
  return (samples.length?samples.filter(code=>code==='ru').length>=samples.length*.5:locale==='ru')?'ru':'';
}

const styleTerms = [
  /\b(?:emo rap|sad rap|depressing rap)\b|эмо рэп|грустный рэп/,/\b(?:drift phonk|cowbell phonk|phonk)\b|фонк/,
  /\b(?:slowcore|sadcore)\b/,/\b(?:lo fi hip hop|lofi hip hop|chillhop)\b/,
  /\b(?:dream pop|shoegaze)\b/,/\b(?:liquid drum and bass|drum and bass|dnb)\b/,
  /\b(?:hardstyle|hardcore|speedcore)\b/,/\b(?:trip hop|downtempo)\b/,
  /\b(?:cloud rap|underground hip hop|underground rap)\b/,/\b(?:pluggnb|plugg)\b/,
  /\b(?:hyperpop|digicore)\b/,/\b(?:post punk|coldwave|darkwave)\b/,
  /\b(?:drone|dark ambient)\b/,/\b(?:melodic house|progressive house)\b/
];
const styleLabels=['emo rap','phonk','slowcore','lofi hip hop','dream pop','drum and bass','hardstyle',
  'trip hop','cloud rap','pluggnb','hyperpop','darkwave','dark ambient','melodic house'];
const broadGenres=new Set(['alternative','pop','rock','music','other','electronic','dance','hip hop','hip hop rap','rap','indie','r b soul','world','музыка','поп','рок','рэп']);
function tasteFeatures(track) {
  const features=new Map();
  const artist=normalize(artistOf(track));
  const album=normalize(track.album);
  if(artist)features.set('artist:'+artist,1);
  if(artist && album)features.set('album:'+artist+'|'+album,.85);
  const genres=(track.genre||'').split(/[,;]/).map(normalize);
  for(const genre of genres)if(genre && !broadGenres.has(genre))features.set('genre:'+genre,.72);
  const tags=[track.genre,track.tags].map(normalize).join(' ');
  styleTerms.forEach((pattern,index)=>{if(pattern.test(tags))features.set('style:'+index,.85);});
  return features;
}

// Learn feature weights from positive and negative examples on each new batch.
// A catalog match needs positive evidence, even if no negative examples exist.
export function learnTaste({likes,playlistTracks=[],rejected=[],rejectedTracks=[],history=[],seed}) {
  const observed=new Map();
  function train(track,kind,weight) {
    for(const feature of tasteFeatures(track).keys()) {
      const counts=observed.get(feature) || {positive:0,negative:0};
      counts[kind]+=weight;
      observed.set(feature,counts);
    }
  }
  const positive=new Set(), excluded=new Set(rejected);
  for(const [tracks,weight] of [[seed?[seed]:[],1.6],[likes,1],[playlistTracks,.35]]) {
    tracks.forEach((track,index)=>{
      const key=trackKey(track);
      if(positive.has(key) || excluded.has(key))return;
      positive.add(key);
      train(track,'positive',weight*(1+Math.max(0,1-index/40)*.4));
    });
  }
  const known=new Map([...history,...rejectedTracks].map(track=>[trackKey(track),track]));
  rejected.forEach((key,index)=>{
    const track=known.get(key) || {artist:key.split('|')[1]||''};
    train(track,'negative',1.2+Math.max(0,1-index/25)*.8);
  });
  function predict(track) {
    let positiveMatch=0, negativeMatch=0, confidence=0;
    for(const [feature,reliability] of tasteFeatures(track)) {
      const counts=observed.get(feature);
      if(!counts)continue;
      const mass=counts.positive+counts.negative;
      positiveMatch=Math.max(positiveMatch,reliability*counts.positive/mass);
      negativeMatch=Math.max(negativeMatch,reliability*counts.negative/mass);
      if(counts.positive>counts.negative)confidence+=Math.log1p(counts.positive)*reliability;
    }
    const margin=positiveMatch-.8*negativeMatch;
    return {related:margin>=.52, score:margin+Math.min(confidence,4)*.12};
  }
  return {trained:[...observed.values()].some(counts=>counts.positive>0),predict};
}

export function mixTasteQueue(related,discovery,affinity,accept,limit=18) {
  const queue=[];
  let relatedIndex=0,discoveryIndex=0,relatedCount=0;
  function take(list,index) {
    while(index<list.length && !accept(list[index]))index++;
    return [list[index],index+1];
  }
  while(queue.length<limit) {
    const needsRelated=relatedCount<Math.ceil((queue.length+1)*affinity/100);
    let track;
    if(!needsRelated && affinity<100) {
      [track,discoveryIndex]=take(discovery,discoveryIndex);
      if(track){queue.push(track);continue;}
    }
    [track,relatedIndex]=take(related,relatedIndex);
    if(!track)break;
    queue.push(track);
    relatedCount++;
  }
  return queue;
}
function versionless(title) {
  return title.replace(/\s+(?:radio edit|remaster(?:ed)?|sped up|nightcore|slowed|remix|cover|live|acoustic|instrumental)\b.*$/,'').trim();
}
function feedbackFrom(rejected,details,history) {
  const known = new Map([...history,...details].map(track=>[trackKey(track),track]));
  const artists=new Map(), styles=new Map(), versions=new Set();
  rejected.forEach((key,index)=>{
    const track=known.get(key), [title,fromKey]=key.split('|');
    const artist=normalize(artistOf(track)) || fromKey || '';
    if(artist) {
      const mark=artists.get(artist) || {count:0,recent:false};
      mark.count++;
      mark.recent ||= index<5;
      artists.set(artist,mark);
      versions.add(versionless(title)+'|'+artist);
    }
    const tags=normalize([track?.genre,track?.tags].filter(Boolean).join(' '));
    for(const style of styleTerms) {
      if(!style.test(tags))continue;
      const mark=styles.get(style) || {count:0,recent:false};
      mark.count++;
      mark.recent ||= index<3;
      styles.set(style,mark);
    }
  });
  return {artists,styles,versions};
}
export const waveModes = {
  personal:{title:'По твоему вкусу',description:'Любимые артисты и близкие жанры',icon:'heart'},
  discovery:{title:'Открытия',description:'Треки, которых ещё нет в лайках',icon:'compass'},
  artists:{title:'Знакомые голоса',description:'Глубже в музыку любимых артистов',icon:'audio'},
  track:{title:'По одному треку',description:'Подборка от выбранной песни',icon:'music'}
};
export function wavePlan({preferences,profile,mode,seed,offset=0,likes=[],playlistTracks=[],rejected=[],rejectedTracks=[],history=[],language}) {
  const {mood,tempo,affinity}=preferences;
  const moods=moodQueries[mood], tempoText=tempoQueries[tempo];
  const feedback=feedbackFrom(rejected,rejectedTracks,history);
  const artists=profile.artists.filter(item=>!feedback.artists.get(item.key)?.recent && (feedback.artists.get(item.key)?.count||0)<2).slice(0,12);
  const seedArtist=artistOf(seed);
  const artist=mode==='track' && seedArtist && !feedback.artists.has(normalize(seedArtist)) ? seedArtist :
    artists[offset%Math.max(1,artists.length)]?.label;
  if(language==='ru') {
    const ruMood={up:['бодрая','энергичная'],chill:['спокойная','ночной чилл'],sad:['грустная','меланхоличная'],phonk:['фонк','агрессивный фонк']};
    const ruTempo={slow:'медленная',medium:'средний темп',fast:'быстрая'};
    const terms=ruTempo[tempo]+' '+ruMood[mood][offset%2]+' музыка';
    const shortlist=artists.slice(0,5);
    const next=shortlist.find(item=>item.label!==artist)?.label;
    const plan=unique([artist,next]).map(query=>({query,platform:'spotify'}));
    if(artist)plan.push({query:artist,platform:'soundcloud'});
    plan.push({query:terms,platform:'soundcloud'},{query:terms,platform:'youtube'});
    return plan;
  }
  const knownKeys=new Set(rejected);
  if(mode==='discovery' || (mode==='personal' && preferences.taste==='fresh')) {
    for(const track of [...likes,...playlistTracks])knownKeys.add(trackKey(track));
  }
  if(seed)knownKeys.add(trackKey(seed));
  const samples=(anchors[mood+'/'+tempo] || []).filter(([artist,title])=>
    !knownKeys.has(trackKey({artist,title})) && !feedback.artists.get(normalize(artist))?.recent);
  const start=(offset*3)%Math.max(1,samples.length);
  const rotated=[...samples.slice(start),...samples.slice(0,start)];
  const familiarArtists=new Set([...artists.map(item=>item.key),normalize(seedArtist)]);
  const familiar=affinity>0 ? rotated.filter(([name])=>familiarArtists.has(normalize(name))) : [];
  const known=[...new Set([...familiar,...rotated])].slice(0,affinity>=65 && artist?Math.min(2,Math.max(1,familiar.length)):3)
    .map(pair=>pair.join(' '));
  const terms=tempoText+' '+moods[offset%moods.length];
  const result=unique(known).map(query=>({query}));
  result.push({query:terms,platform:'soundcloud'});
  result.push({query:tempoText+' '+moods[(offset+1)%moods.length],platform:'youtube'});
  if(artist && (affinity>0 || mode!=='personal')) {
    const source=profile.sources[0]?.key||'soundcloud';
    result.push({query:artist+' '+terms,platform:source});
    if(affinity>=65) {
      result.push({query:artist,platform:'soundcloud'});
      const next=artists.find(item=>item.label!==artist)?.label;
      if(next)result.push({query:next+' '+terms,platform:source});
      const styles=profile.styles || [];
      const niche=styles[offset%styles.length]?.label || profile.genres.find(item=>!broadGenres.has(item.key))?.label;
      if(niche)result.push({query:niche+' '+terms,platform:'soundcloud'});
    }
  }
  return result;
}
export function orderWave(items,{likes,playlistTracks=[],rejected,rejectedTracks=[],seen,history,profile,preferences,mode,seed,current,language='',fallback=''}) {
  const likeKeys = new Set(likes.map(trackKey));
  const libraryKeys = new Set([...likeKeys,...playlistTracks.map(trackKey)]);
  const model=learnTaste({likes,playlistTracks,rejected,rejectedTracks,history,seed:mode==='track'?seed:null});
  const dislikeKeys = new Set(rejected);
  const feedback=feedbackFrom(rejected,rejectedTracks,history);
  const previous = new Set(history.slice(0,60).map(trackKey));
  const anchor = normalize(artistOf(seed));
  const anchorGenre = normalize(genreOf(seed));
  const weights = new Map(profile.artists.map(item=>[item.key,item.weight]));
  const genres = new Map(profile.genres.map(item=>[item.key,item.weight]));
  const topArtist = profile.artists[0]?.weight || 1;
  const topGenre = profile.genres[0]?.weight || 1;
  const uniqueItems = new Set();
  const fresh = mode==='discovery' || preferences.taste==='fresh';
  const popular=preferences.taste==='popular';
  const unknown=fresh||popular;
  const savedVersions=new Map();
  for(const track of [...likes,...playlistTracks]) {
    const title=versionless(recordingTitle(track));
    const artists=savedVersions.get(title)||new Set();
    artists.add(normalize(artistOf(track)));
    savedVersions.set(title,artists);
  }
  const savedVersion=(track,artist)=>[...(savedVersions.get(versionless(recordingTitle(track)))||[])].some(name=>
    name===artist || (name && artist && ([' и ',' and ',' x '].some(join=>
      artist.startsWith(name+join)||name.startsWith(artist+join)))));
  const prediction=track=>{
    const modelResult=model.predict(track);
    if(track.related && modelResult.score>=0)return {related:true,score:Math.max(.7,modelResult.score)};
    return modelResult;
  };
  const score = track => {
    const key = trackKey(track);
    const artist = normalize(artistOf(track));
    const genre = normalize(genreOf(track));
    const familiar = likeKeys.has(key);
    const affinity = preferences.affinity/100;
    let points = 0;
    if (affinity) {
      const strength = affinity;
      points += (weights.get(artist)||0)/topArtist * (mode === 'artists' ? 9 : mode === 'discovery' ? 1 : 7)*strength;
      points += (genres.get(genre)||0)/topGenre * 4*strength;
      if (familiar) points += (preferences.taste === 'liked' ? 8 : mode === 'personal' ? 2 : 1)*strength;
    }
    if (mode === 'track') points += (artist && artist === anchor ? 8 : 0) + (genre && genre === anchorGenre ? 3 : 0);
    if (previous.has(key)) points -= 4;
    if (feedback.artists.has(artist)) points -= 6;
    const tags=normalize([track.genre,track.tags].filter(Boolean).join(' '));
    for(const [style,mark] of feedback.styles)if(style.test(tags))points-=4*mark.count;
    if(popular)points+=Math.log1p(track.popularity||0)*1.8;
    if(fallback==='compatible' && (track.preview || track.soundcloud || track.platform==='soundcloud'))points+=3;
    return points;
  };
  const usable = items.filter(track=>{
    const key = trackKey(track);
    const artist=normalize(artistOf(track));
    const mark=feedback.artists.get(artist);
    const tags=normalize([track.genre,track.tags].filter(Boolean).join(' '));
    const songLanguage=trackLanguage(track);
    const related=prediction(track).related;
    const compatible=fallback==='compatible' && (related ||
      (!unknown && libraryKeys.has(key)) || (!model.trained && waveMoodEvidence(track,preferences.mood)>0));
    const allowMissing=compatible ? true : fallback==='library' && libraryKeys.has(key) ? 'mood' :
      fallback==='related' && prediction(track).related ? 'mood' : false;
    if (!track.title || uniqueItems.has(key) || dislikeKeys.has(key) || seen.has(key) || key === trackKey(current || {}) ||
      (fallback==='compatible' && !compatible) ||
      (mode === 'track' && key === trackKey(seed || {})) ||
      (unknown && (libraryKeys.has(key) || savedVersion(track,artist))) ||
      (fresh && previous.has(key)) || (popular && !(track.popularity>0)) ||
      (language==='ru' && songLanguage!=='ru' && (songLanguage || !libraryKeys.has(key))) ||
      !matchesWave(track,preferences,allowMissing) || mark?.recent || (mark?.count||0)>=2 ||
      feedback.versions.has(versionless(recordingTitle(track))+'|'+artist) ||
      [...feedback.styles].some(([style,mark])=>(mark.recent || mark.count>=2) && style.test(tags))) return false;
    uniqueItems.add(key);
    return true;
  }).map(track=>({track,...prediction(track),base:score(track)}))
    .sort((a,b)=>b.base-a.base+(b.score-a.score)*(preferences.affinity/10));
  const count = new Map();
  const limit = mode === 'track' || mode === 'artists' ? 4 : 3;
  const accept=track=>{
    const artist = normalize(artistOf(track));
    const plays = count.get(artist)||0;
    if (artist && plays >= limit) return false;
    count.set(artist,plays+1);
    return true;
  };
  const affinity=model.trained?preferences.affinity:0;
  if(!affinity)return usable.map(item=>item.track).filter(accept).slice(0,18);
  return mixTasteQueue(usable.filter(item=>item.related).map(item=>item.track),
    usable.filter(item=>!item.related).map(item=>item.track),affinity,accept);
}

