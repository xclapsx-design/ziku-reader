// Run at the repo root with Node 20+ and linkedom available.
// Exercise the real phone worker, extension background and UI with isolated state.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {parseHTML} from 'linkedom';
import harness from '../tools/wordlist/check.cjs';

const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(predicate) {
  const untilTime=Date.now()+6000;
  while (!predicate()) {
    if(Date.now()>untilTime) throw Error('Timed out waiting for '+predicate);
    await delay(15);
  }
}
async function test(addon) {
  const {document,HTMLSelectElement,HTMLElement}=parseHTML('<html><body><button id="trigger">Words</button></body></html>');
  HTMLSelectElement.prototype.add=function(option){this.append(option);};
  Object.defineProperty(HTMLSelectElement.prototype,'value',{
    configurable:true,
    get(){return this.querySelector('option[selected]')?.value || this.firstElementChild?.value || '';},
    set(v){for(const o of this.options) o.toggleAttribute('selected',o.value===String(v));}
  });
  HTMLElement.prototype.showModal=function(){this.open=true;};
  HTMLElement.prototype.close=function(){this.open=false;};
  function Option(s,v){const e=document.createElement('option');e.textContent=s;e.value=String(v);return e;}
  const prefs=new Map();
  // Control time between gestures, while storage and the worker still run asynchronously.
  let now=0, timerId=0;
  const timers=new Map();
  function schedule(run,ms) {
    timers.set(++timerId,{run,at:now+ms});
    return timerId;
  }
  async function advance(ms) {
    const end=now+ms;
    while(timers.size) {
      const [id,task]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
      if (task.at>end) break;
      timers.delete(id);
      now=task.at;
      await task.run();
    }
    now=end;
  }
  const ctx=vm.createContext({self:{},document,console,Option,matchMedia:q=>({matches:!addon && q==='(pointer:coarse)'}),
    setTimeout:schedule,clearTimeout:id=>timers.delete(id),Blob,localStorage:{setItem:(k,v)=>prefs.set(k,v),getItem:k=>prefs.get(k)}});
  const $=s=>document.querySelector('.zw-'+s);
  const all=s=>Array.from(document.querySelectorAll('.zw-'+s));
  const pick=(s,x)=>{const el=all(s).find(b=>b.textContent.startsWith(x));assert.ok(el,x);return el.onclick();};
  const select=(s,v)=>{const el=$(s);el.value=v;el.onchange();};
  const count=()=>all('range-count').reduce((n,el)=>n+Number(el.textContent.replaceAll(',','')),0);
  const tile=k=>$('tile[data-key="'+k+'"]');
  const single=el=>el.onclick({detail:1});
  const pair=el=>{single(el);el.onclick({detail:addon?2:1});};
  const twice=async el=>{pair(el);await advance(350);};
  const triple=el=>{pair(el);return el.onclick({detail:addon?3:1});};
  for (const module of ['word-grid','word-list']) {
    vm.runInContext(fs.readFileSync('addon/'+module+'.js','utf8'),ctx,{filename:module+'.js'});
  }
  const {rpc,stored}=harness.env(addon);
  if (!addon) await rpc('init',{words:stored.words,settings:stored.settings});
  const edits=[];
  const browser=ctx.self.ZkWordList.mount(document.querySelector('#trigger'),{
    lang:'zh',
    get:includeWords=>rpc('wordCatalog',{includeWords}),
    set:async(key,status)=>{
      edits.push([key,status]);
      await delay(10);
      return addon?rpc('setStatus',{key,status}):rpc('setWords',{changes:{[key]:status}});
    }
  });
  browser.open({view:'grid',rank:0,lang:'en',dark:true});
  await until(()=>$('range'));
  assert.equal(prefs.size,0);
  assert.match($('gesture-hint').textContent,addon?/Triple-click/:/Triple-tap/);
  assert.equal($('count').textContent,'27,914 words');
  assert.equal(count(),27914);
  assert.equal(all('range').length,29);
  assert.equal(all('tile').length,0);
  assert.equal($('bounds').textContent,'1–1,000');
  assert.equal(all('bounds')[26].textContent,'26,001–26,786');
  pick('range','1,001');
  assert.equal(all('tile').length,1000);
  assert.equal($('tile-rank').textContent,'1,001');
  pick('range','26,001');
  assert.equal(all('tile').length,786);
  pick('range','Unranked');
  assert.equal(all('tile').length,1127);
  pick('range','My words');
  assert.ok(tile('自添示例词'));
  select('scope','20000');
  assert.equal(count(),20000);
  assert.equal(all('range').length,20);
  select('size','multi');
  assert.ok(all('tile').every(t=>[...t.dataset.key].length>1));
  assert.ok(count()>17000 && count()<20000);
  $('plain').onclick();
  pick('item','Gaming');pick('tag','Multiplayer');
  assert.equal(all('tile').length,37);
  assert.equal(all('range').length,0);
  pick('script','繁體');
  const word='排位赛';
  assert.equal(tile(word).querySelector('.zw-tile-word').textContent,'排位賽');
  assert.deepEqual(Array.from(tile(word).querySelectorAll('.zw-syllable'),s=>s.dataset.tone),['2','4','4']);
  tile(word).parentElement.querySelector('.zw-dots').onclick();
  assert.match($('definition').textContent,/ranked match/);
  assert.ok($('detail').open);
  $('detail').close();
  assert.equal(edits.length,0);
  $('filter[data-st="3"]').onclick();
  assert.ok(all('notice').some(el=>!el.hidden && el.textContent.includes('whole word')));
  $('filter[data-st="3"]').onclick();
  const beforeSingle=tile(word).dataset.st;
  single(tile(word));
  await advance(800);
  assert.equal(edits.length,0);
  assert.equal(tile(word).dataset.st,beforeSingle);
  // No write during the first two taps, even across a sync notification.
  pair(tile(word));
  await browser.refresh();
  await advance(220);
  assert.equal(edits.length,0);
  single(tile(word));
  await advance(600);
  await until(()=>tile(word).dataset.st==='1');
  assert.deepEqual(edits,[[word,1]]);
  await twice(tile(word));
  assert.equal(tile(word).dataset.st,'0');
  await twice(tile(word));
  assert.equal(tile(word).dataset.st,'2');
  assert.deepEqual(edits,[[word,1],[word,0],[word,2]]);
  // Two completed pairs still toggle twice if a write is in flight.
  const first=twice(tile(word)), second=twice(tile(word));
  await Promise.all([first,second]);
  assert.equal(tile(word).dataset.st,'2');
  assert.deepEqual(edits.slice(-2),[[word,0],[word,2]]);
  const other=all('tile').find(el=>el.dataset.key!==word).dataset.key;
  single(tile(word));single(tile(other));single(tile(word));
  await advance(400);
  assert.equal(edits.length,5,'separate words must not form a gesture');
  await Promise.all([triple(tile(word)),triple(tile(other))]);
  await until(()=>edits.length===7 && tile(word).dataset.st==='1' && tile(other).dataset.st==='1');
  assert.deepEqual(edits.slice(-2),[[word,1],[other,1]]);
  $('search').value='排位賽';$('search').oninput();
  await advance(150);
  await until(()=>all('tile').length===1);
  $('as-list').onclick();
  assert.equal($('han').textContent,word);
  assert.equal($('status').value,'1');
  await twice($('terms'));assert.equal($('status').value,'0');
  await twice($('terms'));assert.equal($('status').value,'2');
  single($('terms'));await advance(600);
  assert.equal($('status').value,'2');
  assert.equal(edits.length,9);
  await triple($('terms'));
  await advance(500);
  assert.equal($('status').value,'1');
  $('as-grid').onclick();
  assert.equal(tile(word).dataset.st,'1');
  $('filter[data-st="1"]').onclick();
  await twice(tile(word));
  assert.ok(!$('tile'));
  assert.ok($('empty'));
  $('plain').onclick();
  $('minor').onclick();
  assert.match($('gesture-hint').textContent,/三击/);
  assert.equal($('count').textContent,'27,914 词');
  assert.equal($('bounds').textContent,'1–1,000');
  assert.equal(prefs.get('ziku.words.view'),'grid');
  assert.equal(prefs.get('ziku.words.script'),'traditional');
  assert.deepEqual(edits.slice(-4),[[word,0],[word,2],[word,1],[word,0]]);
  assert.equal((await rpc('statuses',{keys:[word]}))[word],0);
  const firstTile=$('tile');
  const from=+firstTile.dataset.st;
  const before=all('range-count').slice(0,4).map(el=>Number(el.textContent.replace(',','')));
  await twice(firstTile);
  assert.ok(firstTile===$('tile'),'a status change must not replace all tiles');
  assert.equal(+firstTile.dataset.st,from===0 ? 2 : 0);
  assert.equal(count(),27914);
  const after=all('range-count').slice(0,4).map(el=>Number(el.textContent.replace(',','')));
  assert.ok(before[from]>after[from]);
  assert.ok(after[from===0?2:0]>before[from===0?2:0]);
  $('overview').onclick();assert.equal(all('tile').length,0);
  pick('range','1,001');assert.equal(all('tile').length,1000);
  $('close').onclick();
  browser.open({view:'grid',rank:1001,lang:'en',dark:true});
  await until(()=>$('bounds') && !$('body').hidden);
  assert.equal($('tile-rank').textContent,'1,001');
  console.log('PASS',addon?'Firefox':'phone','range counts, filters, scripts, details, gestures, rapid writes and status changes');
}
await test(false);
await test(true);
