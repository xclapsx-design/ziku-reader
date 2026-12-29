// Timed player lines are separate from the joined sentences used in the watch log.
(function(root){
  'use strict';
  const zh = code => /^(?:zh|cmn|yue)(?:-|$)/i.test(code || '');
  const han = text => /[\u3400-\u9fff\uf900-\ufaff]/.test(text);
  function select(tracks, preferred) {
    if (!Array.isArray(tracks)) return {};
    const score = t => t.languageCode===preferred ? -5 :
      (t.kind==='asr'?5:0)+(/^(zh-(?:Hans|CN|SG)|zh|cmn)$/i.test(t.languageCode)?0:1);
    return {chinese:tracks.filter(t=>zh(t.languageCode)).sort((a,b)=>score(a)-score(b))[0],
      english:tracks.find(t=>/^en\b/i.test(t.languageCode)&&t.kind!=='asr')||tracks.find(t=>/^en\b/i.test(t.languageCode))};
  }
  function parse(body,english=false) {
    const cues=[];
    function push(ms,dur,text,append){
      text=text.replace(/\s+/g,' ').trim().slice(0,800);
      if(!text||!Number.isFinite(ms)||ms<0)return;
      let prev=cues.at(-1);
      if(append&&prev&&ms-prev.start<5000&&prev.text.length<100){
        prev.text+=(english?' ':'')+text;prev.end=Math.max(prev.end,ms+(dur||1500));return;
      }
      if(!english&&!han(text)&&!/^\d/.test(text))return;
      if(prev&&prev.text===text&&ms<=prev.end+150){prev.end=Math.max(prev.end,ms+(dur||1500));return}
      cues.push({start:ms,end:ms+(dur>0?dur:4000),text});
    }
    if(!body)return cues;
    try {
      if(body.trim().startsWith('{')){
        for(const ev of JSON.parse(body).events||[]){
          if(ev.segs)push(+ev.tStartMs||0,+ev.dDurationMs,ev.segs.map(s=>s.utf8||'').join(''),ev.aAppend);
        }
      }else if(body.trim().startsWith('<')){
        const xml=new DOMParser().parseFromString(body,'application/xml');
        for(const n of xml.querySelectorAll('text[start],p[t]')){
          const sec=n.hasAttribute('start');
          push(+n.getAttribute(sec?'start':'t')*(sec?1000:1),+n.getAttribute(sec?'dur':'d')*(sec?1000:1),n.textContent,false);
        }
      }
    }catch(_){return []}
    cues.sort((a,b)=>a.start-b.start);
    for(let i=1;i<cues.length;i++)cues[i-1].end=Math.min(cues[i-1].end,cues[i].start);
    return cues.filter(c=>c.end>c.start);
  }
  function index(cues,time){
    let l=0,r=cues.length;
    while(l<r){const mid=(l+r)>>1;if(cues[mid].start<=time)l=mid+1;else r=mid}
    return l>0&&time<cues[l-1].end?l-1:-1;
  }
  function pair(cues,en){
    let j=0;
    for(const line of cues){
      while(j<en.length&&en[j].end<=line.start)j++;
      let parts=[];
      for(let k=j;k<en.length&&en[k].start<line.end;k++){
        const e=en[k],overlap=Math.min(e.end,line.end)-Math.max(e.start,line.start);
        if(overlap>=Math.min(line.end-line.start,e.end-e.start)*.32)parts.push(e.text);
      }
      line.en=parts.join(' ');
    }
    return cues;
  }
  root.ZkYtCues={zh,han,select,parse,index,pair};
  if(typeof module!=='undefined')module.exports=root.ZkYtCues;
})(typeof self!=='undefined'?self:globalThis);
