// Run from the repo root with Playwright and Chrome. Only temporary profiles are used.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const {chromium} = require('playwright');
const {env} = require('../tools/wordlist/check.cjs');
const root = path.resolve(__dirname,'..');
const types = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json'};
const server = http.createServer((req,res) => {
  const url = new URL(req.url,'http://localhost');
  const file = path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
  if (!file.startsWith(root+path.sep) || !fs.statSync(file,{throwIfNoEntry:false})?.isFile()) return res.writeHead(404).end();
  res.setHeader('Content-Type',types[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});

async function reader(browser,url,width) {
  const mobile = width < 700;
  const context = await browser.newContext({viewport:{width,height:mobile?710:860},hasTouch:mobile,isMobile:mobile});
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);
  await page.waitForSelector('#openDomains');
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await page.context().setOffline(true);
  async function select() {
    await page.click('#openDomains');
    await page.waitForSelector('.zw-word');
    if (mobile) await page.click('.zw-picker');
    await page.locator('.zw-item').nth(1).click();
    await page.locator('.zw-tag').nth(1).click();
  }
  await select();
  if (mobile) await page.click('.zw-minor');
  await page.selectOption('.zw-scope','unmarked');
  const eligible = '.zw-word:has(.zw-status[data-st="2"]) .zw-han';
  const words = (await page.locator(eligible).allTextContents()).slice(0,5);
  assert.deepEqual(words.slice(2,4),['常委会','全国人大常委会']);
  const unknownCount = await page.textContent('.zw-filter[data-st="2"] .zw-amount');
  assert.notEqual(await page.locator('.zw-han').first().textContent(),words[0]);
  const start = '.zw-start-check:visible';
  if (process.env.ZIKU_SHOTS) await page.screenshot({path:'../list-'+width+'.png'});
  await page.click(start);
  await page.waitForSelector('.zw-check-section');
  assert.equal(new URL(page.url()).hash,'#word-check/unknown');
  assert.equal(await page.locator('dialog[open]').count(),0);
  assert(await page.isVisible('main.zw-check-page'));
  assert.equal(await page.getAttribute('[data-mode="2"]','aria-pressed'),'true');
  await page.click('[data-mode="1"]');
  await page.waitForSelector('.zw-check-finish');
  assert.equal(await page.locator('.zw-check-word').count(),0);
  await page.click('[data-mode="2"]');
  await page.waitForSelector('.zw-check-section');
  if (process.env.ZIKU_SHOTS) await page.screenshot({path:'../check-'+width+'.png'});
  const until = word => page.waitForFunction(w=>document.querySelector('.zw-check-word')?.textContent===w,word);
  await until(words[0]);
  assert.equal(await page.textContent('.zw-check-count'),'1 / '+unknownCount);
  assert.match(await page.textContent('.zw-check-title'),/›/);
  assert(await page.locator('.zw-check').evaluate(el=>el.scrollWidth<=el.clientWidth));
  const rect = await page.locator('.zw-check-card').boundingBox();
  const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
  const cdp = await page.context().newCDPSession(page);
  async function swipe(dx,dy=0,startY=y) {
    if (mobile) {
      const send = (type,t) => cdp.send('Input.dispatchTouchEvent',{type,touchPoints:t==null?[]:[{x:x+t*dx,y:startY+t*dy}]});
      await send('touchStart',0);
      await send('touchMove',0.5);
      await send('touchMove',1);
      await send('touchEnd');
    } else {
      await page.mouse.move(x,startY);
      await page.mouse.down();
      await page.mouse.move(x+dx,startY+dy,{steps:6});
      await page.mouse.up();
    }
  }
  const wordY=async()=>{
    const b=await page.locator('.zw-check-word').boundingBox();
    return b.y+b.height/2;
  };
  if (mobile) {
    await page.locator('.zw-check-notes').evaluate(el=>el.style.minHeight='900px');
    await page.waitForSelector('.zw-check-card.zw-scrollable');
    await swipe(0,-115,rect.y+rect.height-60);
    await page.waitForFunction(()=>document.querySelector('.zw-check-card').scrollTop>0);
    assert.equal(await page.textContent('.zw-check-word'),words[0]);
    await page.locator('.zw-check-card').evaluate(el=>el.scrollTop=0);
  }
  await swipe(0,-18,await wordY());
  await swipe(0,110,await wordY());
  await swipe(100,-100,await wordY());
  await swipe(15);
  assert.equal(await page.textContent('.zw-check-word'),words[0]);
  await swipe(-120);
  await until(words[1]);
  if (mobile) {
    await page.locator('.zw-check-notes').evaluate(el=>el.style.minHeight='900px');
    await page.waitForSelector('.zw-check-card.zw-scrollable');
  }
  await swipe(0,-115,await wordY());
  await until(words[2]);
  assert.equal(await page.textContent('[data-mode="1"] .zw-check-amount'),'0');
  await swipe(120);
  // Knowing 常委会 makes 全国人大常委会 inferred, even during this session.
  await until(words[4]);
  await page.click('.zw-check-head button:last-child');
  await until(words[0]);
  await page.keyboard.press('ArrowLeft');
  await until(words[4]);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.zw-start-check:visible:enabled');
  assert.equal(await page.locator(eligible).first().textContent(),words[4]);
  await page.selectOption('.zw-scope','all');
  await page.waitForSelector('.zw-status[data-st="1"]');
  await page.reload();
  await select();
  for (const [i,st] of ['2','1','0'].entries()) {
    assert.equal(await page.locator('.zw-word:has([data-key="'+words[i]+'"]) .zw-status').inputValue(),st);
  }
  await page.click('.zw-filter[data-st="0"]');
  assert(await page.isDisabled(start));
  await page.click('.zw-filter[data-st="3"]');
  assert(await page.isDisabled(start));
  await page.click('.zw-filter[data-st="-1"]');
  await page.click(start);
  await until(words[0]);
  await page.keyboard.press('ArrowLeft');
  await until(words[4]);
  await page.click('[data-mode="1"]');
  await until(words[1]);
  assert.equal(await page.textContent('.zw-check-count'),'1 / 1');
  await page.click('[data-rate="1"]');
  await page.waitForSelector('.zw-check-finish');
  await page.click('.zw-check-head button:last-child');
  await until(words[1]);
  assert.equal(new URL(page.url()).hash,'#word-check/learning');
  const domain=await page.textContent('.zw-check-title');
  await page.reload();
  await until(words[1]);
  assert.equal(await page.textContent('.zw-check-title'),domain);
  await page.goBack();
  await page.waitForSelector('.zw-list:visible');
  assert.equal(await page.locator('.zw-check-page').count(),0);
  await page.goForward();
  await until(words[1]);
  await page.click('.zw-check-bar .zw-plain');
  await page.waitForSelector('.zw-list:visible');
  await page.click('.zw-filter[data-st="1"]');
  await page.click(start);
  await until(words[1]);
  assert.equal(await page.getAttribute('[data-mode="1"]','aria-pressed'),'true');
  await page.click('[data-mode="2"]');
  await until(words[0]);
  await page.goBack();
  await page.waitForSelector('.zw-filter[data-st="1"][aria-pressed=true]:visible');
  if (width===390) {
    const direct=await page.context().newPage();
    await direct.goto(url+'#word-check/learning');
    await direct.waitForSelector('.zw-check-word');
    assert.equal(await direct.textContent('.zw-check-word'),words[1]);
    assert.equal(await direct.locator('dialog[open]').count(),0);
    await direct.click('.zw-check-bar .zw-plain');
    await direct.waitForSelector('.zw-word');
    await direct.close();
  }
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('Offline reader passed',width,words);
}

async function extension(browser) {
  // Run the shared view against the Firefox background's actual lookup and save handlers.
  const {rpc} = env(true);
  await rpc('setStatus',{key:'高兴',status:1});
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  const writes=[];
  await page.exposeFunction('rpc',async(type,args)=>{
    const result = await rpc(type,args);
    if (type==='wordCatalog') result.status=Array.from(result.status);
    if (type==='setStatus') writes.push(args);
    return result;
  });
  await page.setContent('<button id="open"></button>');
  for (const css of ['ui','word-list']) await page.addStyleTag({path:'addon/'+css+'.css'});
  for (const file of ['word-grid','word-check','word-list']) await page.addScriptTag({path:'addon/'+file+'.js'});
  await page.evaluate(()=>{
    let fail=true;
    const list=ZkWordList.mount(document.querySelector('#open'),{
      lang:'en',get:includeWords=>rpc('wordCatalog',{includeWords}),lookup:key=>rpc('lookup',{key}),
      async set(key,status) {
        if (fail) { fail=false; throw Error('Test failure'); }
        await rpc('setStatus',{key,status});
      }
    });
    window.addEventListener('popstate',list.navigateCheck);
  });
  await page.click('#open');
  await page.waitForSelector('.zw-word');
  await page.click('.zw-as-grid');
  await page.fill('.zw-search','排位赛');
  await page.waitForSelector('.zw-tile[data-key="排位赛"]');
  assert(await page.isDisabled('.zw-start-check:visible'));
  await page.fill('.zw-search','高兴');
  await page.waitForSelector('.zw-tile[data-key="高兴"][data-st="1"]');
  await page.click('.zw-filter[data-st="1"]');
  await page.click('.zw-start-check:visible');
  await page.waitForSelector('.zw-check-section');
  assert.deepEqual((await page.locator('.zw-check-label').allTextContents()).slice(0,4),
    ['Collocations','Synonyms','Antonyms','Examples']);
  assert.match(await page.textContent('.zw-check-notes'),/开心.*难过/);
  if (process.env.ZIKU_SHOTS) {
    await page.screenshot({path:'../related.png'});
    await page.setViewportSize({width:390,height:780});
    await page.screenshot({path:'../related-phone.png'});
    await page.setViewportSize({width:1280,height:720});
  }
  assert.equal(await page.textContent('.zw-check-count'),'1 / 1');
  await page.keyboard.press('ArrowUp');
  await page.waitForSelector('.zw-check-error:not(:empty)');
  assert.equal(writes.length,0);
  await page.keyboard.press('ArrowRight');
  await page.waitForSelector('.zw-check-finish');
  assert.deepEqual(writes,[{key:'高兴',status:0}]);
  assert(await page.isDisabled('.zw-check-head button:last-child'));
  await page.click('.zw-check-done');
  await page.waitForSelector('.zw-start-check:disabled:visible');
  await page.click('.zw-filter[data-st="-1"]');
  await page.waitForSelector('.zw-tile[data-key="高兴"][data-st="0"]');
  await page.close();
  console.log('Firefox background, grid, failed save, retry and completion passed');
}

server.listen(0,'127.0.0.1',async()=>{
  let browser;
  try {
    browser=await chromium.launch({channel:'chrome'});
    for (const width of [390,320,1100]) await reader(browser,'http://127.0.0.1:'+server.address().port+'/',width);
    await extension(browser);
  } catch(e) { console.error(e); process.exitCode=1; }
  finally { await browser?.close(); server.close(); }
});
