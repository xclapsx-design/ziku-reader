'use strict';
/* global ZkSegmenter, ZkZhuyin */
// Background thread: segmentation, statuses and dictionary, so the reader stays smooth on the phone.
importScripts('segmenter.js', 'zhuyin.js', 'addon/lib/dict.js', 'addon/lib/word-catalog.js',
  'addon/lib/modern.js','addon/lib/relations.js','addon/lib/lexicon.js');
const lexicon=ZkLexicon.create(file=>text('addon/'+file));
let popupData;
function loadPopup(){
  if(!popupData)popupData=Promise.all([
    text('addon/collocations.tsv'), text('addon/usage.json'), text('expl.json')
  ]).then(([tsv,usage,expl])=>{
    const map=new Map(Object.entries(JSON.parse(usage)).map(([w,v])=>[w,v[0]]));
    for(const line of tsv.split(/\r?\n/)){
      const [w,...phrases]=line.split('\t');
      if(w)map.set(w,[...new Set([...phrases,...map.get(w)||[]])]);
    }
    return {map,expl:JSON.parse(expl)};
  }).catch(()=>{popupData=null;return {map:new Map(),expl:{}}});
  return popupData;
}

const KNOWN = 0, UNKNOWN = 2;
let segTsv = null, segmenter = null, hsk = null, dict = null, hsk9 = null;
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
  ZkCatalog.extendSegmenter(segmenter);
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
  if (v !== undefined) return v;
  if (baseKnown.has(key)) return KNOWN;
  return impliedKnown(key) ? KNOWN : UNKNOWN;
}

// A compound outside the base list that splits entirely into known words (这个 = 这 + 个) counts as
// known by default, but it stays ONE word: one tap target, one definition, one status.
function pieceKnown(k) {
  const v = words[k];
  return v !== undefined ? v === KNOWN : baseKnown.has(k);
}
function impliedKnown(key) {
  if (!settings.splitKnown || key.length < 2) return false;
  const n = key.length, ok = new Array(n + 1).fill(false);
  ok[0] = true;
  for (let i = 0; i < n; i++) {
    if (!ok[i]) continue;
    for (let j = i + 1; j <= n; j++) {
      if (i === 0 && j === n) continue;
      const piece = key.slice(i, j);
      if (j - i > 1 && !segmenter.has(piece)) continue;
      if (pieceKnown(piece)) ok[j] = true;
    }
  }
  return ok[n];
}

function segment(t) {
  const out = [];
  for (const [a, , form, key] of segmenter.segment(t)) out.push([a, a + form.length, key, statusOf(key)]);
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
  ZkCatalog.extendDictionary(d);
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

async function lookup(key,ctx) {
  const [d,local] = await Promise.all([loadDict(),loadPopup()]);
  const entries = (d.get(key) || []).slice().sort((a, b) => /^[A-Z]/.test(a[1]) - /^[A-Z]/.test(b[1]));
  const want=ctx&&ZkDict.reading(key,ctx.before||'',ctx.after||'');
  const chosen=entries.findIndex(row=>row[1].toLowerCase()===want);
  if(chosen>0)entries.unshift(...entries.splice(chosen,1));
  const rich=await lexicon.get(key,entries[0]?pinyinMarks(entries[0][1]):'',ctx?.form,local.expl[key],ctx);
  return {
    ...rich, colls:[...new Set([...(local.map.get(key)||[]),...rich.phrases])],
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
    [segTsv, hsk] = await Promise.all([text('seg.tsv'), text('hsk.json').then(JSON.parse),
      text('addon/word-supplement.json').then(ZkCatalog.loadSupplement)]);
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
  lookup(p) { return lookup(p.key,p.ctx); },
  keyFor(p) { const w = p.text; return segmenter.has(w) ? segmenter.keyOf(w) : segmenter.keyForNewWord(w); },
  stats() { return stats(); },
  // 词表: every HSK 3.0 word by level with your status, and every other word you know or marked, sorted into groups
  wordCatalog({includeWords}) {
    return ZkCatalog.view(() => text('addon/word-catalog.json'), loadDict, () => ({
      statusOf, baseKnown, segmenter, explicit: words,
      personal: [...Object.keys(words), ...custom.add]
    }), includeWords);
  },
  async wordTable() {
    if (!hsk9) hsk9 = JSON.parse(await text('hsk9.json'));
    const d = await loadDict();
    const inHsk = new Set();
    const levels = {};
    for (const [lv, list] of Object.entries(hsk9)) {
      levels[lv] = list.map(w => { inHsk.add(w); return [w, statusOf(w), words[w] !== undefined ? 1 : 0]; });
    }
    const groups = { net: [], idiom: [], slang: [], coll: [], proper: [], other: [] };
    const extra = new Set([...Object.keys(words), ...baseKnown]);
    for (const k of extra) {
      if (inHsk.has(k) || !/[\u3400-\u9fff]/.test(k)) continue;
      const es = d.get(k) || [];
      const defs = es.map(e => e[2]).join(' / ');
      let g = 'other';
      if (/Internet slang|\(neologism/.test(defs)) g = 'net';
      else if (/\(idiom\)/.test(defs) || (k.length === 4 && /\bfig\.|\blit\./.test(defs))) g = 'idiom';
      else if (/\(slang\)|\(vulgar\)/.test(defs)) g = 'slang';
      else if (/\(coll\.\)|\(dialect\)|\(Tw\)|\(Cantonese\)/.test(defs)) g = 'coll';
      else if (es.length && es.every(e => /^[A-Z]/.test(e[1]))) g = 'proper';
      groups[g].push([k, statusOf(k), words[k] !== undefined ? 1 : 0]);
    }
    return { levels, groups };
  },
  // how much of a whole book you already know (token-weighted, same as the % in the reader bar)
  coverage(p) {
    let known = 0, total = 0;
    const unk = new Map();
    for (const ch of p.chapters) for (const para of ch) for (const t of segment(para)) {
      total++;
      if (t[3] === 0) known++;
      else unk.set(t[2], (unk.get(t[2]) || 0) + 1);
    }
    return { known, total, unique: unk.size };
  },
  // 全书生词预习: the words in the whole book you don't know yet (unknown or learning), most frequent
  // first, each with the first sentence it appears in. The cut-off grows with the book's length.
  bookPreview(p) {
    const seen = new Map();
    let known = 0, total = 0;
    p.chapters.forEach((chap) => chap.forEach((para) => {
      for (const [a, b, k, s] of segment(para)) {
        total++;
        if (s === KNOWN) { known++; continue; }
        if (!/[㐀-鿿]/.test(k)) continue;
        let e = seen.get(k);
        if (!e) { e = { n: 0, s, form: para.slice(a, b), ...sentenceAround(para, a, b) }; seen.set(k, e); }
        e.n++;
      }
    }));
    const min = Math.max(3, Math.min(10, Math.ceil(total / 15000)));
    const list = [...seen].filter(([, e]) => e.n >= min).sort((x, y) => y[1].n - x[1].n).slice(0, p.max || 150)
      .map(([k, e]) => [k, e.form, e.n, e.s, e.b, e.a]);
    return { list, known, total, min };
  }
};

// the sentence a word sits in, cut to a readable length on each side
function sentenceAround(para, a, b) {
  const END = /[。！？!?；;…\n]/;
  let s = a, t = b;
  while (s > 0 && !END.test(para[s - 1]) && a - s < 40) s--;
  while (t < para.length && !END.test(para[t]) && t - b < 40) t++;
  if (t < para.length && END.test(para[t])) t++;
  return { b: (s > 0 && !END.test(para[s - 1]) ? '…' : '') + para.slice(s, a), a: para.slice(b, t) + (t < para.length && !END.test(para[t - 1]) ? '…' : '') };
}

self.onmessage = async (e) => {
  const { id, type, payload } = e.data;
  try {
    const result = await handlers[type](payload || {});
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};
