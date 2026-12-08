'use strict';
/* global ZkVids, segmenter, overrides, statusOf, loadDict, lookup, syncAuth, ready, KNOWN, LEARNING */
// 字库 · YouTube watch log, i+1 sentences, and syncing the log between devices.
// Loaded after background.js and shares its globals (segmenter, statusOf, loadDict, syncAuth…).

const VFILE = 'ziku-videos.json';
let videos = null;          // id -> { id, title, channel, length, first, last, sec, other: {dev: sec}, kind, lang, lines, x, tries }
let videoDel = {};          // id -> deleted at (so a deletion reaches the other devices)
let deviceId = null;
let vSaveTimer = null, vSyncTimer = null, vSyncing = false, vDirty = false;
let vSyncState = { ok: null, msg: '', time: 0 };
const tokCache = new Map(); // id -> [{ vid, ms, text, toks }]

const videosReady = (async () => {
  const st = await browser.storage.local.get(['videos', 'videoDel', 'deviceId', 'vSyncState']);
  videos = st.videos || {};
  videoDel = st.videoDel || {};
  deviceId = st.deviceId || ('d' + Math.random().toString(36).slice(2, 10));
  if (st.vSyncState) vSyncState = st.vSyncState;
  if (!st.deviceId) browser.storage.local.set({ deviceId });
  setInterval(() => videoSync(), 5 * 60 * 1000);
  setTimeout(() => videoSync(), 20 * 1000);
})();

function saveVideos(changedForSync = true) {
  clearTimeout(vSaveTimer);
  vSaveTimer = setTimeout(() => browser.storage.local.set({ videos, videoDel }), 500);
  if (changedForSync) {
    vDirty = true;
    clearTimeout(vSyncTimer);
    vSyncTimer = setTimeout(() => videoSync(), 60 * 1000);
  }
}

function touchVideo(id) {
  let v = videos[id];
  if (!v) {
    const now = Date.now();
    v = videos[id] = { id, title: '', channel: '', length: 0, first: now, last: now, sec: 0, other: {}, kind: '', lang: '', lines: [], x: null, tries: 0 };
    delete videoDel[id];
  }
  return v;
}

const totalSec = (v) => v.sec + Object.values(v.other || {}).reduce((a, b) => a + b, 0);

// ---------- segmentation cache (cleared whenever the segmenter changes) ----------
function videoLines(v) {
  let c = tokCache.get(v.id);
  if (c) return c;
  c = (v.lines || []).map(([ms, text]) => ({ vid: v.id, ms, text, toks: segmenter.segment(text) }));
  tokCache.set(v.id, c);
  return c;
}

let wordCheck = null;
async function isWordFn() {
  const d = await loadDict();
  if (!wordCheck) wordCheck = new Map();
  return (key) => {
    let r = wordCheck.get(key);
    if (r === undefined) {
      const e = d.get(key);
      r = !!(e && e.some(x => !/^[A-Z]/.test(x[1])));
      wordCheck.set(key, r);
    }
    return r;
  };
}

// Lines worth sending to the other devices: ones that are i+1 now or could become i+1 soon.
function syncLines(v) {
  const out = [];
  for (const ln of videoLines(v)) {
    const n = ZkVids.hanCount(ln.text);
    if (n < 5 || n > 40 || ln.toks.length < 3) continue;
    if (ZkVids.unknownCount(ln.toks, statusOf) <= 2) out.push([ln.ms, ln.text]);
    if (out.length >= 120) break;
  }
  return out;
}

function videoPct(v) {
  let known = 0, total = 0;
  for (const ln of videoLines(v)) for (const t of ln.toks) { total++; if (statusOf(t[3]) === KNOWN) known++; }
  return total ? known / total : null;
}

async function iplusAll() {
  const isWord = await isWordFn();
  const all = [];
  for (const v of Object.values(videos)) {
    if (!v.lines || !v.lines.length) continue;
    for (const it of ZkVids.findIPlus(videoLines(v), statusOf, isWord)) all.push(it);
  }
  return all;
}

// ---------- messages from yt.js and videos.html ----------
browser.runtime.onMessage.addListener((msg) => {
  if (!msg || typeof msg.type !== 'string' || !/^(yt|video|iplus)/.test(msg.type)) return;
  return (async () => {
    await ready;
    await videosReady;
    switch (msg.type) {
      case 'ytSeen': {
        const m = msg.video || {};
        if (!/^[\w-]{11}$/.test(m.id || '')) return false;
        const v = touchVideo(m.id);
        if (m.title) v.title = String(m.title).slice(0, 200);
        if (m.channel) v.channel = String(m.channel).slice(0, 100);
        if (m.length) v.length = m.length;
        v.last = Date.now();
        saveVideos();
        return true;
      }
      case 'ytWatch': {
        if (!/^[\w-]{11}$/.test(msg.id || '')) return false;
        const v = touchVideo(msg.id);
        v.sec += Math.max(0, Math.min(120, Number(msg.add) || 0));
        v.last = Date.now();
        saveVideos();
        return true;
      }
      case 'ytNeedSubs': {
        const v = videos[msg.id];
        return !!v && !(v.lines && v.lines.length) && !['none', 'notzh'].includes(v.kind) && (v.tries || 0) < 4;
      }
      case 'ytSubs': {
        const v = videos[msg.id];
        if (!v) return false;
        v.tries = (v.tries || 0) + 1;
        const lines = Array.isArray(msg.lines) ? msg.lines.filter(l => Array.isArray(l) && typeof l[1] === 'string').slice(0, 5000) : [];
        if (lines.length) { v.lines = lines.map(([ms, t]) => [Number(ms) || 0, t.slice(0, 200)]); v.lang = msg.lang || ''; }
        v.kind = lines.length ? (msg.kind || 'manual') : (msg.kind || 'failed');
        tokCache.delete(v.id);
        if (lines.length) v.x = syncLines(v);
        saveVideos();
        return true;
      }
      case 'videoDelete': {
        delete videos[msg.id];
        tokCache.delete(msg.id);
        videoDel[msg.id] = Date.now();
        saveVideos();
        return true;
      }
      case 'videosOverview': {
        const iplus = await iplusAll();
        const per = {};
        for (const it of iplus) per[it.vid] = (per[it.vid] || 0) + 1;
        const weekAgo = Date.now() - 7 * 864e5;
        let sec = 0, weekSec = 0;
        const list = Object.values(videos).map(v => {
          const s = totalSec(v);
          sec += s; if (v.last >= weekAgo) weekSec += s;
          return { id: v.id, title: v.title, channel: v.channel, length: v.length, first: v.first, last: v.last, sec: s, kind: v.kind, lines: (v.lines || []).length, pct: videoPct(v), iplus: per[v.id] || 0 };
        }).sort((a, b) => b.last - a.last);
        return { videos: list, sec, weekSec, sync: { ...vSyncState, connected: !!(syncAuth && syncAuth.gistId) } };
      }
      case 'iplusList': {
        const items = await iplusAll();
        const keys = [...new Set(items.map(i => i.key))];
        const defs = {};
        for (const k of keys) {
          const info = await lookup(k);
          const e = info.entries[0];
          defs[k] = e ? { py: e.pinyin, def: e.defs, expl: info.expl || '' } : { py: '', def: '', expl: info.expl || '' };
        }
        const vinfo = {};
        for (const it of items) if (!vinfo[it.vid]) { const v = videos[it.vid]; vinfo[it.vid] = { title: v.title, channel: v.channel, last: v.last }; }
        return { items, defs, videos: vinfo };
      }
      case 'iplusMissing': {
        // learning words that no watched video has an i+1 sentence for
        const have = new Set((await iplusAll()).map(i => i.key));
        const out = [];
        for (const [k, st] of Object.entries(overrides)) if (st === LEARNING && !have.has(k)) out.push(k);
        return out.sort();
      }
      case 'videoSyncNow': await videoSync(); return { ...vSyncState, connected: !!(syncAuth && syncAuth.gistId) };
    }
  })();
});

// Any segmentation change ('rescan') can change how subtitles split into words.
const _origBroadcast = broadcast; // eslint-disable-line no-undef
// eslint-disable-next-line no-global-assign
broadcast = async (m) => { if (m && m.type === 'rescan') tokCache.clear(); return _origBroadcast(m); };

// ---------- sync through the same private Gist as the word list ----------
function canonVideos(doc) {
  const out = { app: 'ziku-videos', v: 1, videos: {} };
  const src = (doc && doc.videos) || {};
  for (const id of Object.keys(src).sort()) {
    const r = src[id];
    if (!r || typeof r !== 'object' || !/^[\w-]{11}$/.test(id)) continue;
    if (r.d) { out.videos[id] = { d: Number(r.d) || 0 }; continue; }
    const s = {};
    for (const k of Object.keys(r.s || {}).sort()) s[k] = Number(r.s[k]) || 0;
    const e = { t: String(r.t || ''), c: String(r.c || ''), n: Number(r.n) || 0, f: Number(r.f) || 0, l: Number(r.l) || 0, s, k: String(r.k || ''), g: String(r.g || '') };
    if (Array.isArray(r.x)) e.x = r.x.filter(a => Array.isArray(a) && typeof a[1] === 'string').map(a => [Number(a[0]) || 0, a[1]]);
    out.videos[id] = e;
  }
  return out;
}

function buildVideoDoc() {
  const doc = { app: 'ziku-videos', v: 1, videos: {} };
  const now = Date.now();
  for (const [id, ts] of Object.entries(videoDel)) if (now - ts < 60 * 864e5) doc.videos[id] = { d: ts };
  const list = Object.values(videos).sort((a, b) => b.last - a.last);
  let budget = 700 * 1024;
  for (const v of list) {
    const e = { t: v.title, c: v.channel, n: v.length, f: v.first, l: v.last, s: { ...(v.other || {}), [deviceId]: Math.round(v.sec) }, k: v.kind, g: v.lang };
    if (v.x && v.x.length) {
      const size = JSON.stringify(v.x).length * 2;
      if (size <= budget) { e.x = v.x; budget -= size; }
    }
    doc.videos[v.id] = e;
  }
  return canonVideos(doc);
}

function mergeRemote(remote) {
  let changed = false;
  for (const [id, r] of Object.entries(remote.videos)) {
    if (r.d) {
      const v = videos[id];
      if (v && v.last > r.d) continue; // watched again after it was deleted: keep it
      if (v) { delete videos[id]; tokCache.delete(id); changed = true; }
      videoDel[id] = Math.max(videoDel[id] || 0, r.d);
      continue;
    }
    if (videoDel[id] && videoDel[id] >= r.l) continue;
    const had = !!videos[id];
    const v = touchVideo(id);
    if (!had) { v.first = r.f || v.first; v.last = r.l || v.last; changed = true; }
    if (!v.title && r.t) { v.title = r.t; changed = true; }
    if (!v.channel && r.c) { v.channel = r.c; changed = true; }
    if (!v.length && r.n) v.length = r.n;
    if (r.f && r.f < v.first) v.first = r.f;
    if (r.l && r.l > v.last) { v.last = r.l; changed = true; }
    for (const [dev, s] of Object.entries(r.s || {})) {
      if (dev === deviceId) continue;
      if (!v.other) v.other = {};
      if ((v.other[dev] || 0) < s) { v.other[dev] = s; changed = true; }
    }
    if (!(v.lines && v.lines.length) && r.x && r.x.length) {
      v.lines = r.x; v.x = r.x; v.kind = r.k || 'manual'; v.lang = r.g || ''; tokCache.delete(id); changed = true;
    } else if (!v.kind && r.k) v.kind = r.k;
  }
  return changed;
}

async function ghV(path, opts = {}) {
  const r = await fetch('https://api.github.com' + path, {
    ...opts, cache: 'no-store',
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${syncAuth.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) }
  });
  if (r.status === 401) throw new Error('GitHub 令牌无效或已过期');
  if (r.status === 403 || r.status === 429) throw new Error('GitHub 暂时限制了请求，稍后会自动重试');
  return r;
}

async function videoSync() {
  await videosReady;
  if (!syncAuth || !syncAuth.token || !syncAuth.gistId || vSyncing) return;
  vSyncing = true;
  try {
    const r = await ghV(`/gists/${syncAuth.gistId}`);
    if (!r.ok) throw new Error('视频记录同步下载失败（' + r.status + '）');
    const g = await r.json();
    const f = g.files && g.files[VFILE];
    let text = f ? f.content : '';
    if (f && f.truncated && f.raw_url) text = await (await fetch(f.raw_url, { cache: 'no-store' })).text();
    let remote;
    try { remote = canonVideos(JSON.parse(text || '{}')); } catch (e) { remote = canonVideos({}); }
    if (mergeRemote(remote)) saveVideos(false);
    const mine = buildVideoDoc();
    const out = JSON.stringify(mine);
    if (out !== JSON.stringify(remote)) {
      const p = await ghV(`/gists/${syncAuth.gistId}`, { method: 'PATCH', body: JSON.stringify({ files: { [VFILE]: { content: out } } }) });
      if (!p.ok) throw new Error('视频记录同步上传失败（' + p.status + '）');
    }
    vDirty = false;
    vSyncState = { ok: true, msg: '已同步', time: Date.now() };
  } catch (e) {
    vSyncState = { ok: false, msg: String(e.message || e), time: Date.now() };
  } finally {
    vSyncing = false;
    browser.storage.local.set({ vSyncState });
  }
}
