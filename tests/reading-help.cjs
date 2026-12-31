// node tests/reading-help.cjs  (no credentials or network)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname,'..',name),'utf8');
require('../reader-progress.js');
require('../addon/lib/modern.js');
require('../addon/lib/relations.js');
const M=global.ZkModern, R=global.ZkRelations;
const {position, mount}=global.ZkProgress;
assert.equal(position(-25,3000,600,2700),0);
assert.equal(position(0,3000,600,2700),0);
assert.equal(position(1050,3000,600,2700),0.5);
assert.equal(position(2100,3000,600,2700),1);
assert.equal(position(2600,3000,600,2700),1);
assert.equal(position(0,600,600,500),1); // everything fits
assert.equal(position(50,700,600,560),0.5);
const handlers={}, raf=new Map();
let tick=0;
const win={
  scrollY:0, addEventListener:(name,fn)=>{handlers[name]=fn;},
  visualViewport:{addEventListener:(name,fn)=>{handlers.mobile=fn;}},
  requestAnimationFrame(fn){raf.set(++tick,fn); return tick;},
  cancelAnimationFrame(id){raf.delete(id);},
  ResizeObserver:class {constructor(fn){handlers.layout=fn;} observe(){}}
};
function flush(){for(const f of raf.values()) f(); raf.clear();}
const html={scrollHeight:2560,clientHeight:800};
const reader={ownerDocument:{defaultView:win,documentElement:html}};
const bar={setAttribute(k,v){this[k]=v;}},fill={style:{}},label={};
const nav={getBoundingClientRect(){return {bottom:2400-win.scrollY};}};
const meter=mount(reader,{},bar,fill,label);
meter.start(nav,false);
assert.equal(label.textContent,'0%');
assert.equal(bar['aria-label'],'本章阅读进度');
win.scrollY=120;handlers.scroll();win.scrollY=800;handlers.scroll();
assert.equal(raf.size,1);
flush();
assert.equal(label.textContent,'50%');
assert.equal(fill.style.transform,'scaleX(0.5)');
html.clientHeight=400;
handlers.mobile();flush();
assert.equal(bar['aria-valuenow'],'40');
html.clientHeight=800;
handlers.layout();flush();
assert.equal(bar['aria-valuenow'],'50');
win.scrollY=1600;handlers.scroll();flush();
assert.equal(label.textContent,'100%');
win.scrollY=400;handlers.scroll();flush();
assert.equal(label.textContent,'25%');
handlers.resize();meter.clear();
assert.equal(raf.size,0);assert.ok(bar.hidden && label.hidden);
win.scrollY=0;meter.start(nav,true);
assert.equal(bar['aria-label'],'文章阅读进度');assert.equal(label.textContent,'0%');
assert.doesNotMatch(read('index.html') + read('sw.js'), /readAI|selectionAI|reader-help|reader-tutor|reader-auth|openrouter/i);
assert.doesNotMatch(read('app.js'), /ZkTutor|ZkReaderHelp|openrouter\.ai/i);
assert.match(read('index.html'), /id="readProgress" role="progressbar"/);
const source={heteronyms:[{definitions:[
  {def:'古时的一项制度。',quote:['《旧书》']},
  {def:'仔细地看。《红楼梦》引用。',quote:['《文明小史》引用。']},
  {def:'考虑。',example:['请再想想。']}
]}]};
const parsed=M.parse(source);
assert.equal(parsed.list[0].ex,'请再想想。');
assert.equal(parsed.list.at(-1).old,true);
assert.doesNotMatch(JSON.stringify(parsed.list),/红楼梦|文明小史|旧书/);
assert.equal(parsed.quotes.length,3);
assert.match(M.note('打量'),/上下打量/);
assert.match(M.note('大量'),/数量/);
assert.ok(R.get('高兴').synonyms.includes('开心'));
assert.ok(R.get('高兴').antonyms.includes('难过'));
assert.equal(R.get('打量').antonyms.length,0);
assert.equal(R.get('特殊').antonyms[0],'普通');
const dict=new Set(read('cedict.tsv').split('\n').map(l=>l.split('\t')[0]));
let count=0,s=0,a=0;
for(const word of dict) {
  const data=R.get(word);
  if(data.synonyms.length) s++;
  if(data.antonyms.length) a++;
  if(data.synonyms.length||data.antonyms.length)count++;
  for(const kind of ['synonyms','antonyms']) for(const target of data[kind]) {
    assert.ok(target!==word && dict.has(target),word+' → '+target);
    assert.ok(R.get(target)[kind].includes(word));
    assert.ok(!(data.synonyms.includes(target)&&data.antonyms.includes(target)));
  }
}
assert.ok(count>4500 && a>900);
console.log({headwords:count,synonyms:s,antonyms:a});
const manifest=JSON.parse(read('addon/manifest.json'));
assert.ok(read('release.js').includes(manifest.version) && read('sw.js').includes(manifest.version));
for(const file of read('sw.js').split('const FILES = [')[1].split('];')[0].matchAll(/'([^']+)'/g)){
  assert.ok(fs.existsSync(path.join(__dirname,'..',file[1])),file[1]);
}
console.log('Reader progress, dictionary, removal and offline asset checks passed.');
