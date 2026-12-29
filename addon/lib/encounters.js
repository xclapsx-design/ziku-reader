// Only inspect visible words after scrolling has paused on a site the reader enabled.
const ZkEncounters = ({send,near,blockNodes,getOccs,makeRange,isUnknown,active}) => {
  let cfg={}, timer, epoch=0, pending=false, seen=new WeakMap(), page='', stamped=0;
  const recent=new Map(), mined=new Set();
  const visible=()=>active() && window===window.top && document.visibilityState==='visible' && document.hasFocus();
  const on=()=>visible() && (cfg.stats||cfg.mine);
  function schedule(){
    if(!on()||timer)return;
    timer=setTimeout(()=>{timer=null;scan()},900);
  }
  function shifted(){
    clearTimeout(timer);timer=null;epoch++;schedule();
  }
  async function configure(){
    if(!active()||window!==window.top)return;
    const stamp=++stamped;
    const next=await send({type:'readingConfig'}).catch(()=>null);
    if(stamp!==stamped)return;
    cfg=next||{};shifted();
  }
  function start(){
    if(window!==window.top)return;
    window.addEventListener('scroll',shifted,true);
    window.addEventListener('resize',shifted);
    window.addEventListener('focus',shifted);
    document.addEventListener('visibilitychange',shifted);
    configure();
  }
  function stop(){
    cfg={};epoch++;stamped++;clearTimeout(timer);timer=null;
    window.removeEventListener('scroll',shifted,true);
    window.removeEventListener('resize',shifted);
    window.removeEventListener('focus',shifted);
    document.removeEventListener('visibilitychange',shifted);
  }
  function seenWord(o){
    if(!o.node.isConnected||o.node.parentElement.closest('nav,footer,[inert],[hidden],[aria-hidden="true"],[contenteditable],input,textarea,select,script,style,form,[role="textbox"]'))return false;
    try{
      const r=makeRange(o).getBoundingClientRect();
      if(!r.width||!r.height||r.bottom<0||r.top>=innerHeight||r.left>=innerWidth||r.right<0)return false;
      const el=o.node.parentElement;
      if(el.checkVisibility && !el.checkVisibility({opacityProperty:true,visibilityProperty:true}))return false;
      const x=Math.max(0,Math.min(innerWidth-1,r.left+r.width/2)),y=Math.max(0,Math.min(innerHeight-1,r.top+r.height/2));
      const hit=document.elementFromPoint(x,y);
      return !!hit&&(el.contains(hit)||o.endNode.parentElement.contains(hit)||hit.contains(el));
    }catch{return false}
  }
  function sentence(o){
    // Use the text run around the word. Never copy a whole document or a URL.
    const nodes=getOccs(o.node)?.nodes;
    if(!nodes)return '';
    const at=nodes.indexOf(o.node),end=nodes.indexOf(o.endNode);
    if(at<0||end<at)return '';
    let left=o.node.data.slice(Math.max(0,o.start-68),o.start),right=o.endNode.data.slice(o.end,o.end+68);
    for(let i=at-1;i>=0 && left.length<68;i--)left=nodes[i].data.slice(-68)+left;
    for(let i=end+1;i<nodes.length && right.length<68;i++)right+=nodes[i].data.slice(0,68);
    return left.split(/[。！？!?；;\n]/).at(-1)+o.form+(right.match(/^[^。！？!?；;\n]*[。！？!?]?/)?.[0]||'');
  }
  async function scan(){
    if(!on())return;
    if(pending){schedule();return}
    if(page!==location.href){page=location.href;seen=new WeakMap();mined.clear();recent.clear()}
    const stamp=epoch, flags=(cfg.stats?1:0)|(cfg.mine?2:0);
    pending=true;
    let counts=new Map(),sentences=[],at=performance.now();
    function flush(){
      if(stamp===epoch && on() && (counts.size||sentences.length))
        send({type:'reading',counts:[...counts],sentences}).catch(()=>{});
      counts=new Map();sentences=[];
    }
    try {
      for(const block of near) {
        for(const n of blockNodes.get(block)||[]){
          const occs=getOccs(n);if(!occs)continue;
          let done=seen.get(n);
          if(!done || done.text!==n.data){done={text:n.data,ids:new Map()};seen.set(n,done)}
          if(done.full===flags && done.length===occs.length && done.occs===occs)continue;
          let complete=true;
          for(const o of occs){
            if(o.node!==n)continue;
            const id=o.start+'-'+o.key;
            const prev=done.ids.get(id)||0;
            if((prev&flags)===flags)continue;
            if(performance.now()-at>6){
              flush();
              await new Promise(ok=>setTimeout(ok,30));at=performance.now();
              if(stamp!==epoch||!on())return;
            }
            if(!seenWord(o)){complete=false;continue}
            done.ids.set(id,prev|flags);
            if(cfg.stats && !(prev&1))counts.set(o.key,1+(counts.get(o.key)||0));
            if(cfg.mine && !(prev&2) && isUnknown(o.key)){
              const t=sentence(o);
              if(t && !mined.has(t)){sentences.push(t);mined.add(t);if(mined.size>1000)mined.delete(mined.values().next().value)}
            }
            if(counts.size>=200 || sentences.length>=40 || counts.get(o.key)>=400)flush();
          }
          if(complete){done.full=flags;done.length=occs.length;done.occs=occs}
        }
      }
      flush();
    }finally{pending=false}
  }
  async function lookup(key){
    if(!visible()||!cfg.stats)return;
    const now=Date.now();
    if(now-(recent.get(key)||0)<12000)return;
    recent.set(key,now);if(recent.size>500)recent.delete(recent.keys().next().value);
    return send({type:'reading',lookup:key}).catch(()=>null);
  }
  return {start,stop,configure,schedule,lookup};
};
