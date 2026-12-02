'use strict';
/* global ZkSync, ZkBooks */
(() => {
  const $ = (id) => document.getElementById(id);
  const KNOWN = 0, LEARNING = 1, UNKNOWN = 2;
  const DEFAULTS = {
    fontSize: 20, lineHeight: 1.9, theme: 'auto',
    learningColor: '#ffd400', learningOpacity: 0.5, unknownColor: '#ff6b6b', unknownOpacity: 0.5,
    hskSet: 'both', splitKnown: true, ankiSetLearning: true,
    gram: { on: true, lv: { 5: false, 6: true, 7: true }, hidden: [] }
  };

  // ---------------- grammar (句型雷达, shared with the Firefox add-on) ----------------
  const LVN = { 5: 'HSK 5', 6: 'HSK 6', 7: 'HSK 7–9' };
  const TRAD_RE = /[們這說來會對時國過為學發還進門問開關見長點樣經裡於與並後從麼]/g, SIMP_RE = /[们这说来会对时国过为学发还进门问开关见长点样经里于与并后从么]/g;
  let gramReady = false;
  const gramSet = () => ({ ...DEFAULTS.gram, ...(settings.gram || {}), lv: { ...DEFAULTS.gram.lv, ...((settings.gram || {}).lv || {}) }, hidden: (settings.gram || {}).hidden || [] });
  function markGrammar(p, text, spans) {
    const g = gramSet();
    if (!g.on || typeof GPEngine === 'undefined') return;
    if (!gramReady) { GPEngine.compile(GP_PATTERNS); gramReady = true; }
    const hits = GPEngine.find(text, (pt) => g.lv[pt.lv] && !g.hidden.includes(pt.id));
    if (!hits.length) return;
    const trad = (text.match(TRAD_RE) || []).length > (text.match(SIMP_RE) || []).length;
    for (const h of hits) for (const [s, e] of h.ranges) for (const sp of spans) {
      if (sp._a < e && sp._b > s) { sp.classList.add('g' + h.p.lv); (sp._g || (sp._g = [])).includes(h) || sp._g.push(Object.assign(h, { trad })); }
    }
  }
  function gramHtml(hits, full) {
    const frag = document.createDocumentFragment();
    for (const h of hits) {
      const p = h.p, t = h.trad;
      const d = document.createElement('div'); d.className = 'gh'; d.textContent = '语法 · ' + LVN[p.lv] + ' · ' + (t ? p.nameT : p.name); frag.appendChild(d);
      if (!full) continue;
      const en = document.createElement('div'); en.textContent = p.en; frag.appendChild(en);
      for (const x of (t ? p.exT : p.ex).slice(0, 2)) { const e2 = document.createElement('div'); e2.className = 'gex'; e2.textContent = x; frag.appendChild(e2); }
      const b = document.createElement('button'); b.className = 'sec'; b.textContent = '「' + (t ? p.nameT : p.name) + '」我会了，不再标';
      b.onclick = async () => { const g = gramSet(); g.hidden = [...new Set([...g.hidden, p.id])]; await saveSettings({ gram: g }); closeSheet(); toast('这个语法以后不再标出'); if (cur) renderChapter(cur.ch, Number((document.querySelector('#content p') || {}).dataset?.i || 0)); };
      frag.appendChild(b);
    }
    return frag;
  }

  // ---------------- storage (IndexedDB) ----------------
  let db;
  function openDb() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('ziku', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('books', { keyPath: 'id' }); r.result.createObjectStore('kv'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  function tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  }
  const kvGet = (k) => tx('kv', 'readonly', s => s.get(k));
  const kvSet = (k, v) => tx('kv', 'readwrite', s => s.put(v, k));
  const kvDel = (k) => tx('kv', 'readwrite', s => s.delete(k));
  const bookGet = (id) => tx('books', 'readonly', s => s.get(id));
  const bookPut = (b) => tx('books', 'readwrite', s => s.put(b));
  const bookDel = (id) => tx('books', 'readwrite', s => s.delete(id));
  const booksClear = () => tx('books', 'readwrite', s => s.clear());

  // ---------------- worker RPC ----------------
  const worker = new Worker('worker.js');
  let rpcId = 0;
  const pending = new Map();
  worker.onmessage = (e) => {
    const { id, result, error } = e.data;
    const p = pending.get(id);
    pending.delete(id);
    if (error) p.rej(new Error(error)); else p.res(result);
  };
  const call = (type, payload) => new Promise((res, rej) => {
    const id = ++rpcId;
    pending.set(id, { res, rej });
    worker.postMessage({ id, type, payload });
  });

  // ---------------- state ----------------
  let settings = { ...DEFAULTS };
  let doc = ZkSync.emptyDoc();
  let auth = null;        // { token, gistId, etag }
  let library = [];       // [{ id, title, author, nch, pos: { ch, p }, added, opened }]
  let cur = null;         // { meta, book, ch }
  let selSpan = null;
  let syncState = { ok: null, msg: '未连接', time: 0 };

  const wordsMap = () => Object.fromEntries(Object.entries(doc.words).map(([k, v]) => [k, v[0]]));
  const customLists = () => ({
    add: Object.entries(doc.custom).filter(([, v]) => v[0] === 'add').map(([w]) => w),
    block: Object.entries(doc.custom).filter(([, v]) => v[0] === 'block').map(([w]) => w)
  });

  // ---------------- helpers ----------------
  let toastTimer;
  function toast(text, ms = 2400) {
    const t = $('toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  }
  const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };

  function applyLook() {
    const r = document.documentElement;
    const dark = settings.theme === 'dark' || (settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    r.classList.toggle('dark', dark);
    r.classList.toggle('sepia', settings.theme === 'sepia');
    r.style.setProperty('--fs', settings.fontSize + 'px');
    r.style.setProperty('--lh', settings.lineHeight);
    r.style.setProperty('--learn', rgba(settings.learningColor, settings.learningOpacity));
    r.style.setProperty('--unk', rgba(settings.unknownColor, settings.unknownOpacity));
    document.querySelector('meta[name=theme-color]').content = dark ? '#1f2024' : settings.theme === 'sepia' ? '#f8f0de' : '#ffffff';
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyLook);

  function showView(name, push = true) {
    for (const v of ['library', 'reader', 'settings']) $(v).hidden = v !== name;
    closeSheet();
    if (push && name !== 'library') history.pushState({ v: name }, '');
    if (name === 'library') renderLibrary();
  }
  window.addEventListener('popstate', () => {
    if (!$('toc').hidden) { $('toc').hidden = true; return; }
    if (!$('sheet').hidden) { closeSheet(); return; }
    if (!$('settings').hidden && cur && cur.fromReader) { cur.fromReader = false; showView('reader', false); return; }
    showView('library', false);
  });

  // ---------------- library ----------------
  async function saveLibrary() { await kvSet('library', library); }

  async function refreshStats() {
    const st = await call('stats');
    $('libKnown').textContent = st.known.toLocaleString();
    $('libLearning').textContent = st.learning.toLocaleString();
  }

  function renderLibrary() {
    const list = library.slice().sort((a, b) => (b.opened || b.added) - (a.opened || a.added));
    $('emptyLib').hidden = list.length > 0;
    $('books').replaceChildren(...list.map(b => {
      const el = document.createElement('div');
      el.className = 'book';
      const info = document.createElement('div');
      info.className = 'info';
      const t = document.createElement('div'); t.className = 't'; t.textContent = b.title;
      const m = document.createElement('div'); m.className = 'm';
      m.textContent = `${b.author ? b.author + ' · ' : ''}第 ${b.pos.ch + 1} / ${b.nch} 章`;
      const prog = document.createElement('div'); prog.className = 'prog';
      const bar = document.createElement('div'); bar.style.width = `${Math.round(((b.pos.ch + 1) / b.nch) * 100)}%`;
      prog.appendChild(bar);
      info.append(t, m, prog);
      const del = document.createElement('button');
      del.className = 'del'; del.textContent = '✕'; del.setAttribute('aria-label', '删除');
      del.onclick = async (e) => {
        e.stopPropagation();
        if (!confirm(`删除《${b.title}》？`)) return;
        await bookDel(b.id);
        library = library.filter(x => x.id !== b.id);
        await saveLibrary();
        renderLibrary();
      };
      el.append(info, del);
      el.onclick = () => openBook(b.id);
      return el;
    }));
    refreshStats();
    showSyncState();
  }

  $('importFile').onchange = async () => {
    const files = [...$('importFile').files];
    $('importFile').value = '';
    for (const f of files) {
      toast(`正在导入 ${f.name}…`, 60000);
      try {
        const parsed = await ZkBooks.parseBook(f);
        const id = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        await bookPut({ id, chapters: parsed.chapters });
        library.push({ id, title: parsed.title, author: parsed.author, nch: parsed.chapters.length, pos: { ch: 0, p: 0 }, added: Date.now(), opened: 0 });
        await saveLibrary();
        toast(`导入了《${parsed.title}》，${parsed.chapters.length} 章`);
      } catch (e) {
        toast(`${f.name} 导入失败：${e.message}`, 5000);
      }
    }
    renderLibrary();
  };

  // ---------------- reader ----------------
  async function openBook(id) {
    const meta = library.find(b => b.id === id);
    const book = await bookGet(id);
    if (!meta || !book) { toast('找不到这本书'); return; }
    meta.opened = Date.now();
    saveLibrary();
    cur = { meta, book, ch: meta.pos.ch };
    $('bookTitle').textContent = meta.title;
    showView('reader');
    await renderChapter(meta.pos.ch, meta.pos.p);
  }

  async function renderChapter(ch, paraIdx = 0) {
    if (!cur) return;
    ch = Math.max(0, Math.min(ch, cur.book.chapters.length - 1));
    cur.ch = ch;
    const chap = cur.book.chapters[ch];
    $('chapTitle').textContent = chap.title;
    selSpan = null;
    const segs = await call('segment', { paras: chap.paras });
    const frag = document.createDocumentFragment();
    const h = document.createElement('h3');
    h.textContent = chap.title;
    frag.appendChild(h);
    chap.paras.forEach((text, i) => {
      const p = document.createElement('p');
      p.dataset.i = i;
      let last = 0;
      const spans = [];
      for (const [a, b, k, s] of segs[i]) {
        if (a > last) p.appendChild(document.createTextNode(text.slice(last, a)));
        const sp = document.createElement('span');
        sp.className = 'w s' + s;
        sp.dataset.k = k;
        sp.textContent = text.slice(a, b);
        sp._a = a; sp._b = b;
        spans.push(sp);
        p.appendChild(sp);
        last = b;
      }
      if (last < text.length) p.appendChild(document.createTextNode(text.slice(last)));
      try { markGrammar(p, text, spans); } catch (e) { /* grammar is optional */ }
      frag.appendChild(p);
    });
    const nav = document.createElement('div');
    nav.className = 'chapNav';
    const prev = document.createElement('button'); prev.className = 'sec'; prev.textContent = '‹ 上一章';
    prev.disabled = ch === 0; prev.onclick = () => renderChapter(ch - 1);
    const next = document.createElement('button'); next.textContent = ch + 1 < cur.book.chapters.length ? '下一章 ›' : '读完了';
    next.disabled = ch + 1 >= cur.book.chapters.length; next.onclick = () => renderChapter(ch + 1);
    nav.append(prev, next);
    frag.appendChild(nav);
    $('content').replaceChildren(frag);
    const target = paraIdx > 0 && $('content').querySelector(`p[data-i="${paraIdx}"]`);
    if (target) target.scrollIntoView(); else window.scrollTo(0, 0);
    updatePct();
    savePos(paraIdx);
  }

  function updatePct() {
    const spans = $('content').querySelectorAll('.w');
    let known = 0;
    for (const s of spans) if (s.classList.contains('s0')) known++;
    const el = $('chapPct');
    if (spans.length < 20) { el.textContent = ''; el.className = 'pct'; return; }
    const pct = Math.floor((known / spans.length) * 100);
    el.textContent = pct + '%';
    el.className = 'pct ' + (pct >= 95 ? 'g' : pct >= 85 ? 'y' : 'r');
  }

  let posTimer = null;
  function savePos(p) {
    if (!cur) return;
    cur.meta.pos = { ch: cur.ch, p };
    clearTimeout(posTimer);
    posTimer = setTimeout(saveLibrary, 600);
  }
  let scrollRaf = false;
  window.addEventListener('scroll', () => {
    if ($('reader').hidden || scrollRaf) return;
    scrollRaf = true;
    setTimeout(() => {
      scrollRaf = false;
      const top = $('reader').querySelector('.bar').getBoundingClientRect().bottom;
      for (const p of $('content').querySelectorAll('p')) {
        if (p.getBoundingClientRect().bottom > top + 4) { savePos(Number(p.dataset.i)); break; }
      }
    }, 400);
  }, { passive: true });

  $('backToLib').onclick = () => history.back();
  $('openToc').onclick = () => {
    if (!cur) return;
    $('tocList').replaceChildren(...cur.book.chapters.map((c, i) => {
      const li = document.createElement('li');
      li.textContent = c.title;
      if (i === cur.ch) li.className = 'cur';
      li.onclick = () => { $('toc').hidden = true; renderChapter(i); };
      return li;
    }));
    $('toc').hidden = false;
    const curLi = $('tocList').querySelector('.cur');
    if (curLi) curLi.scrollIntoView({ block: 'center' });
  };
  $('toc').onclick = (e) => { if (e.target === $('toc')) $('toc').hidden = true; };

  // ---------------- word sheet ----------------
  // one tap: small bubble with the meaning; double tap: mark the word 认识 straight away
  let tapSpan = null, tapTimer = null, tapAt = 0;
  $('content').addEventListener('click', (e) => {
    const sp = e.target.closest('.w');
    if (!sp) { clearTimeout(tapTimer); closeSheet(); return; }
    const now = Date.now();
    if (sp === tapSpan && now - tapAt < 320) {
      clearTimeout(tapTimer); tapSpan = null;
      closeSheet();
      setWordStatus(sp.dataset.k, KNOWN);
      sp.classList.remove('flash'); void sp.offsetWidth; sp.classList.add('flash');
      clearSel(); setTimeout(clearSel, 60); setTimeout(clearSel, 250);
      return;
    }
    tapSpan = sp; tapAt = now;
    clearTimeout(tapTimer);
    tapTimer = setTimeout(() => { tapSpan = null; openSheet(sp); }, 260);
  });
  // double tap marks 认识: don't let it also select the word (blue selection + copy menu)
  const clearSel = () => { try { const s = window.getSelection(); if (s && !s.isCollapsed) s.removeAllRanges(); } catch (e) { /* ignore */ } };
  $('content').addEventListener('dblclick', (e) => { if (e.target.closest('.w')) { e.preventDefault(); clearSel(); } });
  $('content').addEventListener('mousedown', (e) => { if (e.detail > 1 && e.target.closest('.w')) e.preventDefault(); });
  document.addEventListener('selectstart', (e) => { if (Date.now() - tapAt < 600 && e.target && e.target.parentElement && e.target.parentElement.closest && e.target.parentElement.closest('#content')) e.preventDefault(); });
  window.addEventListener('scroll', () => { if (selSpan) placeBubble(selSpan); }, { passive: true });

  function placeBubble(sp) {
    const b = $('sheet'), r = sp.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight;
    const w = b.offsetWidth, h = b.offsetHeight;
    let left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), vw - w - 8);
    let top = r.bottom + 8;
    if (top + h > vh - 8 && r.top - h - 8 > 8) top = r.top - h - 8;
    b.style.left = left + 'px';
    b.style.top = Math.max(8, Math.min(top, vh - h - 8)) + 'px';
  }

  // Chinese-Chinese definitions from 萌典 (moedict.tw), only when 更多 is opened
  const zhCache = new Map();
  async function moe(forms) {
    for (const f of forms) {
      if (zhCache.has(f)) return zhCache.get(f);
      try {
        const r = await fetch('https://www.moedict.tw/uni/' + encodeURIComponent(f));
        if (!r.ok) continue;
        const j = await r.json();
        if (j && Array.isArray(j.heteronyms)) { zhCache.set(f, j); return j; }
      } catch (e) { return null; }
    }
    return null;
  }
  const strip = (t) => String(t || '').replace(/[`~]/g, '').trim();
  let lastInfo = null;
  async function showMore() {
    const sp = selSpan; if (!sp) return;
    $('sMore').hidden = false; $('sMoreBtn').hidden = true; $('sGram').hidden = !!(sp._g && sp._g.length);
    placeBubble(sp);
    const zh = $('sZh');
    zh.replaceChildren(Object.assign(document.createElement('div'), { className: 'h', textContent: '萌典加载中…' }));
    const forms = [...new Set([...(lastInfo ? lastInfo.entries.map(x => x.trad) : []), sp.dataset.k])];
    const j = await moe(forms);
    if (selSpan !== sp) return;
    zh.replaceChildren();
    const head = document.createElement('div'); head.className = 'h';
    if (!j) { head.textContent = '萌典里没有这个词（或者现在没联网）'; zh.appendChild(head); return; }
    head.textContent = '萌典（国语辞典）'; zh.appendChild(head);
    let n = 0;
    for (const hh of j.heteronyms) for (const d of (hh.definitions || [])) {
      if (n >= 4) break;
      n++;
      const div = document.createElement('div');
      div.textContent = n + '. ' + (d.type ? '〔' + d.type + '〕' : '') + strip(d.def);
      zh.appendChild(div);
      const ex = strip((d.example || [])[0] || (d.quote || [])[0] || '');
      if (ex) { const e2 = document.createElement('div'); e2.className = 'ex'; e2.textContent = ex; zh.appendChild(e2); }
    }
    placeBubble(sp);
  }
  $('sMoreBtn').onclick = showMore;

  function statusOfSpan(sp) { return Number((sp.className.match(/s(\d)/) || [0, 0])[1]); }

  async function openSheet(sp) {
    if (selSpan) selSpan.classList.remove('sel');
    selSpan = sp;
    sp.classList.add('sel');
    const key = sp.dataset.k, form = sp.textContent;
    $('sWord').textContent = form;
    $('sKey').textContent = form !== key ? key : '';
    $('sPy').textContent = '…'; $('sZy').textContent = ''; $('sDef1').textContent = ''; $('sDefs').replaceChildren(); $('sCombos').textContent = ''; $('sZh').replaceChildren();
    $('sMore').hidden = true; $('sMoreBtn').hidden = false;
    $('sGram').replaceChildren(); $('sGramFull').replaceChildren(); $('sGram').hidden = false;
    if (sp._g && sp._g.length) { $('sGram').appendChild(gramHtml(sp._g, false)); $('sGramFull').appendChild(gramHtml(sp._g, true)); }
    markSeg(statusOfSpan(sp));
    $('sheet').hidden = false;
    placeBubble(sp);
    const info = await call('lookup', { key });
    if (selSpan !== sp) return;
    lastInfo = info;
    if (info.entries.length) {
      $('sPy').textContent = [...new Set(info.entries.map(x => x.pinyin))].join(' / ');
      $('sZy').textContent = [...new Set(info.entries.map(x => x.zhuyin))].join(' / ');
      $('sDef1').textContent = info.entries[0].defs.split('; ').slice(0, 2).join('; ');
      $('sDefs').replaceChildren(...info.entries.slice(0, 3).map(x => { const d = document.createElement('div'); d.textContent = x.defs; return d; }));
    } else {
      $('sPy').textContent = '';
      $('sDef1').textContent = '（英文词典里没有这个词，点“更多”看萌典）';
    }
    $('sCombos').textContent = info.combos.length ? '常见词组：' + info.combos.join('  ') : '';
    placeBubble(sp);
  }

  function closeSheet() {
    $('sheet').hidden = true;
    if (selSpan) selSpan.classList.remove('sel');
    selSpan = null;
  }

  function markSeg(st) {
    for (const b of document.querySelectorAll('.seg button')) b.classList.toggle('on', Number(b.dataset.st) === st);
  }

  function updateSpans(key, st) {
    for (const s of $('content').querySelectorAll(`.w[data-k="${CSS.escape(key)}"]`)) {
      s.classList.remove('s0', 's1', 's2');
      s.classList.add('s' + st);
    }
    if (selSpan && selSpan.dataset.k === key) markSeg(st);
    updatePct();
  }

  async function saveDoc() { await kvSet('doc', doc); }

  async function setWordStatus(key, st) {
    doc.words[key] = [st, Date.now()];
    await saveDoc();
    await call('setWords', { changes: { [key]: st } });
    updateSpans(key, st);
    scheduleSync();
  }

  for (const b of document.querySelectorAll('.seg button')) {
    if (!b.dataset.st) continue;
    b.onclick = () => { if (selSpan) { setWordStatus(selSpan.dataset.k, Number(b.dataset.st)); closeSheet(); } };
  }

  const SENT_END = /[。！？!?；;…]/;
  function sentenceFor(sp) {
    const p = sp.closest('p');
    let idx = 0;
    for (const n of p.childNodes) { if (n === sp) break; idx += n.textContent.length; }
    const full = p.textContent, form = sp.textContent;
    let a = idx, b = idx + form.length;
    while (a > 0 && !SENT_END.test(full[a - 1])) a--;
    while (b < full.length && !SENT_END.test(full[b])) b++;
    if (b < full.length) b++;
    a = Math.max(a, idx - 80); b = Math.min(b, idx + form.length + 80);
    return { before: full.slice(a, idx).trimStart(), after: full.slice(idx + form.length, b).trimEnd() };
  }

  $('sAnki').onclick = async () => {
    if (!selSpan) return;
    const key = selSpan.dataset.k, form = selSpan.textContent;
    const already = Object.values(doc.anki).some(x => x.key === key && !x.done);
    if (already) { toast(`「${form}」已经在排队了`); return; }
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    doc.anki[id] = { key, form, ...sentenceFor(selSpan), ts: Date.now(), done: 0 };
    if (settings.ankiSetLearning && statusOfSpan(selSpan) === UNKNOWN) await setWordStatus(key, LEARNING);
    else { await saveDoc(); scheduleSync(); }
    toast(auth ? `「${form}」已排队：电脑上开着 Firefox 和 Anki 时会自动加进去` : '已记下，但还没连接同步，电脑收不到。去设置里连接 GitHub。', 3500);
  };

  async function rerenderKeepingPlace() {
    const p = selSpan ? Number(selSpan.closest('p').dataset.i) : cur.meta.pos.p;
    closeSheet();
    await renderChapter(cur.ch, p);
  }

  $('sSplit').onclick = async () => {
    if (!selSpan) return;
    const form = selSpan.textContent, key = selSpan.dataset.k;
    if (form.length < 2) { toast('单字没法再拆'); return; }
    const now = Date.now();
    doc.custom[form] = ['block', now];
    if (key !== form) doc.custom[key] = ['block', now];
    await saveDoc();
    await call('setCustom', { custom: customLists() });
    scheduleSync();
    await rerenderKeepingPlace();
    toast(`「${form}」以后会拆开`);
  };

  $('sMerge').onclick = async () => {
    if (!selSpan) return;
    const next = selSpan.nextSibling;
    if (!next || next.nodeType !== 1 || !next.classList.contains('w')) { toast('后面没有紧挨着的词'); return; }
    const merged = selSpan.textContent + next.textContent;
    if (merged.length > 16) { toast('太长了'); return; }
    const now = Date.now();
    doc.custom[merged] = ['add', now];
    // merging step by step (蚌埠 → 蚌埠住 → 蚌埠住了): drop the in-between word
    const first = selSpan.textContent;
    if (doc.custom[first] && doc.custom[first][0] === 'add' && now - doc.custom[first][1] < 10 * 60000) doc.custom[first] = ['none', now];
    await saveDoc();
    await call('setCustom', { custom: customLists() });
    scheduleSync();
    await rerenderKeepingPlace();
    toast(`「${merged}」现在算一个词了`);
  };

  // ---------------- sync ----------------
  let syncing = false, dirty = false, syncTimer = null;

  function scheduleSync() {
    dirty = true;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => syncNow(false), 4000);
  }

  function showSyncState() {
    const when = syncState.time ? new Date(syncState.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    const short = !auth ? '未连接同步' : syncState.ok ? `已同步 ${when}` : '同步出错';
    $('libSync').textContent = short;
    const queued = Object.values(doc.anki).filter(x => !x.done).length;
    let long = !auth ? '未连接' : syncState.ok ? `已连接，${when} 同步` : `已连接，但同步出错：${syncState.msg}`;
    if (queued) long += `；等着加到 Anki 的词：${queued} 个`;
    $('syncMsg').textContent = long;
  }

  async function syncNow(force) {
    if (!auth || syncing || !navigator.onLine) return;
    syncing = true;
    const d = dirty || force;
    dirty = false;
    try {
      const res = await ZkSync.syncOnce({ token: auth.token, gistId: auth.gistId, etag: auth.etag, local: doc, dirty: d });
      doc = res.doc;
      auth.etag = res.etag;
      await saveDoc();
      await kvSet('auth', auth);
      await applyRemote(res.changed);
      syncState = { ok: true, msg: '已同步', time: Date.now() };
    } catch (e) {
      if (d) dirty = true;
      syncState = { ok: false, msg: String(e.message || e), time: Date.now() };
    } finally {
      syncing = false;
      showSyncState();
    }
  }

  async function applyRemote(changed) {
    if (changed.words.length) {
      const changes = {};
      for (const k of changed.words) changes[k] = doc.words[k][0];
      await call('setWords', { changes });
    }
    if (changed.custom.length) await call('setCustom', { custom: customLists() });
    if (!$('reader').hidden && cur) {
      if (changed.custom.length) await rerenderKeepingPlace();
      else for (const k of changed.words) updateSpans(k, doc.words[k][0]);
    }
    if (changed.words.length || changed.custom.length) refreshStats();
  }

  setInterval(() => { if (document.visibilityState === 'visible') syncNow(false); }, 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncNow(false);
    else if (dirty) syncNow(false);
  });
  window.addEventListener('online', () => syncNow(dirty));

  $('connect').onclick = async () => {
    const token = $('token').value.trim();
    if (!token) { toast('先粘贴 GitHub 令牌'); return; }
    $('syncMsg').textContent = '连接中…';
    try {
      const gistId = await ZkSync.findOrCreate(token);
      auth = { token, gistId, etag: null };
      await kvSet('auth', auth);
      $('token').value = '';
      await syncNow(true);
      toast(syncState.ok ? '同步已连接' : '连接了，但同步出错');
    } catch (e) {
      $('syncMsg').textContent = String(e.message || e);
    }
  };
  $('syncNowBtn').onclick = () => { $('syncMsg').textContent = '同步中…'; syncNow(true); };
  $('disconnect').onclick = async () => { auth = null; await kvDel('auth'); syncState = { ok: null, msg: '未连接', time: 0 }; showSyncState(); };

  // ---------------- settings ----------------
  async function saveSettings(patch) {
    Object.assign(settings, patch);
    await kvSet('settings', settings);
    applyLook();
    showSettingValues();
  }
  function showSettingValues() {
    $('fontSizeV').textContent = settings.fontSize;
    $('lineHeightV').textContent = Number(settings.lineHeight).toFixed(1);
    $('loV').textContent = Math.round(settings.learningOpacity * 100) + '%';
    $('uoV').textContent = Math.round(settings.unknownOpacity * 100) + '%';
  }
  function initSettingsForm() {
    for (const id of ['fontSize', 'lineHeight', 'learningOpacity', 'unknownOpacity']) {
      $(id).value = settings[id];
      $(id).oninput = () => saveSettings({ [id]: Number($(id).value) });
    }
    for (const id of ['theme', 'learningColor', 'unknownColor']) {
      $(id).value = settings[id];
      $(id).oninput = () => saveSettings({ [id]: $(id).value });
    }
    const showG = () => { const g = gramSet(); $('gOn').checked = g.on; $('g5').checked = !!g.lv[5]; $('g6').checked = !!g.lv[6]; $('g7').checked = !!g.lv[7]; $('gReset').disabled = !g.hidden.length; };
    const saveG = async () => { const g = gramSet(); g.on = $('gOn').checked; g.lv = { 5: $('g5').checked, 6: $('g6').checked, 7: $('g7').checked }; await saveSettings({ gram: g }); showG(); };
    for (const id of ['gOn', 'g5', 'g6', 'g7']) $(id).onchange = saveG;
    $('gReset').onclick = async () => { const g = gramSet(); g.hidden = []; await saveSettings({ gram: g }); showG(); };
    showG();
    $('hskSet').value = settings.hskSet;
    $('splitKnown').checked = settings.splitKnown;
    const wordSettingChanged = async () => {
      await saveSettings({ hskSet: $('hskSet').value, splitKnown: $('splitKnown').checked });
      await call('setSettings', { hskSet: settings.hskSet, splitKnown: settings.splitKnown });
      refreshStats();
    };
    $('hskSet').onchange = wordSettingChanged;
    $('splitKnown').onchange = wordSettingChanged;
    showSettingValues();
  }
  $('openSettings').onclick = () => { if (cur) cur.fromReader = false; showView('settings'); showSyncState(); };
  $('closeSettings').onclick = () => history.back();

  $('exportBtn').onclick = () => {
    const blob = new Blob([JSON.stringify(doc, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ziku-phone-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  $('clearBooks').onclick = async () => {
    if (!confirm('删除手机上所有的书？词库不受影响。')) return;
    await booksClear();
    library = [];
    await saveLibrary();
    toast('书都删掉了');
  };

  // ---------------- start ----------------
  async function start() {
    db = await openDb();
    settings = { ...DEFAULTS, ...((await kvGet('settings')) || {}) };
    doc = ZkSync.normalize(await kvGet('doc'));
    auth = (await kvGet('auth')) || null;
    library = (await kvGet('library')) || [];
    applyLook();
    initSettingsForm();
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* optional */ }
    await call('init', { words: wordsMap(), custom: customLists(), settings: { hskSet: settings.hskSet, splitKnown: settings.splitKnown } });
    $('loading').hidden = true;
    history.replaceState({ v: 'library' }, '');
    showView('library', false);
    syncNow(false);
    {
      const r = self.ZK_RELEASE || {}, t = r.version ? `v${r.version}${r.title ? ' · ' + r.title : ''}` : '';
      for (const id of ['ver', 'ver2']) if ($(id)) $(id).textContent = t;
    }
    if ('serviceWorker' in navigator) {
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
        reg.update();
        // also check whenever the app comes back to the foreground
        document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
      }).catch(() => {});
      // a new version finished installing: offer a reload instead of waiting for the next launch
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || document.querySelector('.upd')) return;
        const b = document.createElement('button');
        b.className = 'upd'; b.textContent = '字库阅读有新版本，点这里重新载入';
        b.onclick = () => location.reload();
        document.body.appendChild(b);
      });
    }
  }
  start().catch((e) => { $('loadingMsg').textContent = '加载失败：' + e.message; });
})();
