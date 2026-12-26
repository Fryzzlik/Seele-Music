// Биография артиста из Википедии. Браузер берёт её напрямую: сервер Seele в этом не участвует.
// Нужную статью ищем через Wikidata: у музыкантов там записаны их Spotify и SoundCloud, поэтому тёзок можно отличить.
const normal=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
// Списки альбомов, ссылки и сноски к биографии не относятся.
const skipped=/^(?:(?:избранная |полная |сольная )?дискография|синглы|альбомы|примечания|ссылки|литература|источники|(?:избранная )?фильмография|видеография|видеоклипы|клипы|награды.*|премии.*|номинации|(?:концертные )?туры|концерты|см\. также|комментарии|сноски|(?:selected |solo )?discography|references|external links|notes|footnotes|see also|awards.*|accolades|filmography|videography|(?:concert )?tours|further reading|bibliography|sources|citations|diskografie|weblinks|einzelnachweise|literatur|auszeichnungen.*|quellen|filmografie|videografie|siehe auch|anmerkungen|tourneen)$/i;

async function wiki(host,params,signal) {
  const limit=AbortSignal.timeout(9000);
  const response=await fetch('https://'+host+'/w/api.php?'+new URLSearchParams({...params,format:'json',formatversion:'2',origin:'*'}),
    {signal:signal?AbortSignal.any([signal,limit]):limit,credentials:'omit',referrerPolicy:'no-referrer'});
  if(!response.ok)throw new Error('wiki '+response.status);
  const result=await response.json();
  if(result.error)throw new Error('wiki '+result.error.code);
  return result;
}
const find=async(query,limit,signal)=>((await wiki('www.wikidata.org',{action:'query',list:'search',srsearch:query,srlimit:String(limit)},signal)).query?.search||[]).map(item=>item.title);

export function bioSections(text) {
  const sections=[];
  let current={title:'',level:1,text:[]}, dropped=0;
  const keep=()=>{const body=current.text.join('\n').trim();if(body)sections.push({title:current.title,paragraphs:body.split(/\n+/).map(line=>line.trim()).filter(Boolean)});};
  for(const line of String(text||'').split('\n')) {
    const heading=/^(={2,6})\s*(.+?)\s*\1$/.exec(line.trim());
    if(!heading){if(!dropped)current.text.push(line);continue;}
    const level=heading[1].length;
    if(!dropped)keep();
    if(dropped && level>dropped)continue;
    dropped=skipped.test(heading[2])?level:0;
    current={title:heading[2],level,text:[]};
  }
  if(!dropped)keep();
  return sections;
}

async function musician({name,soundcloud,spotify,byName},signal) {
  // 1. Точное совпадение по странице артиста на площадке.
  const exact=soundcloud?'haswbstatement:"P3040='+soundcloud+'"':spotify?'haswbstatement:P1902='+spotify:'';
  let ids=exact?await find(exact,2,signal):[];
  const sure=ids.length>0;
  // 2. По имени — только среди музыкантов и только при полном совпадении.
  if(!sure) {
    if(!byName || !normal(name))return null;
    ids=await find('inlabel:"'+name.replace(/["\\]/g,' ')+'" haswbstatement:P1902|P2722|P2850',7,signal);
  }
  if(!ids.length)return null;
  const {entities}=await wiki('www.wikidata.org',{action:'wbgetentities',ids:ids.join('|'),props:'labels|aliases|sitelinks'},signal);
  const wanted=normal(name);
  return ids.map(id=>{
    const item=entities?.[id]||{};
    const label=Object.values(item.labels||{}).some(entry=>normal(entry.value)===wanted);
    const alias=label || Object.values(item.aliases||{}).flat().some(entry=>normal(entry.value)===wanted);
    return {links:item.sitelinks||{},rank:label?2:alias?1:0};
  }).filter(item=>sure || item.rank)
    .sort((a,b)=>b.rank-a.rank || Object.keys(b.links).length-Object.keys(a.links).length)[0]||null;
}

const memory=new Map();
// null — статьи нет; ошибка сети не запоминается, чтобы следующая попытка сработала.
export async function loadBiography(person,language,signal) {
  const key=[language,normal(person.name),person.soundcloud,person.spotify,person.byName].join('|');
  if(memory.has(key))return memory.get(key);
  const found=await musician(person,signal);
  let result=null;
  for(const code of new Set([language,'en','ru','de'])) {
    const title=found?.links[code+'wiki']?.title;
    if(!title)continue;
    const host=code+'.wikipedia.org';
    const page=(await wiki(host,{action:'query',prop:'extracts',explaintext:'1',exsectionformat:'wiki',redirects:'1',titles:title},signal)).query?.pages?.[0];
    const sections=bioSections(page?.extract);
    if(!sections.length)continue;
    result={language:code,sections,url:'https://'+host+'/wiki/'+encodeURIComponent(title.replace(/ /g,'_'))};
    break;
  }
  if(memory.size>60)memory.delete(memory.keys().next().value);
  memory.set(key,result);
  return result;
}
