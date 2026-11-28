// 字库 sync: one private GitHub Gist ("ziku-sync.json") shared by the Firefox add-on and the phone app.
//
// Sync document shape:
//   { app: 'ziku-sync', v: 1,
//     words:  { key: [status, ts] },                  // status 0 known / 1 learning / 2 unknown
//     custom: { word: ['add' | 'block' | 'none', ts] },// segmentation fixes
//     anki:   { id: { key, form, before, after, ts, done } } }  // cards queued on the phone
// Merging keeps, for each word, whichever device changed it most recently.
(function (root) {
  'use strict';

  const FILE = 'ziku-sync.json';
  const API = 'https://api.github.com';
  const ANKI_KEEP_MS = 30 * 864e5;

  function emptyDoc() {
    return { app: 'ziku-sync', v: 1, words: {}, custom: {}, anki: {} };
  }

  function normalize(d) {
    const out = emptyDoc();
    if (!d || typeof d !== 'object') return out;
    for (const [k, v] of Object.entries(d.words || {})) {
      if (Array.isArray(v) && [0, 1, 2].includes(v[0]) && typeof v[1] === 'number') out.words[k] = [v[0], v[1]];
    }
    for (const [k, v] of Object.entries(d.custom || {})) {
      if (Array.isArray(v) && ['add', 'block', 'none'].includes(v[0]) && typeof v[1] === 'number') out.custom[k] = [v[0], v[1]];
    }
    for (const [id, v] of Object.entries(d.anki || {})) {
      if (v && typeof v.key === 'string') out.anki[id] = { key: v.key, form: v.form || v.key, before: v.before || '', after: v.after || '', ts: v.ts || 0, done: v.done || 0 };
    }
    return out;
  }

  function newer(a, b) { return !a ? b : !b ? a : (b[1] > a[1] ? b : a); }

  // Pure merge of two sync docs.
  function merge(a, b) {
    a = normalize(a); b = normalize(b);
    const out = emptyDoc();
    for (const k of new Set([...Object.keys(a.words), ...Object.keys(b.words)])) out.words[k] = newer(a.words[k], b.words[k]);
    for (const k of new Set([...Object.keys(a.custom), ...Object.keys(b.custom)])) out.custom[k] = newer(a.custom[k], b.custom[k]);
    const now = Date.now();
    for (const id of new Set([...Object.keys(a.anki), ...Object.keys(b.anki)])) {
      const x = a.anki[id], y = b.anki[id];
      const item = { ...(x || y), done: Math.max((x && x.done) || 0, (y && y.done) || 0) };
      if (item.done && now - item.done > ANKI_KEEP_MS) continue; // forget old finished cards
      out.anki[id] = item;
    }
    return out;
  }

  // Keys whose value differs between two docs (used to apply only what changed).
  function diff(from, to) {
    const words = [], custom = [];
    for (const [k, v] of Object.entries(to.words)) {
      const o = from.words[k];
      if (!o || o[0] !== v[0] || o[1] !== v[1]) words.push(k);
    }
    for (const [k, v] of Object.entries(to.custom)) {
      const o = from.custom[k];
      if (!o || o[0] !== v[0] || o[1] !== v[1]) custom.push(k);
    }
    return { words, custom };
  }

  function same(a, b) {
    return JSON.stringify(canon(a)) === JSON.stringify(canon(b));
  }
  function canon(d) {
    const sort = (o) => Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));
    return { words: sort(d.words), custom: sort(d.custom), anki: sort(d.anki) };
  }

  // ---------------- GitHub Gist transport ----------------
  async function gh(token, path, opts = {}) {
    const headers = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(opts.headers || {})
    };
    const r = await fetch(API + path, { ...opts, headers, cache: 'no-store' });
    if (r.status === 401) throw new Error('GitHub 令牌无效或已过期');
    if (r.status === 403 || r.status === 429) throw new Error('GitHub 暂时限制了请求，稍后会自动重试');
    return r;
  }

  async function findOrCreate(token) {
    for (let page = 1; page <= 5; page++) {
      const r = await gh(token, `/gists?per_page=100&page=${page}`);
      if (!r.ok) throw new Error('读取 Gist 列表失败（' + r.status + '）');
      const list = await r.json();
      const hit = list.find(g => g.files && g.files[FILE]);
      if (hit) return hit.id;
      if (list.length < 100) break;
    }
    const r = await gh(token, '/gists', {
      method: 'POST',
      body: JSON.stringify({ description: '字库 Ziku word list sync', public: false, files: { [FILE]: { content: JSON.stringify(emptyDoc()) } } })
    });
    if (!r.ok) throw new Error('创建 Gist 失败（' + r.status + '）。令牌需要 gist 权限');
    return (await r.json()).id;
  }

  // Returns { notModified: true } or { doc, etag }.
  async function pull(token, gistId, etag) {
    const r = await gh(token, `/gists/${gistId}`, { headers: etag ? { 'If-None-Match': etag } : {} });
    if (r.status === 304) return { notModified: true };
    if (r.status === 404) throw new Error('找不到同步用的 Gist（可能被删了），请重新连接');
    if (!r.ok) throw new Error('同步下载失败（' + r.status + '）');
    const g = await r.json();
    const f = g.files && g.files[FILE];
    let text = f ? f.content : '';
    if (f && f.truncated && f.raw_url) text = await (await fetch(f.raw_url, { cache: 'no-store' })).text();
    let doc;
    try { doc = normalize(JSON.parse(text || '{}')); } catch (e) { doc = emptyDoc(); }
    return { doc, etag: r.headers.get('ETag') };
  }

  async function push(token, gistId, doc) {
    const r = await gh(token, `/gists/${gistId}`, {
      method: 'PATCH',
      body: JSON.stringify({ files: { [FILE]: { content: JSON.stringify(doc) } } })
    });
    if (!r.ok) throw new Error('同步上传失败（' + r.status + '）');
    return r.headers.get('ETag');
  }

  // One round. If we have local edits (dirty), always pull fresh, merge and push.
  // Otherwise do a cheap conditional pull (304s don't count against GitHub's rate limit).
  // Returns { doc: merged, changed: diff(local -> merged), etag }.
  async function syncOnce({ token, gistId, etag, local, dirty }) {
    const res = await pull(token, gistId, dirty ? null : etag);
    if (res.notModified) return { doc: normalize(local), changed: { words: [], custom: [] }, etag };
    const merged = merge(local, res.doc);
    let newEtag = res.etag;
    if (!same(merged, res.doc)) newEtag = (await push(token, gistId, merged)) || null;
    return { doc: merged, changed: diff(normalize(local), merged), etag: newEtag };
  }

  const api = { FILE, emptyDoc, normalize, merge, diff, same, findOrCreate, pull, push, syncOnce };
  root.ZkSync = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
