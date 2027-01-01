(() => {
  'use strict';
  if (window.__zikuLoaded) return;
  window.__zikuLoaded = true;
  if (typeof Highlight === 'undefined' || !window.CSS || !CSS.highlights) return; // needs Firefox 140+

  const KNOWN = 0, LEARNING = 1, UNKNOWN = 2;
  const HAN = /[㐀-鿿豈-﫿〇]|[\ud840-\ud8bf][\udc00-\udfff]/;
  const SKIP_SELECTOR = 'script,style,noscript,textarea,input,select,option,template,[contenteditable=""],[contenteditable="true"],#zk-tooltip,#zk-toast,#zk-panel,#zk-trail';
  const BLOCK = 'p,li,div,td,th,h1,h2,h3,h4,h5,h6,article,section,blockquote,dd,dt,figcaption,pre,body,main,aside,header,footer,nav,form,ul,ol,table,tr,span[role="paragraph"]';
  const MAX_BATCH_NODES = 120, MAX_BATCH_CHARS = 8000;   // small batches: each one fits in a frame
  const SLICE = 6;                                       // ms of page time taken at once

  let settings = null;
  let active = false, ready = false;

  const statusOf = new Map();          // key -> status
  let nodeOccs = new WeakMap();        // Text -> occ[]
  const keyOccs = new Map();           // key -> Set<occ>
  const pending = new Set();           // Text nodes waiting for segmentation
  const dirty = new Set();             // changed parts of the page that still have to be looked at
  // Only text near the screen keeps live markers. Firefox updates every live marker on every page
  // change, so thousands of off-screen ones are what made big pages freeze.
  const blockNodes = new Map();        // block element -> Set<Text> with Chinese words
  const near = new Set();              // blocks on or near the screen
  let io = null;
  let flushing = false;
  let gen = 0;                         // bumps on every stop() so stale batches are redone

  const hl = { [LEARNING]: new Highlight(), [UNKNOWN]: new Highlight() };
  const hoverHl = new Highlight();
  hoverHl.priority = 1;

  let observer = null, pruneTimer = null;
  let hovered = null, hoverRange = null;
  let mouseX = -1, mouseY = -1, rafPending = false, shiftDown = false, ctrlDown = false;
  let tooltip = null;

  const send = (msg) => browser.runtime.sendMessage(msg);

  const reading=ZkEncounters({send,near,blockNodes,getOccs:n=>nodeOccs.get(n),makeRange,
    isUnknown:key=>statusOf.get(key)===UNKNOWN,active:()=>active});

  // ---------------- occurrences & highlights ----------------
  function makeRange(o) {
    const r = document.createRange();
    r.setStart(o.node, o.start);
    r.setEnd(o.endNode, o.end);
    return r;
  }

  function paint(o, st) {
    if (o.range) { hl[LEARNING].delete(o.range); hl[UNKNOWN].delete(o.range); }
    if ((st === LEARNING || st === UNKNOWN) && near.has(o.block)) {
      try {
        if (!o.range) o.range = makeRange(o);
        hl[st].add(o.range);
      } catch (e) { /* node changed under us */ }
    }
  }

  // drop the live markers of a block (it stays segmented, so hovering and coming back are instant)
  function unpaint(o) {
    if (!o.range) return;
    hl[LEARNING].delete(o.range); hl[UNKNOWN].delete(o.range);
    o.range = null;
  }
  function enterBlock(block) {
    near.add(block);
    reading.schedule();
    const nodes = blockNodes.get(block);
    if (nodes) for (const n of nodes) for (const o of nodeOccs.get(n) || []) if (o.node === n) paint(o, statusOf.get(o.key));
    queueGram(block);
  }
  function leaveBlock(block) {
    near.delete(block);
    const nodes = blockNodes.get(block);
    if (nodes) for (const n of nodes) for (const o of nodeOccs.get(n) || []) if (o.node === n) unpaint(o);
    gramQueue.delete(block);
    if (gramReady) ZkGram.drop(block);
  }
  function forgetBlock(block) {
    leaveBlock(block);
    blockNodes.delete(block);
    if (io) io.unobserve(block);
  }

  // ---------------- grammar lines (only for blocks near the screen, one block per slice) ----------------
  const gramQueue = new Set();
  let gramReady = false, gramLoading = null, gramBusy = false;
  const gramOn = () => !!(settings && settings.gram ? settings.gram.on !== false : true);
  function loadGram() {
    if (!gramLoading) gramLoading = send({ type: 'loadGram' }).then(ok => {
      if (!ok || typeof ZkGram === 'undefined') throw new Error('grammar not loaded');
      gramReady = true;
      ZkGram.setState(settings.gram);
    }).catch(() => { gramLoading = null; });
    return gramLoading;
  }
  function queueGram(block) {
    if (!gramOn()) return;
    gramQueue.add(block);
    runGram();
  }
  async function runGram() {
    if (gramBusy) return;
    gramBusy = true;
    try {
      if (!gramReady) await loadGram();
      while (gramReady && active && gramQueue.size) {
        await idle();
        const t = performance.now();
        for (const b of gramQueue) {
          gramQueue.delete(b);
          if (near.has(b) && b.isConnected) ZkGram.mark(b);
          if (performance.now() - t > SLICE) break;
        }
      }
    } finally { gramBusy = false; }
  }
  function restartGram() {
    gramQueue.clear();
    if (gramReady) ZkGram.setState(settings.gram);
    if (gramOn()) for (const b of near) queueGram(b);
  }

  // Wait for a quiet moment. Background tabs wait until they are looked at.
  function idle() {
    return new Promise(res => {
      const go = () => requestIdleCallback(() => res(), { timeout: 500 });
      if (!document.hidden) return go();
      const on = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', on); go(); } };
      document.addEventListener('visibilitychange', on);
    });
  }

  // All fragments of a word share one occurrence. Invalidate its entire text run
  // so inserting a separator or removing one letter cannot leave a stale half.
  function removeNodeOccs(node) {
    const old = nodeOccs.get(node);
    if (!old) return;
    for (const n of old.nodes) {
      const occs = nodeOccs.get(n);
      const group = blockNodes.get(occs.block);
      if (group) { group.delete(n); if (!group.size) forgetBlock(occs.block); }
      for (const o of occs) {
        if (o.node !== n) continue;
        unpaint(o);
        const set = keyOccs.get(o.key);
        if (set) { set.delete(o); if (!set.size) keyOccs.delete(o.key); }
        if (hovered === o) setHover(null);
      }
      nodeOccs.delete(n);
      if (n.isConnected && acceptable(n)) pending.add(n);
    }
  }

  function applyStatus(key, st) {
    statusOf.set(key, st);
    const set = keyOccs.get(key);
    if (set) for (const o of set) paint(o, st);
    const child=trail.current();
    if(child?.key===key && child.data.status!==st){child.data.status=st;trail.render(child)}
    if ((!child || st === KNOWN) && hovered && hovered.key === key) updateTooltip();
    scheduleStats();
  }

  // ---------------- page comprehension stats ----------------
  let statsTimer = null, lastStats = '';
  function scheduleStats() {
    if (!statsTimer) statsTimer = setTimeout(() => { statsTimer = null; if (!document.hidden) sendStats(); }, 1500);
  }
  function sendStats() {
    if (!active) return;
    let known = 0, total = 0;
    const unknownWords = [], learningWords = [], frequency = [];
    for (const [key, set] of keyOccs) {
      const n = set.size;
      total += n;
      const st = statusOf.get(key);
      if (st === KNOWN) known += n;
      else if (st === LEARNING) learningWords.push(key);
      else { unknownWords.push(key); frequency.push([key,n]); }
    }
    frequency.sort((a,b)=>b[1]-a[1]);
    const sig = [location.href,known,total,unknownWords.length,learningWords.length,JSON.stringify(frequency.slice(0,10))].join('|');
    if (sig === lastStats) return;
    lastStats = sig;
    send({ type: 'pageStats', stats: { known, total, unknownWords, learningWords, frequency } }).catch(() => {});
  }

  // forget text that has left the page, a little at a time
  let pruning = false;
  async function prune() {
    if (pruning || document.hidden) return;
    pruning = true;
    try {
      let t = performance.now();
      for (const [block, nodes] of blockNodes) {
        if (!active) return;
        for (const n of [...nodes]) if (!n.isConnected || blockOf(n) !== block) removeNodeOccs(n);
        if (!nodes.size || !block.isConnected) forgetBlock(block);
        if (performance.now() - t > SLICE) { await idle(); t = performance.now(); }
      }
      scheduleStats();
      if (pending.size) wake();
    } finally { pruning = false; }
  }

  // ---------------- scanning ----------------
  function acceptable(node) {
    const p = node.parentElement;
    if (!p || !HAN.test(node.data)) return false;
    return !p.closest(SKIP_SELECTOR);
  }

  const blockOf = (n) => { const p = n.parentElement; return p && (p.closest(BLOCK) || p); };
  const isUi = (n) => trail.contains(n) || (tooltip && tooltip.contains(n)) || (toastEl && toastEl.contains(n)) || (panel && panel.contains(n));

  const startsHan = new RegExp('^(?:' + HAN.source + ')');
  const endsHan = new RegExp('(?:' + HAN.source + ')$');
  const boundary = SKIP_SELECTOR + ',br,hr,img,svg,canvas,video,iframe,button,label,a[href],rt,rp,[hidden],[role="button"],[role="link"],[role="paragraph"]';
  function transparent(el) {
    if (!el || el.matches(boundary)) return false;
    const style = getComputedStyle(el);
    if (style.visibility !== 'visible' || ['absolute', 'fixed'].includes(style.position)) return false;
    if (style.display.startsWith('inline') || style.display === 'contents') return true;
    // Flex turns individual tone-coloured glyphs into block boxes. Only cross
    // short, horizontal glyph tiles, never ordinary paragraphs or columns.
    if (!el.matches('span,div,b,strong,i,em,font,mark') || !el.parentElement) return false;
    const parent = getComputedStyle(el.parentElement);
    return parent.display.endsWith('flex') && parent.flexDirection === 'row' &&
      style.display !== 'none' && /^\p{Script=Han}$/u.test(el.textContent);
  }

  // Follow the text in reading order, without flattening the whole document
  // or skipping over an intervening control, space, line break or hidden text.
  function neighbor(node, forward) {
    const sibling = forward ? 'nextSibling' : 'previousSibling';
    const child = forward ? 'firstChild' : 'lastChild';
    let n = node;
    for (let steps = 0; steps < 48; steps++) {
      if (!n[sibling]) {
        n = n.parentElement;
        if (!transparent(n)) return null;
        continue;
      }
      n = n[sibling];
      while (n.nodeType === 1) {
        if (++steps >= 48 || !transparent(n)) return null;
        if (!n[child]) break;
        n = n[child];
      }
      if (n.nodeType === 3 && n.length) return n;
    }
    return null;
  }

  function textRun(seed, taken) {
    const nodes = [seed];
    let length = seed.length;
    taken.add(seed);
    for (const forward of [false, true]) {
      let n = seed;
      const from = forward ? endsHan : startsHan, to = forward ? startsHan : endsHan;
      while (nodes.length < MAX_BATCH_NODES && from.test(n.data)) {
        n = neighbor(n, forward);
        if (!n || !to.test(n.data) || taken.has(n) || nodeOccs.has(n) ||
            length + n.length > MAX_BATCH_CHARS || !acceptable(n)) break;
        if (forward) nodes.push(n); else nodes.unshift(n);
        length += n.length;
        taken.add(n);
        pending.delete(n);
      }
    }
    const parts = nodes.map(n => n.data);
    return { nodes, parts, text: parts.join('') };
  }

  // A new or removed separator can split/join the runs on either side of it.
  function dirtyEdge(parent, n, last) {
    // textContent replacement inside a span reports no sibling inside that
    // span. Invalidate the adjacent text outside it as well.
    for (let i = 0; !n && parent && i < 16; i++) {
      if (parent.matches(BLOCK + ',' + boundary)) return;
      n = last ? parent.previousSibling : parent.nextSibling;
      parent = parent.parentElement;
    }
    for (let i = 0; n && i < 32; i++) {
      if (n.nodeType === 3) { if (nodeOccs.has(n) || HAN.test(n.data)) dirty.add(n); return; }
      if (n.nodeType === 8 || (n.nodeType === 1 && !n.firstChild && !n.matches(boundary))) {
        n = last ? n.previousSibling : n.nextSibling;
        continue;
      }
      if (n.nodeType !== 1 || n.matches(boundary + ',p,li,section,article,body,main,table,td,th')) return;
      n = last ? n.lastChild : n.firstChild;
    }
  }

  // Page changes are only noted here; the work happens later in small slices.
  function onMutations(muts) {
    for (const m of muts) {
      if (isUi(m.target)) continue;
      if (m.type === 'characterData') dirty.add(m.target);
      else {
        for (const n of m.removedNodes) if (nodeOccs.has(n)) dirty.add(n);
        for (const n of m.addedNodes) if ((n.nodeType === 1 || n.nodeType === 3) && !isUi(n)) dirty.add(n);
        dirtyEdge(m.target, m.previousSibling, true);
        dirtyEdge(m.target, m.nextSibling, false);
      }
    }
    if (dirty.size) wake();
  }
  let wakeTimer = null;
  function wake() { if (!wakeTimer) wakeTimer = setTimeout(() => { wakeTimer = null; flush(); }, 120); }

  // walk the changed parts and collect Chinese text; stops whenever the slice is used up
  let walker = null;
  function collect(until) {
    let n = 0;
    for (;;) {
      if (!walker) {
        const next = dirty.values().next();
        if (next.done) return;
        const root = next.value;
        dirty.delete(root);
        if (!root.isConnected) { removeNodeOccs(root); continue; }
        if (isUi(root)) continue;
        if (root.nodeType === 3) {
          removeNodeOccs(root);
          for (const side of [false, true]) {
            const other = neighbor(root, side);
            if (other) removeNodeOccs(other);
          }
          if (acceptable(root)) pending.add(root);
        } else walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      } else {
        const t = walker.nextNode();
        if (!t) walker = null;
        else if (HAN.test(t.data) && acceptable(t) && !(nodeOccs.has(t) && nodeOccs.get(t).text === t.data && nodeOccs.get(t).block === blockOf(t))) pending.add(t);
      }
      if ((++n & 31) === 0 && performance.now() > until) return;
      if (pending.size >= MAX_BATCH_NODES) return;
    }
  }

  async function flush() {
    if (flushing || !active) return;
    flushing = true;
    try {
      while (active && (dirty.size || walker || pending.size)) {
        await idle();
        if (!active) break;
        const g = gen;
        collect(performance.now() + SLICE);
        if (!pending.size) continue;
        const runs = [], taken = new Set();
        let chars = 0;
        for (const n of pending) {
          pending.delete(n);
          if (!n.isConnected || !acceptable(n) || taken.has(n)) continue;
          if (nodeOccs.has(n)) { removeNodeOccs(n); pending.delete(n); }
          const run = textRun(n, taken);
          runs.push(run); chars += run.text.length;
          if (taken.size >= MAX_BATCH_NODES || chars >= MAX_BATCH_CHARS) break;
        }
        if (!runs.length) continue;
        let result;
        try { result = await send({ type: 'segment', texts: runs.map(r => r.text) }); } catch (e) { break; }
        if (!active) break;
        if (g !== gen) continue;
        const touched = new Set();
        for (let i = 0; i < runs.length; i++) {
          const { nodes, parts, text } = runs[i];
          if (nodes.some((n, j) => !n.isConnected || n.data !== parts[j] || dirty.has(n))) {
            for (const n of nodes) if (n.isConnected) pending.add(n);
            continue;
          }
          if (!result[i].length) continue;
          let base = 0;
          const offsets = nodes.map(node => {
            const block = blockOf(node);
            const occs = Object.assign([], { text: node.data, nodes, block });
            nodeOccs.set(node, occs);
            let group = blockNodes.get(block);
            if (!group) { blockNodes.set(block, group = new Set()); io.observe(block); }
            group.add(node);
            if (near.has(block)) touched.add(block);
            const offset = base;
            base += node.length;
            return offset;
          });
          // The segmenter uses UTF-16 offsets just like DOM Range. Index one
          // occurrence under every node it touches, but count and paint it once.
          let first = 0;
          for (const [start, end, key, st] of result[i]) {
            while (first + 1 < nodes.length && offsets[first + 1] <= start) first++;
            let last = first;
            while (last + 1 < nodes.length && offsets[last + 1] < end) last++;
            const node = nodes[first], block = nodeOccs.get(node).block;
            const o = { node, block, start: start - offsets[first], endNode: nodes[last],
              end: end - offsets[last], form: text.slice(start, end), key, range: null };
            for (let j = first; j <= last; j++) nodeOccs.get(nodes[j]).push(o);
            let set = keyOccs.get(key);
            if (!set) keyOccs.set(key, set = new Set());
            set.add(o);
            if (!statusOf.has(key)) statusOf.set(key, st);
            if (near.has(block)) paint(o, statusOf.get(key));
          }
        }
        for (const b of touched) queueGram(b);
        reading.schedule();
        if (mouseX >= 0 && !hovered) requestHover();
        scheduleStats();
      }
    } finally {
      flushing = false;
    }
  }

  // ---------------- hover ----------------
  function charRectHit(node, idx, x, y) {
    if (idx < 0 || idx >= node.data.length) return false;
    const c = node.data.charCodeAt(idx);
    const end = (c >= 0xd800 && c <= 0xdbff) ? idx + 2 : idx + 1;
    const r = document.createRange();
    r.setStart(node, idx);
    r.setEnd(node, Math.min(end, node.data.length));
    for (const rect of r.getClientRects()) {
      if (x >= rect.left - 1 && x <= rect.right + 1 && y >= rect.top - 1 && y <= rect.bottom + 1) return true;
    }
    return false;
  }

  function occAtPoint(x, y) {
    let node, offset;
    if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(x, y);
      if (!p) return null;
      node = p.offsetNode; offset = p.offset;
    } else if (document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(x, y);
      if (!r) return null;
      node = r.startContainer; offset = r.startOffset;
    } else return null;
    if (!node || node.nodeType !== Node.TEXT_NODE) return null;
    const occs = nodeOccs.get(node);
    if (!occs) return null;
    let idx = -1;
    if (charRectHit(node, offset, x, y)) idx = offset;
    else if (charRectHit(node, offset - 1, x, y)) idx = offset - 1;
    if (idx < 0) return null;
    for (const o of occs) if ((node !== o.node || idx >= o.start) && (node !== o.endNode || idx < o.end)) return o;
    return null;
  }

  let detail=null,detailId=0,lookupTimer=0,lastOpened=null,voiceId=0;
  function noteLookup(o,info,touch){
    if(lastOpened===o)return;
    clearTimeout(lookupTimer);
    lastOpened=o;
    lookupTimer=setTimeout(async()=>{
      if(touch?panelOcc!==o:hovered!==o||!tooltipWanted())return;
      const activity=await reading.lookup(o.key);
      if(!activity)return;
      info.activity=activity;
      if(!touch && hovered===o && tooltipWanted() && !card && !trail.busy() && !tooltip?.matches(':hover'))renderTooltip(o,info);
    },600);
  }
  async function showDetail(o,mode,touch=false){
    const id=++detailId;
    const info=await getHoverInfo(o);
    const toggle=detail?.mode===mode && detail.o===o;
    const data=toggle?null:await send({type:'wordDetail',mode,key:o.key,form:o.form,syl:info.entries[0]?.syl});
    if(id!==detailId || (touch?panelOcc!==o:hovered!==o))return;
    detail=data?{...data,mode,o}:null;
    if(touch)renderPanel(o,o.form,info,false);else updateTooltip();
  }
  async function saveVerb(o){
    const split=(await getHoverInfo(o)).split;
    if(!split)return;
    const c=sentenceFor(o,o.form);
    const at=c.before.length+split.offset;
    if(c.sentence.slice(at,at+split.original.length)!==split.original)return;
    const result=await send({type:'saveWord',key:split.base,form:split.base,surface:split.original,
      before:c.sentence.slice(0,at),after:c.sentence.slice(at+split.original.length),url:location.href,title:document.title});
    toast(result.dup?L('已经存过了','Already saved'):L('已存离合词 ','Saved split verb · ')+split.base);
  }
  async function pronounce(o,other=false){
    const id=++voiceId;
    const region=(settings.studyRegion==='CN')!==other?'CN':'TW';
    const tag=region==='TW'?'zh-TW':'zh-CN';
    const name=region==='TW'?L('台湾','Taiwan'):L('大陆','Mainland');
    const result=await send({type:'pronounce',word:o.key,region}).catch(()=>'device');
    if(id!==voiceId||result==='cancel')return;
    if(result==='recording'){toast(name+L(' · 真人录音',' · Recording'));return}
    const fallback=()=>toast(L('没有可用的中文语音。请在阅读记录中开启真人录音或安装中文语音。','No Mandarin voice. Enable recordings in Reading or install a Mandarin voice.'));
    if(!window.speechSynthesis)return fallback();
    const synth=window.speechSynthesis;
    let voices=synth.getVoices();
    if(!voices.length){await new Promise(r=>setTimeout(r,300));voices=synth.getVoices()}
    if(id!==voiceId)return;
    const local=voices.filter(v=>v.localService && /^(zh[-_](CN|TW|Hans|Hant)|cmn|zh$)/i.test(v.lang));
    const voice=local.find(v=>v.lang.toLowerCase().replace('_','-').endsWith(region.toLowerCase()))||
      local.find(v=>v.lang.toLowerCase().includes(region==='TW'?'hant':'hans'))||local[0];
    if(!voice)return fallback();
    const utt=new SpeechSynthesisUtterance(o.form);
    utt.lang=voice.lang||tag;utt.voice=voice;utt.rate=0.9;
    utt.onstart=()=>toast(L('设备语音 · ','Device voice · ')+voice.lang);
    utt.onerror=()=>{if(id===voiceId)fallback()};
    synth.speak(utt);
  }

  function setHover(o) {
    if (o === hovered) return;
    cancelLeave();
    trail.clear();
    if(hovered && !o && active)reading.schedule();
    hovered = o;
    detail=null;detailId++;lastOpened=null;clearTimeout(lookupTimer);
    more = false; english = false; card = null;
    if (hoverRange) { hoverHl.delete(hoverRange); hoverRange = null; }
    if (o) {
      try { hoverRange = makeRange(o); hoverHl.add(hoverRange); } catch (e) { hovered = null; }
    }
    updateTooltip();
  }

  // Let the pointer cross whitespace or page text between the word and the cards.
  let leaveTimer=0,overCard=false;
  function cancelLeave(){
    clearTimeout(leaveTimer);
    leaveTimer=0;
    overCard=false;
  }
  function updateHover(expired=false) {
    rafPending = false;
    if (!active || mouseX < 0 || panelOcc) return;
    const target=document.elementFromPoint(mouseX,mouseY);
    if (tooltip?.contains(target) || trail.contains(target)){
      cancelLeave();
      overCard=true;
      return;
    }
    const o=occAtPoint(mouseX,mouseY);
    if(o===hovered){cancelLeave();return}
    if(!expired && tooltip?.classList.contains('zk-show')){
      const r=tooltip.getBoundingClientRect();
      const gap=mouseX>=r.left-6 && mouseX<=r.right+6 && mouseY>=r.top-7 && mouseY<=r.bottom+7;
      if(!o || gap || overCard || trail.busy()){
        if(!leaveTimer)leaveTimer=setTimeout(()=>{leaveTimer=0;updateHover(true)},320);
        return;
      }
    }
    setHover(o);
  }

  // while scrolling, wait until the page stands still
  let scrollTimer = null;
  function onScroll(e) {
    if (e.target.nodeType && (tooltip?.contains(e.target) || trail.contains(e.target) || panel?.contains(e.target))) {
      trail.layout();
      return;
    }
    if (mouseX < 0 || panelOcc) return;
    if (hovered && e.target.contains && !e.target.contains(hovered.node)) return; // something else scrolled
    setHover(null);
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      if (!active || mouseX < 0) return;
      const o = occAtPoint(mouseX, mouseY);
      if (o === hovered) updateTooltip(); else setHover(o);
    }, 120);
  }
  function requestHover() {
    if (!rafPending) { rafPending = true; requestAnimationFrame(()=>updateHover()); }
  }

  function control(down) {
    if (ctrlDown === down) return;
    ctrlDown = down;
    if (hovered && statusOf.get(hovered.key) === KNOWN) updateTooltip();
    trail.control(down);
  }
  function onMouseMove(e) { control(e.ctrlKey); if (e.clientX === mouseX && e.clientY === mouseY) return; mouseX = e.clientX; mouseY = e.clientY; requestHover(); }
  function onMouseOut(e) { if (!e.relatedTarget) { mouseX = -1; setHover(null); } }

  // ---------------- tooltip ----------------

  let more = false, english = false, card = null; // state of the open popup: D, E and the grammar card (G)
  function tooltipWanted() {
    if (!hovered || !settings || settings.popMode === 'off') return false;
    const status = statusOf.get(hovered.key);
    if (status === KNOWN) return ctrlDown;
    return (status === UNKNOWN || status === LEARNING) && (settings.popMode !== 'shift' || shiftDown);
  }

  const el = ZkRender.el;
  const L = (zh, en) => (settings && settings.uiLang === 'en' ? en : zh);

  function closeAll(){
    cancelLeave();
    mouseX=-1;
    setHover(null);
    closePanel();
    trail.clear();
  }
  const trail=ZkTrail({send,settings:()=>settings,L,getZh,reading,closeAll});

  const LVN = { 5: 'HSK 5', 6: 'HSK 6', 7: 'HSK 7–9' };
  // grammar explanation box (句型雷达)
  function gramBox(hits, full) {
    const box = el('div', 'zk-g');
    for (const h of hits) {
      const p = h.p, t = h.trad;
      box.appendChild(el('div', 'zk-gh', `${L('语法', 'Grammar')} · ${LVN[p.lv]} · ${t ? p.nameT : p.name}`));
      if (!full) continue;
      box.appendChild(el('div', 'zk-gen', p.en));
      for (const x of (t ? p.exT : p.ex).slice(0, 2)) box.appendChild(el('div', 'zk-gex', x));
    }
    return box;
  }
  function hideGrammar(id) {
    browser.storage.local.get('settings').then(r => {
      const cur = r.settings || {}, g = { ...(cur.gram || {}) };
      g.hidden = [...new Set([...(g.hidden || []), id])];
      return browser.storage.local.set({ settings: { ...cur, gram: g } });
    });
    toast(L('这个语法以后不再标出', 'This pattern won\'t be marked again'));
  }
  function ensureTooltip() {
    if (tooltip && tooltip.isConnected) return;
    if (!tooltip) { tooltip = document.createElement('div'); tooltip.id = 'zk-tooltip'; }
    document.documentElement.appendChild(tooltip);
  }
  function showTooltip() { tooltip.classList.add('zk-show'); positionTooltip(); }

  // text around the word, for picking the meaning and spotting longer phrases
  function contextOf(o) {
    const c = sentenceFor(o, o.form);
    return { before: c.before.slice(-24), after: c.after.slice(0, 24), sentence: c.sentence };
  }
  function getHoverInfo(o) {
    if (!o.info) {
      const form = o.form, trad = /[們這說來會對時國過為學發還進門問開關見長點樣經裡於與後從麼]/.test(o.form + o.node.data);
      o.trad=trad;
      o.info = send({ type: 'lookup', key: o.key, ctx: { form, trad, ...contextOf(o) } });
      o.info.catch(() => { o.info = null; });
    }
    return o.info;
  }

  async function updateTooltip() {
    if (card && card.o === hovered) {
      ensureTooltip();
      trail.clear();
      tooltip.replaceChildren(gramBox(card.hits, true));
      showTooltip();
      return;
    }
    if (!tooltipWanted()) { if(!panelOcc)trail.clear(); if (tooltip) tooltip.classList.remove('zk-show'); return; }
    const o = hovered;
    let info;
    try { info = await getHoverInfo(o); } catch (e) { return; }
    if (hovered !== o || !tooltipWanted() || card) return;
    ensureTooltip();
    o.hasVerb=!!info.split;
    noteLookup(o,info,false);
    renderTooltip(o, info);
    showTooltip();
  }

  const viewOf = (o, extra) => ({ word: o.key, form: o.form, link:trail.link(o), detail:detail?.o===o?detail:null, settings, status: statusOf.get(o.key), getZh: () => getZh(o.key), ...extra });
  function renderTooltip(o, info) {
    trail.clear();
    tooltip.replaceChildren(ZkRender.build(info, viewOf(o, { more, english, onLate: () => { if (hovered === o) positionTooltip(); } })));
  }

  async function showGrammar(o) {
    if (card) { card = null; updateTooltip(); return; }
    if (!gramReady) await loadGram();
    if (hovered !== o) return;
    const hits = gramReady ? ZkGram.find(o.node, o.start) : [];
    if (!hits.length) { toast(L('这句话里没有收录的语法结构', 'No grammar pattern found in this sentence')); return; }
    card = { o, hits };
    updateTooltip();
  }
  function toggleGramLines() {
    browser.storage.local.get('settings').then(r => {
      const cur = r.settings || {}, g = { ...(settings.gram || {}) };
      g.on = !gramOn();
      toast(g.on ? L('语法下划线：开', 'Grammar lines: on') : L('语法下划线：关', 'Grammar lines: off'));
      return browser.storage.local.set({ settings: { ...cur, gram: g } });
    });
  }
  // copy without needing any clipboard permission: works from the key press itself
  function copyWord(o) {
    const form = o.form;
    getHoverInfo(o).then(info => { const e = info.entries[0]; copyText([form, e ? e.pinyin : '', e ? e.senses.slice(0, 3).join('; ') : ''].join('\t')); toast(L(`已复制「${form}」`, `Copied 「${form}」`)); });
  }
  function copyText(text) {
    const on = (e) => { e.preventDefault(); e.stopImmediatePropagation(); e.clipboardData.setData('text/plain', text); };
    document.addEventListener('copy', on, true);
    try { document.execCommand('copy'); } finally { document.removeEventListener('copy', on, true); }
  }

  // ---------------- definitions (English: CC-CEDICT, Chinese: 萌典) ----------------
  const zhCache = new Map();
  function getZh(key) {
    let p = zhCache.get(key);
    if (!p) { p = send({ type: 'lookupZh', key }); zhCache.set(key, p); p.then(r => { if (!r || !r.ok) zhCache.delete(key); }, () => zhCache.delete(key)); }
    return p;
  }
  // Q: English → Chinese → both
  function cycleLang() {
    const en = settings.showEn !== false, zh = !!settings.showZh;
    const next = en && !zh ? { showEn: false, showZh: true } : !en && zh ? { showEn: true, showZh: true } : { showEn: true, showZh: false };
    Object.assign(settings, next);
    english = false;
    browser.storage.local.get('settings').then(r => browser.storage.local.set({ settings: { ...(r.settings || {}), ...next } }));
    toast(next.showEn && next.showZh ? L('释义：中英都显示', 'Definitions: English and Chinese') : next.showZh ? L('释义：中文', 'Definitions: Chinese') : L('释义：英文', 'Definitions: English'));
  }
  function nextOcc(o) {
    const atEnd = o.end === o.endNode.length;
    const node = atEnd ? neighbor(o.endNode, true) : o.endNode;
    return nodeOccs.get(node)?.find(x => x.node === node && x.start === (atEnd ? 0 : o.end)) || null;
  }
  async function mergeWithNext(o) {
    const n = nextOcc(o);
    if (!n) { toast(L('后面没有紧挨着的词', 'No word right after this one')); return; }
    const a = o.form, b = n.form;
    const r = await send({ type: 'mergeWords', text: a + b, prev: a });
    toast(r.ok ? L(`「${a + b}」现在算一个词了`, `「${a + b}」 is one word now`) : r.error);
  }

  function positionTooltip() {
    if (!tooltip || !hoverRange) return;
    const r = hoverRange.getBoundingClientRect();
    const tw = tooltip.offsetWidth, th = tooltip.offsetHeight;
    const left = Math.max(4,Math.min(r.left, window.innerWidth - tw - 4));
    let top = r.bottom + 6;
    if (top + th > window.innerHeight - 4) top = r.top - th - 6;
    tooltip.style.setProperty('left', `${left}px`, 'important');
    tooltip.style.setProperty('top', `${Math.max(4,Math.min(top,window.innerHeight-th-4))}px`, 'important');
    trail.layout();
  }

  // ---------------- sentence context & toast ----------------
  const SENT_END = /[。！？!?；;\n…]/;
  function sentenceFor(o, form) {
    if(o.nested)return {before:'',after:'',sentence:form};
    let block = o.node.parentElement;
    for (let i = 0; i < 8 && block && block.parentElement; i++) {
      const d = getComputedStyle(block).display;
      if (!d.startsWith('inline') && d !== 'contents') break;
      block = block.parentElement;
    }
    while (block && !block.contains(o.endNode)) block = block.parentElement;
    let full = o.node === o.endNode ? o.node.data : form, idx = o.node === o.endNode ? o.start : 0;
    try {
      const r = document.createRange();
      r.setStart(block, 0);
      r.setEnd(o.node, o.start);
      const pre = r.toString();
      const txt = block.textContent;
      if (txt.slice(pre.length, pre.length + form.length) === form) { full = txt; idx = pre.length; }
    } catch (e) { /* fall back to the text node */ }
    let a = idx, b = idx + form.length;
    while (a > 0 && !SENT_END.test(full[a - 1])) a--;
    while (b < full.length && !SENT_END.test(full[b])) b++;
    if (b < full.length) b++;
    a = Math.max(a, idx - 80);
    b = Math.min(b, idx + form.length + 80);
    const before = full.slice(a, idx).replace(/\s+/g, ' ').trimStart();
    const after = full.slice(idx + form.length, b).replace(/\s+/g, ' ').trimEnd();
    return { sentence: before + form + after, before, after };
  }

  let toastEl = null, toastTimer = null;
  function toast(text) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'zk-toast';
      document.documentElement.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.classList.add('zk-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('zk-show'), 2200);
  }

  // ---------------- phone: press and hold a word ----------------
  let panel = null, panelOcc = null, panelRange = null, holdTimer = 0, holdXY = null, holdFired = false, tapStart = null;
  const clearSel = () => { try { const s = window.getSelection(); if (s && !s.isCollapsed) s.removeAllRanges(); } catch (e) { /* ignore */ } };
  function closePanel() {
    if (panel) panel.classList.remove('zk-show');
    if (panelRange) { hoverHl.delete(panelRange); panelRange = null; }
    if(panelOcc){trail.clear();detail=null;detailId++;lastOpened=null;clearTimeout(lookupTimer)}
    panelOcc = null;
  }
  function btn(cls, text, fn) {
    const b = el('div', 'zk-b ' + cls, text);
    b.setAttribute('role', 'button');
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); fn(); });
    return b;
  }
  async function openPanel(o) {
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'zk-panel';
      for (const t of ['touchstart', 'touchend', 'mousedown', 'click', 'contextmenu']) panel.addEventListener(t, (e) => e.stopPropagation());
      document.documentElement.appendChild(panel);
    }
    closePanel();
    panelOcc = o;
    try { panelRange = makeRange(o); hoverHl.add(panelRange); } catch (e) { /* ignore */ }
    const form = o.form;
    panel.replaceChildren(el('div', 'zk-word', form));
    panel.classList.add('zk-show');
    placePanel();
    let info;
    try { info = await getHoverInfo(o); } catch (e) { return; }
    if (panelOcc !== o) return;
    noteLookup(o,info,true);
    renderPanel(o, form, info, false);
  }
  // small bubble next to the word: pinyin, one short meaning, the three status buttons and 更多
  function placePanel() {
    if (!panel || !panelRange) return;
    const r = panelRange.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight;
    const w = panel.offsetWidth, h = panel.offsetHeight;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), vw - w - 8);
    let top = r.bottom + 8;
    if (top + h > vh - 8 && r.top - h - 8 > 8) top = r.top - h - 8;
    panel.style.setProperty('left', left + 'px', 'important');
    panel.style.setProperty('top', Math.max(8, Math.min(top, vh - h - 8)) + 'px', 'important');
  }
  function renderPanel(o, form, info, full) {
    trail.clear();
    panel.replaceChildren();
    const x = el('div', 'zk-x', '✕');
    x.addEventListener('click', (e) => { e.stopPropagation(); closePanel(); });
    panel.append(x, ZkRender.build(info, viewOf(o, { more: full, panel: true, onLate: () => { if (panelOcc === o) placePanel(); } })));
    const st = statusOf.get(o.key) ?? UNKNOWN;
    const setSt = (n) => {
      applyStatus(o.key, n);
      send({ type: 'setStatus', key: o.key, status: n }).catch(() => {});
      closePanel();
    };
    if (full) {
      const row2 = el('div', 'zk-row');
      row2.append(btn('zk-sm', L('和后一个词合并', 'Join with next word'), () => { closePanel(); mergeWithNext(o); }),
        btn('zk-sm', L('拆开', 'Split'), () => {
          closePanel();
          if (form.length < 2) { toast(L('单字没法再拆', 'A single character can\'t be split')); return; }
          send({ type: 'splitWord', form, key: o.key }).then(r => toast(r.ok ? L(`「${form}」以后会拆开`, `「${form}」 will be split from now on`) : r.error));
        }));
      panel.appendChild(row2);
      const gh = gramReady ? ZkGram.find(o.node, o.start) : [];
      if (gh.length) {
        panel.appendChild(gramBox(gh, true));
        const row3 = el('div', 'zk-row');
        for (const h of gh) row3.append(btn('zk-sm', L(`「${h.trad ? h.p.nameT : h.p.name}」我会了，不再标`, `I know 「${h.trad ? h.p.nameT : h.p.name}」, stop marking it`), () => { closePanel(); hideGrammar(h.p.id); }));
        panel.appendChild(row3);
      }
    }
    const tools=el('div','zk-row');
    tools.append(btn('zk-sm',L('发音','Listen'),()=>pronounce(o)),
      btn('zk-sm',L('辨析','Compare'),()=>showDetail(o,'compare',true)),
      btn('zk-sm',L('拆字','Characters'),()=>showDetail(o,'break',true)));
    if(info.split)tools.append(btn('zk-sm',L('存离合词','Save verb'),()=>saveVerb(o)));
    panel.append(tools);
    const row = el('div', 'zk-row zk-main');
    row.append(btn('zk-k' + (st === KNOWN ? ' zk-on' : ''), L('认识', 'Known'), () => setSt(KNOWN)),
      btn('zk-l' + (st === LEARNING ? ' zk-on' : ''), L('学习中', 'Learning'), () => setSt(LEARNING)),
      btn('zk-u' + (st === UNKNOWN ? ' zk-on' : ''), L('不认识', 'Unknown'), () => setSt(UNKNOWN)));
    if (!full) row.append(btn('zk-m', L('更多', 'More'), async () => {
      if (!gramReady) await loadGram();
      if (panelOcc === o) renderPanel(o, form, info, true);
    }));
    panel.appendChild(row);
    placePanel();
  }
  // Double-click on desktop or double-tap on a touchscreen.
  let lastTap = null;
  function flash(o) {
    try { const r = makeRange(o); hoverHl.add(r); setTimeout(() => hoverHl.delete(r), 600); } catch (e) { /* ignore */ }
  }
  let lastTouchTap = 0;
  function toggleKnown(o) {
    closePanel();
    const next = statusOf.get(o.key) === KNOWN ? UNKNOWN : KNOWN;
    applyStatus(o.key, next);
    send({ type: 'setStatus', key: o.key, status: next }).catch(() => {});
    toast(next === KNOWN ? L('认识', 'Known') : L('不认识', 'Unknown'));
    flash(o);
    clearSel();
  }
  function onDoubleClick(e) {
    if (!active || !e.isTrusted || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (e.target?.matches?.('[data-zk="player"]')) return; // Handled inside the video reader.
    // Firefox can send a compatibility mouse event after the touch handler already ran.
    if (e.mozInputSource === 5 || Date.now() - lastTouchTap < 600) return;
    if (isEditable(e.target) || e.target.closest?.('a[href],button,label,[role="button"],[role="link"],#zk-panel,#zk-tooltip,#zk-toast,#zk-trail')) return;
    const o = occAtPoint(e.clientX, e.clientY);
    if (!o || statusOf.get(o.key) === LEARNING) return;
    e.preventDefault();
    e.stopPropagation();
    toggleKnown(o);
  }
  function onTap(e, x, y) {
    const o = occAtPoint(x, y), now = Date.now();
    if (o) lastTouchTap = now;
    if (!o) { lastTap = null; return; }
    if (lastTap && now - lastTap.t < 330 && lastTap.o.key === o.key && Math.hypot(x - lastTap.x, y - lastTap.y) < 30) {
      lastTap = null;
      if (e.cancelable) e.preventDefault(); // no double-tap zoom
      toggleKnown(o); // On touch, Learning also becomes Known.
      setTimeout(clearSel, 60); setTimeout(clearSel, 250);
      return;
    }
    lastTap = { o, t: now, x, y };
  }
  function onTouchStart(e) {
    if(isUi(e.target)){clearTimeout(holdTimer);holdXY=tapStart=null;holdFired=false;return;}
    if (!active || !settings.touchPanel) return;
    if (panel && panelOcc && !panel.contains(e.target)) closePanel();
    if (e.touches.length !== 1) { clearTimeout(holdTimer); holdXY = null; return; }
    const t = e.touches[0];
    holdXY = [t.clientX, t.clientY];
    tapStart = [t.clientX, t.clientY, Date.now()];
    holdFired = false;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      if (!holdXY) return;
      const o = occAtPoint(holdXY[0], holdXY[1]);
      if (!o) return;
      holdFired = true;
      clearSel();
      try { if (navigator.vibrate) navigator.vibrate(12); } catch (err) { /* ignore */ }
      openPanel(o);
    }, 400);
  }
  function onTouchMove(e) {
    if (!holdXY || !e.touches.length) return;
    const t = e.touches[0];
    if (Math.hypot(t.clientX - holdXY[0], t.clientY - holdXY[1]) > 10) { clearTimeout(holdTimer); holdXY = null; }
  }
  function onTouchEnd(e) {
    clearTimeout(holdTimer); holdXY = null;
    if (!holdFired && tapStart && e.type === 'touchend' && e.changedTouches.length === 1) {
      const t = e.changedTouches[0];
      if (Date.now() - tapStart[2] < 350 && Math.hypot(t.clientX - tapStart[0], t.clientY - tapStart[1]) < 10) onTap(e, t.clientX, t.clientY);
    }
    tapStart = null;
    if (holdFired) { if (e.cancelable) e.preventDefault(); clearSel(); setTimeout(clearSel, 60); setTimeout(clearSel, 300); setTimeout(() => { holdFired = false; }, 400); }
  }
  function onContextMenu(e) {
    // Firefox on Android fires contextmenu on a long press: keep its menu and text selection away
    if (!active || !settings.touchPanel) return;
    if (holdFired || (e.mozInputSource === 5 && occAtPoint(e.clientX, e.clientY))) {
      e.preventDefault(); e.stopPropagation(); clearSel();
      if (!holdFired) { const o = occAtPoint(e.clientX, e.clientY); if (o) { holdFired = true; openPanel(o); setTimeout(() => { holdFired = false; }, 600); } }
    }
  }
  // a double tap on a word on the phone shouldn't select text (it marks the word 认识 instead)
  function onSelectStart(e) { if (holdFired || Date.now() - lastTouchTap < 600) e.preventDefault(); }
  function onMouseDownTouch(e) {
    if (!active || !settings.touchPanel || e.detail < 2) return;
    if (e.mozInputSource !== 5 && Date.now() - lastTouchTap > 600) return;
    if (occAtPoint(e.clientX, e.clientY)) { e.preventDefault(); clearSel(); }
  }

  // ---------------- keys ----------------
  function isEditable(t) {
    if (!t || t.nodeType !== 1) return false;
    if (t.isContentEditable) return true;
    const tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  const CODE_ALIASES = { '`': ['Backquote'], '-': ['Minus'], '=': ['Equal'] };
  function keyMatches(e, setting) {
    if (!setting) return false;
    const s = String(setting).toLowerCase();
    if (e.key.toLowerCase() === s) return true;
    if (/^[0-9]$/.test(s)) return e.code === 'Digit' + s || e.code === 'Numpad' + s;
    if (/^[a-z]$/.test(s)) return e.code === 'Key' + s.toUpperCase();
    return (CODE_ALIASES[s] || []).includes(e.code);
  }

  function onKeyDown(e) {
    if (!active) return;
    if (e.key === 'Control') { control(true); return; }
    if (e.key === 'Shift') {
      if (!shiftDown) { shiftDown = true; if(settings.popMode==='shift')updateTooltip(); }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (isEditable(e.target) || isEditable(document.activeElement)) return;
    const k = settings, child=trail.current();
    const own = (fn) => { e.preventDefault(); e.stopImmediatePropagation(); fn(); };
    if(e.key==='Escape' && (child || panelOcc || tooltip?.classList.contains('zk-show'))){
      return own(()=>{
        if(e.repeat)return;
        if(child?.detail){child.request=child.detail=null;trail.render(child)}
        else if(child)trail.back();
        else if(detail && !panelOcc){detail=null;detailId++;updateTooltip()}
        else closeAll();
      });
    }
    if (!child && keyMatches(e, k.keyDefine)) {
      const sel = window.getSelection();
      const text = sel ? sel.toString().replace(/\s+/g, '') : '';
      if (text && HAN.test(text)) {
        e.preventDefault(); e.stopImmediatePropagation();
        send({ type: 'defineWord', text }).then(r => {
          if (r.ok) { sel.removeAllRanges(); toast(L(`「${text}」现在算一个词了`, `「${text}」 is one word now`)); }
          else toast(r.error);
        });
        return;
      }
    }
    // Shift+4: every red (unknown) word on this page -> known
    if (!child && e.shiftKey && (e.code === 'Digit4' || e.key === '$')) {
      e.preventDefault(); e.stopImmediatePropagation();
      sendStats();
      setTimeout(() => send({ type: 'markPageKnown' }).then(r => {
        toast(r && r.n ? L(`本页 ${r.n} 个生词已标成认识（在工具栏图标里可以撤销）`, `${r.n} unknown words on this page marked known (undo in the toolbar menu)`) : L('本页没有生词', 'No unknown words on this page'));
      }).catch(() => {}), 150);
      return;
    }
    const o0 = child || hovered;
    if (!o0) return;
    if (!child && keyMatches(e, k.keyGram || 'g')) return own(() => (e.shiftKey ? toggleGramLines() : showGrammar(o0)));
    if (child || tooltipWanted()) {
      if(keyMatches(e,k.keyVerb||'x') && o0.hasVerb)return own(()=>{if(!e.repeat)saveVerb(o0)});
      if(child){
        if(keyMatches(e,k.keyCompare||'v'))return own(()=>trail.detail(child,'compare'));
        if(keyMatches(e,k.keyBreak||'b'))return own(()=>trail.detail(child,'break'));
        if(keyMatches(e,k.keyMore||'d'))return own(()=>{
          child.more=!child.more;child.detail=null;child.request=null;trail.render(child);
        });
        if(keyMatches(e,k.keyEnglish||'e') && k.showEn===false)return own(()=>{
          child.english=!child.english;trail.render(child);
        });
      }
      if(keyMatches(e,k.keyPlay||'p'))return own(()=>{if(!e.repeat)pronounce(o0,e.shiftKey)});
      if(keyMatches(e,k.keyCompare||'v'))return own(()=>showDetail(o0,'compare'));
      if(keyMatches(e,k.keyBreak||'b'))return own(()=>showDetail(o0,'break'));
      if (keyMatches(e, k.keyMore || 'd')) return own(() => { more = !more; card = null; detail=null; detailId++; updateTooltip(); });
      if (keyMatches(e, k.keyEnglish || 'e') && k.showEn === false) return own(() => { english = !english; updateTooltip(); });
      if (keyMatches(e, k.keyCopy || 'c')) return own(() => copyWord(o0));
      if (!child && keyMatches(e, k.keyNext || 'n')) return own(() => { const n = nextOcc(o0); if (n) setHover(n); });
    }
    if (keyMatches(e, k.keySave || 'r')) return own(() => {
      const form = o0.form, c = sentenceFor(o0, form);
      send({ type: 'saveWord', key: o0.key, form, before: c.before, after: c.after, url: location.href, title: document.title })
        .then(r => toast(child ? (r.dup ? L('已存过这个词','Already saved') : L('已存词语 ','Saved ')+form) : r.dup ? L(`「${form}」和这句话已经存过了`, `「${form}」 is already saved with this sentence`) : L(`已存「${form}」和这句话`, `Saved 「${form}」 with its sentence`))).catch(() => toast(L('没存成功', 'Couldn\'t save')));
    });
    if (!child && keyMatches(e, k.keyLang || 'q')) {
      e.preventDefault(); e.stopImmediatePropagation();
      cycleLang(); updateTooltip();
      return;
    }
    if (!child && keyMatches(e, k.keyMerge || 'm')) {
      e.preventDefault(); e.stopImmediatePropagation();
      mergeWithNext(hovered);
      return;
    }
    if (keyMatches(e, k.keyAnki)) {
      e.preventDefault(); e.stopImmediatePropagation();
      const o = o0;
      const form = o.form;
      const ctx = sentenceFor(o, form);
      toast(L('正在加到 Anki…', 'Adding to Anki…'));
      send({ type: 'ankiAdd', key: o.key, form, ...ctx, url: location.href, title: document.title }).then(r => {
        if (r.ok) { if (r.status !== undefined) applyStatus(o.key, r.status); toast(L(`「${form}」已加到 Anki`, `Added 「${form}」 to Anki`)); }
        else toast(r.error);
      }).catch(() => toast(L('加到 Anki 失败', 'Couldn\'t add to Anki')));
      return;
    }
    if (!child && keyMatches(e, k.keySplit)) {
      e.preventDefault(); e.stopImmediatePropagation();
      const form = hovered.form;
      send({ type: 'splitWord', form, key: hovered.key }).then(r => toast(r.ok ? L(`「${form}」以后会拆开`, `「${form}」 will be split from now on`) : r.error));
      return;
    }
    const cur = child ? child.data.status : statusOf.get(o0.key) ?? UNKNOWN;
    let next = null;
    if (keyMatches(e, k.keyKnown)) next = KNOWN;
    else if (keyMatches(e, k.keyLearning)) next = LEARNING;
    else if (keyMatches(e, k.keyUnknown)) next = UNKNOWN;
    else if (keyMatches(e, k.keyCycle)) next = (cur + 1) % 3; // known -> learning -> unknown -> known
    if (next === null) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const key = o0.key;
    applyStatus(key, next);
    send({ type: 'setStatus', key, status: next }).catch(() => {});
  }

  function onKeyUp(e) {
    if (e.key === 'Control') control(false);
    if (e.key === 'Shift') { shiftDown = false; if(settings.popMode==='shift')updateTooltip(); }
  }

  function onBlur() { shiftDown = ctrlDown = false; closeAll(); }
  function onResize(){
    if(panelOcc)placePanel();else if(hovered)positionTooltip();
    trail.layout();
  }

  function onVisible() { if (!document.hidden) scheduleStats(); }

  // ---------------- lifecycle ----------------
  function computeActive() {
    return ready && !!settings && settings.enabled && !(settings.disabledSites || []).includes(location.hostname);
  }

  function start() {
    if (active) return;
    active = true;
    reading.start();
    CSS.highlights.set('zk-learning', hl[LEARNING]);
    CSS.highlights.set('zk-unknown', hl[UNKNOWN]);
    CSS.highlights.set('zk-hover', hoverHl);
    io = new IntersectionObserver((list) => { for (const x of list) if (x.isIntersecting) { if (!near.has(x.target)) enterBlock(x.target); } else if (near.has(x.target)) leaveBlock(x.target); }, { rootMargin: '400px 0px' });
    observer = new MutationObserver(onMutations);
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    pruneTimer = setInterval(prune, 20000);
    window.addEventListener('mousemove', onMouseMove, { passive: true, capture: true });
    window.addEventListener('mouseout', onMouseOut, true);
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('scroll', placePanel, { passive: true, capture: true });
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true, capture: true });
    window.addEventListener('touchend', onTouchEnd, { passive: false, capture: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: false, capture: true });
    window.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('selectstart', onSelectStart, true);
    window.addEventListener('mousedown', onMouseDownTouch, true);
    window.addEventListener('dblclick', onDoubleClick, true);
    dirty.add(document.body || document.documentElement);
    if (gramReady) ZkGram.setState(settings.gram);
    flush();
  }

  function stop() {
    if (!active) return;
    active = false;
    reading.stop();
    shiftDown = ctrlDown = false;
    cancelLeave();clearTimeout(scrollTimer);trail.destroy();
    gen++;
    observer && observer.disconnect();
    clearInterval(pruneTimer);
    window.removeEventListener('mousemove', onMouseMove, true);
    window.removeEventListener('mouseout', onMouseOut, true);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('scroll', placePanel, true);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('touchstart', onTouchStart, true);
    window.removeEventListener('touchmove', onTouchMove, true);
    window.removeEventListener('touchend', onTouchEnd, true);
    window.removeEventListener('touchcancel', onTouchEnd, true);
    window.removeEventListener('contextmenu', onContextMenu, true);
    document.removeEventListener('selectstart', onSelectStart, true);
    window.removeEventListener('mousedown', onMouseDownTouch, true);
    window.removeEventListener('dblclick', onDoubleClick, true);
    closePanel();
    if (io) { io.disconnect(); io = null; }
    gramQueue.clear(); dirty.clear(); walker = null; near.clear(); blockNodes.clear(); lastStats = '';
    if (gramReady) ZkGram.stop();
    setHover(null);
    hl[LEARNING].clear(); hl[UNKNOWN].clear(); hoverHl.clear();
    nodeOccs = new WeakMap();
    keyOccs.clear(); statusOf.clear(); pending.clear();
    if (tooltip) { tooltip.remove(); tooltip = null; }
    clearTimeout(statsTimer); statsTimer = null;
    send({ type: 'pageStats', stats: { known: 0, total: 0, unknownWords: [], learningWords: [] } }).catch(() => {});
  }

  async function refreshAll() {
    const keys = [...keyOccs.keys()];
    if (!keys.length) return;
    const res = await send({ type: 'statuses', keys });
    for (const k of keys) applyStatus(k, res[k]);
  }

  browser.runtime.onMessage.addListener((msg) => {
    if (!active) return;
    if (msg.type === 'statusChanged') {
      if (statusOf.get(msg.key) !== msg.status) applyStatus(msg.key, msg.status);
    } else if (msg.type === 'refreshAll') {
      refreshAll();
    } else if (msg.type === 'rescan') {
      stop();
      start();
    }
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if(area==='local' && changes.studySites && active){
      reading.configure();
      for(const set of keyOccs.values())for(const o of set)o.info=null;
      if(hovered){lastOpened=null;updateTooltip()}
    }
    if (area !== 'local' || !changes.settings) return;
    settings = { ...settings, ...(changes.settings.newValue || {}) };
    const want = computeActive();
    if (want && !active) start();
    else if (!want && active) stop();
    else {
      updateTooltip();
      const was = changes.settings.oldValue && changes.settings.oldValue.gram;
      if (active && JSON.stringify(was) !== JSON.stringify(settings.gram)) restartGram();
    }
    const oldEnabled = changes.settings.oldValue ? changes.settings.oldValue.enabled !== false : true;
    if (window === window.top && document.hasFocus() && oldEnabled !== settings.enabled) {
      toast(settings.enabled ? L('字库：高亮已打开', '字库: highlights on') : L('字库：高亮已关闭', '字库: highlights off'));
    }
  });

  send({ type: 'init' }).then((res) => {
    settings = res.settings;
    // ad and tracking frames are too small to read: don't start in them unless they grow
    const tiny = () => window !== window.top && (window.innerWidth < 200 || window.innerHeight < 80);
    if (tiny()) {
      const grow = () => { if (tiny()) return; window.removeEventListener('resize', grow); ready = true; if (computeActive()) start(); };
      window.addEventListener('resize', grow);
      return;
    }
    ready = true;
    if (computeActive()) start();
  }).catch(() => {});
})();
