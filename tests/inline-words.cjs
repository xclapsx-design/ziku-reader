// Run with Playwright and Chrome: node tests/inline-words.cjs <assembled add-on directory>
// Exercise the real segmenter, dictionary, renderer and content script with in-memory extension APIs.
const fs=require('fs'), path=require('path'),assert=require('node:assert/strict');
const { chromium } = require('playwright');
const folder=path.resolve(process.argv[2] || 'addon');
const fixture=`<!doctype html><meta charset=utf-8><style>
body {font: 30px/1.4 sans-serif; margin: 10px} div,p {margin:0} .row{display:flex} .row>*{color:teal} .block{display:block}
</style>
<div><span id="a" style="color:red">折</span><span id="b" style="color:orange">箩</span>，<b>折</b><i id="mo">磨</i>，<span id="plain">折箩</span></div>
<div class="row"><div id="flex">折</div><div id="flex2">籮</div></div>
<p>我去<strong><span id="bank">銀</span></strong><!--test--><em id="hang">行</em>。</p>
<div><span>中</span><span>华</span><b>人</b><i id="middle">民</i><em>共</em><span>和</span><span>国</span></div>
<p><span id="space">折</span> <span>箩</span>，<span id="punct">折</span>，<span>箩</span>，<span id="ctl">折</span><button>箩</button></p>
<p id="para">折</p><p>箩</p>
<p><span id="br">折</span><br>箩</p>
<p id="dynamic"><span id="live">中</span><span id="live2">国</span></p>
<p><span id="blk" class="block">折</span><span class="block">箩</span></p>
<p><span id="end">前。折</span><span id="tail">磨中国。</span></p>
`;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function test(){
 const browser=await chromium.launch({channel:'chrome'});
 try {
 const page=await browser.newPage({viewport:{width:1200,height:900}});
 page.on('console',m=>console.log(m.text()));page.on('pageerror',e=>console.error('page error',e));
 await page.route('**/*',route=>{
   const file=new URL(route.request().url()).pathname.slice(1);
   if(file==='favicon.ico')return route.fulfill({status:204});
   if(file && !/^(data\/(seg.tsv|hsk.json|cedict.tsv|expl.json)|collocations\.tsv|usage.json|chunks.json|extra.json|word-supplement\.json|lexicon\/\d+\.json)$/.test(file))return route.abort();
   return route.fulfill(file?{path:path.join(folder,file)}:{body:fixture,contentType:'text/html; charset=utf-8'});
 });
 await page.goto('http://ziku.test/');
 await page.evaluate(()=>{
   const noop=async()=>{}, event={addListener(){}};
   const handlers=[],store={settings:{gram:{on:false},backup:'off'}};
   window.trace=[];
   window.browser={runtime:{getURL:file=>new URL(file,location.href).href,onMessage:{addListener:f=>handlers.push(f)},
    sendMessage:async msg=>{trace.push(msg);return handlers[0](msg,{tab:{id:1},frameId:0}).catch(err=>{console.error(err);throw err})}},
    tabs:{onUpdated:event,onRemoved:event,insertCSS:async(id,{code})=>{let s=document.createElement('style');s.textContent=code;document.head.append(s)},query:async()=>[{id:1}],sendMessage:async(id,msg)=>handlers[1](msg)},
    browserAction:{setBadgeText:noop,setBadgeBackgroundColor:noop},commands:{onCommand:event},
    storage:{onChanged:event,local:{get:async()=>store,set:async obj=>Object.assign(store,obj)}}};
 });
 const manifest=JSON.parse(fs.readFileSync(path.join(folder,'manifest.json')));
 for(const file of [...manifest.background.scripts.filter(f=>f!=='videos-bg.js'),...manifest.content_scripts[0].js]){
   await page.addScriptTag({content:fs.readFileSync(path.join(folder,file),'utf8')});
 }
 const read=expr=>page.evaluate(expr);
 const navigate=async()=>{await page.waitForFunction(()=>CSS.highlights.has('zk-hover'),null,{timeout:5000});await page.evaluate(()=>Promise.all([loadDict(),loadExpl()]).then(()=>true));await delay(500)};
 const click=async(id,times=2)=>{
   const [x,y]=await page.evaluate(id=>{let range=document.createRange();range.selectNodeContents(document.getElementById(id));let r=range.getBoundingClientRect();return [r.x+12,r.y+r.height/2]},id);
   if(await page.evaluate(([x,y])=>!!document.elementFromPoint(x,y)?.closest('#zk-tooltip.zk-show'),[x,y]))await page.keyboard.press('Escape');
   await page.mouse.move(x,y);await delay(170);
   if(times)await page.mouse.click(x,y,{clickCount:times,delay:30});
 };

 const hover=async(id,expected,meaning)=>{
   await click(id,0);
   await page.waitForFunction(()=>document.querySelector('#zk-tooltip.zk-show')?.textContent,null,{timeout:4000});
   const s=await read('({word:[...CSS.highlights.get("zk-hover")].map(r=>r.toString()),tip:document.querySelector("#zk-tooltip.zk-show")?.textContent})');
   console.log(id,JSON.stringify(s.word),s.tip?.slice(0,75));
   assert.deepEqual(s.word,[expected]);assert.ok(s.tip?.includes(expected),s.tip);if(meaning)assert.ok(s.tip.includes(meaning),s.tip);
 };
 await navigate();
 await hover('a','折箩','banquet'); await hover('b','折箩');
 await hover('mo','折磨','torment');await hover('plain','折箩');
 await hover('flex','折籮');await hover('flex2','折籮');
 await hover('bank','銀行');await hover('hang','銀行');
 await hover('middle','中华人民共和国');
 for(const id of ['space','punct','ctl','para','br','blk'])await hover(id,'折');
 await hover('tail','折磨');
 await hover('live','中国');
 const change=async code=>{await read('(()=>{'+code+';return true})()');await delay(550)};
 await change('live2.firstChild.data="文"'); await hover('live2','中文');
 await change('live2.textContent="国"');await hover('live','中国');
 await change('live2.textContent="文"');await hover('live2','中文');
 await change('live2.remove()');await hover('live','中');
 await change('document.querySelector("#dynamic").insertAdjacentHTML("beforeend","<span id=added>国</span>")');await hover('added','中国');
 await change('added.before(" ")');await hover('live','中');
 await change('added.previousSibling.remove()');await hover('added','中国');
 await click('b');await delay(750);
 const unknown=()=>read('[...CSS.highlights.get("zk-unknown")].map(r=>r.toString()).filter(t=>t.startsWith("折")).sort()');
 assert.deepEqual(await unknown(),[]);
 await click('a');await delay(750);assert.deepEqual(await unknown(),['折箩','折箩','折籮'].sort());
 await hover('mo','折磨');
 const key=async value=>{await page.keyboard.press(value);await delay(650)};
 await hover('hang','銀行');
 await key('r');
 const save=await read("trace.find(m=>m.type==='saveWord')");
 assert.equal(save.form,'銀行'); assert.equal(save.key,'银行');assert.equal(save.before,'我去');assert.equal(save.after,'。');
 await hover('tail','折磨');await key('n');
 assert.deepEqual(await read('[...CSS.highlights.get("zk-hover")].map(r=>r.toString())'),['中国']);
 await hover('mo','折磨');
 await key('s');await hover('mo','磨');
 await hover('b','折箩');

 } finally{await browser.close()}
}
test().then(()=>console.log('PASS')).catch(e=>{console.error(e);process.exitCode=1});

