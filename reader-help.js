/* global ZkTutor */
const ZkReaderHelp = (() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const element = (tag, text) => Object.assign(document.createElement(tag), {textContent:text});
  function mount({current,call,cancelTap,toast,setPinyin}) {
    const T=ZkTutor, content=$('content'), panel=$('tutor'), body=$('tutorBody');
    const launcher=$('readAI'), chip=$('selectionAI'), hint=$('pickHint');
    const status=$('tutorStatus'), prompt=$('tutorQuestion');
    const prefs=$('aiPrefs'), withPrior=$('priorText'), withHints=$('wordHints');
    const modes=[...$('tutorModes').children];
    const labelOf=mode=>modes.find(b=>b.dataset.mode===mode)?.textContent;
    const keyName='ziku.reader.openrouter';
    let key='', authorization, channel, pending, focus, rows, turns=[], last, picked, frame;
    let timestamp=0, lastGloss=0;
    try {
      key=sessionStorage.getItem(keyName)||'';
      withPrior.checked=localStorage.getItem('ziku.prior')!=='off';
      withHints.checked=localStorage.getItem('ziku.hints')!=='off';
    } catch (_) { /* storage is optional */ }

    const picking=()=>content.classList.contains('picking');
    function toggle(on) {
      cancelTap();
      content.classList.toggle('picking',on);
      launcher.setAttribute('aria-pressed',String(on));
      hint.hidden=!on;
    }
    function clear() {
      chip.hidden=true;
      picked=null;
      const sel=window.getSelection();
      if (sel?.anchorNode && content.contains(sel.anchorNode)) sel.removeAllRanges();
    }
    function reset() {
      cancelTap();
      launcher.hidden=true;
      if (panel.open) close();
      clear();toggle(false);
    }
    function dismiss() {
      if(panel.open) {close();return true;}
      if(picking()||picked) {clear();toggle(false);return true;}
      return false;
    }
    launcher.onclick=()=>{ if(!dismiss()) toggle(true); };
    hint.querySelector('button').onclick=dismiss;
    document.addEventListener('keydown',e=>{
      if(e.key==='Escape' && !panel.open && dismiss()) e.preventDefault();
    });
    const para=node=>(node?.nodeType===1 ? node : node?.parentElement)?.closest('#content p[data-i]');
    function offset(p,node,index) {
      const r=document.createRange();
      r.selectNodeContents(p); r.setEnd(node,index); return r.toString().length;
    }
    function selected() {
      const s=window.getSelection();
      if(!s?.rangeCount || s.isCollapsed) return null;
      const r=s.getRangeAt(0);
      const a=para(r.startContainer), b=para(r.endContainer);
      if(!a||!b) return null;
      const {book,ch}=current();
      return T.selection(book.chapters,ch,+a.dataset.i,offset(a,r.startContainer,r.startOffset),
        +b.dataset.i,offset(b,r.endContainer,r.endOffset));
    }
    function reposition() {
      frame=null;
      if(launcher.hidden || panel.open) return;
      try {picked=selected();} catch(e) {picked=null;toast(e.message);}
      chip.hidden=!picked;
      hint.hidden=!picking() || !!picked;
      if(!picked)return;
      cancelTap();
      const r=window.getSelection().getRangeAt(0).getBoundingClientRect();
      const top=r.bottom+54<innerHeight?r.bottom+6:r.top-52;
      chip.style.left=Math.max(6,Math.min(innerWidth-chip.offsetWidth-6,r.left+r.width/2-chip.offsetWidth/2))+'px';
      chip.style.top=Math.max(60,Math.min(innerHeight-52,top))+'px';
    }
    function queue() {if(!frame) frame=requestAnimationFrame(reposition);}
    document.addEventListener('selectionchange',queue);
    window.addEventListener('scroll',()=>{if(picked)queue();},{passive:true});
    window.addEventListener('resize',queue);
    chip.onpointerdown=e=>e.preventDefault();
    chip.onclick=()=>{ if(picked)open(picked); };

    function clicked(e) {
      const p=para(e.target);
      if(!p || launcher.hidden) return false;
      const sel=window.getSelection();
      if(sel && !sel.isCollapsed && (para(sel.anchorNode)||para(sel.focusNode))) {
        cancelTap();queue();return true;
      }
      if(!picking()) return false;
      const {book,ch}=current(), i=+p.dataset.i, line=book.chapters[ch].paras[i];
      let at=e.target.closest('.w')?._a;
      if(at==null) {
        const c=document.caretPositionFromPoint?.(e.clientX,e.clientY);
        const r=!c && document.caretRangeFromPoint?.(e.clientX,e.clientY);
        const n=c?.offsetNode||r?.startContainer;
        if(n && p.contains(n)) at=offset(p,n,c?.offset??r.startOffset);
      }
      const [a,b]=T.sentence(line,at||0);
      try {open(T.selection(book.chapters,ch,i,a,i,b));} catch(err) {toast(err.message);}
      return true;
    }
    function highlight(f) {
      if(!window.CSS?.highlights || !window.Highlight) return;
      const range=new Range();
      for(const [i,pos,fn] of [[f.a,f.start,'setStart'],[f.b,f.end,'setEnd']]){
        const p=content.querySelector('p[data-i="'+i+'"]');
        if(!p) return;
        const walk=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);
        let n,prev=0;
        while((n=walk.nextNode())) {
          if(prev+n.length>=pos) {range[fn](n,pos-prev);break;}
          prev+=n.length;
        }
        if(!n)return;
      }
      CSS.highlights.set('ziku-choice',new Highlight(range));
    }

    function close(){
      stop();finishAuth();
      panel.close();window.CSS?.highlights?.delete('ziku-choice');
      focus=rows=last=null;turns=[];lastGloss++;
      $('turns').replaceChildren();$('localLines').replaceChildren();
      $('quotation').textContent=$('localGloss').textContent=prompt.value=status.textContent='';
      launcher.focus({preventScroll:true});
    }
    panel.oncancel=e=>{e.preventDefault();close();};
    panel.onclick=e=>{
      if(e.target!==panel) return;
      const b=panel.getBoundingClientRect();
      if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom) close();
    };
    $('tutorClose').onclick=close;
    $('selectAgain').onclick=()=>{close();toggle(true);};
    $('expandPick').onclick=()=>{
      const {book,ch}=current();
      try {open(T.selection(book.chapters,ch,focus.a,0,focus.b,book.chapters[ch].paras[focus.b].length));}
      catch(e){status.textContent=e.message;}
    };
    function open(f) {
      if(!f)return;
      stop();clear();toggle(false);finishAuth();
      focus=f;
      rows=call('segment',{paras:[f.text]}).then(v=>v[0]).catch(()=>[]);
      $('quotation').textContent=f.text;
      $('quotation').scrollTop=0;
      $('tutorScope').textContent='选文 · '+[...f.text].length+' 字';
      $('expandPick').hidden=f.start===0 && f.end===current().book.chapters[f.ch].paras[f.b].length;
      prefs.open=$('localRead').open=false;
      $('aiConnect').hidden=true;
      prompt.value='';resetTurns();
      $('localGloss').textContent='';$('localLines').replaceChildren();
      lastGloss++;
      highlight(f);
      if(!panel.open) panel.showModal();
      body.scrollTop=0;
      rows.then(items=>{if(focus===f) drawLocal(f.text,items);});
    }
    function drawLocal(text,items) {
      const box=$('localLines');
      let line=element('p',''), at=0;
      function plain(t) {
        for(const chunk of t.split(/(?<=[，。！？；!?…\n])/u)) {
          line.append(chunk);
          if(/[，。！？；!?…\n]$/u.test(chunk)) {
            box.append(line);line=element('p','');
          }
        }
      }
      for(const [a,b,k,s] of items) {
        plain(text.slice(at,a));at=b;
        const w=text.slice(a,b);
        if(!/\p{Script=Han}/u.test(w)) {plain(w);continue;}
        const btn=element('button',w);btn.dataset.st=s;
        btn.onclick=async()=>{
          const n=++lastGloss, gloss=$('localGloss');
          gloss.textContent=w+'…';
          const item=await call('lookup',{key:k}).catch(()=>null);
          if(n!==lastGloss)return;
          const py=element('span',''),entry=item?.entries?.[0];
          setPinyin(py,entry?.pinyin||'');
          gloss.replaceChildren(w+' ',py,' '+(entry?.defs||'暂无释义'));
        };
        line.append(btn);
      }
      plain(text.slice(at));if(line.childNodes.length) box.append(line);
    }
    function updateSettings() {
      $('providerTitle').textContent='AI 设置与隐私 · '+(key?'已连接 OpenRouter':'未连接');
      $('unlinkAI').hidden=!key;
      $('scopeNote').textContent='点解读或提问时，OpenRouter 和模型提供方会收到选文'+
        (withPrior.checked?'、相应前文':'')+(withHints.checked?'、选文词汇标记':'')+'。追问还会带上最近三轮对话。';
      for(const b of modes) {
        b.disabled=b.dataset.mode==='recap' && !withPrior.checked;
        b.title=b.disabled?'请先打开“参考前文”':b.dataset.mode==='person'?'选中人名，查找之前的出场片段':'';
        b.setAttribute('aria-pressed',String(b.dataset.mode===last?.mode));
      }
    }
    function resetTurns() {
      stop();turns=[];last=null;
      $('turns').replaceChildren();status.textContent='';
      $('retryTutor').hidden=true;updateSettings();
    }
    for(const [field,name] of [[withPrior,'prior'],[withHints,'hints']]) field.onchange=()=>{
      try {localStorage.setItem('ziku.'+name,field.checked?'on':'off');}catch(_){}
      resetTurns();
    };
    function saveKey(value) {
      key=value;
      try { if(key) sessionStorage.setItem(keyName,key); else sessionStorage.removeItem(keyName); }catch(_){}
      updateSettings();
    }
    $('unlinkAI').onclick=()=>{
      resetTurns();saveKey('');finishAuth();
      status.textContent='已断开连接。可在 OpenRouter 撤销密钥。';
    };
    function finishAuth(){
      timestamp++;channel?.close();channel=null;authorization=null;
      $('aiCode').value='';$('pasteCode').hidden=true;$('aiConnect').hidden=true;
      $('loginAI').removeAttribute('href');
    }
    async function connect(){
      if(authorization && Date.now()<authorization.until) {
        $('aiConnect').scrollIntoView({block:'nearest'});return;
      }
      finishAuth();
      const run=timestamp;
      try {
        const auth=await T.authorize();
        if(timestamp!==run || !panel.open)return;
        authorization={...auth,until:Date.now()+600000};
        $('loginAI').href=auth.href;
        $('aiConnect').hidden=false;
        $('aiConnect').scrollIntoView({block:'nearest'});
      } catch(_) {status.textContent='请用安全连接打开字库，或复制提问。';}
    }
    $('loginAI').onclick=e=>{
      if(!authorization || Date.now()>authorization.until){e.preventDefault();connect();return;}
      $('pasteCode').hidden=false;
      if(!('BroadcastChannel' in window)) return;
      channel?.close();
      channel=new BroadcastChannel('ziku-ai-'+authorization.state);
      channel.onmessage=evt=>{
        if(!authorization || evt.data?.state!==authorization.state || !evt.data.code)return;
        channel.postMessage('received');
        exchange(evt.data.code);
      };
    };
    $('pasteCode').onsubmit=e=>{e.preventDefault();exchange($('aiCode').value.trim());};
    async function exchange(code){
      if(!authorization || !code || typeof code!=='string' || code.length>1024) return;
      if(Date.now()>authorization.until){status.textContent='授权码已过期，请重新授权。';connect();return;}
      const {verifier}=authorization;
      finishAuth();
      const run=timestamp;
      status.textContent='正在连接…';
      try {
        const result=await T.exchange(code,verifier,AbortSignal.timeout(20000));
        if(run!==timestamp)return;
        saveKey(result);
        status.textContent='已连接。点击解读或提问开始。';
        body.scrollTop=0;
      }catch(_){
        if(run!==timestamp)return;
        status.textContent='连接失败，请重新授权。';
        connect();
      }
    }
    function stop(){
      if(pending){clearTimeout(pending.timer);pending.abort();pending=null;}
      $('stopTutor').hidden=true;prompt.disabled=false;$('askTutor').querySelector('button').disabled=false;
    }
    $('stopTutor').onclick=()=>{stop();status.textContent='已停止';$('retryTutor').hidden=false;};
    function prepare(mode,question) {
      const scope=mode==='ask' ? (turns.at(-1)?.scope||'easy') : mode;
      const ctx=T.context(current().book.chapters,focus,scope,withPrior.checked);
      return {scope,ctx,mode,question,label:labelOf(mode)||question};
    }
    async function payload(req) {
      const f=focus;
      const hints=withHints.checked ? T.bands(f.text,await rows) : null;
      return T.messages(f,req.ctx,hints,req.mode,req.question,turns);
    }
    async function ask(mode,question='') {
      if(!focus || (mode==='ask'&&!question) || (mode==='recap'&&!withPrior.checked))return;
      stop();$('retryTutor').hidden=true;
      const req=last=prepare(mode,question);
      updateSettings();
      if(!key){
        status.textContent='先连接 AI，或复制提问到常用的聊天工具。';
        await connect();return;
      }
      const task=pending=new AbortController();
      task.timer=setTimeout(()=>task.abort(),60000);
      prompt.disabled=true;$('askTutor').querySelector('button').disabled=true;
      $('stopTutor').hidden=false;
      status.textContent='正在解读 · '+req.ctx.scope+'…';
      status.scrollIntoView({block:'nearest'});
      try {
        const messages=await payload(req);
        if(pending!==task)return;
        const result=await T.answer(key,messages,task.signal);
        if(pending!==task)return;
        const card=element('article','');
        card.append(element('b',req.label),element('p',result));
        $('turns').append(card);
        turns.push({label:req.label,answer:result,scope:req.scope});
        if(turns.length>12){turns.shift();$('turns').firstChild.remove();}
        if(mode==='ask')prompt.value='';
        status.textContent='';
        card.scrollIntoView({block:'nearest'});
      }catch(e){
        if(pending!==task)return;
        if(e.code===401)saveKey('');
        status.textContent=task.signal.aborted?'请求超时，请重试。':e instanceof TypeError?'联网失败。可使用逐句读或复制提问。':e.message;
        $('retryTutor').hidden=false;
        status.scrollIntoView({block:'nearest'});
      }finally{if(pending===task)stop();}
    }
    for(const b of modes)b.onclick=()=>ask(b.dataset.mode);
    $('askTutor').onsubmit=e=>{e.preventDefault();ask('ask',prompt.value.trim());};
    $('retryTutor').onclick=()=>{if(last)ask(last.mode,last.question);};
    $('copyTutor').onclick=async()=>{
      const question=prompt.value.trim();
      const req=question ? prepare('ask',question) : last || prepare('easy','');
      const f=focus;
      try {
        const msgs=await payload(req);
        if(f!==focus)return;
        await navigator.clipboard.writeText(msgs.map(m=>m.content).join('\n\n'));
        status.textContent='提问已复制，可以粘贴到聊天工具。';
      }catch(_){status.textContent='无法复制，请检查剪贴板权限。';}
      status.scrollIntoView({block:'nearest'});
    };
    return {clicked,dismiss,reset,ready(){launcher.hidden=false;}};
  }
  return {mount};
})();
