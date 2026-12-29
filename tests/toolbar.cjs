// Run with node tests/toolbar.cjs <assembled addon>. No user profile or live site required.
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]||'addon');
const version=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8')).version;
function mock({uiLang,uiTheme,host,total,version,undo}){
 const state={settings:{uiLang,uiTheme}},page={total,known:914,unknown:9,learning:1,level:1,gain:2.0,
   top:Array.from({length:9},(_,i)=>({key:'特殊',n:i+1,py:'tè shū',meaning:'special, particular, unusual'}))};
 const messages=[];
 window.fixture={state,messages};
 window.browser={
   runtime:{getManifest:()=>({version}),getURL:p=>p,openOptionsPage:()=>{},sendMessage:async m=>{
     messages.push(m);
     switch(m.type){
       case 'stats':return {known:7417,learning:1};
       case 'pageSummary':return page;
       case 'canUndoPageKnown':return undo;
       case 'markPageKnown':undo=9;return {n:9};
       case 'undoPageKnown':undo=0;return {n:9};
       case 'studySet':return true;
       default:throw Error(m.type);
     }
   }},
   tabs:{query:async()=>[{url:'https://'+host+'/article',id:7}],create:()=>{}},
   storage:{local:{get:async()=>state,set:async x=>Object.assign(state,x)}}
 };
}
(async()=>{
 const browser=await require('playwright').chromium.launch({channel:'chrome'});
 const errors=[];
 try{
   const longHost='subdomain-'+ 'x'.repeat(50) +'.longsite.example';
   for(const [uiLang,uiTheme,host,total] of [['en','dark','www.youtube.com',939],['zh','light','www.example.cn',939],['en','light',longHost,939],['en','dark','example.org',0]]){
     const page=await browser.newPage({viewport:{width:146,height:600},colorScheme:uiTheme});
     page.on('pageerror',e=>errors.push(e.message));
     await page.addInitScript(mock,{uiLang,uiTheme,host,total,version,undo:0});
     await page.route('**/*',r=>{
       const file=new URL(r.request().url()).pathname.slice(1);
       return /^(popup\.html|ui\.css|release\.js|lib\/i18n\.js|popup\.js)$/.test(file)?r.fulfill({path:path.join(root,file)}):r.abort();
     });
     await page.goto('https://fixture.test/popup.html');
     await page.waitForFunction(()=>!!document.querySelector('#site').onchange);
     // Start narrower than the panel, like the first measurement of an auto-sizing popup.
     const initial=await page.evaluate(()=>document.body.offsetWidth);
     assert.ok(initial>=320,'menu collapsed to '+initial);
     const check=async(width,expanded=false)=>{
       await page.setViewportSize({width,height:600});
       const dims=await page.evaluate(()=>{
         const body=document.body,root=document.documentElement;
         const bad=[...body.querySelectorAll('button, label, #pageInfo, #host, summary, .stats, .page, footer, #focusWords, #focusWords div')]
           .filter(el=>el.offsetWidth && (el.scrollWidth>el.clientWidth+1||el.getBoundingClientRect().right>root.clientWidth+1))
           .map(el=>el.id||el.className);
         return {bad,scroll:root.scrollWidth,w:body.offsetWidth,h:body.offsetHeight};
       });
       assert.deepEqual(dims.bad,[]);
       assert.ok(dims.scroll<=width,JSON.stringify(dims));
       assert.ok(dims.w<=352 && dims.w>=320);
       if(!expanded)assert.ok(dims.h<=600,JSON.stringify(dims));
       return dims;
     };
     if(total){
       assert.match(await page.locator('#pct').innerText(),/^97%/);
       assert.match(await page.locator('#pageInfo').innerText(),/939/);
     }else assert.equal(await page.locator('#page').isVisible(),false);
     await check(320);const normal=await check(352);console.log(uiLang,uiTheme,total,normal);
     if(process.env.ZK_SHOTS&&total&&host!==longHost)
       await page.locator('body').screenshot({path:'work/toolbar-'+uiLang+'.png'});
     await check(500);
     if(total){
       await page.locator('#impactTitle').click();
       await page.locator('#shortcuts').click();
       await check(320,true);
       await page.locator('#markAll').click();
       await page.locator('#undoAll').waitFor({state:'visible'});
       await check(352,true);
       await page.locator('#undoAll').click();
       await page.locator('#markAll').waitFor({state:'visible'});
     }
     await page.locator('#statsHere').check();
     await page.locator('#mineHere').check();
     assert.ok(await page.evaluate(()=>fixture.messages.some(m=>m.type==='studySet'&&m.mine&&m.stats)));
     await page.close();
   }
   assert.deepEqual(errors,[]);
   console.log('Toolbar sizing, dark/light themes, both languages, expandable lists and controls passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
