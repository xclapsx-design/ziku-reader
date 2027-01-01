'use strict';
/* global ZkSegmenter, ZkZhuyin, ZkSync, ZkCatalog */

// Status codes
const KNOWN = 0, LEARNING = 1, UNKNOWN = 2;
const STATUS_NAME = ['known', 'learning', 'unknown'];
const HAN_CHAR = /[\u3400-\u9fff\uf900-\ufaff\u3007]/;

const DEFAULT_SETTINGS = {
  hskSet: 'both',           // 'old' = HSK 2.0 1-6, 'new' = HSK 3.0 1-6, 'both', 'none'
  splitKnown: true,         // show an unlisted compound as known if it splits into known words
  learningColor: '#ffd400',
  learningOpacity: 0.5,
  unknownColor: '#ff6b6b',
  unknownOpacity: 0.5,
  keyKnown: '1',
  keyLearning: '2',
  keyUnknown: '3',
  keyCycle: '`',
  keyAnki: 'a',
  keyDefine: 'w',
  keySplit: 's',
  keyMerge: 'm',
  keyLang: 'q',
  touchPanel: true,         // phone: press and hold a word to open the status panel
  gram: { on: true, lv: { 5: false, 6: true, 7: true }, hidden: [] }, // 句型雷达 grammar marking
  popMode: 'hover',         // 'hover' | 'shift' | 'off': when the dictionary popup shows
  // what the popup shows, and how it looks (settings page, with a live preview)
  showTrad: true, showPinyin: true, showZhuyin: false, showEn: true, showZh: true, showExamples: true, showColls: true, showSynonyms: true, showAntonyms: true, showWords: true,
  showPhrase: true, showOther: true, showCL: true, showTw: false, showNote: false, showStatus: true, showHints: true,
  toneColors: true, colorHead: true, studyRegion: "TW", studyRecordings: false, colorColls: true,
  popOrder: ['colls', 'synonyms', 'antonyms', 'words', 'phrase', 'word', 'en', 'zh', 'examples', 'note'], // top to bottom
  tone1: '', tone2: '', tone3: '', tone4: '', tone5: '', // '' = the Learn Tones colours
  popTheme: 'yellow', customBg: '#ffffbf', customFg: '#000000', customWord: '#7070e0', popSize: 18, senseCount: 5, collCount: 4,
  uiLang: 'zh',             // settings and labels: 'zh' | 'en'
  keyMore: 'd',
  keyEnglish: 'e',
  keySave: 'r',
  keyCopy: 'c',
  keyNext: 'n',
  keyGram: 'g',             // grammar card; Shift + this key switches the grammar lines
  hoverUnderline: true,
  showBadge: true,
  enabled: true,
  disabledSites: [],
  backup: 'weekly',         // 'off' | 'daily' | 'weekly'
  ankiUrl: 'http://127.0.0.1:8765',
  ankiDeck: '',
  ankiModel: '',
  ankiFieldWord: '',
  ankiFieldPinyin: '',
  ankiFieldZhuyin: '',
  ankiFieldMeaning: '',
  ankiFieldSentence: '',
  ankiFieldCombos: '',
  ankiFieldSource: '',
  ankiTags: 'ziku',
  ankiSetLearning: true
};

let segmenter = null;
let hsk = { old: [], new: [] };
let baseKnown = new Set();
let overrides = {};       // key -> status (only words the user has changed)
let custom = { add: [], block: [] }; // user segmentation fixes
let history = {};         // 'YYYY-MM-DD' -> { known, learning }
let meta = { lastBackup: 0, dirty: true };
let settings = { ...DEFAULT_SETTINGS };
let dict = null;          // simp -> [[trad, pinyin, defs], ...]  (loaded lazily)
let extra = {};           // whole-word meanings for common words CC-CEDICT doesn't list (很多, 放在, 桌上)
let usage = {}, chunks = {};  // collocations + notes, and 语块
let saved = [];           // words saved with R, each with its sentence and page
let insertedCss = null;
let lastPageMark = null;  // last "mark whole page known" (for undo)
const tabStats = new Map(); // tabId -> Map(frameId -> {known, total, unknownWords})
let syncDoc = null;       // timestamped copy of the word list, shared through GitHub (see lib/sync.js)
let syncAuth = null;      // { token, gistId, etag }
let syncState = { ok: null, msg: '未连接', time: 0 };
let syncDirty = false, syncing = false, syncTimer = null;

const lexicon = ZkLexicon.create(fetchText);
const ready = init();

async function fetchText(path) {
  const r = await fetch(browser.runtime.getURL(path));
  return r.text();
}

async function init() {
  const [segTsv, hskJson, stored, usageJson, chunksJson, extraJson, supplementJson, pairs] = await Promise.all([
    fetchText('data/seg.tsv'),
    fetchText('data/hsk.json'),
    browser.storage.local.get(['settings', 'words', 'custom', 'history', 'meta', 'syncDoc', 'syncAuth', 'syncState', 'saved']),
    fetchText('usage.json'),
    fetchText('chunks.json'),
    fetchText('extra.json'),
    fetchText('word-supplement.json'),
    fetchText('collocations.tsv').catch(() => '')
  ]);
  usage = JSON.parse(usageJson);
  // Use one local list throughout the popup, component entries, saved words and Anki.
  // Keep usage notes and idiomatic variants, with literal matches first.
  for (const line of pairs.split(/\r?\n/)) {
    const [key, ...list] = line.split('\t');
    if (!key || !list.length) continue;
    const [original, note] = usage[key] || [[], ''];
    usage[key] = [[...new Set([...list,...original])], note];
  }
  chunks = JSON.parse(chunksJson);
  extra = JSON.parse(extraJson);
  saved = stored.saved || [];
  segmenter = new ZkSegmenter(segTsv);
  ZkCatalog.loadSupplement(supplementJson);
  ZkCatalog.extendSegmenter(segmenter);
  hsk = JSON.parse(hskJson);
  // re-read settings: they may have changed while the dictionary was loading
  const fresh = await browser.storage.local.get('settings');
  settings = { ...DEFAULT_SETTINGS, ...(fresh.settings || stored.settings || {}) };
  // before 1.13 one setting chose the definition language; now each has its own switch
  if (fresh.settings && fresh.settings.defLang && fresh.settings.showEn === undefined) {
    const { defLang, ...rest } = fresh.settings;
    const next = { ...rest, showEn: defLang !== 'zh', showZh: defLang !== 'en' };
    settings = { ...settings, showEn: next.showEn, showZh: next.showZh };
    browser.storage.local.set({ settings: next });
  }
  if (settings.tooltip === 'off' && !(fresh.settings || {}).popMode) settings.popMode = 'off'; // popup was switched off before 1.12
  overrides = stored.words || {};
  custom = { add: [], block: [], ...(stored.custom || {}) };
  history = stored.history || {};
  meta = { ...meta, ...(stored.meta || {}) };
  rebuildBase();
  for (const k of Object.keys(overrides)) segmenter.addWord(k);
  applyCustom();
  recordHistory();
  await ZkStudy.init();
  syncAuth = stored.syncAuth || null;
  if (stored.syncState) syncState = stored.syncState;
  if (stored.syncDoc) syncDoc = ZkSync.normalize(stored.syncDoc);
  else {
    // first run with sync support: seed from existing data with an old timestamp
    syncDoc = ZkSync.emptyDoc();
    for (const [k, v] of Object.entries(overrides)) syncDoc.words[k] = [v, 1];
    for (const w of custom.add) syncDoc.custom[w] = ['add', 1];
    for (const w of custom.block) syncDoc.custom[w] = ['block', 1];
    browser.storage.local.set({ syncDoc });
  }
  setInterval(maybeBackup, 60 * 60 * 1000);
  setTimeout(maybeBackup, 60 * 1000);
  setInterval(() => syncNow(false), 60 * 1000);
  setTimeout(() => syncNow(true), 5000);
  setTimeout(() => loadDict(), 300); // so the first popup doesn't wait for the dictionary
}

function applyCustom() {
  for (const w of custom.block) segmenter.remove(w);
  for (const w of custom.add) {
    const key = segmenter.has(w) ? segmenter.keyOf(w) : segmenter.keyForNewWord(w);
    segmenter.boost(w, key);
    if (key !== w) segmenter.boost(key);
  }
}

function rebuildBase() {
  const s = settings.hskSet;
  const list = s === 'old' ? hsk.old : s === 'new' ? hsk.new : s === 'both' ? hsk.old.concat(hsk.new) : [];
  baseKnown = new Set(list);
}

function statusOf(key) {
  const o = overrides[key];
  if (o !== undefined) return o;
  if (baseKnown.has(key)) return KNOWN;
  return impliedKnown(key) ? KNOWN : UNKNOWN;
}

// A compound outside the base list that the user hasn't marked, but which splits entirely into
// known words (这个 = 这 + 个, 看起来 = 看 + 起来), counts as known. It stays ONE word on the page:
// the hover box, definition and status all belong to the whole word, never to its pieces.
function pieceKnown(k) {
  const o = overrides[k];
  return o !== undefined ? o === KNOWN : baseKnown.has(k);
}
function impliedKnown(key) {
  if (!settings.splitKnown || key.length < 2 || !segmenter) return false;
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

// ---------- saving, history, backups ----------
let saveTimer = null;
function scheduleSave() {
  meta.dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    recordHistory();
    browser.storage.local.set({ words: overrides, meta, history });
  }, 400);
}

function setStatusLocal(key, status) {
  // words that only count as known because their pieces are known keep an explicit mark,
  // so marking one 不认识 sticks even though its pieces are known
  const def = baseKnown.has(key) ? KNOWN : impliedKnown(key) ? -1 : UNKNOWN;
  if (status === def) delete overrides[key];
  else overrides[key] = status;
  scheduleSave();
}

function setStatus(key, status, countLearned=true) {
  if(countLearned && status===KNOWN)ZkStudy.learned(key,statusOf(key),status);
  setStatusLocal(key, status);
  syncDoc.words[key] = [status, Date.now()];
  markSyncDirty();
}

function setCustom(word, type) {
  syncDoc.custom[word] = [type, Date.now()];
  markSyncDirty();
}

// ---------- GitHub sync ----------
function markSyncDirty() {
  syncDirty = true;
  browser.storage.local.set({ syncDoc });
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncNow(false), 5000);
}

async function setSyncState(ok, msg) {
  syncState = { ok, msg, time: Date.now() };
  await browser.storage.local.set({ syncState });
}

async function reloadSegmenter() {
  segmenter = new ZkSegmenter(await fetchText('data/seg.tsv'));
  ZkCatalog.extendSegmenter(segmenter);
  for (const k of Object.keys(overrides)) segmenter.addWord(k);
  applyCustom();
}

async function applyRemote(changed) {
  if (!changed.words.length && !changed.custom.length) return;
  for (const k of changed.words) {
    setStatusLocal(k, syncDoc.words[k][0]);
    segmenter.addWord(k);
  }
  if (changed.custom.length) {
    custom.add = Object.entries(syncDoc.custom).filter(([, v]) => v[0] === 'add').map(([w]) => w);
    custom.block = Object.entries(syncDoc.custom).filter(([, v]) => v[0] === 'block').map(([w]) => w);
    await browser.storage.local.set({ custom });
    await reloadSegmenter();
  }
  if (changed.custom.length || changed.words.length > 30) broadcast({ type: 'rescan' });
  else for (const k of changed.words) broadcast({ type: 'statusChanged', key: k, status: statusOf(k) });
}

async function syncNow(force) {
  if (!syncAuth || !syncAuth.token || !syncAuth.gistId || syncing) return;
  syncing = true;
  const dirty = syncDirty || force;
  syncDirty = false;
  try {
    const res = await ZkSync.syncOnce({ token: syncAuth.token, gistId: syncAuth.gistId, etag: syncAuth.etag, local: syncDoc, dirty });
    syncDoc = res.doc;
    syncAuth.etag = res.etag;
    await browser.storage.local.set({ syncDoc, syncAuth });
    await applyRemote(res.changed);
    await setSyncState(true, '已同步');
    await processAnkiQueue();
  } catch (e) {
    if (dirty) syncDirty = true;
    await setSyncState(false, String(e.message || e));
  } finally {
    syncing = false;
  }
}

// Cards queued on the phone get added here whenever Anki is reachable.
let ankiQueueBusy = false;
async function processAnkiQueue() {
  if (ankiQueueBusy || !settings.ankiDeck || !settings.ankiModel || !settings.ankiFieldWord) return;
  const pending = Object.entries(syncDoc.anki).filter(([, v]) => !v.done).sort((a, b) => a[1].ts - b[1].ts);
  if (!pending.length) return;
  ankiQueueBusy = true;
  let changed = false;
  try {
    for (const [id, item] of pending) {
      const r = await ankiAdd({ key: item.key, form: item.form, sentence: item.before + item.form + item.after, before: item.before, after: item.after, fromQueue: true });
      if (r.ok || r.code === 'dup') { syncDoc.anki[id].done = Date.now(); changed = true; }
      else break; // Anki closed or misconfigured: try again next round
    }
  } finally {
    ankiQueueBusy = false;
  }
  if (changed) markSyncDirty();
}

function computeStats() {
  let known = baseKnown.size, learning = 0, added = 0;
  for (const [k, v] of Object.entries(overrides)) {
    const inBase = baseKnown.has(k);
    if (inBase && v !== KNOWN) known--;
    if (!inBase && v === KNOWN) { known++; added++; }
    if (v === LEARNING) learning++;
  }
  return { known, learning, added, base: baseKnown.size };
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function recordHistory() {
  const s = computeStats();
  history[today()] = { known: s.known, learning: s.learning };
}

function buildExport() {
  return { app: 'ziku', version: 2, exported: new Date().toISOString(), settings, words: overrides, custom, history, saved };
}

async function downloadBackup() {
  const blob = new Blob([JSON.stringify(buildExport(), null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  try {
    await browser.downloads.download({
      url, filename: `ziku-backups/ziku-backup-${today()}.json`, conflictAction: 'overwrite', saveAs: false
    });
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  meta.lastBackup = Date.now();
  meta.dirty = false;
  await browser.storage.local.set({ meta });
}

async function maybeBackup() {
  if (settings.backup === 'off' || !meta.dirty) return;
  const period = settings.backup === 'daily' ? 864e5 : 7 * 864e5;
  if (Date.now() - meta.lastBackup < period) return;
  try { await downloadBackup(); } catch (e) { /* downloads unavailable */ }
}

async function broadcast(msg) {
  const tabs = await browser.tabs.query({});
  for (const t of tabs) browser.tabs.sendMessage(t.id, msg).catch(() => {});
}

// ---------- highlight CSS (inserted by the browser, so page CSP can't block it) ----------
function rgba(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

function buildCss() {
  const s = settings;
  const box = `all: initial !important; position: fixed !important; z-index: 2147483647 !important;
  background: #1f2023 !important; color: #f2f2f2 !important; border-radius: 8px !important;
  box-shadow: 0 4px 18px rgba(0,0,0,.35) !important; font: 13px/1.45 system-ui, sans-serif !important;
  pointer-events: none !important; display: none !important;`;
  const th = ZkThemes.get(s), tones = th.tones; // 'yellow' has the exact colours of the Zhongwen extension
  const px = Math.min(30, Math.max(12, Number(s.popSize) || 18)), fs = px + 'px', small = Math.max(11, Math.round(px * 0.67)) + 'px';
  const zf = 'Tahoma, Geneva, "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
  const look = `background: ${th.bg} !important; color: ${th.fg} !important; border: 1px solid ${s.popTheme === 'yellow' ? '#d0d0d0' : th.line} !important; border-radius: 5px !important; box-shadow: 10px 10px 5px -5px rgba(0,0,0,.4) !important; font: ${fs}/normal ${zf} !important; text-align: left !important;`;
  const zl = (size, color, extra = '') => `all: initial !important; display: block !important; font: ${size}/normal ${zf} !important; color: ${color} !important; ${extra}`;
  const inl = 'display: inline !important;', P = ':is(#zk-tooltip, #zk-panel, #zk-trail)';
  return `
::highlight(zk-learning) { background-color: ${rgba(s.learningColor, s.learningOpacity)}; }
::highlight(zk-unknown) { background-color: ${rgba(s.unknownColor, s.unknownOpacity)}; }
::highlight(zk-g5) { text-decoration: underline dashed 2px #a78bfa; }
::highlight(zk-g6) { text-decoration: underline dashed 2px #8b5cf6; }
::highlight(zk-g7) { text-decoration: underline solid 2px #6d28d9; }
::highlight(zk-hover) { text-decoration: ${s.hoverUnderline ? 'underline 2px rgba(80,120,255,0.9)' : 'none'}; }
#zk-trail { all: initial !important; display: contents !important; }
#zk-tooltip, #zk-trail .zk-child { ${box} ${look} width: max-content !important; min-width: min(100px,90vw) !important; max-width: min(${Math.round(px * 26.7)}px, 92vw) !important; padding: 4px !important;
  pointer-events: auto !important; max-height: calc(100vh - 20px) !important; overflow-y: auto !important; }
#zk-trail .zk-child { display:block !important; overscroll-behavior:contain !important; }
#zk-trail .zk-nav { ${zl(small,th.mute,'display:flex !important; align-items:center !important; justify-content:space-between !important; gap:12px !important; border-bottom:1px solid '+th.line+' !important; margin-bottom:4px !important;')} }
#zk-trail .zk-back { ${zl(small,th.label,'cursor:pointer !important; padding:4px 3px !important; font-weight:bold !important;')} }
#zk-trail .zk-close { ${zl(fs,th.mute,'cursor:pointer !important; padding:0 5px !important;')} }
${P} .zk-link, ${P} .zk-link .zk-h { cursor:pointer !important; }
${P} .zk-link:hover, ${P} .zk-link.zk-open, ${P} .zk-link:focus-visible, #zk-trail .zk-nav button:hover, #zk-trail .zk-nav button:focus-visible {
  background: color-mix(in srgb,${th.label} 12%,transparent) !important;
  border-radius:3px !important; outline:1px solid color-mix(in srgb,${th.label} 42%,transparent) !important;
}
#zk-tooltip.zk-show, #zk-toast.zk-show { display: block !important; }
${P} .zk-hd { ${zl(fs, th.fg)} }
${P} .zk-word, ${P} .zk-alt { ${zl(fs, th.word, inl + ' margin-right: 1em !important;')} }
${P} .zk-py, ${P} .zk-zy { ${zl(fs, th.fg, inl + ' margin-right: 0.7em !important;')} }
${P} .zk-s { ${zl(fs, th.fg, inl + ' white-space: pre-wrap !important;')} }
${P} .zk-h { all: initial !important; font: inherit !important; color: inherit !important; }
${tones.map((c, i) => `${P} .zk-t${i + 1}.zk-t${i + 1} { color: ${c} !important; }`).join('\n')}
${P} .zk-def, ${P} .zk-note { ${zl(fs, th.fg)} }
${P} .zk-colls { ${zl(fs, th.fg, 'margin-top: 3px !important;')} }
${P} .zk-c { ${zl(fs, th.word, 'display: inline-block !important; margin-right: 0.8em !important; white-space: nowrap !important;')} }
${P} .zk-c.zk-here { text-decoration: underline 2px ${th.mute} !important; text-underline-offset: 3px !important; }
${P} .zk-lb { ${zl(fs, th.label, inl + ' font-weight: bold !important; margin-right: 0.6em !important;')} }
${P} .zk-section { ${zl(small, th.label, 'font-weight: bold !important; margin: 5px 0 2px !important;')} }
${P} .zk-detail { ${zl(fs,th.fg,'padding: 5px 0 !important; border-top: 1px solid '+th.line+' !important;')} }
${P} .zk-example { ${zl(Math.max(13,px-2)+'px',th.mute,'margin-top: 2px !important;')} }
${P} .zk-st { ${zl(small, th.mute, 'margin-top: 3px !important;')} }
${P} .zk-g { ${zl(fs, th.fg)} }
${P} .zk-gh { ${zl(fs, th.label, 'font-weight: bold !important; margin-top: 2px !important;')} }
${P} .zk-gen { ${zl(fs, th.fg, 'margin-top: 2px !important;')} }
${P} .zk-gex { ${zl(fs, th.word, 'margin: 2px 0 0 10px !important;')} }
#zk-toast { ${box} right: 16px !important; bottom: 16px !important; padding: 8px 12px !important; font: 13px/1.4 system-ui, "PingFang SC", sans-serif !important; }
#zk-panel { ${box} ${look} pointer-events: auto !important; width: min(92vw, 360px) !important; padding: 8px 10px 0 !important; max-height: 52vh !important; overflow-y: auto !important; box-sizing: border-box !important; }
#zk-panel.zk-show { display: block !important; }
#zk-panel > .zk-x + * { padding-right: 30px !important; }
#zk-panel .zk-row { all: initial !important; display: flex !important; gap: 6px !important; margin-top: 8px !important; }
#zk-panel .zk-row.zk-main { position: sticky !important; bottom: 0 !important; background: ${th.bg} !important; padding-bottom: 10px !important; }
#zk-panel .zk-b { all: initial !important; flex: 1 !important; display: flex !important; align-items: center !important; justify-content: center !important; min-height: 40px !important;
  border-radius: 12px !important; font: 600 16px/1.2 ${zf} !important; color: #fff !important; background: #33353b !important; text-align: center !important; cursor: pointer !important; }
#zk-panel .zk-b.zk-sm { min-height: 36px !important; font-size: 13px !important; font-weight: 500 !important; }
#zk-panel .zk-b.zk-m { flex: 0 0 auto !important; padding: 0 12px !important; font-size: 14px !important; font-weight: 500 !important; background: #4a4c53 !important; }
#zk-panel .zk-b.zk-on { box-shadow: inset 0 0 0 3px ${th.fg} !important; }
#zk-panel .zk-b.zk-k { background: #2e7d4f !important; }
#zk-panel .zk-b.zk-l { background: ${s.learningColor} !important; color: #111 !important; }
#zk-panel .zk-b.zk-u { background: ${s.unknownColor} !important; color: #111 !important; }
#zk-panel .zk-x { all: initial !important; position: absolute !important; top: 2px !important; right: 2px !important; width: 34px !important; height: 34px !important;
  display: flex !important; align-items: center !important; justify-content: center !important; font: 22px/1 system-ui, sans-serif !important; color: ${th.mute} !important; cursor: pointer !important; }
`;
}

async function injectCss(tabId, frameId) {
  const code = insertedCss || (insertedCss = buildCss());
  try { await browser.tabs.insertCSS(tabId, { code, frameId }); } catch (e) { /* restricted page */ }
}

async function refreshCssEverywhere() {
  const old = insertedCss;
  insertedCss = buildCss();
  if (old === insertedCss) return;
  const tabs = await browser.tabs.query({});
  for (const t of tabs) {
    if (old) browser.tabs.removeCSS(t.id, { code: old, allFrames: true }).catch(() => {});
    browser.tabs.insertCSS(t.id, { code: insertedCss, allFrames: true }).catch(() => {});
  }
}

// ---------- page comprehension badge ----------
function updateBadge(tabId) {
  const frames = tabStats.get(tabId);
  let known = 0, total = 0;
  if (frames) for (const f of frames.values()) { known += f.known; total += f.total; }
  const text = settings.showBadge && settings.enabled && total >= 20 ? `${Math.floor((known / total) * 100)}%` : '';
  browser.browserAction.setBadgeText({ tabId, text }).catch(() => {});
  if (text) {
    const pct = known / total;
    const color = pct >= 0.95 ? '#2e9e5b' : pct >= 0.85 ? '#c99a00' : '#d64545';
    browser.browserAction.setBadgeBackgroundColor({ tabId, color }).catch(() => {});
  }
}

function pageSummary(tabId) {
  const frames = tabStats.get(tabId);
  let known = 0, total = 0;
  const freq = new Map(), unknownWords = new Set(), learningWords = new Set();
  if (frames) for (const f of frames.values()) {
    known += f.known; total += f.total;
    for (const [k,n] of f.frequency||[]) freq.set(k,(freq.get(k)||0)+n);
    f.unknownWords.forEach(w => unknownWords.add(w));
    f.learningWords.forEach(w => learningWords.add(w));
  }
  const top=[...freq].sort((a,b)=>b[1]-a[1]).slice(0,10).map(([key,n])=>({key,n, ...ZkInsights.detailsBrief(key)}));
  const pct=total?100*known/total:0;
  return { known,total,unknown:unknownWords.size,learning:learningWords.size,top,
    level:pct>=98?0:pct>=95?1:pct>=90?2:3, gain:total?top.reduce((a,w)=>a+w.n,0)*100/total:0 };
}

browser.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === 'loading' && info.url) { tabStats.delete(tabId); updateBadge(tabId); }
});
browser.tabs.onRemoved.addListener((tabId) => tabStats.delete(tabId));

// ---------- dictionary ----------
async function loadDict() {
  if (dict) return dict;
  const tsv = await fetchText('data/cedict.tsv');
  const d = new Map();
  for (const line of tsv.split('\n')) {
    const [s, t, p, defs] = line.split('\t');
    let arr = d.get(s);
    if (!arr) d.set(s, arr = []);
    arr.push([t, p, defs]);
  }
  ZkCatalog.extendDictionary(d);
  dict = d;
  return dict;
}

const pinyinMarks = ZkDict.marks;

// Common words containing this word, most frequent first (从词典里找含这个词的常用词组).
const comboCache = new Map();
let charIndex = null;     // char -> dictionary words containing it (built once, then lookups are instant)
function buildCharIndex() {
  charIndex = new Map();
  for (const [w, entries] of dict) {
    if (w.length < 2 || w.length > 7 || !segmenter.logp.has(w)) continue;
    if (entries.every(e => /^[A-Z]/.test(e[1]))) continue; // proper nouns only
    for (const c of new Set(w)) { let a = charIndex.get(c); if (!a) charIndex.set(c, a = []); a.push(w); }
  }
}
function combosFor(key, limit = 6) {
  if (comboCache.has(key)) return comboCache.get(key);
  if (!charIndex) buildCharIndex();
  const found = [];
  let list = null;
  for (const c of key) { const a = charIndex.get(c) || []; if (!list || a.length < list.length) list = a; }
  for (const w of list || []) {
    if (w.length <= key.length || w.length > key.length + 3 || !w.includes(key)) continue;
    const lp = segmenter.logp.get(w);
    if (lp !== undefined) found.push([w, lp]);
  }
  found.sort((a, b) => b[1] - a[1]);
  const out = found.slice(0, limit).map(x => x[0]);
  comboCache.set(key, out);
  return out;
}

let explMap = null;
async function loadExpl() { if (!explMap) { try { explMap = JSON.parse(await fetchText('data/expl.json')); } catch (e) { explMap = {}; } } return explMap; }
// simplified text -> traditional, word by word through the dictionary (used for collocations on 繁體 pages)
function toTrad(text) {
  let out = '', at = 0;
  for (const [a, b, form, key] of segmenter.segment(text)) {
    out += text.slice(at, a);
    const one = (k) => { const r = (dict.get(k) || []).filter(e => !/^[A-Z]/.test(e[1]) && !/variant of/.test(e[2])); return r.length ? r[0][0] : null; };
    let t = one(key);
    if (t === null) { // a joined word: convert the longest pieces the dictionary knows
      t = '';
      for (let i = 0; i < key.length;) {
        let L = key.length - i;
        while (L > 1 && one(key.substr(i, L)) === null) L--;
        t += one(key.substr(i, L)) || key.substr(i, L);
        i += L;
      }
    }
    out += t;
    at = b;
  }
  return out + text.slice(at);
}
// The segmenter works from word frequencies, so it leaves rarer dictionary words in pieces (打 + 脸).
// Single characters standing next to each other are joined when the dictionary has the word.
const FUNC = new Set('的了得地着过和与及在是也就都把被让给对向从到很太更最不没这那我你他她它们有要会能可还又再吧吗呢啊呀嘛么之其而且或但并则所以为于');
function joinSingles(segs) {
  const out = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (s[1] - s[0] !== 1) { out.push(s); continue; }
    let j = i, best = null, form = s[2];
    while (j + 1 < segs.length && j - i < 3 && segs[j + 1][0] === segs[j][1] && segs[j + 1][1] - segs[j + 1][0] === 1) {
      form += segs[++j][2];
      if (segmenter.has(form) && ![...form].some((c, x) => FUNC.has(segs[i + x][3])) && !custom.block.includes(form)) best = [s[0], segs[j][1], form, segmenter.keyOf(form), j];
    }
    if (best) { out.push(best.slice(0, 4)); i = best[4]; } else out.push(s);
  }
  return out;
}
const simplify = (t) => [...t].map(c => { const k = segmenter.keyOf(c); return k.length === c.length ? k : c; }).join('');

// tone of every character of a collocation, read word by word (得 in 疼得厉害 is de, 长 in 成长 is zhǎng)
const sylCache = new Map();
function syllablesOf(text) { // numbered pinyin per character, '' where there is none
  if (sylCache.has(text)) return sylCache.get(text);
  if (text === '差不多得了') return ['cha4', 'bu4', 'duo1', 'de2', 'le5']; // 得了 = 'that will do', not 'can manage'
  const out = [];
  let at = 0;
  const put = (k, before, after) => {
    const all = dict.get(k) || [], clean = all.filter(e => !/variant of/.test(e[2])), rows = clean.length ? clean : all;
    const want = ZkDict.reading(k, before, after);
    const row = (want && rows.find(e => e[1].toLowerCase() === want)) || rows.find(e => !/^[A-Z]/.test(e[1])) || rows[0];
    if (!row) return false;
    const syl = row[1].split(' ');
    if (syl.length !== k.length) return false;
    out.push(...syl.map(x => x.toLowerCase()));
    return true;
  };
  for (const [a, b, , key] of segmenter.segment(text)) {
    while (at < a) { out.push(''); at++; }
    for (const k of pieces(key)) {
      const i = out.length;
      if (!put(k, text.slice(0, i), text.slice(i + k.length))) for (let j = 0; j < k.length; j++) out.push('');
    }
    at = b;
  }
  while (out.length < text.length) out.push('');
  sylCache.set(text, out);
  return out;
}
const tonesOf = (text) => syllablesOf(text).map(x => Number((x.match(/[1-5]$/) || [0])[0]));

// the longest dictionary words a joined word is made of: 天气预报员 -> 天气预报 + 员
function pieces(key) {
  const out = [];
  for (let i = 0; i < key.length;) {
    let L = key.length - i;
    while (L > 1 && !dict.has(key.substr(i, L))) L--;
    out.push(key.substr(i, L));
    i += L;
  }
  return out;
}

// One meaning for a whole joined word the dictionary doesn't list, so the popup never drops to single characters.
const DIGIT = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }, UNIT = { 十: 10, 百: 100, 千: 1000, 万: 1e4, 亿: 1e8 };
function numberOf(t) {
  if (/[一二两三四五六七八九][一二两三四五六七八九][十百千万亿]/.test(t || '')) return null; // 一二百 = 'one or two hundred'
  if (!t || ![...t].every(c => DIGIT[c] !== undefined || UNIT[c])) return null;
  if (t.length > 1 && [...t].every(c => DIGIT[c] !== undefined)) return Number([...t].map(c => DIGIT[c]).join(''));
  let total = 0, sec = 0, cur = 0;
  for (const c of t) {
    if (DIGIT[c] !== undefined) cur = DIGIT[c];
    else if (UNIT[c] < 1e4) { sec += (cur || (UNIT[c] === 10 && !sec ? 1 : 0)) * UNIT[c]; cur = 0; }
    else { total = (total + sec + cur) * UNIT[c]; sec = cur = 0; }
  }
  return total + sec + cur;
}
const QUANT = { 这: 'this', 那: 'that', 哪: 'which', 每: 'every', 某: 'a certain', 各: 'each', 几: 'several', 半: 'half', 多: 'many', 第: 'number', 下: 'next', 上: 'last', 整: 'the whole' };
const PLACE = { 上: 'on', 下: 'under', 里: 'in', 中: 'in', 内: 'inside', 外: 'outside', 前: 'in front of; before', 后: 'behind; after', 旁: 'beside', 边: 'by' };
const AFTER = { 在: ' (in / on / at a place)', 到: ' (to; as far as)', 着: ' (going on right now)', 过: ' (have done before)', 完: ' (finish doing)', 出: ' (out)', 来: ' (toward here)', 去: ' (away)', 给: ' (to someone)', 住: ' (firmly)', 掉: ' (away; completely)', 了: ' (done)' };
const BEFORE = { 不: 'not ', 没: 'did not; have not ', 很: 'very ', 太: 'too ', 最: 'most ', 更: 'more ', 真: 'really ', 别: "don't ", 好: 'so ', 可: 'can ', 想: 'to want to ', 会: 'can; will ', 要: 'to want to; will ', 能: 'can ', 再: 'again; ', 再次: 'again; ', 都: 'all ', 也: 'also ', 就: 'just; then ', 还: 'still ', 只: 'only ' };
function gloss(k, before, after) {
  if (extra[k]) return extra[k].split(';')[0];
  const c = ZkDict.clean(dict.get(k) || [], '', false), top = ZkDict.rank(c.entries, k, before, after).find(x => !/classifier for|measure word/i.test(x.s));
  if (!top) return '';
  let t = ZkDict.readable(top.s, false);
  for (let i = 0; i < 4 && /\([^()]*\)/.test(t); i++) t = t.replace(/\([^()]*\)/g, ' ');
  return t.replace(/\)|\s*\.\.\.$/g, ' ').split(/[;,]/)[0].replace(/\s+/g, ' ').trim();
}
function wholeMeaning(key) {
  if (extra[key]) return extra[key].split('; ');
  const num = numberOf(key);
  if (num !== null && num <= 1e15) return [num.toLocaleString('en-US')];
  const bare = (t) => t.replace(/^to /, ''), last = key.slice(-1), head = key.slice(0, -1), g = (k) => (dict.has(k) || extra[k] ? gloss(k, '', '') : '');
  if (key.length === 2 && key[0] === key[1]) { const m = g(key[0]); if (m) return [/^to /.test(m) ? m + ' a little' : 'very ' + m]; }
  // 三年, 这家, 第一次: number or pointer + counted thing
  const COUNT = { 个: 'the general counting word', 位: 'people, polite', 家: 'shops, companies, families', 件: 'clothes, matters', 条: 'long thin things, news', 张: 'flat things: paper, tables, tickets', 只: 'animals, one of a pair', 本: 'books', 把: 'things with a handle, chairs', 辆: 'vehicles', 名: 'people, formal', 场: 'games, shows, events', 句: 'sentences', 杯: 'cups, glasses', 瓶: 'bottles', 碗: 'bowls', 双: 'pairs', 套: 'sets', 块: 'pieces; also money', 片: 'slices, flat pieces', 部: 'films, phones', 座: 'mountains, buildings', 首: 'songs, poems', 群: 'groups', 段: 'sections, periods', 种: 'kinds', 类: 'categories', 项: 'items, projects', 份: 'portions, copies, jobs', 封: 'letters, emails', 间: 'rooms', 层: 'floors, layers', 棵: 'trees', 朵: 'flowers', 支: 'pens, teams, songs', 根: 'long thin sticks', 颗: 'small round things', 顿: 'meals, scoldings', 番: 'rounds', 批: 'batches', 口: 'mouthfuls, family members', 台: 'machines', 幅: 'paintings', 篇: 'articles', 页: 'pages', 对: 'couples, pairs', 些: 'some', 步: 'steps', 遍: 'times, start to finish', 趟: 'trips', 回: 'times', 声: 'sounds', 滴: 'drops', 粒: 'grains', 排: 'rows', 堆: 'piles', 匹: 'horses', 头: 'cattle, pigs', 扇: 'doors, windows', 剑: 'sword blows', 刀: 'cuts', 拳: 'punches', 脚: 'kicks', 眼: 'glances' };
  const TIMES = { 年: ['year', 'years'], 天: ['day', 'days'], 日: ['day', 'days'], 岁: ['year old', 'years old'], 夜: ['night', 'nights'], 周: ['week', 'weeks'], 分: ['minute; point', 'minutes; points'], 秒: ['second', 'seconds'], 点: ["o'clock", "o'clock"], 元: ['yuan', 'yuan'], 米: ['meter', 'meters'], 倍: ['time as much', 'times as much'], 次: ['time', 'times'], 个月: ['month', 'months'], 小时: ['hour', 'hours'], 分钟: ['minute', 'minutes'], 个人: ['person', 'people'], 公里: ['kilometer', 'kilometers'], 万元: ['0,000 yuan', '0,000 yuan'], 代: ['generation', 'generations'], 月: ['month', 'months'] };
  // 陈大民: three characters starting with a surname are nearly always a person, so don't translate them one by one
  if (key.length === 3 && !dict.has(key.slice(1)) && !dict.has(key.slice(0, 2)) && '王李张刘陈杨赵黄周吴徐孙胡朱高林何郭马罗梁宋郑谢韩唐冯于董萧程曹袁邓许傅沈曾彭吕苏卢蒋蔡贾丁魏薛叶阎余潘杜戴夏钟汪田任姜范方石姚谭廖邹熊金陆郝孔白崔康毛邱秦江史顾侯邵孟龙万段雷钱汤尹黎易常武乔贺赖龚文欧'.includes(key[0]) && !/[的了着过在是不上下里中]/.test(key.slice(1))) return [`probably a person's name (surname ${key[0]})`];
  const some = key.match(/^(几)?([十百千万亿]+)(多|几)?(.{0,2})$/);
  if (some && (some[1] || some[3])) {
    const word = { 十: 'ten', 百: 'a hundred', 千: 'a thousand', 万: 'ten thousand', 亿: 'a hundred million' }[some[2]], many = { 十: 'dozens of', 百: 'hundreds of', 千: 'thousands of', 万: 'tens of thousands of', 亿: 'hundreds of millions of' }[some[2]];
    if (word) { const c = some[4]; const what = !c ? '' : TIMES[c] ? ' ' + TIMES[c][1] : COUNT[c] ? ` (${c}: ${COUNT[c]})` : g(c) ? ' ' + bare(g(c)) : ' ' + c; return [(some[1] ? (what.startsWith(' (') || !what ? many.replace(/ of$/, '') : many) : 'over ' + word) + what]; }
  }
  const SMALL = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const over = key.match(/^([一二两三四五六七八九十百千万亿]+)多(.{1,2})$/);
  if (over && numberOf(over[1])) { const c = over[2], q = 'over ' + numberOf(over[1]).toLocaleString('en-US'); return [TIMES[c] ? `${q} ${TIMES[c][1]}` : COUNT[c] ? `${q} (${c}: ${COUNT[c]})` : `${q} ${bare(g(c)) || c}`]; }
  const m = !/[十百千万亿]$/.test(key) && key.match(/^(第?[零〇一二两三四五六七八九十百千万亿]+|[这那哪每某各几半多上下整]一?)(.{1,3})$/);
  if (m && dict.has(m[2])) {
    const n = numberOf(m[1].replace('第', '')), rows = dict.get(m[2]), cl = rows.map(r => r[2]).join('/').split('/').find(x => /classifier|measure word/i.test(x));
    const q = m[1][0] === '第' ? (['', 'first', 'second', 'third', 'fourth', 'fifth'][n] || (n === null ? 'number' : n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'))) : n !== null ? SMALL[n] || n.toLocaleString('en-US') : QUANT[m[1][0]], thing = gloss(m[2], '', '');
    if (n !== null && m[2] === '万元') return [(n * 1e4).toLocaleString('en-US') + ' yuan'];
    if (TIMES[m[2]] && !(m[1][0] === '第' && m[2] === '点')) return [`${q} ${TIMES[m[2]][(n !== null && n !== 1 && m[1][0] !== '第') || /^[几多]/.test(m[1]) ? 1 : 0]}`];
    if (COUNT[m[2]]) return [`${q} (${m[2]}: ${COUNT[m[2]]})`];
    if (cl) return [`${q} (${m[2]}: ${ZkDict.readable(cl, false)})`];
    if (thing) return [`${q} ${bare(thing)}`];
  }
  if (key.length > 1 && PLACE[last] && g(head) && !/^to /.test(g(head))) return [`${PLACE[last]} the ${g(head).replace(/^(a|an|the) /, '')}`];
  if (key.length > 1 && AFTER[last] && /^to /.test(g(head))) return [g(head) + AFTER[last]];
  if (key.length > 1 && BEFORE[key[0]] && g(key.slice(1))) return [BEFORE[key[0]] + bare(g(key.slice(1)))];
  if (last === '们' && g(head)) return [g(head) + ' (more than one)'];
  const list = pieces(key).map(k => [k, g(k)]).filter(x => x[1]);
  return list.length ? [list.map(([k, t]) => `${k} ${t}`).join(' + ')] : [];
}

// ctx (optional): { form, before, after } = the word as written and the text around it
async function lookup(key, ctx) {
  const d = await loadDict();
  const form = (ctx && ctx.form) || key, isTrad = form !== key || !!(ctx && ctx.trad);
  let c = ZkDict.clean(d.get(key) || [], form, isTrad), via = '';
  if (!c.entries.length && c.variantOf) { // only a variant: show the word it stands for
    const k2 = segmenter.keyOf(c.variantOf);
    const c2 = ZkDict.clean(d.get(k2) || [], '', isTrad);
    if (c2.entries.length) { via = isTrad ? c.variantOf : k2; c = c2; }
  }
  const before = ctx ? simplify(ctx.before || '') : '', after = ctx ? simplify(ctx.after || '') : '';
  const text = before + key + after;
  const order = ZkDict.rank(c.entries, key, before, after);
  const seen = [];
  for (const o of order) if (!seen.includes(o.e)) seen.push(o.e);
  const entries = seen.slice(0, 4).map(i => {
    const e = c.entries[i], senses = order.filter(o => o.e === i).map(o => ZkDict.readable(o.s, isTrad));
    return { trad: e.trad, trads: e.trads, pinyin: pinyinMarks(e.py), syl: ZkDict.syllables(e.py), zhuyin: ZkZhuyin(e.py),
      senses, defs: senses.slice(0, 4).join('; '), mw: e.mw, tw: e.tw.map(p => [ZkDict.syllables(p), ZkZhuyin(p)]) };
  });
  const u = usage[key];
  const enrich = await lexicon.get(key,entries[0]?.pinyin,form,(await loadExpl())[key],ctx);
  const phrases = [...new Set([...(u?.[0]||[]),...enrich.phrases])];
  let colls = phrases.map(t => ({ t, key:t, tones: tonesOf(t), here: !!ctx && ZkDict.collInText(t, text) }));
  colls.sort((a, b) => b.here - a.here);
  if (isTrad) colls = colls.map(x => ({ ...x, t: toTrad(x.t) }));
  let chunk = null;
  if (ctx) {
    const cut = new Set([before.length, before.length + key.length]);
    for (const [a, b] of joinSingles(segmenter.segment(text))) { cut.add(a); cut.add(b); }
    const hit = ZkDict.longest(text, before.length, before.length + key.length, (w, L, at) => {
      if (chunks[w]) return { c: chunks[w] };
      if (L < 3 || !cut.has(at) || !cut.has(at + L)) return null; // whole words only: 把手机 must not give 把手
      const rows = d.get(w);
      return rows && !rows.every(r => /^[A-Z]/.test(r[1])) ? { rows } : null;
    });
    if (hit && hit.hit.c) {
      const [z, t, py, en, tip, ex, reg] = hit.hit.c;
      chunk = { w: z, trad: t, syl: ZkDict.syllables(py), zy: ZkZhuyin(py), en, tip, ex, reg };
    } else if (hit) {
      const k = ZkDict.clean(hit.hit.rows, '', isTrad).entries[0];
      if (k) chunk = { w: hit.w, trad: k.trad, syl: ZkDict.syllables(k.py), zy: ZkZhuyin(k.py), en: k.senses.slice(0, 4).map(x => ZkDict.readable(x, isTrad)).join(' ◆ '), tip: '', ex: '', reg: '' };
    }
  }
  // A joined word the dictionary doesn't list (很多, 桌上, 拔剑) is still shown as one word with one
  // meaning; the words inside it only show after D.
  let parts = null;
  // an everyday meaning first: for grammar words CC-CEDICT explains badly, and for 语块 and slang (打脸)
  const leadSense = (extra[key] && entries.length ? extra[key] : '') || (chunks[key] ? chunks[key][3].replace(/\.$/, '') : '');
  if (leadSense && entries.length && !via) {
    const e = entries[0];
    e.senses = [leadSense, ...e.senses.filter(x => x !== leadSense && x.length < 160)];
    e.defs = e.senses.slice(0, 4).join('; ');
  }
  if (!entries.length && key.length > 1) {
    const syl = syllablesOf(key), senses = wholeMeaning(key);
    if (syl.every(Boolean)) {
      const py = syl.join(' '), t = toTrad(key);
      entries.push({ trad: t, trads: [t], pinyin: pinyinMarks(py), syl: ZkDict.syllables(py), zhuyin: ZkZhuyin(py), senses, defs: senses.join('; '), mw: [], tw: [], made: !extra[key] });
    }
    parts = [];
    let i = 0;
    for (const k of pieces(key)) {
      const c3 = ZkDict.clean(d.get(k) || [], '', isTrad), top = ZkDict.rank(c3.entries, k, before + key.slice(0, i), key.slice(i + k.length) + after)[0], pu = usage[k];
      if (top) {
        const e = c3.entries[top.e];
        parts.push({ w: k, trad: e.trad, syl: ZkDict.syllables(e.py), zy: ZkZhuyin(e.py), mw: e.mw, senses: [top.s, ...e.senses.filter(x => x !== top.s)].map(x => ZkDict.readable(x, isTrad)),
          colls: pu ? pu[0].filter(x => x !== key).map(x => ({ key:x, t: isTrad ? toTrad(x) : x, tones: tonesOf(x), here: !!ctx && ZkDict.collInText(x, text) })).sort((x, y) => y.here - x.here) : [] });
      }
      i += k.length;
    }
  }
  const related = enrich;
  const relatedItems = keys => keys.filter(k => d.has(k)).map(k => ({
    key: k, t: isTrad ? toTrad(k) : k, tones: tonesOf(k)
  }));
  const own = chunks[key];
  const combos = entries[0] && entries[0].made ? [] : combosFor(key); // 两个 has no useful compounds
  return {
    expl: enrich.expl, source: enrich.source, examples: enrich.examples, context: enrich.context, note: u ? u[1] : '',
    own: own ? { en: own[3], tip: own[4], ex: own[5], reg: own[6] } : null,
    ...ZkInsights.enrich(key,ctx,entries,before,after),
    synonyms: relatedItems(related.synonyms), antonyms: relatedItems(related.antonyms),
    entries, parts, via, variants: c.variants, colls, chunk,
    combos: phrases.length ? phrases.filter(x => !x.includes('…')) : combos, compounds: combos.map(t => ({ key:t, t: isTrad ? toTrad(t) : t, tones: tonesOf(t) }))
  };
}

// Related lookups stay out of the page segmenter and the user's custom dictionary.
// When a phrase is not a dictionary headword, also offer combinations of the
// other word, e.g. 特殊 → 特殊情况 → 情况 → 了解情况.
async function relatedLookup(msg, sender) {
  const {key,form,source=''}=msg;
  if (typeof key!=='string' || typeof form!=='string' || typeof source!=='string' || !key || key.length>48 || form.length>48) return null;
  if (msg.skipKnown && statusOf(key) === KNOWN) return null;
  const trad=!!msg.trad || form!==key;
  const info=await lookup(key,{form,trad,before:'',after:''});
  if (!info.colls.length) {
    const i=source?key.indexOf(source):-1;
    const rest=i<0?[key]:[key.slice(0,i),key.slice(i+source.length)];
    const candidates=rest.flatMap(t=>t.split(/[^\p{Script=Han}]+/u))
      .filter(Boolean).flatMap(t=>usage[t]?[t]:pieces(t)).sort((a,b)=>b.length-a.length);
    for(const w of candidates){
      if(w===key || w===source || !usage[w]) continue;
      const list=usage[w][0].filter(t=>t!==key && t.includes(w));
      if(!list.length)continue;
      info.partner={key:w,t:trad?toTrad(w):w,tones:tonesOf(w)};
      info.colls=list.map(t=>({key:t,t:trad?toTrad(t):t,tones:tonesOf(t)}));
      break;
    }
  }
  return {...info,key,status:statusOf(key),activity:ZkStudy.config(sender).stats?ZkStudy.stats(key):null};
}

// ---------- saved words (R) ----------
async function saveWord(msg) {
  const info = await lookup(msg.key, { form: msg.form, before: msg.before, after: msg.after });
  const e = info.entries[0];
  const sentence = msg.before + (msg.surface||msg.form) + msg.after;
  if (saved.some(x => x.w === msg.form && x.sentence === sentence)) return { ok: true, dup: true, status: statusOf(msg.key) };
  saved.unshift({ w: msg.form, surface:msg.surface, key: msg.key, pinyin: e ? e.pinyin : '', zhuyin: e ? e.zhuyin : '', def: e ? e.senses.slice(0, 2).join('; ') : '',
    colls: (info.colls.length ? info.colls : info.compounds).map(c => c.t).slice(0, 5), note: info.note || info.expl,
    ...(msg.caption ? { translation: String(msg.caption.en || '').slice(0,1000), videoId:msg.caption.id, ms:msg.caption.ms } : {}),
    sentence, before: msg.before, after: msg.after, url: msg.url || '', title: msg.title || '', t: Date.now() });
  meta.dirty = true;
  await browser.storage.local.set({ saved, meta });
  if (statusOf(msg.key) !== LEARNING) { setStatus(msg.key, LEARNING); broadcast({ type: 'statusChanged', key: msg.key, status: LEARNING }); }
  return { ok: true, status: LEARNING };
}

// ---------- monolingual dictionary: 萌典 (教育部重編國語辭典修訂本, via moedict.tw) ----------
const zhCache = new Map();
const stripMoe = (t) => String(t || '').replace(/[`~]/g, '').trim();
async function fetchMoe(word) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch('https://www.moedict.tw/uni/' + encodeURIComponent(word), { signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!r.ok) return null;
    const j = await r.json();
    return j && Array.isArray(j.heteronyms) ? j : null;
  } catch (e) { return null; } finally { clearTimeout(timer); }
}
async function lookupZh(key) {
  if (zhCache.has(key)) return zhCache.get(key);
  const p = (async () => {
    const d = await loadDict();
    const forms = [...new Set([...(d.get(key) || []).map(e => e[0]), key])];
    let j = null;
    for (const f of forms) { j = await fetchMoe(f); if (j) break; }
    if (!j) return { ok: false, entries: [] };
    return { ...ZkModern.parse(j), title: stripMoe(j.title) };
  })();
  zhCache.set(key, p);
  const res = await p;
  if (!res.ok) zhCache.delete(key); // try again next time (maybe offline)
  return res;
}

// ---------- Anki (AnkiConnect) ----------
async function anki(action, params = {}) {
  const r = await fetch(settings.ankiUrl, {
    method: 'POST',
    body: JSON.stringify({ action, version: 6, params })
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function ankiAdd({ key, form, sentence, before, after, url, title }) {
  if (!segmenter) await ready;
  const s = settings;
  if (!s.ankiDeck || !s.ankiModel || !s.ankiFieldWord) {
    return { ok: false, code: 'config', error: '先在设置页连接 Anki，选好牌组、笔记类型和字段' };
  }
  const info = await lookup(key, { form, before, after });
  const e = info.entries;
  // no sentence field picked yet: use the note type's field that looks like one (e.g. "Sentence Ex", 例句)
  let sentField = s.ankiFieldSentence;
  if (!sentField && sentence) {
    try {
      const names = await anki('modelFieldNames', { modelName: s.ankiModel });
      sentField = names.find(n => /sentence|例句|句子/i.test(n) && ![s.ankiFieldWord, s.ankiFieldPinyin, s.ankiFieldZhuyin, s.ankiFieldMeaning, s.ankiFieldCombos].includes(n)) || '';
    } catch (err) { sentField = ''; }
  }
  const values = {
    [s.ankiFieldWord]: form === key ? esc(form) : `${esc(form)}（${esc(key)}）`,
    [s.ankiFieldPinyin]: [...new Set(e.map(x => x.pinyin))].join(' / '),
    [s.ankiFieldZhuyin]: [...new Set(e.map(x => x.zhuyin))].join(' / '),
    [s.ankiFieldMeaning]: e.map(x => esc(x.defs)).join('<br>'),
    [sentField]: sentence ? `${esc(before)}<b>${esc(form)}</b>${esc(after)}` : '',
    [s.ankiFieldCombos]: info.combos.join('、'),
    [s.ankiFieldSource]: /^https?:/.test(url || '') ? `<a href="${esc(url)}">${esc(title || url)}</a>` : ''
  };
  delete values[''];
  const fields = {};
  for (const [k, v] of Object.entries(values)) if (k) fields[k] = v;
  try {
    await anki('addNote', {
      note: {
        deckName: s.ankiDeck, modelName: s.ankiModel, fields,
        tags: s.ankiTags.split(/\s+/).filter(Boolean),
        options: { allowDuplicate: false, duplicateScope: 'deck' }
      }
    });
  } catch (err) {
    const m = String(err.message || err);
    if (/duplicate/i.test(m)) return { ok: false, code: 'dup', error: `「${form}」已经在 Anki 里了` };
    if (/fetch|NetworkError/i.test(m)) return { ok: false, code: 'conn', error: '连不上 Anki：确认 Anki 开着并装了 AnkiConnect' };
    return { ok: false, code: 'other', error: 'Anki：' + m };
  }
  let status = statusOf(key);
  if (s.ankiSetLearning && status === UNKNOWN) {
    setStatus(key, LEARNING);
    status = LEARNING;
    broadcast({ type: 'statusChanged', key, status });
  }
  return { ok: true, status };
}

// ---------- CSV export of every word with a status ----------
async function exportCsv() {
  const d = await loadDict();
  const keys = new Set([...baseKnown, ...Object.keys(overrides)]);
  const rows = ['word,traditional,status,source,pinyin'];
  const q = (s) => /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  for (const k of [...keys].sort()) {
    const e = (d.get(k) || [])[0];
    rows.push([k, e ? e[0] : '', STATUS_NAME[statusOf(k)], overrides[k] !== undefined ? 'manual' : 'hsk',
      e ? pinyinMarks(e[1]) : ''].map(q).join(','));
  }
  return '\ufeff' + rows.join('\n');
}

// ---------- messaging ----------
browser.runtime.onMessage.addListener((msg, sender) => {
  if (msg && typeof msg.type === 'string' && /^(yt|video|iplus)/.test(msg.type)) return; // handled in videos-bg.js
  return (async () => {
    await ready;
    switch (msg.type) {
      case 'studySet': case 'studyReport': case 'studyClear': case 'studyDismiss':
      case 'studyOff': case 'studyExport': case 'reading': case 'readingConfig':
        return ZkStudy.handle(msg,sender);
      case 'pronounce': return ZkVoice.speak(msg,sender);
      case 'wordDetail': {
        await loadDict();
        const detail=ZkInsights.details(msg.key,msg.form,msg.syl,msg.mode);
        for(const row of detail.rows)row.key=segmenter.keyOf(row.word);
        return detail;
      }
      case 'init': {
        if (sender.tab) injectCss(sender.tab.id, sender.frameId);
        return { settings };
      }
      case 'captionSettings': return {settings};
      case 'captionWords': {
        await loadDict();
        return msg.texts.slice(0,80).map(text => {
          const s=simplify(text), segments=joinSingles(segmenter.segment(text));
          return segments.map(([a,b,form,key])=>{
            const want=ZkDict.reading(key,s.slice(0,a),s.slice(b));
            const rows=dict.get(key)||[];
            const row=(want&&rows.find(x=>x[1].toLowerCase()===want))||
              rows.find(x=>!/^[A-Z]/.test(x[1])&&!/variant of/.test(x[2]))||rows[0];
            const py=row?.[1]||syllablesOf(key).join(' ');
            return {a,b,form,key,status:statusOf(key),py:pinyinMarks(py)};
          });
        });
      }
      case 'captionSaved': return saved.filter(x=>x.videoId===msg.id).map(x=>({key:x.key,w:x.w,ms:x.ms,sentence:x.sentence,t:x.t}));
      case 'captionSentence': {
        const {sentence,caption,url,title}=msg;
        if(!sentence||sentence.length>800||!caption||!Number.isFinite(caption.ms))return {ok:false};
        if(saved.some(x=>x.videoId===caption.id&&x.ms===caption.ms&&x.sentence===sentence&&!x.key))
          return {ok:true,dup:true};
        saved.unshift({w:sentence,key:'',surface:sentence,sentence,before:'',after:'',colls:[],note:'',
          pinyin:'',zhuyin:'',def:caption.en||'',translation:caption.en||'',videoId:caption.id,ms:caption.ms,
          url,title,t:Date.now()});
        meta.dirty=true;
        await browser.storage.local.set({saved,meta});
        return {ok:true};
      }
      case 'segment': {
        return msg.texts.map(t => {
          const out = [];
          for (const [a, , form, key] of joinSingles(segmenter.segment(t))) {
            out.push([a, a + form.length, key, statusOf(key)]);
          }
          return out;
        });
      }
      case 'statuses': {
        const out = {};
        for (const k of msg.keys) out[k] = statusOf(k);
        return out;
      }
      case 'setStatus': {
        setStatus(msg.key, msg.status);
        broadcast({ type: 'statusChanged', key: msg.key, status: msg.status });
        return true;
      }
      case 'setMany': {
        const keys = new Set();
        for (const w of msg.words) {
          if (!HAN_CHAR.test(w)) continue;
          if (segmenter.has(w)) { keys.add(segmenter.keyOf(w)); continue; }
          const key = segmenter.keyForNewWord(w);
          segmenter.addWord(key);
          segmenter.addWord(w, key);
          keys.add(key);
        }
        for (const k of keys) setStatus(k, msg.status);
        broadcast({ type: 'rescan' });
        return keys.size;
      }
      case 'defineWord': {
        const w = msg.text;
        if (!w || w.length > 16 || ![...w].every(c => HAN_CHAR.test(c) || /[\ud840-\ud8bf\udc00-\udfff]/.test(c))) {
          return { ok: false, error: '只能选中连续的汉字（最多16个）' };
        }
        const key = segmenter.has(w) ? segmenter.keyOf(w) : segmenter.keyForNewWord(w);
        custom.block = custom.block.filter(x => x !== w && x !== key);
        if (!custom.add.includes(w)) custom.add.push(w);
        setCustom(w, 'add');
        segmenter.boost(w, key);
        if (key !== w) segmenter.boost(key);
        await browser.storage.local.set({ custom });
        broadcast({ type: 'rescan' });
        return { ok: true, key, status: statusOf(key) };
      }
      case 'splitWord': {
        const { form, key } = msg;
        if (form.length < 2) return { ok: false, error: '单字没法再拆' };
        custom.add = custom.add.filter(x => x !== form && x !== key);
        for (const w of new Set([form, key])) {
          if (!custom.block.includes(w)) custom.block.push(w);
          setCustom(w, 'block');
          segmenter.remove(w);
        }
        await browser.storage.local.set({ custom });
        broadcast({ type: 'rescan' });
        return { ok: true };
      }
      case 'getCustom': return custom;
      case 'removeCustom': {
        // undo a user segmentation fix (needs the original data, so reload the segmenter)
        custom.add = custom.add.filter(x => x !== msg.word);
        custom.block = custom.block.filter(x => x !== msg.word);
        setCustom(msg.word, 'none');
        await browser.storage.local.set({ custom });
        await reloadSegmenter();
        broadcast({ type: 'rescan' });
        return custom;
      }
      case 'lookupZh': return lookupZh(msg.key);
      case 'mergeWords': {
        // join a word with the one right after it (two clicks instead of selecting text)
        const w = String(msg.text || '');
        if (w.length < 2 || w.length > 16 || ![...w].every(c => HAN_CHAR.test(c) || /[\ud840-\ud8bf\udc00-\udfff]/.test(c))) return { ok: false, error: '只能合并连续的汉字（最多16个）' };
        const key = segmenter.has(w) ? segmenter.keyOf(w) : segmenter.keyForNewWord(w);
        custom.block = custom.block.filter(x => x !== w && x !== key);
        if (!custom.add.includes(w)) custom.add.push(w);
        setCustom(w, 'add');
        // merging step by step (蚌埠 → 蚌埠住 → 蚌埠住了): drop the in-between word
        if (msg.prev && msg.prev !== w && custom.add.includes(msg.prev)) {
          const recent = syncDoc.custom[msg.prev];
          if (recent && recent[0] === 'add' && Date.now() - recent[1] < 10 * 60000) { custom.add = custom.add.filter(x => x !== msg.prev); setCustom(msg.prev, 'none'); }
        }
        segmenter.boost(w, key);
        if (key !== w) segmenter.boost(key);
        await browser.storage.local.set({ custom });
        broadcast({ type: 'rescan' });
        return { ok: true, key, status: statusOf(key) };
      }
      case 'lookupRelated': return relatedLookup(msg,sender);
      case 'lookup': {
        return { key: msg.key, status: statusOf(msg.key), activity: ZkStudy.config(sender).stats ? ZkStudy.stats(msg.key) : null, ...(await lookup(msg.key, msg.ctx)) };
      }
      case 'pageStats': {
        if (!sender.tab) return;
        let frames = tabStats.get(sender.tab.id);
        if (!frames) tabStats.set(sender.tab.id, frames = new Map());
        frames.set(sender.frameId, msg.stats);
        updateBadge(sender.tab.id);
        return;
      }
      case 'saveWord': return saveWord(msg);
      case 'savedList': return saved;
      case 'removeSaved': {
        saved = saved.filter(x => x.t !== msg.t);
        await browser.storage.local.set({ saved });
        return saved;
      }
      case 'popupCss': return buildCss();
      case 'previewWord': {
        // the settings preview: a sentence and the word to look up in it
        const w = String(msg.word || '').trim().slice(0, 16), sentence = String(msg.sentence || w), i = Math.max(0, sentence.indexOf(w));
        const seg = joinSingles(segmenter.segment(sentence)).find(x => i >= x[0] && i < x[1]);
        if (!w || !seg) return null;
        const whole = segmenter.has(w) || dict && dict.has(w), form = whole ? w : seg[2], key = whole ? segmenter.keyOf(w) : seg[3], a = whole ? i : seg[0];
        return { key, form, status: statusOf(key), ...(await lookup(key, { form, trad: form !== key, before: sentence.slice(0, a), after: sentence.slice(a + form.length) })) };
      }
      case 'loadGram': {
        // the grammar patterns are only loaded into frames that actually show Chinese
        if (!sender.tab) return false;
        for (const file of ['/lib/patterns.js', '/lib/engine.js', '/lib/gram.js']) await browser.tabs.executeScript(sender.tab.id, { file, frameId: sender.frameId });
        return true;
      }
      case 'pageSummary': await loadDict(); return pageSummary(msg.tabId);
      case 'markPageKnown': {
        // every unknown (red) word on the tab, in every frame -> known; remember them for undo
        const tabId = msg.tabId ?? (sender.tab && sender.tab.id);
        const frames = tabStats.get(tabId);
        const keys = new Set();
        if (frames) for (const f of frames.values()) for (const k of f.unknownWords) if (statusOf(k) === UNKNOWN) keys.add(k);
        for (const k of keys) setStatus(k, KNOWN);
        lastPageMark = { tabId, keys: [...keys], time: Date.now() };
        if (keys.size) broadcast({ type: 'refreshAll' });
        return { n: keys.size };
      }
      case 'undoPageKnown': {
        const m = lastPageMark;
        if (!m || m.tabId !== msg.tabId || !m.keys.length) return { n: 0 };
        for (const k of m.keys) setStatus(k, UNKNOWN);
        lastPageMark = null;
        broadcast({ type: 'refreshAll' });
        return { n: m.keys.length };
      }
      case 'canUndoPageKnown': return !!(lastPageMark && lastPageMark.tabId === msg.tabId && lastPageMark.keys.length && Date.now() - lastPageMark.time < 30 * 60000) ? lastPageMark.keys.length : 0;
      case 'wordCatalog':
        return ZkCatalog.view(() => fetchText('word-catalog.json'), loadDict, () => ({
          statusOf, baseKnown, segmenter, explicit: {...syncDoc.words, ...overrides},
          personal: [...Object.keys(syncDoc.words), ...Object.keys(overrides), ...custom.add,
            ...saved.map(entry => entry.key || entry.w)]
        }), msg.includeWords);
      case 'stats': return computeStats();
      case 'history': return history;
      case 'list': {
        const out = [];
        for (const [k, v] of Object.entries(overrides)) if (v === msg.status) out.push(k);
        return out.sort();
      }
      case 'export': return buildExport();
      case 'exportCsv': return exportCsv();
      case 'backupNow': await downloadBackup(); return true;
      case 'import': {
        const data = msg.data;
        if (!data || typeof data.words !== 'object') throw new Error('bad file');
        const clean = {};
        for (const [k, v] of Object.entries(data.words)) if ([0, 1, 2].includes(v)) clean[k] = v;
        if (!msg.merge) overrides = {};
        for (const [k, v] of Object.entries(clean)) setStatus(k, v, false);
        for (const k of Object.keys(clean)) segmenter.addWord(k);
        if (data.custom) {
          custom.add = [...new Set([...custom.add, ...(data.custom.add || [])])];
          custom.block = [...new Set([...custom.block, ...(data.custom.block || [])])];
          for (const w of data.custom.add || []) setCustom(w, 'add');
          for (const w of data.custom.block || []) setCustom(w, 'block');
          applyCustom();
        }
        if (Array.isArray(data.saved)) {
          const have = new Set(saved.map(x => x.w + x.sentence));
          saved = saved.concat(data.saved.filter(x => x && x.w && !have.has(x.w + x.sentence)));
        }
        if (data.history) history = { ...data.history, ...history };
        recordHistory();
        meta.dirty = true;
        await browser.storage.local.set({ words: overrides, custom, history, meta, saved });
        broadcast({ type: 'rescan' });
        return Object.keys(clean).length;
      }
      case 'resetWords': {
        for (const k of Object.keys(overrides)) syncDoc.words[k] = [baseKnown.has(k) ? KNOWN : UNKNOWN, Date.now()];
        markSyncDirty();
        overrides = {};
        recordHistory();
        await browser.storage.local.set({ words: overrides, history });
        broadcast({ type: 'rescan' });
        return true;
      }
      case 'ankiAdd': return ankiAdd(msg);
      case 'syncConnect': {
        const token = String(msg.token || '').trim();
        if (!token) return { ok: false, msg: '请先粘贴 GitHub 令牌' };
        try {
          const gistId = await ZkSync.findOrCreate(token);
          syncAuth = { token, gistId, etag: null };
          await browser.storage.local.set({ syncAuth });
          await syncNow(true);
          return { ...syncState, connected: true };
        } catch (e) {
          await setSyncState(false, String(e.message || e));
          return { ...syncState, connected: false };
        }
      }
      case 'syncDisconnect': {
        syncAuth = null;
        await browser.storage.local.remove('syncAuth');
        await setSyncState(null, '未连接');
        return syncState;
      }
      case 'syncNow': await syncNow(true); return { ...syncState, connected: !!syncAuth };
      case 'syncStatus': {
        const queued = Object.values(syncDoc.anki).filter(v => !v.done).length;
        return { ...syncState, connected: !!syncAuth, queued };
      }
      case 'ankiPermission': {
        const r = await anki('requestPermission');
        return r;
      }
      case 'ankiDecks': return { decks: await anki('deckNames'), models: await anki('modelNames') };
      case 'ankiFields': return anki('modelFieldNames', { modelName: msg.model });
    }
  })();
});

browser.commands.onCommand.addListener(async (cmd) => {
  await ready;
  const cur = (await browser.storage.local.get('settings')).settings || {};
  if (cmd === 'toggle-highlights') await browser.storage.local.set({ settings: { ...cur, enabled: !settings.enabled } });
  if (cmd === 'toggle-grammar') {
    const g = { ...DEFAULT_SETTINGS.gram, ...(cur.gram || {}) };
    await browser.storage.local.set({ settings: { ...cur, gram: { ...g, on: !g.on } } });
  }
});

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.settings) return;
  const prevSet = settings.hskSet, prevSplit = settings.splitKnown, prevEnabled = settings.enabled;
  settings = { ...DEFAULT_SETTINGS, ...(changes.settings.newValue || {}) };
  if (settings.hskSet !== prevSet || settings.splitKnown !== prevSplit) {
    rebuildBase();
    scheduleSave();
    broadcast({ type: 'rescan' });
  }
  if (settings.enabled !== prevEnabled) {
    browser.browserAction.setTitle({ title: settings.enabled ? '字库' : '字库（已关闭）' });
    if (!settings.enabled) for (const id of tabStats.keys()) browser.browserAction.setBadgeText({ tabId: id, text: '' });
  }
  refreshCssEverywhere();
});
