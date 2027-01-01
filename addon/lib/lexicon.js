// Shared by the extension background script and the reader worker.
// A lookup reads just one bundled file. Neither the word nor the surrounding text leaves the device.
(function(root){
  'use strict';
  const unique=list=>[...new Set(list.filter(Boolean))];
  const normalize=p=>String(p||'').toLowerCase().normalize('NFC').replace(/[\s'’]/g,'');
  function create(read){
    const cache=new Map();
    function shard(key){
      if(!key)return Promise.resolve({});
      const i=key.codePointAt(0)%32;
      if(cache.has(i))return cache.get(i);
      const task=Promise.resolve().then(()=>read('lexicon/'+i+'.json')).then(JSON.parse).catch(()=>{
        cache.delete(i); return {};
      });
      cache.set(i,task);
      return task;
    }
    async function get(key,py,form,base,ctx){
      const file=await shard(key);
      const [defs,syn,ant,phrases,samples,custom]=Object.hasOwn(file,key)?file[key]:[[],[],[],[],[],''];
      const r=root.ZkRelations.get(key);
      // Keep the hand-checked pairs first. Never turn a related word or a negated phrase into an opposite.
      const synonyms=unique([...r.synonyms,...syn]).filter(x=>x!==key&&!r.antonyms.includes(x));
      const antonyms=unique([...r.antonyms,...ant]).filter(x=>x!==key&&!synonyms.includes(x));
      const candidates=form&&form!==key?defs.filter(d=>d[0]===form):defs;
      const pick=candidates.find(d=>normalize(d[1])===normalize(py)) ||
        (candidates.length===1||!py?candidates[0]:null);
      const [note,ex]=root.ZkModern.note(key).split('例：');
      const expl=note||custom||base||pick?.[2]||'';
      const source=!expl||note||custom||base?'':pick?.[3];
      const examples=[];
      const seen=new Set();
      for(const [s,id] of [[ex,'Z'],...samples]){
        if(!s||seen.has(s))continue;
        seen.add(s);
        examples.push({text:s,id});
        if(examples.length===2)break;
      }
      const actual=ctx?.sentence || ((ctx?.before||'')+(ctx?.form||key)+(ctx?.after||''));
      const context=examples.length<2 && actual.length>key.length+2 && actual.length<=120 &&
        !seen.has(actual) && actual.includes(ctx?.form||key) ? actual:'';
      return {expl,source,examples,context,synonyms,antonyms,phrases};
    }
    return {get};
  }
  root.ZkLexicon={create};
})(typeof self==='undefined'?globalThis:self);

