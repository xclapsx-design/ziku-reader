// 句型雷达 inside 字库: marks grammar patterns (HSK 5 / 6 / 7–9) with the CSS Highlight API.
// It never changes the page's DOM, so it doesn't disturb 字库's word highlighting.
/* global GPEngine, GP_PATTERNS */
var ZkGram = (function () {
  'use strict';
  const BLOCK = 'p,li,div,td,th,h1,h2,h3,h4,h5,h6,article,section,blockquote,dd,dt,figcaption,pre,body,main,aside,header,footer,nav,form,ul,ol,table,tr,span[role="paragraph"]';
  const SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1, INPUT: 1, SELECT: 1, CODE: 1, OPTION: 1, SVG: 1, TITLE: 1, TEMPLATE: 1 };
  const HAN = /[㐀-鿿]/;
  const TRAD = /[們這說來會對時國過為學發還進門問開關見長點樣經裡於與並後從麼]/g, SIMP = /[们这说来会对时国过为学发还进门问开关见长点样经里于与并后从么]/g;
  const DEF = { on: true, lv: { 5: false, 6: true, 7: true }, hidden: [] };

  let st = { ...DEF }, active = false, compiled = false;
  const hl = { 5: new Highlight(), 6: new Highlight(), 7: new Highlight() };
  let blocks = new Map();          // block element -> { text, hits }
  let nodeHits = new WeakMap();    // text node -> [hit]
  let mo = null, pend = new Set(), timer = 0;

  const allow = (p) => st.lv[p.lv] && !st.hidden.includes(p.id);
  const blockOf = (n) => { const el = n.parentElement; return el && (el.closest(BLOCK) || el); };
  function skipped(n) {
    for (let el = n.parentElement; el; el = el.parentElement) {
      if (SKIP[el.tagName.toUpperCase()] || el.isContentEditable) return true;
      if (el.id === 'zk-tooltip' || el.id === 'zk-panel' || el.id === 'zk-toast' || el.id === 'gp-host') return true;
    }
    return false;
  }
  function textNodesOf(block) {
    const out = [], w = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (blockOf(n) === block && !skipped(n)) out.push(n);
    return out;
  }
  function dropBlock(block) {
    const b = blocks.get(block);
    if (!b) return;
    for (const h of b.hits) for (const r of h.ranges) hl[h.p.lv].delete(r);
    blocks.delete(block);
  }
  function processBlock(block) {
    const nodes = textNodesOf(block);
    let text = '';
    const offs = [];
    for (const n of nodes) { offs.push(text.length); text += n.data; }
    const old = blocks.get(block);
    if (old && old.text === text) return;
    dropBlock(block);
    if (!HAN.test(text)) return;
    const found = GPEngine.find(text, allow);
    const trad = (text.match(TRAD) || []).length > (text.match(SIMP) || []).length;
    const hits = [];
    const pos = (i) => { // text index -> [node, offset]
      let k = nodes.length - 1;
      while (k > 0 && offs[k] > i) k--;
      return [nodes[k], i - offs[k]];
    };
    for (const f of found) {
      const hit = { p: f.p, trad, ranges: [], nodes: new Set() };
      for (const [s, e] of f.ranges) {
        try {
          const [sn, so] = pos(s), [en, eo] = pos(e - 1);
          const r = document.createRange();
          r.setStart(sn, so); r.setEnd(en, eo + 1);
          hit.ranges.push(r);
          hl[f.p.lv].add(r);
          for (let k = nodes.indexOf(sn); k <= nodes.indexOf(en) && k >= 0; k++) hit.nodes.add(nodes[k]);
        } catch (e) { /* node changed */ }
      }
      if (!hit.ranges.length) continue;
      hits.push(hit);
      for (const n of hit.nodes) { const a = nodeHits.get(n) || []; a.push(hit); nodeHits.set(n, a); }
    }
    blocks.set(block, { text, hits });
  }
  function scan(root) {
    if (!active || !root) return;
    const set = new Set(), w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (HAN.test(n.data) && !skipped(n)) { const b = blockOf(n); if (b) set.add(b); }
    for (const b of set) { try { processBlock(b); } catch (e) { /* ignore */ } }
  }
  function onMut(recs) {
    for (const r of recs) {
      if (r.type === 'characterData') { const b = blockOf(r.target); if (b) pend.add(b); }
      for (const n of r.addedNodes) { if (n.nodeType === 1) pend.add(n); else if (n.nodeType === 3 && n.parentElement) pend.add(n.parentElement); }
    }
    clearTimeout(timer);
    timer = setTimeout(() => {
      const a = [...pend]; pend.clear();
      for (const [b] of blocks) if (!b.isConnected) dropBlock(b);
      for (const n of a) if (n.isConnected) scan(n.closest ? (n.closest(BLOCK) || n) : n);
    }, 500);
  }
  function clearAll() {
    for (const k of [5, 6, 7]) hl[k].clear();
    blocks = new Map(); nodeHits = new WeakMap();
  }
  function start() {
    if (active || !st.on) return;
    if (!compiled) { GPEngine.compile(GP_PATTERNS); compiled = true; }
    active = true;
    CSS.highlights.set('zk-g5', hl[5]); CSS.highlights.set('zk-g6', hl[6]); CSS.highlights.set('zk-g7', hl[7]);
    scan(document.body || document.documentElement);
    mo = new MutationObserver(onMut);
    mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  }
  function stop() {
    if (!active) return;
    active = false;
    if (mo) mo.disconnect();
    clearAll();
  }
  function setState(s) {
    const next = { ...DEF, ...(s || {}), lv: { ...DEF.lv, ...((s && s.lv) || {}) }, hidden: (s && s.hidden) || [] };
    const same = JSON.stringify(next) === JSON.stringify(st);
    st = next;
    if (same && active === st.on) return;
    stop();
    if (st.on) start();
  }
  // grammar hits that cover a character position (node, offset)
  function at(node, offset) {
    const list = nodeHits.get(node);
    if (!list) return [];
    return list.filter(h => h.ranges.some(r => { try { return r.isPointInRange(node, offset) && !(r.endContainer === node && r.endOffset === offset); } catch (e) { return false; } }));
  }
  function count() { let n = 0; for (const b of blocks.values()) n += b.hits.length; return n; }
  return { setState, start, stop, at, count, DEF };
})();
