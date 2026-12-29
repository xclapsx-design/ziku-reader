// Browsing-derived data deliberately stays out of settings, backups and sync.
// One background writer for all tabs. Only opted-in, non-private top frames submit events.
const ZkStudy = (() => {
  'use strict';
  const empty=()=>({days:{},cards:[]});
  let db=empty(), sites={}, timer, writes=Promise.resolve(), lastPrune='';
  const dayOffset=n=>{
    const d=new Date();d.setDate(d.getDate()-n);
    return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  };
  const valid=w=>typeof w==='string' && /^\p{Script=Han}{1,16}$/u.test(w);
  function hostOf(tab) {
    if(!tab||tab.incognito)return '';
    try{const u=new URL(tab.url);return /^https?:$/.test(u.protocol)?u.hostname:''}catch{return ''}
  }
  function config(sender) {
    const host=hostOf(sender?.tab);
    if(!host || sender.frameId!==0 || !settings.enabled || settings.disabledSites.includes(host))return {};
    return Object.hasOwn(sites,host)?sites[host]:{};
  }
  async function init(){
    const state=await browser.storage.local.get(['studyLocal','studySites']);
    db=state.studyLocal||empty();sites=state.studySites||{};
    prune();schedule();
  }
  function prune(){
    const date=today(); if(lastPrune===date)return;
    lastPrune=date;
    const cutoff=dayOffset(29);
    for(const k of Object.keys(db.days))if(k<cutoff)delete db.days[k];
    db.cards=db.cards.filter(c=>c.date>=cutoff);
  }
  function flush(){
    clearTimeout(timer);timer=null;
    writes=writes.catch(()=>{}).then(()=>browser.storage.local.set({studyLocal:db}));
    return writes;
  }
  function schedule(){if(!timer)timer=setTimeout(flush,1800)}
  function day(){
    prune();
    return db.days[today()] ||= {words:{},chars:0,total:0,known:0,learned:{}};
  }
  function learned(key,from,to){
    if(from===to||!valid(key)||!Object.values(sites).some(s=>s.stats))return;
    if(to===KNOWN){day().learned[key]=1;schedule()}
  }
  function stats(key,days=30){
    prune();
    const r={seen:0,lookups:0,last:0,days:0};
    const since=dayOffset(days-1);
    for(const [date,d] of Object.entries(db.days)){
      if(date<since)continue;
      const a=d.words[key];if(!a)continue;
      r.seen+=a[0];r.lookups+=a[1];r.last=Math.max(r.last,a[2]);r.days++;
    }
    return r;
  }
  function tokens(text){
    return joinSingles(segmenter.segment(text)).map(([a,b,form,key])=>({a,b,form,key,st:statusOf(key)}));
  }
  function candidate(text){
    if(typeof text!=='string')return;
    text=text.trim();
    if(text.length<6||text.length>68||!/^([\p{Script=Han}，。！？、：；“”‘’（）…—\s,.!?]+)$/u.test(text))return;
    const list=tokens(text);if(list.length<3)return;
    const targets=list.filter(t=>t.st===UNKNOWN);
    const keys=new Set(targets.map(t=>t.key));if(!keys.size||keys.size>3)return;
    for(const key of keys){
      if(!valid(key))continue;
      const t=targets.find(t=>t.key===key);
      const extra=new Set(list.filter(w=>w.key!==key && w.st!==KNOWN).map(w=>w.key)).size;
      const score=100-30*extra-Math.abs(16-[...text].length)+(/[。！？!?]$/.test(text)?8:0);
      const card={key,form:t.form,before:text.slice(0,t.a),after:text.slice(t.b),sentence:text,extra,score,date:today()};
      const old=db.cards.find(c=>c.key===key);
      if(old && old.score>=score)continue;
      if(old)Object.assign(old,card);
      else db.cards.push(card);
    }
    if(db.cards.length>300)db.cards.sort((a,b)=>b.score-a.score).length=300;
  }
  function record(msg,sender) {
    const cfg=config(sender);if(!cfg.stats&&!cfg.mine)return null;
    if(cfg.stats) {
      const d=day(),now=Date.now();
      const bump=(key,n,lookups)=>{
        if(!valid(key)||!Number.isInteger(n)||n<0||n>500)return;
        const a=d.words[key] ||= [0,0,0];a[0]+=n;a[1]+=lookups;a[2]=now;
        d.total+=n;d.chars+=[...key].length*n;if(statusOf(key)===KNOWN)d.known+=n;
      };
      for(const [word,n] of (msg.counts||[]).slice(0,500))bump(word,n,0);
      if(msg.lookup)bump(msg.lookup,0,1);
    }
    if(cfg.mine)for(const text of (msg.sentences||[]).slice(0,60))candidate(text);
    schedule();
    return cfg.stats && valid(msg.lookup)?stats(msg.lookup):null;
  }
  function summary(days){
    prune();
    const dates=Array.from({length:days},(_,i)=>dayOffset(days-1-i));
    const timeline=[],words=new Map(),learned=new Set();
    let total=0,chars=0,known=0;
    for(const date of dates){
      const d=db.days[date];
      timeline.push({date,chars:d?.chars||0,known:history[date]?.known??null});
      if(!d)continue;
      total+=d.total;chars+=d.chars;known+=d.known;
      for(const [key,[count,times,last]] of Object.entries(d.words)){
        if(!words.has(key))words.set(key,{key,seen:0,lookups:0,last:0,days:0,status:statusOf(key)});
        const w=words.get(key);w.seen+=count;w.lookups+=times;w.days++;w.last=Math.max(w.last,last);
      }
    }
    for(const [date,d] of Object.entries(db.days))if(date>=dayOffset(6))
      for(const k of Object.keys(d.learned))if(statusOf(k)===KNOWN)learned.add(k);
    const all=[...words.values()], unknown=all.filter(w=>w.status===UNKNOWN);
    const score=w=>Math.log2(w.seen+1)+2*w.days+3*Math.log2(1+w.lookups);
    const enrich=w=>({...w, ...ZkInsights.detailsBrief(w.key)});
    const top=a=>a.slice(0,80).map(enrich);
    const review=top(all.filter(w=>w.status===KNOWN && w.lookups>=3).sort((a,b)=>b.lookups-a.lookups));
    const frequency=top([...unknown].sort((a,b)=>b.seen-a.seen));
    const priority=top(all.filter(w=>w.status!==KNOWN).sort((a,b)=>score(b)-score(a)));
    const cards=db.cards.filter(c=>c.date>=dates[0]&&statusOf(c.key)!==KNOWN).map(c=>{
      const extra=new Set(tokens(c.sentence).filter(w=>w.key!==c.key&&w.st!==KNOWN).map(w=>w.key)).size;
      return {...c,extra,...ZkInsights.detailsBrief(c.key,c.before,c.after)};
    }).sort((a,b)=>a.extra-b.extra||b.score-a.score);
    timeline.at(-1).known=computeStats().known;
    return {total,chars,known,unique:all.filter(w=>w.seen).length,unknown:unknown.length,learned:learned.size,
      timeline,priority,frequency,review,cards,sites:Object.keys(sites).sort()};
  }
  async function handle(msg,sender){
    if(msg.type==='reading')return record(msg,sender);
    if(msg.type==='readingConfig')return config(sender);
    // Aggregated history and saved contexts are only for the extension's own pages.
    if(!sender.url?.startsWith(browser.runtime.getURL('')))return null;
    switch(msg.type) {
      case 'studyReport': await loadDict();return summary([1,7,30].includes(msg.days)?msg.days:7);
      case 'studyOff': delete sites[msg.host];await browser.storage.local.set({studySites:sites});return true;
      case 'studySet': {
        const tab=await browser.tabs.get(msg.tabId),host=hostOf(tab);
        if(!host||host!==msg.host)return false;
        if(msg.stats||msg.mine)sites={...sites,[host]:{stats:!!msg.stats,mine:!!msg.mine}};
        else delete sites[host];
        await browser.storage.local.set({studySites:sites});return true;
      }
      case 'studyClear': db=empty();await flush();return true;
      case 'studyDismiss':db.cards=db.cards.filter(c=>c.key!==msg.key);await flush();return true;
      case 'studyExport':{
        const rows=[];
        for(const key of [...new Set(msg.keys)].slice(0,300)){
          const c=db.cards.find(x=>x.key===key);if(!c)continue;
          const info=await lookup(key,c),e=info.entries[0];
          rows.push([c.form,e?.pinyin||'',e?.defs||'',c.sentence]);
        }
        return rows;
      }
    }
  }
  return {init,config,handle,stats,learned};
})();

// Only an explicit playback gesture may request a recording. No page URL or sentence is sent.
const ZkVoice=(()=>{
  let current=null,serial=0;
  const cache=new Map();
  async function recording(word,region){
    const id=region+word;if(cache.has(id))return cache.get(id);
    let url;
    if(region==='TW'){
      const j=await fetchMoe(toTrad(word));
      const h=j?.heteronyms?.find(x=>x.audio_id||x.audioId||x.audio);
      const code=h?.audio_id||h?.audioId||h?.audio;
      if(!/^[A-Za-z0-9_-]{1,32}$/.test(String(code||'')))return null;
      url='https://r2-assets.moedict.tw/audio/a/'+code+'.mp3';
    }else url='https://raw.githubusercontent.com/hugolpz/audio-cmn/master/64k/hsk/cmn-'+encodeURIComponent(word)+'.mp3';
    const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(4500)});
    if(!r.ok)return null;
    const blob=await r.blob();if(!blob.size||blob.size>1500000)return null;
    if(cache.size>=36)cache.delete(cache.keys().next().value);
    cache.set(id,blob);return blob;
  }
  async function speak(msg,sender){
    const request=++serial;
    if(current){current.pause();current=null}
    if(!settings.studyRecordings||sender.tab?.incognito||!/^\p{Script=Han}{1,12}$/u.test(msg.word))return 'device';
    try{
      await loadDict();
      if(!dict.has(msg.word))return 'device';
      const b=await recording(msg.word,msg.region);
      if(serial!==request)return 'cancel';
      if(!b)return 'device';
      const url=URL.createObjectURL(b),player=current=new Audio(url);
      try{await player.play()}finally{URL.revokeObjectURL(url)}
      return 'recording';
    }catch{return serial===request?'device':'cancel'}
  }
  return {speak};
})();
