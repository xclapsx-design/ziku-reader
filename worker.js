'use strict';
/* global ZkSegmenter, ZkZhuyin */
// Background thread: segmentation, statuses and dictionary, so the reader stays smooth on the phone.
importScripts('segmenter.js', 'zhuyin.js');

const KNOWN = 0, UNKNOWN = 2;
let segTsv = null, segmenter = null, hsk = null, dict = null;
let baseKnown = new Set();
let words = {};                 // key -> status (explicit, from the sync doc)
let custom = { add: [], block: [] };
let settings = { hskSet: 'both', splitKnown: true };

async function text(path) { return (await fetch(path)).text(); }

function rebuildBase() {
  const s = settings.hskSet;
  const list = s === 'old' ? hsk.old : s === 'new' ? hsk.new : s === 'both' ? hsk.old.concat(hsk.new) : [];
  baseKnown = new Set(list);
}

function buildSegmenter() {
  segmenter = new ZkSegmenter(segTsv);
  for (const k of Object.keys(words)) segmenter.addWord(k);
  for (const w of custom.block) segmenter.remove(w);
  for (const w of custom.add) {
    const key = segmenter.has(w) ? segmenter.keyOf(w) : segmenter.keyForNewWord(w);
    segmenter.boost(w, key);
    if (key !== w) segmenter.boost(key);
  }
}

function statusOf(key) {
  const v = words[key];
  return v !== undefined ? v : (baseKnown.has(key) ? KNOWN : UNKNOWN);
}

function refine(form, key) {
  const whole = [[0, form.length, key]];
  if (!settings.splitKnown || form.length < 2 || words[key] !== undefined || baseKnown.has(key)) return whole;
  if (custom.add.includes(form) || custom.add.includes(key)) return whole;
  const n = form.length;
  const best = new Array(n + 1).fill(Infinity), prev = new Array(n + 1).fill(-1);
  best[0] = 0;
  for (let i = 0; i < n; i++) {
    if (best[i] === Infinity) continue;
    for (let j = i + 1; j <= n; j++) {
      if (i === 0 && j === n) continue;
      const piece = form.slice(i, j);
      if (j - i > 1 && !segmenter.has(piece)) continue;
      if (statusOf(segmenter.keyOf(piece)) !== KNOWN) continue;
      if (best[i] + 1 < best[j]) { best[j] = best[i] + 1; prev[j] = i; }
    }
  }
  if (best[n] === Infinity) return whole;
  const out = [];
  for (let j = n; j > 0; j = prev[j]) out.unshift([prev[j], j, segmenter.keyOf(form.slice(prev[j], j))]);
  return out;
}

function segment(t) {
  const out = [];
  for (const [a, , form, key] of segmenter.segment(t)) {
    for (const [x, y, k] of refine(form, key)) out.push([a + x, a + y, k, statusOf(k)]);
  }
  return out;
}

// ---------- dictionary ----------
async function loadDict() {
  if (dict) return dict;
  const tsv = await text('cedict.tsv');
  const d = new Map();
  for (const line of tsv.split('\n')) {
    const [s, t, p, defs] = line.split('\t');
    let arr = d.get(s);
    if (!arr) d.set(s, arr = []);
    arr.push([t, p, defs]);
  }
  dict = d;
  return d;
}

const TONE_MARKS = { a: 'āáǎàa', e: 'ēéěèe', i: 'īíǐìi', o: 'ōóǒòo', u: 'ūúǔùu', 'ü': 'ǖǘǚǜü' };
function syllableToMarks(syl) {
  const m = syl.match(/^([a-zA-Zü:]+)([1-5])$/);
  if (!m) return syl;
  const s = m[1].replace(/u:/g, 'ü').replace(/U:/g, 'Ü');
  const tone = Number(m[2]) - 1;
  const lower = s.toLowerCase();
  let idx = -1;
  if (lower.includes('a')) idx = lower.indexOf('a');
  else if (lower.includes('e')) idx = lower.indexOf('e');
  else if (lower.includes('ou')) idx = lower.indexOf('o');
  else for (let i = lower.length - 1; i >= 0; i--) if ('iouü'.includes(lower[i])) { idx = i; break; }
  if (idx < 0) return s;
  const ch = lower[idx];
  let marked = TONE_MARKS[ch][tone];
  if (s[idx] !== ch) marked = marked.toUpperCase();
  return s.slice(0, idx) + marked + s.slice(idx + 1);
}
const pinyinMarks = (p) => p.split(' ').map(syllableToMarks).join(' ');

const comboCache = new Map();
function combosFor(key, limit = 6) {
  if (comboCache.has(key)) return comboCache.get(key);
  const found = [];
  for (const [w, entries] of dict) {
    if (w.length <= key.length || w.length > key.length + 3 || !w.includes(key)) continue;
    if (entries.every(e => /^[A-Z]/.test(e[1]))) continue;
    const lp = segmenter.logp.get(w);
    if (lp === undefined) continue;
    found.push([w, lp]);
  }
  found.sort((a, b) => b[1] - a[1]);
  const out = found.slice(0, limit).map(x => x[0]);
  comboCache.set(key, out);
  return out;
}

async function lookup(key) {
  const d = await loadDict();
  const entries = (d.get(key) || []).slice().sort((a, b) => /^[A-Z]/.test(a[1]) - /^[A-Z]/.test(b[1]));
  return {
    key, status: statusOf(key),
    entries: entries.slice(0, 4).map(([t, p, defs]) => ({ trad: t, pinyin: pinyinMarks(p), zhuyin: ZkZhuyin(p), defs: defs.split('/').slice(0, 4).join('; ') })),
    combos: combosFor(key)
  };
}

function stats() {
  let known = baseKnown.size, learning = 0;
  for (const [k, v] of Object.entries(words)) {
    const inBase = baseKnown.has(k);
    if (inBase && v !== KNOWN) known--;
    if (!inBase && v === KNOWN) known++;
    if (v === 1) learning++;
  }
  return { known, learning };
}

// ---------- RPC ----------
const handlers = {
  async init(p) {
    [segTsv, hsk] = await Promise.all([text('seg.tsv'), text('hsk.json').then(JSON.parse)]);
    words = p.words || {};
    custom = p.custom || custom;
    settings = { ...settings, ...(p.settings || {}) };
    rebuildBase();
    buildSegmenter();
    return true;
  },
  setWords(p) {
    for (const [k, v] of Object.entries(p.changes)) { words[k] = v; segmenter.addWord(k); }
    return true;
  },
  setCustom(p) {
    custom = p.custom;
    buildSegmenter();
    return true;
  },
  setSettings(p) {
    settings = { ...settings, ...p };
    rebuildBase();
    return true;
  },
  segment(p) { return p.paras.map(segment); },
  statuses(p) { const o = {}; for (const k of p.keys) o[k] = statusOf(k); return o; },
  lookup(p) { return lookup(p.key); },
  keyFor(p) { const w = p.text; return segmenter.has(w) ? segmenter.keyOf(w) : segmenter.keyForNewWord(w); },
  stats() { return stats(); }
};

self.onmessage = async (e) => {
  const { id, type, payload } = e.data;
  try {
    const result = await handlers[type](payload || {});
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};
