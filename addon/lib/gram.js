// 句型雷达 inside 字库: marks grammar patterns (HSK 5 / 6 / 7–9) with the CSS Highlight API.
// It never changes the page's DOM. content.js calls mark(block) for blocks near the screen and
// drop(block) when they leave, so only visible text keeps live markers.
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
  let found = new WeakMap();       // block element -> { text, hits } without markers, so scrolling back is free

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
    // stay inside this block: nested blocks are handled on their own
    const out = [], w = document.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (n) => n.nodeType === 3 ? NodeFilter.FILTER_ACCEPT : n.matches(BLOCK) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (blockOf(n) === block && !skipped(n)) out.push(n);
    return out;
  }
  function dropBlock(block) {
    const b = blocks.get(block);
    if (!b) return;
    for (const h of b.hits) for (const r of h.ranges) hl[h.p.lv].delete(r);
    blocks.delete(block);
  }
  function compile() { if (!compiled) { GPEngine.compile(GP_PATTERNS); compiled = true; } }
  function read(block) {
    const nodes = textNodesOf(block), offs = [];
    let text = '';
    for (const n of nodes) { offs.push(text.length); text += n.data; }
    return { nodes, offs, text };
  }
  const isTrad = (text) => (text.match(TRAD) || []).length > (text.match(SIMP) || []).length;
  function processBlock(block) {
    const { nodes, offs, text } = read(block);
    const old = blocks.get(block);
    if (old && old.text === text) return;
    dropBlock(block);
    if (!HAN.test(text)) return;
    compile();
    let c = found.get(block);
    if (!c || c.text !== text) found.set(block, c = { text, list: GPEngine.find(text, allow), trad: isTrad(text) });
    const hits = [];
    const pos = (i) => { // text index -> [node, offset]
      let k = nodes.length - 1;
      while (k > 0 && offs[k] > i) k--;
      return [k, i - offs[k]];
    };
    for (const f of c.list) {
      const hit = { p: f.p, trad: c.trad, ranges: [] };
      for (const [s, e] of f.ranges) {
        try {
          const [sk, so] = pos(s), [ek, eo] = pos(e - 1);
          const r = document.createRange();
          r.setStart(nodes[sk], so); r.setEnd(nodes[ek], eo + 1);
          hit.ranges.push(r);
          hl[f.p.lv].add(r);
        } catch (e) { /* node changed */ }
      }
      if (hit.ranges.length) hits.push(hit);
    }
    blocks.set(block, { text, hits });
  }
  function clearAll() {
    for (const k of [5, 6, 7]) hl[k].clear();
    blocks = new Map(); found = new WeakMap();
  }
  function setState(s) {
    st = { ...DEF, ...(s || {}), lv: { ...DEF.lv, ...((s && s.lv) || {}) }, hidden: (s && s.hidden) || [] };
    clearAll();
    active = !!st.on;
    for (const k of [5, 6, 7]) if (active) CSS.highlights.set('zk-g' + k, hl[k]); else CSS.highlights.delete('zk-g' + k);
  }
  function stop() { active = false; clearAll(); }
  const mark = (block) => { if (active) try { processBlock(block); } catch (e) { /* ignore */ } };
  // The grammar key: patterns at this character, or else in the same sentence. Works with the lines off too.
  function find(node, offset) {
    const block = blockOf(node);
    if (!block) return [];
    compile();
    const { nodes, offs, text } = read(block), k = nodes.indexOf(node);
    if (k < 0) return [];
    const at = offs[k] + offset;
    let a = at, b = at;
    while (a > 0 && !/[。！？!?；\n]/.test(text[a - 1])) a--;
    while (b < text.length && !/[。！？!?；\n]/.test(text[b])) b++;
    const list = GPEngine.find(text.slice(a, b), allow), trad = isTrad(text), i = at - a;
    const on = list.filter(h => h.ranges.some(r => i >= r[0] && i < r[1]));
    return (on.length ? on : list).slice(0, 3).map(h => ({ p: h.p, trad }));
  }
  return { setState, stop, mark, drop: dropBlock, find, DEF };
})();
