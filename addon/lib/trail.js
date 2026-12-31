// Each card is a sibling of the others so an overflowing parent never clips its children.
function ZkTrail({send, settings, getZh, L, reading, closeAll}) {
  const {el}=ZkRender, stack=[];
  let host, pending, target, ctrl=false;
  function control(down){
    ctrl=down;
    if(!down){
      const n=stack.findIndex(c=>c.auto && c.data.status===0);
      if(n>=0)trim(n);
    }else if(target?.anchor.isConnected && target.anchor.matches(':hover')){
      cancel();target.open(false);
    }
  }
  const current=()=>stack.at(-1);
  function cancel(){
    clearTimeout(pending?.timer);
    pending=null;
  }
  function trim(depth){
    cancel();
    for(const card of stack.splice(depth)){
      clearTimeout(card.timer);
      card.anchor.classList.remove('zk-open');
      card.anchor.setAttribute('aria-expanded','false');
      card.box.remove();
    }
  }
  function back(card=current()){
    if(!card)return cancel();
    const focus=card.box.contains(document.activeElement);
    trim(stack.indexOf(card));
    if(focus)card.anchor.focus({preventScroll:true});
  }

  // Prefer space below the link. Near an edge use the side with the least
  // overlap, keeping the immediate parent and the triggering link visible.
  function layout(){
    if(!stack.length)return;
    const seen=[stack[0].root.getBoundingClientRect()];
    for(const {box,anchor} of stack){
      const r=seen.at(-1), a=anchor.getBoundingClientRect();
      const w=box.offsetWidth,h=box.offsetHeight;
      let best=Infinity, left, top;
      for(const [x,y] of [[a.left-4,r.bottom+4],[a.left-4,r.top-h-4],
                          [r.right+4,a.top-4],[r.left-w-4,a.top-4]]){
        const l=Math.max(4,Math.min(x,innerWidth-w-4)), t=Math.max(4,Math.min(y,innerHeight-h-4));
        const area=b=>Math.max(0,Math.min(l+w,b.right)-Math.max(l,b.left))*
                      Math.max(0,Math.min(t+h,b.bottom)-Math.max(t,b.top));
        const cost=area(a)*100+area(r)*5+seen.reduce((n,b)=>n+area(b),0);
        if(cost<best){ best=cost;left=l;top=t; }
        if(!cost)break;
      }
      box.style.setProperty('left',left+'px','important');
      box.style.setProperty('top',top+'px','important');
      seen.push(box.getBoundingClientRect());
    }
  }

  function render(card){
    cancel();
    const nav=el('div','zk-nav');
    const prev=el('button','zk-back','‹ '+card.parent.form+'  ·  Esc');
    const close=el('button','zk-close','×');
    prev.type=close.type='button';
    close.setAttribute('aria-label',L('全部关闭','Close all'));
    prev.addEventListener('click',()=>back(card));
    close.addEventListener('click',closeAll);
    nav.append(prev,close);
    const body=ZkRender.build(card.data,{
      word:card.key,form:card.form,settings:settings(),status:card.data.status,
      nested:true,more:card.more,english:card.english,detail:card.detail,
      link:link(card),getZh:()=>getZh(card.key),onLate:layout
    });
    card.box.replaceChildren(nav,body);
    layout();
  }

  function link(parent){
    return (anchor,item,source)=>{
      const key=item.key||item.t, form=item.t;
      if(!key || key===parent.key)return;
      anchor.classList.add('zk-link');
      anchor.setAttribute('role','button');
      anchor.setAttribute('aria-expanded','false');
      anchor.tabIndex=0;
      function open(immediate,keyboard=false){
        const depth=parent.nested?stack.indexOf(parent)+1:0;
        if(!anchor.isConnected || (parent.nested && !depth))return;
        if(stack[depth]?.anchor===anchor){
          cancel();
          if(immediate){trim(depth+1);if(keyboard)current().box.querySelector('button').focus();}
          return;
        }
        if(pending?.anchor===anchor && !immediate)return;
        cancel();
        const req=pending={anchor,immediate};
        const lookup=async()=>{
          const trad=parent.trad || parent.key!==parent.form || form!==key;
          let data;
          try {data=await send({type:'lookupRelated',key,form,source,trad,skipKnown:!immediate&&!ctrl});}catch{}
          if(pending!==req)return;
          cancel();
          if(!data || !anchor.isConnected || (!immediate && !ctrl && data.status===0))return;
          trim(depth);
          if(!host){
            host=el('div','');
            host.id='zk-trail';
            host.addEventListener('click',e=>e.stopPropagation());
          }
          if(!host.isConnected)document.documentElement.append(host);
          const box=el('div','zk-child');
          box.setAttribute('role','group');
          box.setAttribute('aria-label',form);
          const card={parent,anchor,box,key,form,trad,auto:!immediate,data,info:Promise.resolve(data),nested:true,
                      root:parent.root||anchor.closest('#zk-tooltip,#zk-panel')};
          anchor.classList.add('zk-open');
          anchor.setAttribute('aria-expanded','true');
          stack.push(card);
          host.append(box);
          render(card);
          if(keyboard)box.querySelector('button').focus({preventScroll:true});
          card.timer=setTimeout(()=>reading.lookup(key).catch(()=>{}),600);
        };
        if(immediate)lookup();else req.timer=setTimeout(lookup,190);
      }
      // Require an actual mouse move so relayout under a stationary pointer
      // cannot open another level on its own.
      anchor.addEventListener('mousemove',e=>{
        ctrl=e.ctrlKey;
        if(target?.anchor===anchor)return;
        target={anchor,open};
        open(false);
      });
      anchor.addEventListener('mouseleave',()=>{if(target?.anchor===anchor)target=null;if(pending?.anchor===anchor && !pending.immediate)cancel()});
      anchor.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();open(true)});
      anchor.addEventListener('keydown',e=>{
        if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();open(true,true)}
      });
    };
  }
  async function detail(card,mode){
    const id=card.request={};
    const data=card.detail?.mode===mode?null:await send({type:'wordDetail',mode,key:card.key,
      form:card.form,syl:card.data.entries[0]?.syl}).catch(()=>null);
    if(current()!==card || card.request!==id)return;
    card.detail=data?{...data,mode}:null;
    render(card);
  }
  return {control,link,current,layout,back,detail,render,
    contains:n=>!!host?.contains(n),busy:()=>!!pending||!!stack.length,
    clear:()=>{target=null;trim(0)},destroy:()=>{target=null;trim(0);host?.remove();host=null}};
}
