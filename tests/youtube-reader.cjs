// Run with Playwright and Chrome: node tests/youtube-reader.cjs <assembled add-on directory>
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]||'addon');
const file=p=>fs.readFileSync(path.join(root,p),'utf8');
const delay=n=>new Promise(r=>setTimeout(r,n));
// No YouTube requests. The simulated watch page exercises the real add-on scripts.
const C=require(path.join(root,'lib/yt-cues.js'));
const tracks=[{languageCode:'en',kind:'asr'},{languageCode:'zh-Hant'},{languageCode:'zh-Hans'}];
assert.equal(C.select(tracks).chinese.languageCode,'zh-Hans');
assert.equal(C.select(tracks,'zh-Hant').chinese.languageCode,'zh-Hant');
assert.equal(C.select([{languageCode:'ja'}]).chinese,undefined);
const lines=C.parse(JSON.stringify({events:[{tStartMs:0,dDurationMs:2000,segs:[{utf8:'你好'}]},{tStartMs:2800,dDurationMs:1900,segs:[{utf8:'再见'}]}]}));
assert.equal(C.index(lines,0),0);assert.equal(C.index(lines,2000),-1);assert.equal(C.index(lines,3000),1);
const fixture='<!doctype html><meta charset="utf-8"><title>ZIKU Test - YouTube</title><style>body{background:#111} ytd-watch-flexy{display:flex;gap:20px}#movie_player{position:relative;width:800px;height:450px;background:#315579}#below{width:800px}#secondary-inner{width:355px}</style><ytd-watch-flexy><main><div id="movie_player"><video class="html5-main-video"></video><div class="ytp-caption-window-container"><span class="ytp-caption-segment"></span></div></div><div id="below"></div></main><aside id="secondary-inner"></aside></ytd-watch-flexy>';
(async()=>{
 const browser=await require('playwright').chromium.launch({channel:'chrome'});
 const errors=[];
 try {
 const page=await browser.newPage({viewport:{width:1200,height:900}});
 page.on('pageerror',e=>{console.error(e);errors.push(e.message)});
 page.on('console',m=>{if(m.type()==='error')console.log(m.text())});
 await page.route('**/*',route=>{
   const url=new URL(route.request().url()),p=url.pathname.slice(1);
   if(p==='watch')return route.fulfill({body:fixture,contentType:'text/html; charset=utf-8'});
   if(p==='api/timedtext'){
     const texts=url.searchParams.get('lang')==='en'?['First line','I thought you weren’t coming.','See you tomorrow.']:['下雨了。','我还以为你不会来了。','明天见。'];
     return route.fulfill({json:{events:texts.map((utf8,i)=>({tStartMs:i*3000,dDurationMs:2800,segs:[{utf8}]}))}});
   }
   if(p==='favicon.ico')return route.fulfill({status:204});
   if(p && !/^(data\/(seg.tsv|cedict.tsv|expl.json|hsk.json)|collocations\.tsv|usage.json|chunks.json|extra.json|word-supplement\.json|lexicon\/\d+\.json)$/.test(p))return route.abort();
   return route.fulfill(p?{path:path.join(root,p)}:{body:fixture,contentType:'text/html; charset=utf-8'});
 });
 await page.goto('https://www.youtube.com/watch?v=ABCDEFGHIJK');
 await page.evaluate(()=>{
   const handlers=[],updates=[],store={settings:{gram:{on:false},uiLang:'en',backup:'off'},words:{妥协:2,特殊:0}};
   const noop=async()=>{},event={addListener(){}},tab={id:7,url:location.href};
   window.state=store;window.post=(m,s={url:location.href+'study.html'})=>handlers[0](m,s);
   window.trace=[];
   window.browser={runtime:{getURL:p=>new URL(p,location.href).href,onMessage:{addListener:f=>handlers.push(f),removeListener:f=>handlers.splice(handlers.indexOf(f),1)},
     getManifest:()=>({version:'1.21.1'}),
     sendMessage:async m=>{trace.push(m);return post(m,{tab,frameId:0,url:location.href})}},
    tabs:{get:async()=>tab,query:async()=>[tab],insertCSS:async(id,{code})=>{const el=document.createElement('style');el.textContent=code;document.head.append(el)},
      removeCSS:noop,sendMessage:async(id,msg)=>handlers.slice(1).forEach(h=>h(msg)),onUpdated:event,onRemoved:event},
    browserAction:{setBadgeText:noop,setBadgeBackgroundColor:noop},commands:{onCommand:event},
    storage:{onChanged:{addListener:f=>updates.push(f),removeListener:f=>updates.splice(updates.indexOf(f),1)},local:{get:async()=>structuredClone(store),set:async obj=>{
      let changes={};for(const k of Object.keys(obj))changes[k]={oldValue:store[k],newValue:structuredClone(obj[k])};
      Object.assign(store,structuredClone(obj));updates.forEach(f=>f(changes,'local'));
    }}}};
 });
 const manifest=JSON.parse(file('manifest.json'));
 for(const name of [...manifest.background.scripts.filter(p=>p!=='videos-bg.js'),...manifest.content_scripts[0].js])await page.addScriptTag({content:file(name)});
 await page.waitForFunction(()=>CSS.highlights.has('zk-hover'),null,{timeout:8000});
 await page.evaluate(()=>Promise.all([loadDict(),loadExpl()]).then(()=>true));

 await page.evaluate(()=>{
   const base=Element.prototype.attachShadow;
   Element.prototype.attachShadow=function(o){return base.call(this,{...o,mode:'open'})};
   const p=document.querySelector('#movie_player');
   const v=document.querySelector('video');v.currentTime=3.25;
   p.getVideoData=()=>({video_id:new URL(location.href).searchParams.get('v')});
   p.getOption=()=>window.track||{};
   p.getPlayerState=()=>2;
   p.getPlayerResponse=()=>({videoDetails:{videoId:p.getVideoData().video_id},
    captions:{playerCaptionsTracklistRenderer:{captionTracks:window.noTracks?[]:[
     {baseUrl:'https://www.youtube.com/api/timedtext?lang=en',kind:'asr',languageCode:'en'},
     {baseUrl:'https://www.youtube.com/api/timedtext?lang=zh-Hans',languageCode:'zh-Hans'}]}}});
 });
 for(const name of manifest.content_scripts[1].js)await page.addScriptTag({content:file(name)});
 page.setDefaultTimeout(6000);
 const loc=s=>page.locator(s).first(),button=name=>page.getByRole('button',{name,exact:true}).first();
 await loc('.han .word').waitFor();
 assert.equal(await loc('.han').textContent(),'我还以为你不会来了。');
 assert.equal(await loc('.en').textContent(),'I thought you weren’t coming.');
 // Exercise the actual extension controls in isolated documents against the
 // same in-memory settings and word database as the simulated YouTube tab.
 async function preferences(name) {
   const ui=await browser.newPage();
   ui.setDefaultTimeout(6000);
   ui.on('pageerror',e=>{errors.push(e.message);console.error(e)});
   await ui.route('**/*',route=>{
     const p=new URL(route.request().url()).pathname.slice(1);
     if(p==='favicon.ico')return route.fulfill({status:204});
     if(!/^(?:lib\/)?[\w.-]+\.(?:js|css|html)$/.test(p))return route.abort();
     return route.fulfill({path:path.join(root,p)});
   });
   await ui.exposeFunction('callZiku',m=>page.evaluate(m=>post(m),m));
   await ui.exposeFunction('readZiku',()=>page.evaluate(()=>window.state));
   await ui.exposeFunction('changeZiku',patch=>page.evaluate(patch=>browser.storage.local.set(patch),patch));
   await ui.addInitScript(()=>{
     window.browser={
       tabs:{query:async()=>[{id:7,url:'https://www.youtube.com/watch?v=ABCDEFGHIJK'}]},
       runtime:{getManifest:()=>({version:'1.21.1'}),sendMessage:m=>window.callZiku(m)},
       storage:{onChanged:{addListener(){}},local:{get:()=>window.readZiku(),set:patch=>window.changeZiku(patch)}}
     };
   });
   await ui.goto('https://ziku.test/'+name+'.html');
   await ui.locator('#ytModeLabel').filter({hasText:'Subtitles only'}).waitFor();
   return ui;
 }
 const word=page.locator('.han .word[data-key="以为"]');
 const historyForWord=()=>page.evaluate(()=>trace.filter(x=>x.type==='setStatus'&&x.key==='以为').map(x=>x.status));
 const status=()=>page.evaluate(async()=>(await post({type:'statuses',keys:['以为']}))['以为']);
 const toggle=async(on,source)=>{
   const ui=await preferences(source);
   const setting=ui.locator('#ytSubtitlesOnly');
   assert.equal(await setting.isChecked(),!on);
   await setting.setChecked(on);
   await page.waitForFunction(v=>state.settings.ytSubtitlesOnly===v,on);
   await ui.close();
   for(const name of ['controls','transcript']){
     await page.locator('[data-zk="'+name+'"]').waitFor({state:on?'detached':'visible'});
   }
   await loc('.han .word').waitFor();
 };
 await toggle(true,'options');
 await page.evaluate(()=>{
   window.playerDoubleClicks=0;
   document.getElementById('movie_player').addEventListener('dblclick',()=>window.playerDoubleClicks++);
 });
 await word.hover();await loc('.card .name').waitFor();
 assert.deepEqual(await historyForWord(),[]);
 await word.click();await delay(500);
 assert.equal(await status(),1);
 assert.deepEqual(await historyForWord(),[1]);
 // A pair must be a single status write, with no temporary Learning state.
 await word.dblclick();await delay(500);assert.equal(await status(),0);
 await word.dblclick();await delay(500);assert.equal(await status(),2);
 await word.dblclick();await delay(500);assert.equal(await status(),0);
 assert.deepEqual(await historyForWord(),[1,0,2,0]);
 assert.equal(await page.evaluate(()=>window.playerDoubleClicks),0);
 await word.click();await delay(500);assert.equal(await status(),1);
 await toggle(false,'popup');
 assert.equal(await loc('.row.current .word[data-key="以为"]').getAttribute('data-status'),'1');
 await page.locator('.row.current .word[data-key="以为"]').click();await delay(450);
 assert.deepEqual(await historyForWord(),[1,0,2,0,1]);
 await page.keyboard.press('Escape');
 await word.hover();await loc('.card .name').waitFor();
 console.log('Subtitles only, both settings controls, click, double-click, hover and transcript checks passed.');
 await loc('.card .name').waitFor();
 assert.equal(await loc('.card .name').textContent(),'以为');
 assert.equal(await loc('.card .py').textContent(),'yǐ wéi');
 await loc('.card .piece').click();await loc('.card .back').click();
 await button('Track').click();await delay(150);
 assert.equal((await page.evaluate(()=>post({type:'statuses',keys:['以为']})))['以为'],1);
 await button('Save word and context (R)').click();await delay(180);
 let saved=await page.evaluate(()=>state.saved);assert.equal(saved[0].sentence,'我还以为你不会来了。');assert.equal(saved[0].w,'以为');
 assert.match(saved[0].url,/\?v=ABCDEFGHIJK&t=3s/);assert.equal(saved[0].translation,'I thought you weren’t coming.');
 await page.keyboard.press('Escape');
 await button('Show pinyin').click();await loc('.han rt').waitFor();
 await word.locator('rt').dblclick();await delay(500);assert.equal(await status(),0);
 await button('Next line').click();await delay(150);
 assert.equal(await page.evaluate(()=>document.querySelector('video').currentTime),6);
 await button('Save current sentence with timestamp').click();await delay(220);
 saved=await page.evaluate(()=>state.saved);assert.equal(saved[0].sentence,'明天见。');assert.equal(saved[0].key,'');
 await button('Reading mode').click();await loc('.reader .word').waitFor();
 await toggle(true,'popup');
 assert.equal(await page.locator('.reader:visible').count(),0);
 await toggle(false,'options');
 await button('Reading mode').click();
 await button('Back to video').click();
 await button('Vocabulary').click();await loc('.row [data-state]').waitFor();
 await button('Transcript').click();
 await button('Hide ZIKU subtitles').click();
 assert.equal(await page.locator('.ytp-caption-window-container').evaluate(n=>n.style.opacity),'');
 await button('Resume ZIKU').first().click();await loc('.han').waitFor();
 await page.evaluate(()=>{
  const change=(videoId)=>{window.history.pushState({},'','/watch?v='+videoId);document.dispatchEvent(new Event('yt-navigate-finish'))};
  window.changeTestVideo=change;window.noTracks=true;window.track={languageCode:'ja'};change('MNOPQRSTUVW');
  document.querySelector('.ytp-caption-segment').textContent='日本語の字幕';
 });
 await delay(1000);assert.equal(await page.locator('[data-zk=controls]').count(),0);
 await page.evaluate(()=>{window.track={languageCode:'zh-TW'};document.querySelector('.ytp-caption-segment').textContent='我們一起去吃飯。'});
 await loc('.han .word').waitFor();assert.equal(await loc('.han .word').first().getAttribute('data-key'),'我们');
 await page.evaluate(()=>{document.querySelector('#movie_player').classList.add('ad-showing');document.querySelector('video').dispatchEvent(new Event('timeupdate'))});
 assert.equal(await loc('.caption').isVisible(),false);
 await page.evaluate(()=>{window.history.pushState({},'','/');document.dispatchEvent(new Event('yt-navigate-finish'))});
 assert.equal(await page.locator('[data-zk]').count(),0);
 assert.equal(await page.locator('.ytp-caption-window-container').evaluate(n=>n.style.opacity),'');
 assert.deepEqual(errors,[]);
 console.log('YouTube reader integration checks passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

