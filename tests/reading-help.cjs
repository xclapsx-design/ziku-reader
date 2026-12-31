// node tests/reading-help.cjs  (no credentials or network)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname,'..',name),'utf8');
require('../reader-tutor.js');
require('../addon/lib/modern.js');
require('../addon/lib/relations.js');
const T=global.ZkTutor, M=global.ZkModern, R=global.ZkRelations;
const chapters=[{paras:['小林在上海。']},{paras:['他推门进来。','小林打量着他。后文秘密','下一段秘密']},{paras:['结局秘密']}];
const f=T.selection(chapters,1,1,0,1,7);
assert.equal(f.text,'小林打量着他。');
assert.equal(T.selection(chapters,1,0,2,1,2).text,'门进来。\n小林');
assert.equal(T.selection(chapters,1,0,2,0,2),null);
assert.throws(()=>T.selection([{paras:['一'.repeat(1601)]}],0,0,0,0,1601));
assert.deepEqual(T.sentence('“好的。”下一句。',2),[0,5]);
assert.deepEqual(T.sentence('“好的。”下一句。',5),[5,9]);
const name=T.selection(chapters,1,1,0,1,2);
assert.match(T.context(chapters,name,'person',true).text,/上海/);
assert.doesNotMatch(T.context(chapters,f,'recap',true).text,/上海/);
assert.equal(T.context(chapters,f,'recap',true).text,'他推门进来。');
assert.equal(T.context(chapters,f,'person',false).text,'');
const long=[{paras:['第一段'+'文'.repeat(19000)+'已读','到此。秘密']}];
const sample=T.context(long,T.selection(long,0,1,0,1,3),'recap',true);
assert.match(sample.text,/^第一段.*[\s\S]*已读$/);
assert.ok(sample.text.length<=12000);
const bands=T.bands(f.text,[[0,2,'小林',0],[2,4,'打量',2],[4,5,'着',1]]);
assert.deepEqual(bands,[['小林'],['着'],['打量']]);
for(const mode of ['easy','meaning','grammar','english','person','recap','ask']){
  const req=T.messages(f,T.context(chapters,f,mode,true),bands,mode,'怎么理解？',[]);
  assert.doesNotMatch(JSON.stringify(req),/秘密/);
  assert.deepEqual(JSON.parse(req[1].content).生词,['打量']);
}
const minimal=JSON.parse(T.messages(f,{text:''},null,'easy','',[])[1].content);
assert.deepEqual(minimal,{选文:f.text});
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
console.log('Reader, dictionary, scope, privacy and asset checks passed.');
