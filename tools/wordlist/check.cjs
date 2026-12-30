// Run with node tools/wordlist/check.cjs from the repository root. No network.
const vm = require('node:vm'), fs = require('node:fs'), assert = require('node:assert/strict');
const read = path => fs.readFileSync(path,'utf8');
const json = path => JSON.parse(read(path));
const manifest=json('addon/manifest.json');
function env(addon) {
  const stored={words:{'自添示例词':1,'天气':2},settings:{hskSet:'both',splitKnown:true}};
  const listeners=[], nil={addListener(){}};
  const browser={
    storage:{local:{get:async()=>structuredClone(stored),set:async o=>Object.assign(stored,structuredClone(o))},onChanged:nil},
    runtime:{getURL:p=>p,onMessage:{addListener:f=>listeners.push(f)}},
    tabs:{onUpdated:nil,onRemoved:nil,query:async()=>[],sendMessage:async()=>true},
    commands:{onCommand:nil},browserAction:{setTitle(){},setBadgeText(){}}
  };
  const readLocal=p=>{
    const file=addon?'addon/'+p:p;
    // The release job stages these assets under addon/data at sign time.
    return read(file.startsWith('addon/data/')?file.slice(11):file);
  };
  const ctx=vm.createContext({
    console, setTimeout(){}, clearTimeout(){},setInterval(){},clearInterval(){},
    fetch:async p=>({text:async()=>readLocal(p),ok:true}),browser,
    importScripts:(...names)=>names.forEach(script)
  });
  ctx.self=ctx;
  function script(path) {vm.runInContext(readLocal(path),ctx,{filename:path});}
  if (addon) manifest.background.scripts.forEach(script);else script('worker.js');
  async function rpc(type,payload={}) {
    if(addon) {
      for(const handle of listeners) {
        const p=handle({type,...payload},{});
        if(p!==undefined)return p;
      }
      throw Error(type);
    }
    return new Promise((resolve,reject)=>{
      ctx.postMessage=({error,result})=>error?reject(Error(error)):resolve(result);
      ctx.onmessage({data:{type,payload,id:1}});
    });
  }
  return {rpc,stored,ctx};
}
async function check(addon) {
  const {rpc,stored,ctx}=env(addon);
  if(!addon) await rpc('init',{words:structuredClone(stored.words),settings:stored.settings});
  const before=JSON.stringify(await rpc('stats'));
  const {catalog:c,status,extras}=await rpc('wordCatalog',{includeWords:true});
  assert.equal(JSON.stringify(await rpc('stats')),before);
  assert.equal(c.domains.length,47);assert.equal(c.topics.length,172);
  assert.ok(c.ranked>=20000);
  const lookup=new Map(c.rows.map((r,i)=>[r[0],i]));
  assert.equal(lookup.size,c.rows.length);
  assert.equal(c.rows.length,status.length);
  const counts=c.topics.map(()=>0), sets=c.domains.map(()=>new Set());
  for(const [i,[w,tr,p,g,h,ids]] of c.rows.entries()) {
    assert.ok(w && p && g && ids.length,w);
    assert.ok([0,1,2,3,4,5,6].includes(status[i]));
    assert.equal(new Set(ids).size,ids.length,w);
    for(const id of ids) {
      const t=c.topics[id];
      assert.ok(t && c.domains[t[1]]);counts[id]++;sets[t[1]].add(w);
    }
  }
  assert.ok(Math.min(...counts)>0);
  for(const dict of ['hsk.json','hsk9.json']) {
    for (const [level,words] of Object.entries(json(dict))) for (const w of words) {
      assert.ok(lookup.has(w),w);
      if(dict==='hsk9.json')assert.equal(c.rows[lookup.get(w)][4],+level,w);
    }
  }
  const multi=c.rows.slice(0,c.ranked).filter(r=>[...r[0]].length>1).length;
  assert.ok(multi>=20000);
  assert.equal(status[lookup.get('天气')],5);
  assert.equal(extras.filter(r=>r[0]==='自添示例词' && r[1]===4).length,1);
  for(const [k,codes] of Object.entries({选举:['elections'],新闻:['report'],头条:['editor'],事实核查:['verify'],
    连帽衫:['clothes'],鞋子:['shoes'],打篮球:['ball'],排位赛:['esports'],经验值:['items'],台风:['storm'],
    直播:['stream','broadcast'],天气预报:['forecast'],领域:['idea']})) {
    const row=c.rows[lookup.get(k)];
    for(const code of codes)assert.ok(row[5].some(t=>c.topics[t][0]===code),k);
  }
  assert.match(c.rows[lookup.get('台风')][1],/颱風/);
  for(const st of [1,0,2]) {
    if(addon)await rpc('setStatus',{key:'排位赛',status:st});
    else await rpc('setWords',{changes:{排位赛:st}});
    const v=await rpc('wordCatalog');
    assert.equal(v.status[lookup.get('排位赛')],st+3);
    assert.ok(!v.catalog);
    assert.equal((await rpc('statuses',{keys:['排位赛']}))['排位赛'],st);
  }
  const passage=['领域','領域','天气','天氣','经验值','經驗值','排位赛','排位賽','游戏','遊戲'];
  const tokens=await rpc('segment',addon?{texts:passage}:{paras:passage});
  for(let i=0;i<passage.length;i++){
    assert.equal(tokens[i].length,1,passage[i]);
    assert.equal(tokens[i][0][2],passage[i-i%2],passage[i]);
  }
  if(addon) {
    assert.equal(stored.syncDoc.words['排位赛'][0],2);
    await vm.runInContext('reloadSegmenter()',ctx);
    assert.equal((await rpc('segment',{texts:['排位賽']}))[0][0][2],'排位赛');
  }
  console.log(addon?'Firefox background':'Reader worker',c.rows.length,'unique words,',multi,'ranked multi-character words,',Math.min(...counts),'smallest topic');
  console.log(c.domains.map((d,i)=>[d[0],sets[i].size]).filter(([k])=>['politics','news','weather','fashion','gaming'].includes(k)));
  return {rpc,c,status,extras};
}
module.exports={env,check};
if(require.main===module) (async()=>{
  const sw=read('sw.js'), files=JSON.parse(sw.split('const FILES = ')[1].split(';')[0].replaceAll("'",'"'));
  for(const f of files)assert.ok(fs.existsSync(f),f);
  const version=manifest.version;assert.ok(sw.includes('reader-'+version));assert.ok(read('release.js').includes("version: '"+version+"'"));
  await check(false);
  await check(true);
})().catch(e=>{console.error(e);process.exitCode=1;});
