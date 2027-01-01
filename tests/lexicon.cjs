// Check the production dictionary paths, including offline use. Run from the repo root.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {env} = require('../tools/wordlist/check.cjs');
const vocab = require('../addon/word-catalog.json').words;
const supplemental = require('../addon/word-supplement.json');
const authored = require('../tools/lexicon/curated.json');
const read = f => fs.readFileSync(f,'utf8');
const words = new Set(read('cedict.tsv').trimEnd().split('\n').map(s=>s.split('\t')[0]).concat(Object.keys(supplemental)));
require('../addon/lib/relations.js');
require('../addon/lib/modern.js');
require('../addon/lib/lexicon.js');
async function checkPlatform(addon) {
  const {rpc,stored} = env(addon);
  if (!addon) await rpc('init',{words:stored.words,settings:stored.settings});
  const original = JSON.stringify(stored.words);
  for (const [key,[form]] of Object.entries(supplemental)){
    const [def,phrases,examples] = authored[key];
    for(const spelling of new Set([key,form])){
      const d=await rpc('lookup',{key,ctx:{form:spelling}});
      assert.equal(d.expl,def,key);
      assert.ok(d.colls.some(c=>phrases.includes(c.key||c)),key+' phrase');
      assert.deepEqual(Array.from(d.examples,x=>x.text),examples,key+' examples');
    }
  }
  const get=key=>rpc('lookup',{key,ctx:{form:key}});
  const apple=await get('苹果'), happy=await get('高兴');
  assert.equal(apple.antonyms.length,0);
  assert.ok(happy.synonyms.some(v=>(v.key||v)==='开心'));
  assert.ok(happy.antonyms.some(v=>(v.key||v)==='难过'));
  assert.ok((await get('打量')).examples[0].text.includes('上下打量'));
  assert.ok((await get('大量')).expl.includes('数量'));
  const context=await rpc('lookup',{key:'自添示例词',ctx:{form:'自添示例词',before:'这是',after:'。'}});
  assert.equal(context.examples.length,0);
  assert.equal(context.context,'这是自添示例词。');
  assert.equal(JSON.stringify(stored.words),original);
  console.log(addon?'Extension':'Reader','passed',Object.keys(supplemental).length,'supplementary entries plus controls');
}
async function audit(){
  const sw=read('sw.js'),ids=new Set();
  for(let i=0;i<32;i++){
    const file='addon/lexicon/'+i+'.json';
    assert.ok(sw.includes("'"+file+"'"));
    for(const [key,[defs,syn,ant,phrases,ex]] of Object.entries(JSON.parse(read(file)))){
      assert.equal(key.codePointAt(0)%32,i);
      assert.ok(words.has(key),key);
      for(const other of [...syn,...ant]){
        assert.ok(other!==key&&words.has(other),key+' → '+other);
        assert.ok(!syn.includes(other)||!ant.includes(other),key);
      }
      assert.ok(phrases.every(t=>t.includes(key)&&t!==key),key);
      assert.equal(new Set(ex.map(x=>x[0])).size,ex.length);
      for (const [s,id] of ex){
        assert.ok(typeof s==='string'&&s.length>0);
        if(id==='Z')assert.ok(s.includes(key),key+' '+s);
        else if(typeof id==='number')ids.add(id);
        else assert.ok(id==='K'||id==='A');
      }
    }
  }
  const text=f=>read('addon/'+f);
  const lex=ZkLexicon.create(text);
  const coll=new Set([...Object.keys(require('../addon/usage.json')),...text('collocations.tsv').trimEnd().split('\n').map(l=>l.split('\t')[0])]);
  const base=require('../expl.json');
  const n={words:0,definitions:0,synonyms:0,antonyms:0,collocations:0,oneExample:0,twoExamples:0,allFive:0};
  for(const [key] of vocab){
    const d=await lex.get(key,'',key,base[key]);
    const vals=[d.expl,d.synonyms.length,d.antonyms.length,d.phrases.length||coll.has(key),d.examples.length,d.examples.length>=2];
    n.words++;
    Object.keys(n).slice(1,7).forEach((k,i)=>{n[k]+=Number(!!vals[i])});
    n.allFive+=Number(vals.slice(0,5).every(Boolean));
  }
  console.log('Indexed coverage, any reading',n);
  assert.ok(n.definitions>=23000&&n.twoExamples>=19500&&n.synonyms>=7700&&n.antonyms>=4700&&n.collocations>=14000);
  let attempts=0;
  const retry=ZkLexicon.create(f=>{if(!attempts++)throw Error('temporary failure');return text(f)});
  assert.equal((await retry.get('排位赛')).examples.length,0);
  assert.equal((await retry.get('排位赛')).examples.length,2);
}
(async()=>{await audit(); await checkPlatform(false); await checkPlatform(true)})().catch(e=>{console.error(e);process.exitCode=1});

