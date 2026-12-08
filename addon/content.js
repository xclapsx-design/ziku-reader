(() => {
  'use strict';
  if (window.__zikuLoaded) return;
  window.__zikuLoaded = true;
  if (typeof Highlight === 'undefined' || !window.CSS || !CSS.highlights) return; // needs Firefox 140+

  const KNOWN = 0, LEARNING = 1, UNKNOWN = 2;
  const HAN = /[㐀-鿿豈-﫿〇]|[\ud840-\ud8bf][\udc00-\udfff]/;
  const SKIP_SELECTOR = 'script,style,noscript,textarea,input,select,option,template,[contenteditable=""],[contenteditable="true"],#zk-tooltip,#zk-toast,#zk-panel';
  const MAX_BATCH_NODES = 400, MAX_BATCH_CHARS = 40000;

  let settings = null;
  let active = false;

  const statusOf = new Map();          // key -> status
  const nodeOccs = new WeakMap();      // Text -> occ[]
  const keyOccs = new Map();           // key -> Set<occ>
  const pending = new Set();           // Text nodes waiting for segmentation
  let flushing = false;
  let gen = 0;                         // bumps on every stop() so stale batches are redone

  const hl = { [LEARNING]: new Highlight(), [UNKNOWN]: new Highlight() };
  const hoverHl = new Highlight();
  hoverHl.priority = 1;

  let observer = null, pruneTimer = null;
  let hovered = null, hoverRange = null;
  let mouseX = -1, mouseY = -1, rafPending = false, shiftDown = false;
  let tooltip = null;
  const lookupCache = new Map();

  const send = (msg) => browser.runtime.sendMessage(msg);

  // ---------------- occurrences & highlights ----------------
  function makeRange(o) {
    const r = document.createRange();
    r.setStart(o.node, o.start);
    r.setEnd(o.node, o.end);
    return r;
  }

  function paint(o, st) {
    if (o.range) { hl[LEARNING].delete(o.range); hl[UNKNOWN].delete(o.range); }
    if (st === LEARNING || st === UNKNOWN) {
      try {
        if (!o.range) o.range = makeRange(o);
        hl[st].add(o.range);
      } catch (e) { /* node changed under us */ }
    }
  }

  function removeNodeOccs(node) {
    const occs = nodeOccs.get(node);
    if (!occs) return;
    for (const o of occs) {
      if (o.range) { hl[LEARNING].delete(o.range); hl[UNKNOWN].delete(o.range); }
      const set = keyOccs.get(o.key);
      if (set) { set.delete(o); if (!set.size) keyOccs.delete(o.key); }
      if (hovered === o) setHover(null);
    }
    nodeOccs.delete(node);
  }

  function applyStatus(key, st) {
    statusOf.set(key, st);
    const set = keyOccs.get(key);
    if (set) for (const o of set) paint(o, st);
    if (hovered && hovered.key === key) updateTooltip();
    scheduleStats();
  }

  // ---------------- page comprehension stats ----------------
  let statsTimer = null;
  function scheduleStats() {
    clearTimeout(statsTimer);
    statsTimer = setTimeout(sendStats, 800);
  }
  function sendStats() {
    if (!active) return;
    let known = 0, total = 0;
    const unknownWords = [], learningWords = [];
    for (const [key, set] of keyOccs) {
      let n = 0;
      for (const o of set) if (o.node.isConnected) n++;
      if (!n) continue;
      total += n;
      const st = statusOf.get(key);
      if (st === KNOWN) known += n;
      else if (st === LEARNING) learningWords.push(key);
      else unknownWords.push(key);
    }
    send({ type: 'pageStats', stats: { known, total, unknownWords, learningWords } }).catch(() => {});
  }

  function prune() {
    for (const [key, set] of keyOccs) {
      for (const o of set) {
        if (!o.node.isConnected) {
          if (o.range) { hl[LEARNING].delete(o.range); hl[UNKNOWN].delete(o.range); }
          set.delete(o);
          nodeOccs.delete(o.node);
        }
      }
      if (!set.size) keyOccs.delete(key);
    }
  }

  // ---------------- scanning ----------------
  function acceptable(node) {
    const p = node.parentElement;
    if (!p || !HAN.test(node.data)) return false;
    return !p.closest(SKIP_SELECTOR);
  }

  function scan(root) {
    if (!root) return;
    if (root.nodeType === Node.TEXT_NODE) {
      if (acceptable(root)) enqueue(root);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
    if (root.nodeType === Node.ELEMENT_NODE && root.closest(SKIP_SELECTOR)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) if (acceptable(n)) pending.add(n);
    flush();
  }

  function enqueue(node) {
    pending.add(node);
    flush();
  }

  async function flush() {
    if (flushing || !active) return;
    flushing = true;
    try {
      while (pending.size && active) {
        const nodes = [], texts = [];
        let chars = 0;
        for (const n of pending) {
          pending.delete(n);
          if (!n.isConnected) continue;
          nodes.push(n); texts.push(n.data); chars += n.data.length;
          if (nodes.length >= MAX_BATCH_NODES || chars >= MAX_BATCH_CHARS) break;
        }
        if (!nodes.length) break;
        let result;
        const g = gen;
        try { result = await send({ type: 'segment', texts }); } catch (e) { break; }
        if (!active) break;
        if (g !== gen) { for (const n of nodes) pending.add(n); continue; }
        for (let i = 0; i < nodes.length; i++) {
          const node = nodes[i];
          if (node.data !== texts[i]) { pending.add(node); continue; }
          removeNodeOccs(node);
          const occs = [];
          for (const [start, end, key, st] of result[i]) {
            const o = { node, start, end, key, range: null };
            occs.push(o);
            let set = keyOccs.get(key);
            if (!set) keyOccs.set(key, set = new Set());
            set.add(o);
            const cur = statusOf.has(key) ? statusOf.get(key) : st;
            statusOf.set(key, cur);
            paint(o, cur);
          }
          if (occs.length) nodeOccs.set(node, occs);
        }
        scheduleStats();
        await new Promise(r => setTimeout(r, 0));
      }
    } finally {
      flushing = false;
    }
  }

  function onMutations(muts) {
    for (const m of muts) {
      if (m.type === 'characterData') {
        const node = m.target;
        if ((tooltip && tooltip.contains(node)) || (toastEl && toastEl.contains(node))) continue;
        removeNodeOccs(node);
        if (acceptable(node)) enqueue(node);
      } else {
        if (tooltip && (m.target === tooltip || tooltip.contains(m.target))) continue;
        if (toastEl && (m.target === toastEl || toastEl.contains(m.target))) continue;
        for (const n of m.addedNodes) if (n !== tooltip && n !== toastEl) scan(n);
      }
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
    for (const o of occs) if (idx >= o.start && idx < o.end) return o;
    return null;
  }

  function setHover(o) {
    if (o === hovered) return;
    hovered = o;
    if (hoverRange) { hoverHl.delete(hoverRange); hoverRange = null; }
    if (o) {
      try { hoverRange = makeRange(o); hoverHl.add(hoverRange); } catch (e) { hovered = null; }
    }
    updateTooltip();
  }

  function updateHover() {
    rafPending = false;
    if (!active || mouseX < 0) return;
    setHover(occAtPoint(mouseX, mouseY));
  }

  function requestHover() {
    if (!rafPending) { rafPending = true; requestAnimationFrame(updateHover); }
  }

  function onMouseMove(e) { mouseX = e.clientX; mouseY = e.clientY; requestHover(); }
  function onMouseOut(e) { if (!e.relatedTarget) { mouseX = -1; setHover(null); } }

  // ---------------- tooltip ----------------
  const STATUS_LABEL = ['认识', '学习中', '不认识'];

  function tooltipWanted() {
    if (!hovered || !settings) return false;
    if (settings.tooltip === 'hover') return true;
    if (settings.tooltip === 'shift') return shiftDown;
    return false;
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  const gramAt = (o) => (o && typeof ZkGram !== 'undefined') ? ZkGram.at(o.node, o.start) : [];
  const LVN = { 5: 'HSK 5', 6: 'HSK 6', 7: 'HSK 7–9' };
  // grammar explanation box (句型雷达)
  function gramBox(hits, full) {
    const box = el('div', 'zk-g');
    for (const h of hits) {
      const p = h.p, t = h.trad;
      box.appendChild(el('div', 'zk-gh', `语法 · ${LVN[p.lv]} · ${t ? p.nameT : p.name}`));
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
    toast('这个语法以后不再标出');
  }
  async function updateTooltip() {
    const g = gramAt(hovered), gramOnly = !tooltipWanted() && g.length && settings && settings.gramHover !== false;
    if (!tooltipWanted() && !gramOnly) { if (tooltip) tooltip.classList.remove('zk-show'); return; }
    const o = hovered;
    if (gramOnly) {
      if (!tooltip) { tooltip = document.createElement('div'); tooltip.id = 'zk-tooltip'; document.documentElement.appendChild(tooltip); }
      tooltip.replaceChildren(gramBox(g, true));
      tooltip.appendChild(el('div', 'zk-st', '按住 Shift 看这个词的释义'));
      tooltip.classList.add('zk-show');
      positionTooltip();
      return;
    }
    if (!tooltip) {
      tooltip = document.createElement('div');
      tooltip.id = 'zk-tooltip';
      document.documentElement.appendChild(tooltip);
    }
    const form = o.node.data.slice(o.start, o.end);
    let info, zh = null;
    try { [info, zh] = await Promise.all([getInfo(o.key), wantsZh() ? getZh(o.key) : null]); } catch (e) { return; }
    if (hovered !== o || !tooltipWanted()) return;
    tooltip.replaceChildren();
    fillWordInfo(tooltip, o, form, info, zh);
    const gh = gramAt(o);
    if (gh.length) tooltip.appendChild(gramBox(gh, true));
    const st = statusOf.get(o.key);
    const k = settings;
    tooltip.appendChild(el('div', 'zk-st',
      `${STATUS_LABEL[st] ?? ''}  ·  ${k.keyKnown} 认识  ${k.keyLearning} 学习中  ${k.keyUnknown} 不认识  ${k.keyCycle} 切换  ` +
      `${(k.keyMerge || 'm').toUpperCase()} 和后一个词合并  ${k.keySplit.toUpperCase()} 拆开  ${(k.keyLang || 'q').toUpperCase()} 中/英释义  ` +
      `${k.keyAnki.toUpperCase()} 加到Anki  选中后按${k.keyDefine.toUpperCase()} 合成一个词`));
    tooltip.classList.add('zk-show');
    positionTooltip();
  }

  // ---------------- definitions (English: CC-CEDICT, Chinese: 萌典) ----------------
  const zhCache = new Map();
  function getInfo(key) {
    let p = lookupCache.get(key);
    if (!p) { p = send({ type: 'lookup', key }); lookupCache.set(key, p); p.catch(() => lookupCache.delete(key)); }
    return p;
  }
  function getZh(key) {
    let p = zhCache.get(key);
    if (!p) { p = send({ type: 'lookupZh', key }); zhCache.set(key, p); p.then(r => { if (!r || !r.ok) zhCache.delete(key); }, () => zhCache.delete(key)); }
    return p;
  }
  const defLang = () => (settings && settings.defLang) || 'en';
  const wantsZh = () => defLang() !== 'en';
  // single characters of a word the dictionary doesn't have, so a merged word still gets meanings
  async function charFallback(form) {
    const chars = [...new Set([...form])].slice(0, 6);
    const infos = await Promise.all(chars.map(c => getInfo(c).catch(() => null)));
    return chars.map((c, i) => [c, infos[i]]).filter(x => x[1] && x[1].entries.length);
  }
  function fillWordInfo(box, o, form, info, zh) {
    box.appendChild(el('div', 'zk-word', form === o.key ? form : `${form}（${o.key}）`));
    const en = defLang() !== 'zh';
    if (info.entries.length) {
      box.appendChild(el('div', 'zk-py', [...new Set(info.entries.map(e => e.pinyin))].join(' / ')));
      box.appendChild(el('div', 'zk-zy', [...new Set(info.entries.map(e => e.zhuyin))].join(' / ')));
    } else if (zh && zh.ok) {
      box.appendChild(el('div', 'zk-py', [...new Set(zh.entries.map(e => e.pinyin))].join(' / ')));
      box.appendChild(el('div', 'zk-zy', [...new Set(zh.entries.map(e => e.zhuyin))].join(' / ')));
    }
    if (info.expl) box.appendChild(el('div', 'zk-def', '解释：' + info.expl));
    if (en) {
      if (info.entries.length) for (const e of info.entries.slice(0, 3)) box.appendChild(el('div', 'zk-def', e.defs));
      else {
        const fb = el('div', 'zk-def', '（英文词典里没有这个词，下面是每个字的意思）');
        box.appendChild(fb);
        charFallback(o.key).then(list => { for (const [c, inf] of list) box.insertBefore(el('div', 'zk-def', `${c} ${inf.entries[0].pinyin}：${inf.entries[0].defs}`), fb.nextSibling); positionTooltip(); });
      }
    }
    if (wantsZh()) {
      const z = el('div', 'zk-zh');
      if (zh && zh.ok) {
        z.appendChild(el('div', 'zk-zhh', '萌典（国语辞典）'));
        let n = 0;
        for (const h of zh.entries) for (const d of h.defs) {
          if (n >= 4) break;
          n++;
          z.appendChild(el('div', 'zk-def', `${n}. ${d.type ? '〔' + d.type + '〕' : ''}${d.def}`));
          if (d.ex) z.appendChild(el('div', 'zk-ex', d.ex));
        }
      } else z.appendChild(el('div', 'zk-zhh', zh ? '萌典里没有这个词（或者现在没联网）' : '萌典加载中…'));
      box.appendChild(z);
    }
    if (info.combos && info.combos.length) box.appendChild(el('div', 'zk-combo', '常见词组：' + info.combos.join('  ')));
  }
  function cycleLang() {
    const order = ['en', 'zh', 'both'], next = order[(order.indexOf(defLang()) + 1) % 3];
    settings.defLang = next;
    browser.storage.local.get('settings').then(r => browser.storage.local.set({ settings: { ...(r.settings || {}), defLang: next } }));
    toast({ en: '释义：英文', zh: '释义：中文（萌典）', both: '释义：中英都显示' }[next]);
    return next;
  }
  function nextOcc(o) {
    const occs = nodeOccs.get(o.node);
    if (occs) { const n = occs.find(x => x.start === o.end); if (n) return n; }
    // the next word may start in the following text node (e.g. inside a link or <b>)
    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
    walker.currentNode = o.node;
    let t = walker.nextNode(), hops = 0;
    if (o.end < o.node.data.length) return null; // something non-Chinese follows in the same node
    while (t && hops < 3) {
      if (t.data.length) {
        const occ = (nodeOccs.get(t) || []).find(x => x.start === 0);
        return occ || null;
      }
      t = walker.nextNode(); hops++;
    }
    return null;
  }
  async function mergeWithNext(o) {
    const n = nextOcc(o);
    if (!n) { toast('后面没有紧挨着的词'); return; }
    const a = o.node.data.slice(o.start, o.end), b = n.node.data.slice(n.start, n.end);
    const r = await send({ type: 'mergeWords', text: a + b, prev: a });
    toast(r.ok ? `「${a + b}」现在算一个词了` : r.error);
  }

  function positionTooltip() {
    if (!tooltip || !hoverRange) return;
    const r = hoverRange.getBoundingClientRect();
    const tw = tooltip.offsetWidth, th = tooltip.offsetHeight;
    let left = Math.min(Math.max(4, r.left), window.innerWidth - tw - 4);
    let top = r.bottom + 6;
    if (top + th > window.innerHeight - 4) top = r.top - th - 6;
    tooltip.style.setProperty('left', `${left}px`, 'important');
    tooltip.style.setProperty('top', `${Math.max(4, top)}px`, 'important');
  }

  // ---------------- sentence context & toast ----------------
  const SENT_END = /[。！？!?；;\n…]/;
  function sentenceFor(o, form) {
    let block = o.node.parentElement;
    for (let i = 0; i < 8 && block && block.parentElement; i++) {
      const d = getComputedStyle(block).display;
      if (!d.startsWith('inline') && d !== 'contents') break;
      block = block.parentElement;
    }
    let full = o.node.data, idx = o.start;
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
    const form = o.node.data.slice(o.start, o.end);
    panel.replaceChildren(el('div', 'zk-word', form));
    panel.classList.add('zk-show');
    placePanel();
    let info;
    try { info = await getInfo(o.key); } catch (e) { return; }
    if (panelOcc !== o) return;
    renderPanel(o, form, info, false, null);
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
  function renderPanel(o, form, info, more, zh) {
    panel.replaceChildren();
    const x = el('div', 'zk-x', '✕');
    x.addEventListener('click', (e) => { e.stopPropagation(); closePanel(); });
    panel.appendChild(x);
    const head = el('div', 'zk-head');
    head.appendChild(el('span', 'zk-word', form === o.key ? form : `${form}（${o.key}）`));
    if (info.entries.length) head.appendChild(el('span', 'zk-py', [...new Set(info.entries.map(e => e.pinyin))].join(' / ')));
    panel.appendChild(head);
    if (!more) panel.appendChild(el('div', 'zk-def1', info.entries.length ? info.entries[0].defs.split('; ').slice(0, 2).join('; ') : '（英文词典里没有这个词，点“更多”）'));
    if (info.expl) panel.appendChild(el('div', 'zk-def', '解释：' + info.expl));
    const gh = gramAt(o);
    if (gh.length && !more) panel.appendChild(gramBox(gh, false));
    const st = statusOf.get(o.key) ?? UNKNOWN;
    const setSt = (n) => {
      applyStatus(o.key, n);
      send({ type: 'setStatus', key: o.key, status: n }).catch(() => {});
      closePanel();
    };
    const row = el('div', 'zk-row');
    row.append(btn('zk-k' + (st === KNOWN ? ' zk-on' : ''), '认识', () => setSt(KNOWN)),
      btn('zk-l' + (st === LEARNING ? ' zk-on' : ''), '学习中', () => setSt(LEARNING)),
      btn('zk-u' + (st === UNKNOWN ? ' zk-on' : ''), '不认识', () => setSt(UNKNOWN)));
    if (!more) row.append(btn('zk-m', '更多', async () => {
      renderPanel(o, form, info, true, null);
      const z = await getZh(o.key).catch(() => null);
      if (panelOcc === o) renderPanel(o, form, info, true, z || { ok: false, entries: [] });
    }));
    panel.appendChild(row);
    if (more) {
      const box = el('div', 'zk-more');
      // full English + 萌典 definitions regardless of the hover-popup language setting
      const keep = settings.defLang; settings.defLang = 'both';
      fillWordInfo(box, o, form, info, zh);
      settings.defLang = keep;
      box.removeChild(box.firstChild); // the word itself is already in the header
      const py = box.querySelector('.zk-py'); if (py) py.remove();
      const row2 = el('div', 'zk-row');
      row2.append(btn('zk-sm', '和后一个词合并', () => { closePanel(); mergeWithNext(o); }),
        btn('zk-sm', '拆开', () => {
          closePanel();
          if (form.length < 2) { toast('单字没法再拆'); return; }
          send({ type: 'splitWord', form, key: o.key }).then(r => toast(r.ok ? `「${form}」以后会拆开` : r.error));
        }));
      box.appendChild(row2);
      if (gh.length) {
        box.appendChild(gramBox(gh, true));
        const row3 = el('div', 'zk-row');
        for (const h of gh) row3.append(btn('zk-sm', `「${h.trad ? h.p.nameT : h.p.name}」我会了，不再标`, () => { closePanel(); hideGrammar(h.p.id); }));
        box.appendChild(row3);
      }
      panel.appendChild(box);
    }
    placePanel();
  }
  // double tap a word: mark it 认识 right away
  let lastTap = null;
  function flash(o) {
    try { const r = makeRange(o); hoverHl.add(r); setTimeout(() => hoverHl.delete(r), 600); } catch (e) { /* ignore */ }
  }
  let lastTouchTap = 0;
  function onTap(e, x, y) {
    const o = occAtPoint(x, y), now = Date.now();
    if (o) lastTouchTap = now;
    if (!o) { lastTap = null; return; }
    if (lastTap && now - lastTap.t < 330 && lastTap.o.key === o.key && Math.hypot(x - lastTap.x, y - lastTap.y) < 30) {
      lastTap = null;
      if (e.cancelable) e.preventDefault(); // no double-tap zoom
      closePanel();
      // double tap: 认识 ⇄ 不认识 (学习中 also becomes 认识)
      const next = (statusOf.get(o.key) ?? UNKNOWN) === KNOWN ? UNKNOWN : KNOWN;
      applyStatus(o.key, next);
      send({ type: 'setStatus', key: o.key, status: next }).catch(() => {});
      toast(next === KNOWN ? '认识' : '不认识');
      flash(o);
      clearSel(); setTimeout(clearSel, 60); setTimeout(clearSel, 250);
      return;
    }
    lastTap = { o, t: now, x, y };
  }
  function onTouchStart(e) {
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
    if (e.mozInputSource !== 5 && Date.now() - lastTouchTap > 600) return; // real mouse: keep double-click selection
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
    if (e.key === 'Shift') {
      if (!shiftDown) { shiftDown = true; updateTooltip(); }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (isEditable(e.target) || isEditable(document.activeElement)) return;
    const k = settings;
    if (keyMatches(e, k.keyDefine)) {
      const sel = window.getSelection();
      const text = sel ? sel.toString().replace(/\s+/g, '') : '';
      if (text && HAN.test(text)) {
        e.preventDefault(); e.stopImmediatePropagation();
        send({ type: 'defineWord', text }).then(r => {
          if (r.ok) { sel.removeAllRanges(); toast(`「${text}」现在算一个词了`); }
          else toast(r.error);
        });
        return;
      }
    }
    // Shift+4: every red (unknown) word on this page -> known
    if (e.shiftKey && (e.code === 'Digit4' || e.key === '$')) {
      e.preventDefault(); e.stopImmediatePropagation();
      sendStats();
      setTimeout(() => send({ type: 'markPageKnown' }).then(r => {
        toast(r && r.n ? `本页 ${r.n} 个生词已标成认识（在工具栏图标里可以撤销）` : '本页没有生词');
      }).catch(() => {}), 150);
      return;
    }
    if (!hovered) return;
    if (keyMatches(e, k.keyLang || 'q')) {
      e.preventDefault(); e.stopImmediatePropagation();
      cycleLang(); updateTooltip();
      return;
    }
    if (keyMatches(e, k.keyMerge || 'm')) {
      e.preventDefault(); e.stopImmediatePropagation();
      mergeWithNext(hovered);
      return;
    }
    if (keyMatches(e, k.keyAnki)) {
      e.preventDefault(); e.stopImmediatePropagation();
      const o = hovered;
      const form = o.node.data.slice(o.start, o.end);
      const ctx = sentenceFor(o, form);
      toast('正在加到 Anki…');
      send({ type: 'ankiAdd', key: o.key, form, ...ctx }).then(r => {
        if (r.ok) { if (r.status !== undefined) applyStatus(o.key, r.status); toast(`「${form}」已加到 Anki`); }
        else toast(r.error);
      }).catch(() => toast('加到 Anki 失败'));
      return;
    }
    if (keyMatches(e, k.keySplit)) {
      e.preventDefault(); e.stopImmediatePropagation();
      const form = hovered.node.data.slice(hovered.start, hovered.end);
      send({ type: 'splitWord', form, key: hovered.key }).then(r => toast(r.ok ? `「${form}」以后会拆开` : r.error));
      return;
    }
    const cur = statusOf.get(hovered.key) ?? UNKNOWN;
    let next = null;
    if (keyMatches(e, k.keyKnown)) next = KNOWN;
    else if (keyMatches(e, k.keyLearning)) next = LEARNING;
    else if (keyMatches(e, k.keyUnknown)) next = UNKNOWN;
    else if (keyMatches(e, k.keyCycle)) next = (cur + 1) % 3; // known -> learning -> unknown -> known
    if (next === null) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const key = hovered.key;
    applyStatus(key, next);
    send({ type: 'setStatus', key, status: next }).catch(() => {});
  }

  function onKeyUp(e) {
    if (e.key === 'Shift') { shiftDown = false; updateTooltip(); }
  }

  function onBlur() { shiftDown = false; updateTooltip(); }

  // ---------------- lifecycle ----------------
  function computeActive() {
    return !!settings && settings.enabled && !(settings.disabledSites || []).includes(location.hostname);
  }

  function start() {
    if (active) return;
    active = true;
    CSS.highlights.set('zk-learning', hl[LEARNING]);
    CSS.highlights.set('zk-unknown', hl[UNKNOWN]);
    CSS.highlights.set('zk-hover', hoverHl);
    observer = new MutationObserver(onMutations);
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    pruneTimer = setInterval(prune, 20000);
    window.addEventListener('mousemove', onMouseMove, { passive: true, capture: true });
    window.addEventListener('mouseout', onMouseOut, true);
    window.addEventListener('scroll', requestHover, { passive: true, capture: true });
    window.addEventListener('scroll', placePanel, { passive: true, capture: true });
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true, capture: true });
    window.addEventListener('touchend', onTouchEnd, { passive: false, capture: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: false, capture: true });
    window.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('selectstart', onSelectStart, true);
    window.addEventListener('mousedown', onMouseDownTouch, true);
    scan(document.body || document.documentElement);
    if (typeof ZkGram !== 'undefined') ZkGram.setState(settings.gram);
  }

  function stop() {
    if (!active) return;
    active = false;
    gen++;
    observer && observer.disconnect();
    clearInterval(pruneTimer);
    window.removeEventListener('mousemove', onMouseMove, true);
    window.removeEventListener('mouseout', onMouseOut, true);
    window.removeEventListener('scroll', requestHover, true);
    window.removeEventListener('scroll', placePanel, true);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('touchstart', onTouchStart, true);
    window.removeEventListener('touchmove', onTouchMove, true);
    window.removeEventListener('touchend', onTouchEnd, true);
    window.removeEventListener('touchcancel', onTouchEnd, true);
    window.removeEventListener('contextmenu', onContextMenu, true);
    document.removeEventListener('selectstart', onSelectStart, true);
    window.removeEventListener('mousedown', onMouseDownTouch, true);
    closePanel();
    if (typeof ZkGram !== 'undefined') ZkGram.stop();
    setHover(null);
    hl[LEARNING].clear(); hl[UNKNOWN].clear(); hoverHl.clear();
    for (const set of keyOccs.values()) for (const o of set) { o.range = null; nodeOccs.delete(o.node); }
    keyOccs.clear(); statusOf.clear(); pending.clear();
    if (tooltip) { tooltip.remove(); tooltip = null; }
    clearTimeout(statsTimer);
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
    if (area !== 'local' || !changes.settings) return;
    settings = { ...settings, ...(changes.settings.newValue || {}) };
    const want = computeActive();
    if (want && !active) start();
    else if (!want && active) stop();
    else { updateTooltip(); if (active && typeof ZkGram !== 'undefined') ZkGram.setState(settings.gram); }
    const oldEnabled = changes.settings.oldValue ? changes.settings.oldValue.enabled !== false : true;
    if (window === window.top && document.hasFocus() && oldEnabled !== settings.enabled) {
      toast(settings.enabled ? '字库：高亮已打开' : '字库：高亮已关闭');
    }
  });

  send({ type: 'init' }).then((res) => {
    settings = res.settings;
    if (computeActive()) start();
  }).catch(() => {});
})();
