// Run at the repository root. The three upstream snapshots are listed in addon/credits/SOURCES.txt.
// Supply the original dict_concised.json, a.txt and cmn_sentences_2.tsv in the input directory.
// This index is separate from the user's vocabulary and never reads saved text.
const fs=require('node:fs'),path=require('node:path');
const dir=process.argv[2]||'../';
const read=f=>fs.readFileSync(f,'utf8'), lines=f=>read(f).trimEnd().split(/\r?\n/);
const load=f=>JSON.parse(read(f));
const Seg=require('../../segmenter.js'), seg=new Seg(read('seg.tsv'));
// Vocabulary keys and current readings come from the bundled dictionaries.
require('../../addon/lib/relations.js');
require('../../addon/lib/modern.js');
const dict=new Map(), trad=new Map(), all=new Map();
const vocab=load('addon/word-catalog.json').words.map(x=>x[0]);
function add(w,t,p,d) {
  if(!w||!t||!p||!d)return;
  if(!dict.has(w))dict.set(w,[]);
  dict.get(w).push([t,p,d]);
  if(!trad.has(t))trad.set(t,w);
}
for(const l of lines('cedict.tsv'))add(...l.split('\t'));
for(const [k,row] of Object.entries(load('addon/word-supplement.json'))){add(k,...row);seg.addWord(k,k,6);seg.addWord(row[0],k,6)}
const alt=new Map([['身分','身份'],['想像','想象'],['其他','其它'],['計畫','计划'],['瞭解','了解'],['佔領','占领'],['汙染','污染']]);
const toKey=t=>trad.get(t)||alt.get(t)||trad.get(t.replaceAll('祕','秘'))||seg.keyOf(t);
const row=w=>{
  if(!all.has(w))all.set(w,{defs:new Map(),examples:new Map(),syn:new Set(),ant:new Set(),coll:new Set()});
  return all.get(w);
};
function link(w,x,field){
  if(!x||!w||x===w||!dict.has(x)||!dict.has(w))return;
  if([w,x].some(t=>dict.get(t).every(r=>/^[A-Z]/.test(r[1])||/^(?:old )?variant of /.test(r[2]))))return;
  const opposite=field==='syn'?'ant':'syn';
  if(row(w)[opposite].has(x)||ZkRelations.get(w)[opposite==='ant'?'antonyms':'synonyms'].includes(x))return;
  row(w)[field].add(x);row(x)[field].add(w);
}
const pairs=(w,s,field)=>{
  for(let t of String(s||'').replace(/\[(似|反)\]|[0-9]+[.．]|[①-⑳]/g,'').split(/[,，、；; \n]/)){
    if(/^\p{Script=Han}{1,8}$/u.test(t))link(w,toKey(t),field);
  }
};
const canonical=s=>seg.segment(s).map(t=>t[3]).join('');
function example(w,s,id,priority){
  if(!s||s.length<(id==='Z'?4:6)||s.length>48||!/[。！？!?]$/.test(s)||/[《》〈〉｛｝~～\[\]{}<>`\uE000-\uF8FF]|(?:https?|@)|[a-zA-Z]{4}/.test(s))return;
  if(!dict.has(w))return;
  const m=row(w).examples;
  const k=canonical(s);
  if(k.length<w.length+(id==='Z'?1:3)||(m.has(k)&&priority<10)||/[\u3000◎§]|[（(]\d|「[^」]*$|^[^「]*」/.test(s))return;
  if(id!=='Z'&&!seg.segment(s).some(x=>x[3]===w||toKey(x[2])===w)&&!(['K','A','Z'].includes(id)&&w.length>=2&&dict.get(w).some(r=>s.includes(r[0])||s.includes(w))))return;
  m.set(k,[s,id,priority-Math.abs(s.length-16)/25]);
}
function phrase(w,t){
  if(t.length<=w.length||t.length>w.length+5||!/^\p{Script=Han}+$/u.test(t))return;
  const v=canonical(t);
  if(v!==w&&v.includes(w)&&v.length===t.length)row(w).coll.add(v);
}
const pyKey=p=>p.toLowerCase().normalize('NFD').replace(/[^a-z]/g,'');
function accept(t,p,def,sy,an,examples,src){
  const w=toKey(t);
  if(!dict.has(w)||!dict.get(w).some(x=>x[0]===t||t===w||x[0]===t.replaceAll('祕','秘')||alt.get(t)===w))return;
  if(w.length===1&&p&&pyKey(p)&&!dict.get(w).some(x=>pyKey(x[1])===pyKey(p)))return;
  let obj=row(w);
  pairs(w,sy,'syn');pairs(w,an,'ant');
  if(def&&def.length<=195&&!/[\uE000-\uF8FF]|《|〈|參見|^見「|^同「|異體字|^也作|^也稱|^（|^→|^\d+\.|古時|舊時|文言文|[唐宋元明清晉漢]．|第.{0,6}[回篇卷]/.test(def)){
    const py=p.replace(/　/g,' ').trim().toLowerCase();
    if(!obj.defs.has(py))obj.defs.set(py,[t,py,def,src]);
  }
  for(let s of examples){
    if(!s||!s.includes(t))continue;
    // Index individual example fields. Never convert the dictionary text to another script.
    const val=s.match(/^如：「([^「」]+)」[。]?$|^「([^「」]+)」[。]?$/);
    const actual=val?(val[1]||val[2]):s;
    if(!actual.includes(t))continue;
    if(/[。！？]$/.test(actual))example(w,actual,src,src==='K'?5:3);
    else for(const x of actual.split('、'))if(x.includes(t))phrase(w,x);
  }
}
function concise(t,p,definition,sy,an){
  for(const [i,part] of definition.split('\n').entries()){
    const [def,...ex]=part.replace(/^\d+\./,'').split('[例]');
    accept(t,p,def,i?'':sy,i?'':an,ex,'K');
  }
}
function revised(t,list){
  for(const [p,def,sy,an,ex] of list)accept(t,p,def,sy,an,ex,'A');
}
const upstream=f=>path.join(dir,f);
if(fs.existsSync(upstream('dict_concised.json'))){
  for(const v of load(upstream('dict_concised.json')))concise(v.title,v.pinyin,v.definition,v.synonyms,v.antonyms);
  for(const l of lines(upstream('a.txt'))){
    const j=JSON.parse(l.slice(l.indexOf('{')).replace(/[\x60~]/g,''));
    for(const h of j.h||[])for(const d of h.d||[])revised(j.t,[[h.p||'',d.f||'',d.s,d.a,[].concat(d.e||[])]]);
  }
}else{
  for(const [prefix,fn] of [['concise',concise],['revised',revised]]){
    for(const file of fs.readdirSync(dir).filter(f=>f.startsWith(prefix)&&f.endsWith('.jsonl')).sort((a,b)=>parseInt(a.slice(prefix.length))-parseInt(b.slice(prefix.length)))){
      for(const l of lines(upstream(file)))fn(...JSON.parse(l));
    }
  }
}
const counts=new Map();
const blocked=/^(的|了|是|在|吗|呢|啊|他|她|你|我|他们|我们|她们|你们|那|把|被|之|和|着|给|跟|也|又|有|很|对|就|上|下|都|从|地|吧|会|去|来|还|没|有些|最|而|要|再|不|一个|一|与|这|它|如果|因为|所以|非常|可以|觉得|说|能够|但|或|得|以及|将|到|这个|那个|没有|什么|一些|为|以|叫|并|过|向|让|可能|正在|已|想|这种|更|所|看|然后|把|后|前|里|多|其他|自己|当|可|只|如何|该|能|已经|更是|才|出|等|很|其|中|就|如|时|像|太|真|人|天|年|现在|但是|必须|需要|一个人|这些|这么|那么|哪|谁|这里|那里|大家|不再|一定|不过|好|比|这样|刚|着|用|使|次|钱|必须|大|来|可是|都是|让|却|还是|您|应该|什么样|啊|几|去|一直|吗|不会|常|为了|还有|今天|明天|那些|不能|比较|一下|这样|于|个|为什么|们|内|一直|仍|越来越|那个|那种|就是|这是|怎么|我们的|越|完|再次|早|较|被|不再|著|所|完了|起来|十分感谢|似乎|其他人|说过|之后|之前|马上|即使|所有|可能会|虽然|正在|希望|只有|对于|事|很多|许多|认识|知道|看见|发现|太过|总是|本来|原来|一起|感觉|有点|见到|明白|喜欢|看到|听到|谁都|有人|别人|更加|做到|几乎|时候|除了|还要|后来|到处|非常好|过去|接着|成为|却是|怎样|永远|像是|同时|东西|一道|之后|所有人|是否|随时|要求|立刻|才能|多少)$/;
const pos=new Map();
function wordClass(w){
  if(pos.has(w))return pos.get(w);
  const defs=(dict.get(w)||[]).filter(x=>!/^[A-Z]/.test(x[1])).flatMap(x=>x[2].split('/'));
  let kind=0;
  if(defs.some(x=>/^to [a-z]/.test(x)))kind|=1;
  if(defs.some(x=>/^CL:|^.{1,70}\(CL:/.test(x)))kind|=2;
  if(defs.some(x=>/^(?:[a-z]+(?:ous|ful|ible|ive|able|ent|ant|ish|less|al|ic)|happy|sad|bad|good|tall|short|soft|strong|high|hard|low|big|small|large|great|little|warm|cold|hot)\b/.test(x)))kind|=4;
  pos.set(w,kind);return kind;
}
function useful(a,b){
  if(/^(?:十分|特别|相当|感到|显得|更加|令人|让人|极其|非常)$/.test(a))return b.length>=2&&!(wordClass(b)&2);
  if(/^(?:提出|采取|引起|作出|做出|解决|参加|受到|引发|面对|进行|提高|加强|获得|得到|提供|发挥|接受|保护|造成|实现|改变|保持|表示|处理|发表|追求|陷入|承担|签订|防止|赢得|产生|感受|带来|遭到|感受|表达|建立|制定|克服|养成|恢复|举行|充满)$/.test(a)&&b.length>=2)return true;
  return (wordClass(a)&1||wordClass(a)&4||wordClass(a)&2)&&!!(wordClass(b)&2);
}

function observe(s,id,score){
  if(!s||s.length>48||s.length<6||!/[。！？!?]$/.test(s)||/[a-zA-Z\d]/.test(s)||/自杀|自殺|强奸|強姦|操你|他妈|他媽|去死|白痴|蠢货|笨蛋|屌|傻逼|性交|色情|阴茎|雞巴|陰莖/.test(s))return;
  const words=seg.segment(s);
  for(const [i,[a,b,form,w]] of words.entries()){
    if(!dict.has(w)||!dict.get(w).some(r=>r[0]===form||form===w))continue;
    if(id)example(w,s,id,score);
    const n=words[i+1];if(!n||b!==n[0]||blocked.test(w)||blocked.test(n[3])||!dict.has(n[3])||n[3]===w||w.length+n[3].length<3||w.length+n[3].length>7)continue;
    if([w,n[3]].some(k=>dict.get(k).every(x=>/^[A-Z]/.test(x[1])))||!useful(w,n[3]))continue;
    const k=w+' '+n[3];if(!counts.has(k))counts.set(k,new Set());
    counts.get(k).add(s);
  }
}
const attestations=new Map();
for(const o of all.values())for(const [s,id] of o.examples.values())attestations.set(s,id);
for(const [s,id] of attestations)observe(s,id,2.5);
if(fs.existsSync(upstream('cmn_sentences_2.tsv'))){
  for(const l of lines(upstream('cmn_sentences_2.tsv'))){const [id,,s]=l.split('\t');observe(s,+id,4)}
}else for(const f of ['sent1.tsv','sent30001.tsv','sent60001.tsv']){
  for(const l of lines(upstream(f))){const [id,s]=l.split('\t');observe(s,+id,4)}
}
for(const [k,set] of [...counts].sort((a,b)=>b[1].size-a[1].size)){
  if(set.size<2)break;
  let [a,b]=k.split(' ');for(const w of [a,b])row(w).coll.add(a+b);
}
// CC-CEDICT cross-references and places with an explicit parent. No guesses from suffixes.
for(const [w,entries] of dict){
  if(all.get(w)?.defs.size||entries.length>1)continue;
  const [t,p,d]=entries[0];
  const cross=d.match(/^(old variant of|variant of|erhua variant of|abbr\. for|short for|see) (?:\p{Script=Han}+\|)?(\p{Script=Han}+)\[/u);
  if(cross&&cross[2]!==w&&dict.has(cross[2])){
    const what={'old variant of':'旧时的写法','variant of':'异体写法','erhua variant of':'儿化形式','abbr. for':'简称','short for':'简称'}[cross[1]];
    if(what)row(w).extra='“'+cross[2]+'”的'+what+'。';
  }
  if(!/^[A-Z]/.test(p))continue;
  const geo=d.match(/\b(prefecture-level city|county-level city|county|district|township|city|town|subdistrict) (?:in|of) [a-zA-Zü '-]+ (?:\p{Script=Han}+\|)?(\p{Script=Han}+)\[/iu);
  if(geo&&geo[2]!==w&&!/formerly|former |old name|historical|until \d/i.test(d)){
    const type={'prefecture-level city':'地级市','county-level city':'县级市',county:'县',district:'区',city:'城市',township:'乡',town:'镇',subdistrict:'街道'}[geo[1].toLowerCase()];
    row(w).extra='地名，位于'+geo[2]+'的一个'+type+'。';
    for(const phrase of ['前往'+w,w+'的居民'])row(w).coll.add(phrase);
    example(w,'从这里坐车到'+w+'要多久？','Z',1);
    example(w,'我有个朋友在'+w+'工作。','Z',1);
  }
}
const curated=load('tools/lexicon/curated.json');
for(const [w,[zh,cs,es,sy,an]] of Object.entries(curated)){
  const obj=row(w); if(!dict.has(w))throw Error(w);
  obj.extra=zh;
  if(sy==='-'||an==='-'){
    for(const kind of ['syn','ant'])if((kind==='syn'?sy:an)==='-'){
      for(const other of obj[kind])row(other)[kind].delete(w);
      obj[kind].clear();
    }
  }
  if(es.length!==2||new Set(es).size!==2||!es.every(s=>s.includes(w)&&/[。！？]$/.test(s)))throw Error('Check examples: '+w);
  for(const c of cs) {if(!c.includes(w))throw Error(c);obj.coll.add(c);}
  pairs(w,sy,'syn');pairs(w,an,'ant');
}
const chunks=load('addon/chunks.json'), segs=read('addon/lib/insights.js').matchAll(/'(\p{Script=Han}+)\|[^|']+\|([^|']+)'/gu);
for(const [,w,s] of segs)if(s.includes(w))example(w,s,'Z',9);
for(const [w,v] of Object.entries(chunks))if(v[5]?.includes(w))example(w,v[5],'Z',9);
const expl=load('expl.json'),coll=new Set([...Object.keys(load('addon/usage.json')),...lines('addon/collocations.tsv').map(l=>l.split('\t')[0])]);
const pack=Array.from({length:32},()=>({})), dirOut='addon/lexicon';
fs.mkdirSync(dirOut,{recursive:true});
const freq=w=>seg.logp.get(w)||-100;
const best=s=>[...s].sort((a,b)=>freq(b)-freq(a)).slice(0,7);
for(const [w,o] of all){
  const defs=[...o.defs.values()].slice(0,5), syn=best(o.syn),ant=best(o.ant);
  const colls=[...new Set([...(curated[w]?.[1]||[]),...o.coll])].slice(0,5);
  const ex=curated[w]?curated[w][2].map(s=>[s,'Z']):[...o.examples.values()].sort((a,b)=>b[2]-a[2]).slice(0,2).map(([s,id])=>[s,id]);
  if(defs.length+syn.length+ant.length+colls.length+ex.length||o.extra)
    pack[w.codePointAt(0)%32][w]=[defs,syn,ant,colls,ex,o.extra||''];
}
for(const [i,data] of pack.entries())fs.writeFileSync(dirOut+'/'+i+'.json',JSON.stringify(data)+'\n');
for(const group of [vocab,[...dict.keys()]]){
  const totals={total:group.length,def:0,syn:0,ant:0,coll:0,example:0,two:0,full:0};
  const gaps=[];
  for(const w of group){
    const [d,s,a,c,e,h]=pack[w.codePointAt(0)%32][w]||[[],[],[],[],[]], r=ZkRelations.get(w);
    const v=[!!(d.length||expl[w]||ZkModern.note(w)||h),!!(s.length||r.synonyms.length),!!(a.length||r.antonyms.length),!!(c.length||coll.has(w)),!!(e.length||ZkModern.note(w)),(e.length+Number(!!ZkModern.note(w)))>1];
    if(!v[0])gaps.push(w);
    for(const [i,k] of Object.keys(totals).slice(1,7).entries())totals[k]+=v[i];
    totals.full+=v.slice(0,5).every(Boolean);
  }
  console.log(totals);if(group===vocab)console.log('no definition',gaps.slice(0,85).join(' '));
}
