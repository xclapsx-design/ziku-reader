// Run with Playwright and Chrome: node tests/study.cjs <assembled add-on directory>
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]||'addon');
const file=p=>fs.readFileSync(path.join(root,p),'utf8');
const delay=n=>new Promise(r=>setTimeout(r,n));
const fixture='<!doctype html><meta charset=utf-8><style>body{font:26px/1.55 sans-serif;margin:25px}p{margin:2px}</style>'+
'<p><span id="te">特</span><span id="shu">殊</span>情况。</p><p>他<span id="bang">帮</span>了我一个大<span id="mang">忙</span>。</p>'+
'<p>这个问题不容易解决。</p><p>我们都不想<span id="agree">妥协</span>。</p><p>他不想妥协。</p><p style="display:none">隐藏信息。</p><p contenteditable>我很焦虑。</p><p style="margin-top:1600px">潜水艇。</p>';
(async()=>{
 const browser=await require('playwright').chromium.launch({channel:'chrome'});
 const errors=[];
 try {
 const page=await browser.newPage({viewport:{width:1200,height:900}});
 page.on('pageerror',e=>{console.error(e);errors.push(e.message)});
 page.on('console',m=>{if(m.type()==='error')console.log(m.text())});
 await page.route('**/*',route=>{
   const p=new URL(route.request().url()).pathname.slice(1);
   if(p==='favicon.ico')return route.fulfill({status:204});
   if(p && !/^(data\/(seg.tsv|cedict.tsv|expl.json|hsk.json)|collocations\.tsv|usage.json|chunks.json|extra.json|word-supplement\.json|lexicon\/\d+\.json)$/.test(p))return route.abort();
   return route.fulfill(p?{path:path.join(root,p)}:{body:fixture,contentType:'text/html; charset=utf-8'});
 });
 await page.goto('http://ziku.test/');
 await page.evaluate(()=>{
   const handlers=[],updates=[],store={settings:{gram:{on:false},uiLang:'en',backup:'off'},words:{妥协:2,特殊:0}};
   const noop=async()=>{},event={addListener(){}},tab={id:7,url:location.href};
   window.state=store;window.post=(m,s={url:location.href+'study.html'})=>handlers[0](m,s);
   window.trace=[];
   window.browser={runtime:{getURL:p=>new URL(p,location.href).href,onMessage:{addListener:f=>handlers.push(f)},
     getManifest:()=>({version:'1.20.0'}),
     sendMessage:async m=>{trace.push(m);return post(m,{tab,frameId:0,url:location.href})}},
    tabs:{get:async()=>tab,query:async()=>[tab],insertCSS:async(id,{code})=>{const el=document.createElement('style');el.textContent=code;document.head.append(el)},
      removeCSS:noop,sendMessage:async(id,msg)=>handlers[1](msg),onUpdated:event,onRemoved:event},
    browserAction:{setBadgeText:noop,setBadgeBackgroundColor:noop},commands:{onCommand:event},
    storage:{onChanged:{addListener:f=>updates.push(f)},local:{get:async()=>structuredClone(store),set:async obj=>{
      let changes={};for(const k of Object.keys(obj))changes[k]={oldValue:store[k],newValue:structuredClone(obj[k])};
      Object.assign(store,structuredClone(obj));updates.forEach(f=>f(changes,'local'));
    }}}};
 });
 const manifest=JSON.parse(file('manifest.json'));
 for(const name of [...manifest.background.scripts.filter(p=>p!=='videos-bg.js'),...manifest.content_scripts[0].js])await page.addScriptTag({content:file(name)});
 await page.waitForFunction(()=>CSS.highlights.has('zk-hover'),null,{timeout:8000});
 await page.evaluate(()=>Promise.all([loadDict(),loadExpl()]).then(()=>true));
 const post=m=>page.evaluate(m=>window.post(m),m);
 const report=()=>post({type:'studyReport',days:7});
 const hover=async(id,word)=>{
   const b=await page.locator('#'+id).boundingBox();
   if(await page.evaluate(b=>!!document.elementFromPoint(b.x+12,b.y+b.height/2)?.closest('#zk-tooltip.zk-show'),b))await page.keyboard.press('Escape');
   await page.mouse.move(b.x+12,b.y+b.height/2);
   await page.waitForFunction(w=>document.querySelector('#zk-tooltip.zk-show')?.textContent.includes(w),word,{timeout:3500});
 };
 const tip=()=>page.locator('#zk-tooltip').innerText();
 const rows19=file('collocations.tsv').trim().split(/\r?\n/).map(l=>l.split('\t'));
 const hsk19=JSON.parse(file('data/hsk.json'));
 const covered=new Set();
 const keys=new Set();
 for(const [key,...ps] of rows19){
   assert.ok(!keys.has(key),key);keys.add(key);
   assert.equal(new Set(ps).size,ps.length,key);
   assert.ok(ps.every(t=>t.includes(key)&&t!==key&&!/[~<>]/.test(t)),key);
   if(ps.length>=3)covered.add(key);
 }
 for(const [key] of rows19.slice(0,5000))assert.ok(covered.has(key),key);
 for(const k of [...hsk19.old,...hsk19.new])assert.ok(covered.has(k),k);
 const watch=['打','折磨','特殊','词典','抽象','便条','银行','妥协'];
 for(const key of watch){
   const item=await post({type:'lookup',key,ctx:{form:key,before:'',after:''}});
   assert.ok(item.colls.length>=3,key);
   assert.ok(item.colls.slice(0,3).every(x=>x.tones.length===x.t.length),key);
 }
 const trad=await post({type:'lookup',key:'银行',ctx:{form:'銀行',before:'我去',after:'開戶'}});
 assert.ok(trad.colls.some(x=>x.t==='銀行卡'));
 const contextual=await post({type:'lookup',key:'打',ctx:{form:'打',before:'我去',after:'篮球。'}});
 assert.equal(contextual.colls[0].t,'打篮球');assert.ok(contextual.colls[0].here);
 console.log('Collocation checks',keys.size,covered.size);
 await hover('te','特殊');
 assert.ok((await tip()).includes('特殊要求'));
 if(process.env.ZK_SHOTS)await page.locator('#zk-tooltip').screenshot({path:'work/tone.png'});
 assert.deepEqual(await page.locator('#zk-tooltip .zk-word .zk-h').evaluateAll(nodes=>nodes.slice(0,2).map(n=>getComputedStyle(n).color)),['rgb(47, 107, 216)','rgb(224, 58, 62)']);
 // Follow real dictionary results across cards without losing the page selection.
 const cards=page.locator('#zk-trail .zk-child');
 const count=async n=>page.waitForFunction(n=>document.querySelectorAll('#zk-trail .zk-child').length===n,n,{timeout:3000});
 const follow=async (depth,word,click=false)=>{
   const parent=depth===0?page.locator('#zk-tooltip'):cards.nth(depth-1);
   const target=parent.locator('.zk-link').filter({hasText:new RegExp('^'+word+'$')}).first();
   await target.waitFor({timeout:2500});
   if(click)await target.click();else {
     const r=await target.boundingBox();
     await page.mouse.move(r.x+r.width/2,r.y+r.height/2,{steps:10});
   }
   await count(depth+1);
   assert.equal(await cards.nth(depth).locator('.zk-word').first().innerText(),word);
 };
 const inBounds=()=>cards.evaluateAll(els=>els.every(el=>{
   const r=el.getBoundingClientRect();return r.left>=0 && r.top>=0 && r.right<=innerWidth && r.bottom<=innerHeight;
 }));
 const rootCard=page.locator('#zk-tooltip');
 const rootBox=await rootCard.boundingBox();
 await page.mouse.move(rootBox.x+14,rootBox.y-3);
 await delay(120);
 await page.mouse.move(rootBox.x+14,rootBox.y+12);
 await delay(380);
 assert.ok(await rootCard.isVisible());
 await follow(0,'特殊情况');
 assert.equal(await cards.first().locator('.zk-word').first().locator('.zk-h').count(),4);
 await follow(1,'情况');
 await follow(2,'了解情况');
 await follow(3,'了解');
 await follow(4,'深入了解');
 assert.ok(await inBounds());
 assert.deepEqual(await page.evaluate(()=>[...CSS.highlights.get('zk-hover')].map(r=>r.toString())),['特殊']);
 if(process.env.ZK_SHOTS)await page.screenshot({path:'work/nested.png'});
 await page.keyboard.press('b');
 await cards.last().getByText('Character meanings').waitFor({timeout:2500});
 await page.keyboard.press('Escape');await count(5);
 await page.keyboard.press('d');await count(5);
 await page.keyboard.press('Escape');await count(4);
 await cards.last().locator('.zk-back').click();await count(3);
 await follow(0,'特殊待遇',true);
 await page.keyboard.press('Escape');await count(0);
 const link=rootCard.locator('.zk-link').filter({hasText:'特殊要求'}).first();
 await link.focus();await page.keyboard.press('Enter');await count(1);
 assert.equal(await cards.last().locator('.zk-word').first().innerText(),'特殊要求');
 await page.keyboard.press('Escape');await count(0);
 assert.ok(await link.evaluate(el=>el===document.activeElement));
 // A late reply must not replace the newer branch.
 await page.evaluate(()=>{
   const send=browser.runtime.sendMessage;
   browser.runtime.sendMessage=async m=>{
     if(m.type==='lookupRelated' && m.key==='特殊待遇')await new Promise(r=>setTimeout(r,500));
     return send(m);
   };
 });
 await rootCard.locator('.zk-link').filter({hasText:'特殊待遇'}).first().click();
 await follow(0,'特殊情况',true);await delay(550);
 assert.equal(await cards.last().locator('.zk-word').first().innerText(),'特殊情况');
 await page.mouse.move(1000,750);await count(0);
 assert.equal(await rootCard.isVisible(),false);
 await page.setViewportSize({width:360,height:310});
 await hover('te','特殊');
 await follow(0,'特殊情况',true);
 await follow(1,'情况',true);
 assert.ok(await inBounds());
 await page.keyboard.press('d');
 await cards.last().evaluate(el=>{el.scrollTop=el.scrollHeight});
 await delay(360);await count(2);
 await cards.last().locator('.zk-close').click();await count(0);
 assert.equal(await rootCard.isVisible(),false);
 const peer=await post({type:'lookupRelated',key:'特殊情况',form:'特殊情況',source:'特殊',trad:true});
 assert.equal(peer.partner.t,'情況');
 assert.ok(peer.colls.some(item=>item.key==='了解情况' && item.t.includes('情況')));
 console.log('Five levels, backtracking, keyboard, branches, late replies, traditional text and compact layout passed');
 await page.setViewportSize({width:1200,height:900});
 await hover('te','特殊');
 await page.keyboard.press('v');await page.waitForFunction(()=>document.querySelector('#zk-tooltip').textContent.includes('特定'));assert.match(await tip(),/独特/);
 if(process.env.ZK_SHOTS)await page.locator('#zk-tooltip').screenshot({path:'work/contrast.png'});
 await page.keyboard.press('Escape');
 await hover('agree','妥协');await page.keyboard.press('b');
 await page.waitForFunction(()=>document.querySelector('#zk-tooltip').textContent.includes('cooperate'));assert.match(await tip(),/suitable/);
 await page.keyboard.press('Escape');
 await hover('bang','帮忙');await hover('mang','帮忙');await delay(800);
 if(process.env.ZK_SHOTS)await page.locator('#zk-tooltip').screenshot({path:'work/split.png'});
 await page.keyboard.press('x');await delay(300);
 const saved=await post({type:'savedList'});
 assert.equal(saved[0].w,'帮忙');assert.equal(saved[0].sentence,'他帮了我一个大忙。');assert.equal(saved[0].surface,'帮了我一个大忙');
 assert.equal((await report()).total,0);assert.equal((await report()).cards.length,0);
 console.log('Tone colors, comparison, breakdown, separated endpoints and opt-in default passed');
 for(const [input,word] of [['帮了我一个大忙','帮忙'],['见了他一面','见面'],['洗了个澡','洗澡'],['生了他的气','生气'],['幫了我一個大忙','帮忙'],['打了个电话','打电话']]){
   const result=await post({type:'lookup',key:input[0]==='幫'?'帮':input[0],ctx:{form:input[0],before:'我',after:input.slice(1)}});
   assert.equal(result.split?.base,word,input);assert.equal(result.split.original,input);
 }
 const bad=await post({type:'lookup',key:'帮',ctx:{form:'帮',before:'',after:'我看，最近太忙。'}});assert.equal(bad.split,null);
 for(const [after,meaning] of [['电话','make a phone call'],['篮球','play a game or sport'],['人','hit someone'],['折','give a discount']]){
   const r=await post({type:'lookup',key:'打',ctx:{form:'打',before:'我',after}});assert.equal(r.entries[0].senses[0],meaning);
 }
 console.log('Context and simplified/traditional matching passed');
 // The interactive card obscures the sentence underneath it until dismissed.
 await page.keyboard.press('Escape');
 const prefs={type:'studySet',tabId:7,host:'ziku.test',stats:true,mine:true};
 assert.equal(await post(prefs),true);await delay(2200);
 let snap=await report();
 console.log('Journal',snap.total,snap.unique,snap.cards.map(c=>[c.key,c.extra,c.sentence]));
 assert.ok(snap.total>0);assert.equal(snap.frequency.find(w=>w.key==='妥协')?.seen,2);
 const card=snap.cards.find(c=>c.key==='妥协');assert.ok(card);assert.equal(card.extra,0);
 assert.equal(card.before+card.form+card.after,card.sentence);
 const rows=await post({type:'studyExport',keys:['妥协','妥协']});assert.equal(rows.length,1);assert.equal(rows[0][3],card.sentence);
 const readings=await page.evaluate(()=>trace.filter(x=>x.type==='reading'));
 assert.doesNotMatch(JSON.stringify(readings),/潜水艇|隐藏|焦虑|http/);
 await post({...prefs,mine:false});await delay(1200);
 assert.equal((await report()).total,snap.total);
 await post(prefs);await delay(1200);
 assert.equal((await report()).total,snap.total);
 await page.evaluate(()=>window.dispatchEvent(new Event('scroll')));await delay(1200);assert.equal((await report()).total,snap.total);
 await hover('te','特殊');await delay(950);assert.match(await tip(),/Looked up 1/);
 await page.evaluate(async()=>{
   for(let i=0;i<2;i++)await browser.runtime.sendMessage({type:'reading',lookup:'特殊'});
   await post({type:'reading',counts:[['妥协',9]]},{frameId:0,tab:{url:location.href,incognito:true}});
   await post({type:'reading',counts:[['妥协',9]]},{frameId:1,tab:{url:location.href}});
   await post({type:'reading',counts:[['妥协',9]]},{frameId:0,tab:{url:'https://elsewhere.test'}});
 });
 snap=await report();assert.equal(snap.review[0].key,'特殊');assert.equal(snap.frequency.find(w=>w.key==='妥协').seen,2);
 const summary=await post({type:'pageSummary',tabId:7});
 assert.ok(summary.top.find(w=>w.key==='妥协'&&w.n===2));assert.ok(summary.gain>0);
 assert.equal((await post({type:'pronounce',word:'特殊',region:'TW'})),'device');
 await page.keyboard.press('p');await page.keyboard.press('Shift+p');await delay(400);
 assert.deepEqual(await page.evaluate(()=>trace.filter(m=>m.type==='pronounce').map(m=>m.region)),['TW','CN']);
 const audio=await page.evaluate(async()=>{
   const urls=[];const oldFetch=window.fetch,oldAudio=window.Audio;
   try{
     settings.studyRecordings=true;
     window.fetch=async url=>{urls.push(url);return url.includes('/uni/')?new Response(JSON.stringify({heteronyms:[{audio_id:'12345'}]})):new Response(new Blob(['audio']))};
     window.Audio=class{async play(){} pause(){}};
     const a=await post({type:'pronounce',word:'特殊',region:'TW'});
     const b=await post({type:'pronounce',word:'特殊',region:'CN'});
     return {a,b,urls};
   }finally{settings.studyRecordings=false;window.fetch=oldFetch;window.Audio=oldAudio}
 });
 assert.equal(audio.a,'recording');assert.equal(audio.b,'recording');assert.equal(audio.urls.length,3);
 assert.ok(!JSON.stringify(await post({type:'export'})).includes('studySites'));
 console.log('Counters, privacy checks, i+1, TSV fields, review triggers, difficulty and simulated playback passed');
 const render=async(name,width)=>{
   const p=await browser.newPage({viewport:{width,height:960}});
   p.on('pageerror',e=>{console.error(e);errors.push(e.message)});
   await p.exposeFunction('requestStudy',m=>post(m));
   await p.route('**/*',r=>{
     const name=new URL(r.request().url()).pathname.slice(1);
     if(!/^(?:popup|study|ui|release|lib\/themes|lib\/i18n)\.(?:js|css|html)$/.test(name))return r.abort();
     return r.fulfill({path:path.join(root,name)});
   });
   await p.addInitScript(()=>{
     window.browser={runtime:{sendMessage:m=>requestStudy(m),getManifest:()=>({version:'1.20.0'})},
       storage:{local:{get:async()=>({settings:{uiLang:'en'}})}},tabs:{query:async()=>[{url:'http://ziku.test',id:7}]}};
   });
   await p.goto('http://journal.test/'+name+'.html');return p;
 };
 const journal=await render('study',1120);
 await journal.waitForSelector('.entry',{timeout:5500});
 await journal.getByRole('button',{name:/Sentences ·/}).click();
 await journal.locator('.entry input').first().check();
 const download=journal.waitForEvent('download',{timeout:5000});
 await journal.getByRole('button',{name:/Export for Anki/}).click();
 assert.match(fs.readFileSync(await (await download).path(),'utf8'),/#columns:Word\tPinyin\tMeaning\tSentence/);
 if(process.env.ZK_SHOTS)await journal.screenshot({path:'work/reading.png'});
 await journal.setViewportSize({width:385,height:900});
 assert.equal(await journal.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 const menu=await render('popup',330);await menu.waitForSelector('#impactTitle',{timeout:5000});
 if(process.env.ZK_SHOTS)await menu.screenshot({path:'work/menu.png',fullPage:true});
 assert.ok(await menu.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 assert.match(await menu.locator('#impactTitle').innerText(),/^Learn 2 words · \+13\.0 pts$/);
 await post({type:'setStatus',key:'妥协',status:0});snap=await report();
 assert.ok(snap.learned>=1);assert.ok(!snap.cards.some(c=>c.key==='妥协'));
 await post({type:'studyOff',host:'ziku.test'});await post({type:'studyClear'});
 assert.equal((await report()).total,0);assert.equal((await report()).cards.length,0);
 assert.deepEqual(errors,[]);
 console.log('Journal, phone layout, toolbar, Anki download, status change and clear passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

