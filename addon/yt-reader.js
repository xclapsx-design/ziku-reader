// Inline subtitle study on the existing YouTube watch page. No external frame,
// separate player, or second word database. DOM text is always treated as text.
self.ZkYoutubeReader = function(options){
  'use strict';
  const {id,host,video,send,retry}=options;
  const C=ZkYtCues, api=browser.storage.local;
  const abort=new AbortController();
  const listen=(el,name,cb,cap=false)=>el.addEventListener(name,cb,{signal:abort.signal,capture:cap});
  const node=(tag,cls='',text='')=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text)el.textContent=text;return el};
  const paths={save:'M6 3h12v18l-6-4-6 4Z',next:'M8 5l7 7-7 7',prev:'M16 5l-7 7 7 7',
    close:'M6 6l12 12M6 18 18 6',loop:'M4 12V8h16l-4-4m4 8v4H4l4 4',
    replay:'M4 4v6h6M4.5 9A8 8 0 1 1 5 16',plus:'M5 12h14M12 5v14',
    sound:'M11 4 5.5 9H2v6h3.5l5.5 5Z M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
    search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
    book:'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5Q16 3 12 6v14'};
  function btn(label,title,fn,cls='',symbol){
    const b=node('button',cls); b.type='button';b.title=title||label;b.setAttribute('aria-label',title||label);
    if(symbol){
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      for(const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round'}))svg.setAttribute(k,v);
      const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',paths[symbol]);svg.append(path);b.append(svg);
    }
    b.append(label);b.onclick=e=>{e.preventDefault();e.stopPropagation();if(!dead)fn(e)};return b;
  }
  function shadow(name){
    const el=node('div');el.dataset.zk=name;
    const root=el.attachShadow({mode:'closed'});
    root.append(node('style','',ZkYtStyle));
    for(const k of ['mousedown','mouseup','pointerdown','touchstart','click','dblclick','keydown','keyup','wheel'])
      root.addEventListener(k,e=>{if(e.target!==root)e.stopPropagation()});
    return {el,root};
  }
  const player=shadow('player'),controls=shadow('controls'),rail=shadow('transcript');
  let config=null,dead=false,mounted=false,lang='',raw=[],current=null,live=null,feedMode=false,enableCC=null;
  let prefs={py:false,en:true,auto:true,off:false,open:true},ignore=new Set(),saved=[],pending=false;
  let looping=false,autoPause=false,tab='text',reading=false,hover=0,exit=0,delay=0,snap=0,renderId=0,lookupId=0;
  let selected=null,trail=[],oldCaption=null,oldStyle=null,lastAd=false,liveTag='',lastText='',lastCheck=0;
  const state=new Map(),rows=new Map(),fmt=ms=>{const n=Math.floor(ms/1000);return (n>=3600?Math.floor(n/3600)+':':'')+String(Math.floor(n/60)%60).padStart(2,'0')+':'+String(n%60).padStart(2,'0')};
  const enabled=()=>!!config&&!dead&&config.enabled!==false&&!config.disabledSites?.includes(location.hostname);
  const compact=()=>!!config?.ytSubtitlesOnly;
  const active=()=>enabled()&&(!prefs.off||compact());
  const ad=()=>host.classList.contains('ad-showing')||host.classList.contains('ad-interrupting');
  const gap=()=>node('span','gap');
  const title=()=>document.title.replace(/ - YouTube$/,'');
  const link=l=>'https://www.youtube.com/watch?v='+id+'&t='+Math.floor(l.start/1000)+'s';
  const box=node('div','caption'),han=node('div','han'),en=node('div','en'),toast=node('div','notice');
  const card=node('div','card'),bar=node('div','bar'),panel=node('div','panel'),tabs=node('div','tabs');
  const list=node('div','rows'),bottom=node('div','bottom'),search=node('div','search'),query=node('input');
  const modal=node('div','reader');
  box.append(han,en);box.hidden=toast.hidden=search.hidden=modal.hidden=card.hidden=true;
  card.setAttribute('popover','manual');modal.setAttribute('popover','manual');
  player.root.append(box,toast,card);controls.root.append(bar);rail.root.append(panel,modal);
  panel.append(tabs,search,list,bottom);
  query.type='search';query.placeholder='Find in subtitles';query.setAttribute('aria-label',query.placeholder);
  query.oninput=()=>{close();draw()};search.append(query,btn('','Close search',toggleSearch,'icon','close'));
  const tip=s=>{if(dead)return;toast.textContent=s;toast.hidden=false;clearTimeout(delay);delay=setTimeout(()=>toast.hidden=true,2200)};
  const mark=(b,on)=>{b.classList.toggle('on',!!on);b.setAttribute('aria-pressed',String(!!on));return b};
  const persist=()=>api.set({ytReaderPrefs:prefs}).catch(()=>tip('Could not save reader preferences'));
  const has=(l,k)=>saved.some(x=>x.ms===l.start&&x.sentence===l.text&&(k===undefined||k===x.key));
  async function reloadSaved(){
    saved=await send({type:'captionSaved',id})||[];
    if(!dead&&mounted){for(const [l,r] of rows)r.querySelector('.mark')?.classList.toggle('marked',has(l));if(tab==='saved')draw();toolbar()}
  }
  Promise.all([send({type:'captionSettings'}),api.get(['ytReaderPrefs','ytReaderIgnored'])]).then(([data,local])=>{
    if(dead)return;prefs={...prefs,...local.ytReaderPrefs};ignore=new Set(local.ytReaderIgnored||[]);
    config=data?.settings||null;
  }).catch(()=>{});
  function storage(changes,area){
    if(area!=='local'||dead)return;
    if(changes.settings){
      const wasCompact=compact(),wasActive=active();
      config={...config,ytSubtitlesOnly:false,...changes.settings.newValue};
      if(wasCompact!==compact()){
        close();
        if(compact()){
          looping=autoPause=false;
          if(reading)readMode(false);
        }
        if(!wasActive&&active()){lastText='';retry()}
      }
      if(!enabled())unmount();else{if(!mounted&&raw.length)mount();refresh()}
    }
    if(changes.saved&&mounted)reloadSaved();
    if(changes.ytReaderIgnored){ignore=new Set(changes.ytReaderIgnored.newValue||[]);paint()}
  }
  function message(m){
    if(m.type==='statusChanged'){state.set(m.key,m.status);paint()}
    if((m.type==='refreshAll'||m.type==='rescan')&&mounted){
      for(const l of raw){delete l.words;delete l.loading}state.clear();close();refresh();
    }
  }
  browser.storage.onChanged.addListener(storage);
  browser.runtime.onMessage.addListener(message);
  function anchors(){
    const watch=host.closest('ytd-watch-flexy,ytm-watch,ytd-watch-grid')||document;
    const below=watch.querySelector('#below')||watch.querySelector('#primary-inner')||host.parentElement?.parentElement;
    const side=watch.querySelector('#secondary-inner')||watch.querySelector('#secondary');
    return {watch,below,side};
  }
  function place(){
    if(dead||!mounted)return;
    if(player.el.parentNode!==host)host.append(player.el);
    if(compact()){
      // Remove the hosts too so YouTube gets all the space back in both layouts.
      controls.el.remove();rail.el.remove();return;
    }
    const {watch,below,side}=anchors();
    if(!below)return;
    if(controls.el.parentNode!==below){
      if(below.id==='below')below.prepend(controls.el);
      else {const anchor=[...below.children].find(e=>e.contains(host));if(anchor)anchor.after(controls.el);else below.prepend(controls.el)}
    }
    const useSide=side&&innerWidth>=1000&&side.getBoundingClientRect().width>=290&&!watch.hasAttribute?.('theater');
    if(useSide){if(rail.el.parentNode!==side)side.prepend(rail.el)}
    else if(controls.el.nextElementSibling!==rail.el)controls.el.after(rail.el);
    if(!reading)panel.style.height=useSide?Math.max(365,Math.min(innerHeight-100,host.clientHeight+bar.offsetHeight+12))+'px':'min(62vh,620px)';
  }
  function mount(){
    if(mounted||!enabled())return;
    mounted=true;place();toolbar();reloadSaved();refresh();
  }
  function unmount(){
    close();if(reading)readMode(false);restore();mounted=false;
    for(const x of [controls,player,rail])x.el.remove();
  }
  function dispose(){
    dead=true;unmount();abort.abort();browser.runtime.onMessage.removeListener(message);browser.storage.onChanged.removeListener(storage);
    clearTimeout(delay);clearTimeout(snap);renderId++;observer.disconnect();
    for(const action of clicks.values())clearTimeout(action.timer);
    clicks.clear();
  }
  function restore(){
    if(oldCaption){if(oldCaption.style.getPropertyValue('opacity')==='0'){
      if(oldStyle.value)oldCaption.style.setProperty('opacity',oldStyle.value,oldStyle.priority);
      else oldCaption.style.removeProperty('opacity');
    }oldCaption=null}
  }
  function native(){return host.querySelector('.ytp-caption-window-container')||host.querySelector('.caption-window')}
  function cover(){
    const n=native();
    if(!active()||!mounted||box.hidden||ad()||!n){restore();return}
    if(n===oldCaption)return;restore();oldCaption=n;
    oldStyle={value:n.style.getPropertyValue('opacity'),priority:n.style.getPropertyPriority('opacity')};
    n.style.setProperty('opacity','0','important');
  }
  function langOf(t){return t?.translationLanguage?.languageCode||t?.languageCode||''}
  // Some streams only expose the current native line. Mirror that line directly
  // and build a running transcript in memory. No network requests from this path.
  function mirror(){
    if(!active()||(!feedMode&&raw.length)||ad()||!host.isConnected)return;
    const n=native(),text=n?[...n.querySelectorAll('.ytp-caption-segment')].map(e=>e.textContent).join('').replace(/\s+/g,' ').trim().slice(0,800):'';
    const time=Math.round(video.currentTime*1000);
    if(text===lastText&&(!live||Math.abs(time-live.start)<15000))return;
    lastText=text;
    if(!text||!C.han(text)||liveTag&&!C.zh(liveTag)||!liveTag&&/[\u3040-\u30ff\uac00-\ud7af]/.test(text)){
      if(live){live.end=Math.max(live.start+150,time);live=null;display(null)}
      return;
    }
    if(live)live.end=Math.max(live.start+150,time);
    feedMode=true;
    const found=raw.find(l=>l.text===text&&Math.abs(l.start-time)<900);
    if(found)live=found;
    else{
      live={start:time,end:time+4000,text};
      raw.push(live);raw.sort((a,b)=>a.start-b.start);if(raw.length>1500)raw.shift();
    }
    mount();display(live);draw();
  }
  const observer=new MutationObserver(()=>{clearTimeout(snap);snap=setTimeout(mirror,60)});
  let target=null;
  function check(track,hasTrack=false){
    if(!enabled())return;
    if(liveTag!==langOf(track)){lastText='';liveTag=langOf(track)}
    if(mounted)place();
    const n=native();
    if(n!==target){observer.disconnect();target=n;if(n)observer.observe(n,{childList:true,subtree:true,characterData:true})}
    if(!feedMode&&raw.length){sync();return}
    if(prefs.off&&!mounted&&(C.zh(liveTag)||hasTrack))mount();
    if(ad()){box.hidden=true;restore();lastText='';return}
    mirror();
  }
  function install(cues,code){
    if(dead||!enabled()||!cues.length)return;
    close();raw=cues;feedMode=false;live=null;current=null;lang=code;enableCC=null;mount();refresh();sync();
  }
  function available(code,run){
    if(dead||!enabled())return;
    lang=code;enableCC=run;mount();toolbar()
  }
  function translate(cues,english){if(dead||raw!==cues)return;C.pair(cues,english);refresh()}
  async function prepare(batch){
    const waiting=[],need=[];
    for(const l of batch){if(l.loading)waiting.push(l.loading);else if(!l.words)need.push(l)}
    if(need.length){
      const task=send({type:'captionWords',texts:need.map(l=>l.text)}).then(result=>{
        if(dead)return;
        need.forEach((l,i)=>{l.words=result?.[i]||[];for(const w of l.words)if(!state.has(w.key))state.set(w.key,w.status);delete l.loading});
      });
      for(const l of need)l.loading=task;
      waiting.push(task);
    }
    await Promise.all(waiting);
  }
  function refresh(){
    if(!mounted)return;place();toolbar();
    if(!active()){close();box.hidden=true;restore();return}
    draw();display(current,true);
  }
  function toggle(k){
    prefs[k]=!prefs[k];persist();
    if(k==='off'){
      if(prefs.off){close();reading&&readMode(false);restore()}
      else{lastText='';retry();sync();mirror()}
    }
    refresh();
  }
  function toolbar(){
    if(!mounted||dead)return;
    if(compact()){rail.el.hidden=true;return}
    const logo=btn(' ZIKU',prefs.off?'Resume ZIKU subtitles':'Hide ZIKU subtitles',()=>toggle('off'),'logo');
    logo.prepend(node('b','','字'));bar.replaceChildren(logo);
    rail.el.hidden=!active()||!prefs.open&&!reading;
    if(!active()){bar.append(btn('Show subtitles','Resume ZIKU',()=>toggle('off')));return}
    if(!raw.length){
      bar.append(node('span','','Chinese captions available'),gap(),btn('Use Chinese CC','Enable Chinese captions on YouTube',()=>{enableCC?.();retry();tip('Select Chinese in YouTube’s CC menu if needed')},'gold'));
      rail.el.hidden=true;return;
    }
    bar.append(btn('','Previous line',()=>step(-1),'icon','prev'),btn('','Replay line',()=>jump(current,true),'icon','replay'),btn('','Next line',()=>step(1),'icon','next'),
      mark(btn('Pinyin','Show pinyin',()=>toggle('py')),prefs.py));
    const eng=btn('English','Show English track',()=>toggle('en'));
    if(raw.some(l=>l.en))bar.append(mark(eng,prefs.en));
    bar.append(mark(btn('Loop','Repeat subtitle',()=>{looping=!looping;autoPause=false;toolbar()},'','loop'),looping),
      mark(btn('Auto-pause','Pause at the end of each line',()=>{autoPause=!autoPause;looping=false;toolbar()}),autoPause),gap(),
      mark(btn('Transcript','Toggle transcript',()=>toggle('open')),prefs.open),btn('','Reading mode',()=>readMode(true),'icon','book'));
    const mine=btn('Mine sentence','Save current sentence with timestamp',()=>mineLine(current),'gold','plus');mine.disabled=!current;bar.append(mine);
  }
  function jump(line,start=false){
    if(!line||ad())return;close();
    if(reading)readMode(false);
    video.currentTime=line.start/1000;
    display(line,true);
    if(start)video.play().catch(()=>{});
  }
  function step(d){
    const i=current?raw.indexOf(current)+d:d<0?raw.findLastIndex(l=>l.start<video.currentTime*1000):raw.findIndex(l=>l.start>video.currentTime*1000);
    if(raw[i])jump(raw[i])
  }
  function sync(){
    if(!active()||!mounted)return;
    if(ad()){if(!lastAd){lastAd=true;close();box.hidden=true;restore()}return}
    if(lastAd){lastAd=false;display(null,true);lastText='';if(feedMode)mirror()}
    const ms=video.currentTime*1000;
    if(!video.paused&&!video.seeking&&current&&ms>=current.end-25&&ms<current.end+550&&lastCheck<current.end){
      if(looping){lastCheck=current.start;return jump(current,true)}
      if(autoPause){video.pause();lastCheck=ms;return}
    }
    lastCheck=ms;
    if(feedMode)return;
    if(autoPause&&video.paused&&current&&ms>=current.end&&ms-current.end<500)return;
    const line=raw[C.index(raw,ms)]||null;
    if(line!==current)display(line);else cover();
  }
  function display(line,force=false){
    if(!mounted||!active())return;
    if(line===current&&!force)return;
    if(selected?.inPlayer&&line!==current)close();
    rows.get(current)?.classList.remove('current');current=line;
    box.hidden=true;restore();toolbar();
    if(!line||ad())return;
    rows.get(line)?.classList.add('current');follow();
    prepare([line]).then(()=>{
      if(line!==current||dead||!mounted||!active()||ad())return;
      write(han,line,prefs.py,true);
      han.classList.toggle('long',line.text.length>21);
      en.hidden=!prefs.en||!line.en;en.textContent=line.en||'';
      box.hidden=false;cover();
    });
  }
  listen(video,'timeupdate',sync);listen(video,'seeked',()=>{lastCheck=video.currentTime*1000;sync()});
  listen(video,'play',close);
  listen(video,'seeking',()=>{close();lastCheck=video.currentTime*1000;if(feedMode){live=null;lastText='';display(null)}});
  listen(document,'fullscreenchange',close);
  listen(window,'resize',()=>{place();position()});
  listen(window,'scroll',()=>{if(selected)position()},true);
  function readMode(on){
    close();reading=on;
    if(on){
      video.pause();modal.hidden=false;modal.append(panel);panel.style.height='96dvh';
      try{modal.showPopover()}catch(_){}
      rail.el.hidden=false;tab='text';query.value='';
    }else{
      try{modal.hidePopover()}catch(_){}
      modal.hidden=true;rail.root.append(panel);place();rail.el.hidden=!prefs.open;
    }
    draw();
  }
  function toggleSearch(){
    search.hidden=!search.hidden;if(!search.hidden)query.focus();else{query.value='';draw()}
  }
  function follow(force=false){
    const r=rows.get(current);if(!r||!force&&!prefs.auto||query.value)return;
    const y=r.getBoundingClientRect().top-list.getBoundingClientRect().top;
    if(force||y<0||y+r.clientHeight>list.clientHeight-3){
      const top=list.scrollTop+y-(list.clientHeight-r.offsetHeight)*.44;
      list.scrollTop=Math.max(0,top);
    }
  }
  function draw(){
    const serial=++renderId;
    if(!mounted||!active()||compact()||rail.el.hidden)return;
    if(selected&&!selected.inPlayer)close();
    const prev=list.scrollTop;rows.clear();list.replaceChildren();
    const tabButton=(name,key)=>btn(name,name,()=>{close();tab=key;query.value='';list.scrollTop=0;draw()},'tab'+(tab===key?' active':''));
    tabs.replaceChildren(tabButton('Transcript','text'),tabButton('Vocabulary','words'),tabButton('Mined','saved'),gap(),
      btn('','Search',toggleSearch,'icon','search'));
    if(reading)tabs.append(btn('','Back to video',()=>readMode(false),'icon','close'));
    bottom.replaceChildren(mark(btn('Auto-scroll','Follow active subtitle',()=>{prefs.auto=!prefs.auto;persist();draw();if(prefs.auto)follow(true)}),prefs.auto),gap(),
      btn('Current line','Current line',()=>{query.value='';tab='text';draw();follow(true)}));
    if(reading)bottom.prepend(mark(btn('Pinyin','Show pinyin',()=>toggle('py')),prefs.py));
    const filter=query.value.trim().toLowerCase(),view=raw.filter(l=>(tab!=='saved'||has(l))&&(!filter||tab==='words'||(l.text+' '+(l.en||'')).toLowerCase().includes(filter)));
    if(!view.length){list.append(node('div','empty',tab==='saved'?'No mined sentences here yet.':'No matching subtitles'));return}
    const vocab=new Map();
    if(tab!=='words'){
      const frag=document.createDocumentFragment();
      for(const l of view){
        const r=node('div','row'+(l===current?' current':'')),txt=node('div','txt'),cn=node('div','cn',l.text);
        const stamp=btn(fmt(l.start),'Jump to '+fmt(l.start),()=>jump(l),'stamp');
        txt.append(cn);if(l.en&&prefs.en)txt.append(node('span','tr',l.en));
        if(tab==='saved'){
          const words=saved.filter(x=>x.ms===l.start&&x.key).map(x=>x.w);
          if(words.length)txt.append(node('span','tr',words.join(' · ')));
        }
        const save=btn('','Mine sentence',()=>mineLine(l),'icon mark'+(has(l)?' marked':''),'save');
        r.onclick=()=>jump(l);r.append(stamp,txt,save);rows.set(l,r);frag.append(r);
      }
      list.append(frag);list.scrollTop=prev;follow();
    }else list.append(node('div','empty','Finding words…'));
    // Resolve the on-screen group first. Chunking keeps long videos responsive.
    const offset=Math.max(0,view.indexOf(current)-12);
    const order=tab==='words'?view:[...view.slice(offset),...view.slice(0,offset)];
    async function next(start){
      if(dead||serial!==renderId||!mounted)return;
      const batch=order.slice(start,start+48);await prepare(batch);
      if(dead||serial!==renderId||!mounted)return;
      for(const l of batch){
        if(tab==='words'){
          for(const w of l.words){
            if(filter&&!(w.form+' '+w.py).toLowerCase().includes(filter))continue;
            if(vocab.has(w.key))vocab.get(w.key).n++;else vocab.set(w.key,{w,l,n:1});
          }
        }else{
          const cn=rows.get(l)?.querySelector('.cn');if(cn)write(cn,l,reading&&prefs.py,false);
        }
      }
      if(start+batch.length<order.length)setTimeout(()=>next(start+batch.length),15);
      else if(tab==='words'){
        list.replaceChildren();
        for(const {l,w,n} of [...vocab.values()].sort((a,b)=>b.n-a.n)){
          const r=node('div','row'),txt=node('div','txt');
          txt.append(word(l,w,false,false),node('span','tr',w.py+' · '+n+'×'));
          const status=btn('','Cycle word status',()=>setStatus(w,((state.get(w.key)??2)+1)%3),'stamp');
          status.dataset.state=w.key;
          r.append(btn(fmt(l.start),'Jump to first occurrence',()=>jump(l),'stamp'),txt,status);list.append(r);
        }
        if(!vocab.size)list.append(node('div','empty','No matches'));
        paint();list.scrollTop=prev;
      }else follow()
    }
    next(0);
  }
  function paint(){
    if(selected && !selected.pin && !allowed(selected.w))close();
    for(const target of [list,han]){
      for(const el of target.querySelectorAll('.word')){
        el.dataset.status=state.get(el.dataset.key)??2;
        el.classList.toggle('ignored',ignore.has(el.dataset.key));
      }
    }
    for(const b of list.querySelectorAll('[data-state]'))b.textContent=['Known','Learning','Unknown'][state.get(b.dataset.state)??2];
    if(selected?.data)for(const b of card.querySelectorAll('[data-action]'))mark(b,b.dataset.action==='ignore'?ignore.has(selected.w.key):Number(b.dataset.action)===state.get(selected.w.key));
  }
  function write(el,l,py,inPlayer){
    const frag=document.createDocumentFragment();let a=0;
    for(const w of l.words||[]){
      frag.append(l.text.slice(a,w.a),word(l,w,py,inPlayer));a=w.b;
    }
    frag.append(l.text.slice(a));el.replaceChildren(frag);
  }
  // The first click opens the card immediately. Wait for a second click before
  // writing Learning so a double-click toggles the original status only once.
  const clicks=new Map();
  function cancelClick(key){
    const prev=clicks.get(key);
    if(prev){clearTimeout(prev.timer);clicks.delete(key)}
  }
  function captionClick(el,w,e){
    const prev=clicks.get(w.key);
    const now=performance.now();
    const second=prev?.el===el&&(now-prev.time<350||e.detail===2||e.detail===4);
    cancelClick(w.key);
    if(second){
      setStatus(w,prev.status===0?2:0);
      return;
    }
    const action={el,time:now,status:state.get(w.key)??w.status};
    clicks.set(w.key,action);
    action.timer=setTimeout(()=>{
      if(clicks.get(w.key)!==action)return;
      // Keep the original state for slower, OS-recognized double-clicks.
      action.timer=setTimeout(()=>cancelClick(w.key),900);
      if(active()&&mounted)setStatus(w,1,true);
    },350);
  }
  // Track the actual target so Ctrl also works after the cursor stops moving.
  let pointerWord=null, ctrl=false, shift=false, relatedTarget=null;
  function allowed(w){
    if(!active() || ignore.has(w.key) || config.popMode==='off')return false;
    const st=state.get(w.key)??w.status;
    return st===0 ? ctrl : (st===1||st===2)&&(config.popMode!=='shift'||shift);
  }
  function scheduleWord(){
    const t=pointerWord;
    if(!t || !t.el.isConnected)return;
    clearTimeout(hover);
    if(allowed(t.w))hover=setTimeout(()=>{
      if(pointerWord===t && allowed(t.w))t.open(false);
    },t.inPlayer?100:320);
  }
  function modifiers(e){
    const down=e.type==='keydown';
    if(e.key==='Control')ctrl=down;
    else if(e.key==='Shift')shift=down;
    else return;
    if(e.repeat)return;
    if(selected && !selected.pin && !allowed(selected.w))close();
    if(e.key==='Control' && down && relatedTarget?.el.isConnected)relatedTarget.go(true);
    else if(pointerWord)scheduleWord();
  }
  listen(window,'keydown',modifiers,true);
  listen(window,'keyup',modifiers,true);
  listen(window,'blur',()=>{
    ctrl=shift=false;pointerWord=relatedTarget=null;
    clearTimeout(hover);if(!selected?.pin)close();
  });
  function word(l,w,py,inPlayer){
    const el=node('span','word');el.tabIndex=0;el.setAttribute('role','button');el.lang='zh';
    el.dataset.key=w.key;el.dataset.status=state.get(w.key)??w.status;
    el.classList.toggle('ignored',ignore.has(w.key));
    if(py&&w.py){const ruby=node('ruby','',w.form);ruby.append(node('rt','',w.py));el.append(ruby)}
    else el.textContent=w.form;
    const open=pin=>{
      clearTimeout(exit);clearTimeout(hover);
      if(selected?.el===el){selected.pin=pin||selected.pin;return}
      if(!el.isConnected||dead)return;
      video.pause();close();lookup({el,l,w,inPlayer,pin},false);
    };
    el.onpointerenter=e=>{
      clearTimeout(exit);clearTimeout(hover);
      if(e.pointerType==='touch')return;
      ctrl=e.ctrlKey;shift=e.shiftKey;
      pointerWord={el,w,open,inPlayer};
      if(selected && selected.el!==el && !selected.pin && !allowed(w))close();
      scheduleWord();
    };
    el.onpointerleave=()=>{if(pointerWord?.el===el)pointerWord=null;leave()};
    el.onclick=e=>{
      e.stopPropagation();open(true);
      if(inPlayer&&e.isTrusted&&e.button===0&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey)
        captionClick(el,w,e);
    };
    if(inPlayer)el.ondblclick=e=>{e.preventDefault();e.stopPropagation()};
    el.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();open(true)}};
    return el;
  }
  function leave(){clearTimeout(hover);if(!selected?.pin){clearTimeout(exit);exit=setTimeout(close,480)}}
  card.onpointerenter=()=>{clearTimeout(exit);clearTimeout(hover)};
  card.onpointerleave=leave;
  function close(){
    clearTimeout(exit);clearTimeout(hover);lookupId++;
    selected?.el.classList.remove('sel');selected=null;trail=[];
    try{if(!card.hidden)card.hidePopover()}catch(_){}
    card.hidden=true;
  }
  function position(){
    if(!selected||card.hidden)return;
    if(!selected.el.isConnected)return close();
    const a=selected.el.getBoundingClientRect(),w=card.offsetWidth,h=card.offsetHeight;
    let x=a.left+(a.width-w)/2,y=a.top-h-12;
    if(!selected.inPlayer&&!reading&&a.left>w+40){x=a.left-w-16;y=a.top-75}
    else if(y<6&&a.bottom+h+14<innerHeight)y=a.bottom+10;
    card.style.left=Math.max(6,Math.min(innerWidth-w-7,x))+'px';
    card.style.top=Math.max(6,Math.min(innerHeight-h-7,y))+'px';
  }
  async function lookup(o,related){
    const seq=++lookupId;
    const {el,l,w}=o;
    selected=o;el.classList.add('sel');
    const data=await send(related?{type:'lookupRelated',key:w.key,form:w.form,source:o.source,trad:w.form!==w.key}:
      {type:'lookup',key:w.key,ctx:{form:w.form,before:l.text.slice(0,w.a),after:l.text.slice(w.b)}});
    if(dead||seq!==lookupId)return;
    if(!data){close();return tip('Dictionary unavailable')}
    if(!o.pin && (data.status===0&&!ctrl || !allowed(w)))return close();
    state.set(w.key,data.status);
    if(!o.pin && !allowed(w))return close();
    o.data=data;drawCard();
  }
  function back(){
    if(selected?.more){selected.more=false;drawCard();return}
    if(!trail.length)return close();
    lookupId++;selected=trail.pop();drawCard();
  }
  function drawCard(){
    if(!selected?.data)return;
    const o=selected,{data,w,l}=o,first=data.entries[0];
    const colors=ZkThemes.get({...config,popTheme:'dark'}).tones;
    const name=node('span','name'),head=node('div','cardhead');
    for(const [i,ch] of [...w.form].entries()){
      const c=node('span','',ch),color=colors[(first?.syl?.[i]?.[1]||5)-1];
      if(config.toneColors!==false&&config.colorHead!==false)c.style.color=color;
      name.append(c);
    }
    card.replaceChildren();
    if(trail.length)card.append(btn(trail.at(-1).w.form,'Back',back,'back','prev'));
    head.append(name,node('span','py',first?.pinyin||w.py||''),btn('','Pronounce (P)',()=>pronounce(o),'icon play','sound'),gap());
    if(w.form.length<6)head.append(node('span','badge',['Known','Learning','Unknown'][state.get(w.key)??2]));
    head.append(btn('','Close',close,'icon','close'));card.append(head);
    const senses=first?.senses||[],full=senses.join(' · ');
    const short=w.key==='以为'?'to think, to assume':senses[0]||data.expl||'No entry';
    card.append(node('div','meaning',short.length>135?short.slice(0,130)+'…':short));
    const note=w.key==='以为'?'Often used when an assumption turns out to be wrong.':data.note||data.own?.tip||data.chunk?.tip||senses[1]||'';
    if(note)card.append(node('div','note',note));
    const zhUI=config.uiLang!=='en';
    if((config.showZh!==false||o.more)&&data.expl&&data.expl!==short)card.append(node('div','more',data.expl));
    if(config.showExamples!==false){
      const examples=data.examples||[];
      for(const x of examples.slice(0,o.more?2:1))card.append(node('div','more',(zhUI?'例句 · ':'Example · ')+x.text));
      if(data.context && (!examples.length||o.more))card.append(node('div','more',(zhUI?'原文 · ':'In context · ')+data.context));
    }
    const group=node('div','related'),links=(data.colls.length?data.colls:data.compounds||[]).filter(x=>x.key!==w.key);
    function explore(x){
      const go=async auto=>{
        clearTimeout(hover);if(selected!==o)return;
        if(auto && !ctrl){
          const status=await send({type:'statuses',keys:[x.key]}).catch(()=>null);
          if(selected!==o || relatedTarget?.el!==b || !b.isConnected || !status?.[x.key])return;
        }
        if(auto && (ignore.has(x.key)||config.popMode==='off'))return;
        trail.push(o);lookup({...o,more:false,source:w.key,data:null,w:{key:x.key,form:x.t},pin:true},true);
      };
      const b=btn(x.t,'Look up '+x.t,()=>go(false),'piece');
      b.onpointerenter=e=>{
        if(e.pointerType==='touch')return;
        ctrl=e.ctrlKey;relatedTarget={el:b,go};
        hover=setTimeout(()=>go(true),520);
      };
      b.onpointerleave=()=>{relatedTarget=null;clearTimeout(hover)};
      return b;
    }
    if(links.length&&config.showColls!==false){
      group.append(node('span','',data.partner?'With '+data.partner.t:data.colls.length?(zhUI?'搭配':'Used with'):(zhUI?'词组':'Compounds')));
      for(const x of links.slice(0,o.more?7:3))group.append(explore(x));
    }
    group.append(gap(),btn(o.more?'Less':'•••','Details and Anki (D)',()=>{o.more=!o.more;o.pin=true;drawCard()}));
    card.append(group);
    for (const [items, enabled, title] of [
      [data.synonyms, config.showSynonyms, config.uiLang === 'en' ? 'Synonyms' : '近义词'],
      [data.antonyms, config.showAntonyms, config.uiLang === 'en' ? 'Antonyms' : '反义词']
    ]) {
      if (enabled === false || !items?.length) continue;
      const row = node('div','related');
      row.append(node('span','',title), ...items.slice(0, o.more ? 6 : 3).map(explore));
      card.append(row);
    }
    if(o.more){
      const more=node('div','more');
      if(first?.zhuyin)more.append(node('div','',first.zhuyin));
      if(full&&full!==short)more.append(node('div','',full));
      if(data.chunk)more.append(node('div','',data.chunk.w+' · '+data.chunk.en));
      const gaps=[[config.showSynonyms,data.synonyms,'近义词','synonyms'],[config.showAntonyms,data.antonyms,'反义词','antonyms'],
        [config.showColls,data.partner?[]:data.colls,'搭配','collocations'],[config.showExamples,data.examples,'独立例句','example sentences'],
        [config.showZh,data.expl,'中文释义','Chinese definition']].filter(([on,x])=>on!==false&&!x?.length).map(x=>x[zhUI?2:3]);
      if(gaps.length)more.append(node('div','note',(zhUI?'暂未收录 · ':'No entries yet · ')+gaps.join(zhUI?'、':', ')));
      if(w.form.length>1)for(const [i,ch] of [...w.form].entries())if(C.han(ch))more.append(explore({key:[...w.key][i]||ch,t:ch}));
      more.append(btn('Add to Anki','Add to configured Anki deck',()=>mineLine(l,w,true),'piece'));
      card.append(more);
    }
    const actions=node('div','actions');
    const savedWord=has(l,w.key);
    actions.append(btn(savedWord?'Mined':'Mine','Save word and context (R)',()=>mineLine(l,w),'gold',savedWord?'':'plus'));
    for(const [label,val] of [['Known',0],['Track',1],['Ignore','ignore']]){
      const b=btn(label,label,()=>setStatus(w,val));b.dataset.action=val;actions.append(b);
    }
    card.append(actions);card.hidden=false;
    try{if(!card.matches(':popover-open'))card.showPopover()}catch(_){}
    paint();position();
  }
  async function setStatus(w,n,fromSingle=false){
    if(!fromSingle)cancelClick(w.key);
    if(n==='ignore'){
      if(ignore.has(w.key))ignore.delete(w.key);else ignore.add(w.key);
    }else{
      if(!await send({type:'setStatus',key:w.key,status:n}))return tip('Could not change word status');
      state.set(w.key,n);ignore.delete(w.key);
    }
    await api.set({ytReaderIgnored:[...ignore]});paint();
    if(selected?.data)drawCard();
    tip(w.form+' · '+(ignore.has(w.key)?'Ignored':['Known','Learning','Unknown'][state.get(w.key)??2]));
  }
  async function pronounce(o){
    const region=config.studyRegion==='CN'?'CN':'TW';
    const result=await send({type:'pronounce',word:o.w.key,region});
    if(!active()||result==='recording'||result==='cancel')return;
    const synth=window.speechSynthesis,voices=synth?.getVoices().filter(v=>v.localService&&/^(zh[-_](CN|TW|Hans|Hant)|cmn|zh$)/i.test(v.lang))||[];
    const voice=voices.find(v=>v.lang.toUpperCase().endsWith(region))||voices[0];
    if(!voice)return tip('Enable recordings in ZIKU or install a Mandarin voice');
    const u=new SpeechSynthesisUtterance(o.w.form);u.lang=voice.lang;u.voice=voice;u.rate=.9;synth.cancel();synth.speak(u);
  }
  async function mineLine(l,w,anki=false){
    if(!l||pending||ad())return;
    if(w)cancelClick(w.key);
    pending=true;video.pause();
    const msg={url:link(l),title:title()+' · '+fmt(l.start),sentence:l.text,caption:{id,ms:l.start,en:l.en||''}};
    if(w){
      const a=w.a??l.text.indexOf(w.form);
      Object.assign(msg,{key:w.key,form:w.form,before:a<0?'':l.text.slice(0,a),after:a<0?'':l.text.slice(a+w.form.length)});
      if(a<0){msg.sentence=w.form;msg.caption=undefined}
    }
    const res=await send({...msg,type:anki?'ankiAdd':w?'saveWord':'captionSentence'});
    pending=false;if(dead)return;
    if(!res?.ok)return tip(res?.error||'Could not save');
    if(w&&res.status!=null)state.set(w.key,res.status);
    await reloadSaved();paint();if(selected?.data)drawCard();
    tip(res.dup?'Already saved':anki?'Added to Anki':'Mined · '+fmt(l.start));
  }
  for(const root of [player.root,rail.root])listen(root,'pointerdown',e=>{if(selected&&!e.target.closest('.card,.word'))close()});
  listen(document,'pointerdown',e=>{
    if(selected&&e.target!==player.el&&e.target!==rail.el)close();
  },true);
  listen(document,'keydown',e=>{
    if(!active()||e.ctrlKey||e.altKey||e.metaKey||e.isComposing||e.target?.closest?.('input,textarea,[contenteditable=true]')||rail.root.activeElement===query)return;
    const k=e.key.toLowerCase(),o=selected;
    const handle=fn=>{e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)fn()};
    if(k==='escape'&&(o||reading))return handle(()=>o?back():readMode(false));
    if(!o?.data)return;
    const matches=(name,def)=>k===(config[name]||def).toLowerCase();
    if(matches('keySave','r'))return handle(()=>mineLine(o.l,o.w));
    if(matches('keyAnki','a'))return handle(()=>mineLine(o.l,o.w,true));
    if(matches('keyPlay','p'))return handle(()=>pronounce(o));
    if(matches('keyMore','d'))return handle(()=>{o.more=!o.more;drawCard()});
    for(const [key,n] of [['keyKnown',0],['keyLearning',1],['keyUnknown',2]])if(matches(key,String(n+1)))return handle(()=>setStatus(o.w,n));
  },true);
  return {enabled:active,canShow:enabled,attached:(h,v)=>host===h&&video===v,dispose,check,install,available,translate};
};
