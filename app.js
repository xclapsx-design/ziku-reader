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
    for (const v of ['library', 'reader', 'settings', 'stats']) $(v).hidden = v !== name;
    closeSheet();
    if (push && name !== 'library') history.pushState({ v: name }, '');
    if (name === 'library') renderLibrary();
    if (name === 'stats') renderStats();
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
      m.textContent = `${b.author ? b.author + ' · ' : ''}第 ${b.pos.ch + 1} / ${b.nch} 章 · ${Math.floor(bookPct(b))}%${bookTime(b) >= 60 ? ' · 读了 ' + fmtDur(bookTime(b)) : ''}`;
      const prog = document.createElement('div'); prog.className = 'prog';
      const bar = document.createElement('div'); bar.style.width = `${bookPct(b)}%`;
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
        const tombs = (await kvGet('bookTombs')) || {}; tombs[b.id] = Date.now(); await kvSet('bookTombs', tombs);
        renderLibrary();
        scheduleBookSync(2000);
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
        scheduleBookSync(2000);
      } catch (e) {
        toast(`${f.name} 导入失败：${e.message}`, 5000);
      }
    }
    renderLibrary();
  };

  // ---------------- reading time + progress ----------------
  // Time only counts while a book is open on screen and you scrolled or tapped in the last 2 minutes.
  // Each device keeps its own total (meta.tdev[deviceId]) so syncing two devices adds them instead of overwriting.
  const IDLE_MS = 120000;
  let deviceId = null, readLog = {}, lastAct = 0, lastTick = 0, logTimer = null;
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const bookTime = (b) => Object.values(b.tdev || {}).reduce((a, x) => a + (x || 0), 0);
  const bookPct = (b) => b.pct != null ? b.pct : ((b.pos.ch + (b.pos.ch || b.pos.p ? 1 : 0)) / (b.nch || 1)) * 100;
  function fmtDur(sec) {
    sec = Math.round(sec);
    if (sec < 60) return sec ? '不到 1 分钟' : '0 分钟';
    const m = Math.round(sec / 60);
    if (m < 60) return m + ' 分钟';
    const h = Math.floor(m / 60), r = m % 60;
    return h + ' 小时' + (r ? ' ' + r + ' 分' : '');
  }
  const noteAct = () => { lastAct = Date.now(); };
  for (const ev of ['scroll', 'click', 'touchstart', 'keydown']) window.addEventListener(ev, noteAct, { passive: true, capture: true });
  function tick() {
    const now = Date.now(), dt = Math.min(now - lastTick, 30000);
    lastTick = now;
    if (!cur || $('reader').hidden || document.hidden || now - lastAct > IDLE_MS || dt <= 0) return;
    const s = dt / 1000;
    const td = cur.meta.tdev || (cur.meta.tdev = {});
    td[deviceId] = (td[deviceId] || 0) + s;
    cur.meta.timeT = now;
    const k = dayKey();
    readLog[k] = (readLog[k] || 0) + s;
    clearTimeout(logTimer);
    logTimer = setTimeout(() => { kvSet('readLog', readLog); saveLibrary(); }, 3000);
  }
  setInterval(tick, 10000);
  document.addEventListener('visibilitychange', () => { tick(); lastTick = Date.now(); if (document.hidden) { kvSet('readLog', readLog); saveLibrary(); } });

  function renderStats() {
    const today = dayKey();
    let week = 0;
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const k = dayKey(d), v = readLog[k] || 0;
      if (i < 7) week += v;
      days.push({ k, v, d });
    }
    const total = library.reduce((a, b) => a + bookTime(b), 0);
    $('stToday').textContent = fmtDur(readLog[today] || 0);
    $('stWeek').textContent = fmtDur(week);
    $('stTotal').textContent = fmtDur(total);
    const max = Math.max(60, ...days.map(x => x.v));
    $('stDays').replaceChildren(...days.map(x => {
      const el = document.createElement('div'); el.className = 'd' + (x.k === today ? ' today' : '');
      el.title = `${x.d.getMonth() + 1}/${x.d.getDate()} · ${fmtDur(x.v)}`;
      const bar = document.createElement('i'); bar.style.height = (x.v / max) * 100 + '%';
      const lab = document.createElement('em'); lab.textContent = x.d.getDate();
      el.append(bar, lab);
      return el;
    }));
    const list = library.slice().sort((a, b) => (b.opened || b.added) - (a.opened || a.added));
    $('stBooks').replaceChildren(...(list.length ? list.map(b => {
      const el = document.createElement('div'); el.className = 'stBook';
      const pct = bookPct(b), t = bookTime(b);
      const tt = document.createElement('div'); tt.className = 't'; tt.textContent = b.title;
      const prog = document.createElement('div'); prog.className = 'prog';
      const bar = document.createElement('div'); bar.style.width = pct + '%'; prog.appendChild(bar);
      const r = document.createElement('div'); r.className = 'row2';
      const left = document.createElement('span'); left.textContent = `${pct >= 100 ? '读完了' : Math.floor(pct) + '%'} · 第 ${b.pos.ch + 1} / ${b.nch} 章`;
      const right = document.createElement('span');
      let txt = t ? '读了 ' + fmtDur(t) : '还没开始计时';
      if (t >= 600 && pct >= 3 && pct < 100) txt += ' · 照这个速度还要约 ' + fmtDur(t * (100 - pct) / pct);
      right.textContent = txt;
      r.append(left, right);
      el.append(tt, prog, r);
      el.onclick = () => openBook(b.id);
      return el;
    }) : [Object.assign(document.createElement('p'), { className: 'empty', textContent: '书架上还没有书。' })]));
  }
  $('openStats').onclick = () => showView('stats');
  $('closeStats').onclick = () => history.back();

  // ---------------- reader ----------------
  async function openBook(id) {
    const meta = library.find(b => b.id === id);
    const book = await bookGet(id);
    if (!meta || !book) { toast('找不到这本书'); return; }
    meta.opened = Date.now();
    meta.clen = book.chapters.map(c => c.paras.reduce((n, t) => n + t.length, 0));
    saveLibrary();
    cur = { meta, book, ch: meta.pos.ch };
    lastAct = Date.now(); lastTick = Date.now();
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
    cur.meta.posT = Date.now();
    const cl = cur.meta.clen;
    if (cl && cl.length) {
      const tot = cl.reduce((a, b) => a + b, 0) || 1;
      let done = 0; for (let i = 0; i < cur.ch; i++) done += cl[i] || 0;
      const paras = cur.book.chapters[cur.ch].paras;
      for (let i = 0; i < p && i < paras.length; i++) done += paras[i].length;
      // the last screen of the last chapter counts as finished
      const atEnd = cur.ch === cl.length - 1 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 40;
      cur.meta.pct = atEnd ? 100 : Math.min(100, (done / tot) * 100);
    }
    clearTimeout(posTimer);
    posTimer = setTimeout(saveLibrary, 600);
    scheduleBookSync(30000);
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
      // double tap: 认识 ⇄ 不认识 (学习中 also becomes 认识)
      const next = statusOfSpan(sp) === KNOWN ? UNKNOWN : KNOWN;
      setWordStatus(sp.dataset.k, next);
      sp.classList.remove('flash', 'flashU'); void sp.offsetWidth; sp.classList.add(next === KNOWN ? 'flash' : 'flashU');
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


  // ---------------- book sync: a private GitHub repo holds every book and where you are in it ----------------
  // repo layout: library.json (titles, positions, deletions) + books/<id>.json.gz (the chapters)
  let bauth = null;              // { repo: 'owner/name', token }
  let bsyncing = false, bTimer = null, bState = { ok: null, msg: '', time: 0 };
  const GH = 'https://api.github.com';
  const b64FromBytes = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const bytesFromB64 = (b) => { const s = atob(b.replace(/\s/g, '')); const u8 = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i); return u8; };
  async function gh(path, opts = {}) {
    const r = await fetch(GH + '/repos/' + bauth.repo + path, {
      method: opts.method || 'GET', cache: 'no-store',
      headers: { Authorization: 'Bearer ' + bauth.token, Accept: opts.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    if (r.status === 401 || r.status === 403) throw new Error('令牌不对或没有这个仓库的权限');
    return r;
  }
  async function ghGetJson(path) {
    const r = await gh(path);
    if (r.status === 404) return { sha: null, data: null };
    if (!r.ok) throw new Error('GitHub ' + r.status);
    const j = await r.json();
    return { sha: j.sha, data: JSON.parse(new TextDecoder().decode(bytesFromB64(j.content || ''))) };
  }
  async function ghPut(path, bytes, sha, message) {
    const r = await gh(path, { method: 'PUT', body: { message, content: b64FromBytes(bytes), ...(sha ? { sha } : {}) } });
    if (!r.ok) { const e = new Error('GitHub ' + r.status); e.status = r.status; throw e; }
    return (await r.json()).content.sha;
  }
  async function ghDelete(path, message) {
    const meta = await gh(path);
    if (!meta.ok) return;
    const { sha } = await meta.json();
    await gh(path, { method: 'DELETE', body: { message, sha } });
  }
  const bookKey = (b) => (b.title || '') + '|' + b.nch;
  async function uploadBook(meta) {
    const book = await bookGet(meta.id);
    if (!book) return false;
    const gz = fflate.gzipSync(fflate.strToU8(JSON.stringify({ chapters: book.chapters })), { level: 9 });
    let sha = null;
    const head = await gh('/contents/books/' + meta.id + '.json.gz');
    if (head.ok) sha = (await head.json()).sha;
    await ghPut('/contents/books/' + meta.id + '.json.gz', gz, sha, '书：' + meta.title);
    return true;
  }
  async function downloadBook(id) {
    const r = await gh('/contents/books/' + id + '.json.gz', { raw: true });
    if (!r.ok) throw new Error('下载失败 ' + r.status);
    const data = JSON.parse(fflate.strFromU8(fflate.gunzipSync(new Uint8Array(await r.arrayBuffer()))));
    await bookPut({ id, chapters: data.chapters });
  }
  function showBookSync(msg) {
    if (msg !== undefined) bState.msg = msg;
    const el = $('bookSyncMsg');
    if (!el) return;
    const when = bState.time ? new Date(bState.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    el.textContent = !bauth ? '未连接。连接后，两边的书和读到哪里都会同步。' : bState.msg || (bState.ok ? `已连接 ${bauth.repo}，${when} 同步` : bState.ok === false ? '同步出错' : '已连接');
  }
  function scheduleBookSync(ms = 20000) { if (!bauth) return; clearTimeout(bTimer); bTimer = setTimeout(() => syncBooks(), ms); }
  async function syncBooks() {
    if (!bauth || bsyncing || !navigator.onLine) return;
    bsyncing = true;
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const { sha, data } = await ghGetJson('/contents/library.json');
        const remote = (data && data.books) || {};
        const tombs = (await kvGet('bookTombs')) || {};
        let changedLocal = false, changedRemote = !sha;
        // deletions made here
        for (const [id, t] of Object.entries(tombs)) {
          if (!remote[id] || remote[id].del) continue;
          remote[id] = { del: 1, t }; changedRemote = true;
          ghDelete('/contents/books/' + id + '.json.gz', '删除书').catch(() => {});
        }
        // same book imported on both devices: use one id
        const remoteByKey = new Map(Object.entries(remote).filter(([, b]) => !b.del).map(([id, b]) => [bookKey(b), id]));
        for (const b of library) {
          if (remote[b.id]) continue;
          const rid = remoteByKey.get(bookKey(b));
          if (rid && !library.some(x => x.id === rid)) {
            const book = await bookGet(b.id);
            if (book) { await bookPut({ id: rid, chapters: book.chapters }); await bookDel(b.id); }
            b.id = rid; changedLocal = true;
          }
        }
        // books removed on the other device
        for (const [id, rb] of Object.entries(remote)) {
          if (rb.del && library.some(x => x.id === id)) { await bookDel(id); library = library.filter(x => x.id !== id); changedLocal = true; }
        }
        // positions: newest wins; new books: download or upload
        for (const [id, rb] of Object.entries(remote)) {
          if (rb.del || tombs[id]) continue;
          const lb = library.find(x => x.id === id);
          if (!lb) {
            showBookSync(`正在下载《${rb.title}》…`);
            await downloadBook(id);
            library.push({ id, title: rb.title, author: rb.author || '', nch: rb.nch, pos: rb.pos || { ch: 0, p: 0 }, posT: rb.posT || 0, pct: rb.pct, tdev: { ...(rb.tdev || {}) }, added: rb.added || Date.now(), opened: 0 });
            changedLocal = true;
          } else {
            if ((rb.posT || 0) > (lb.posT || 0) && !(cur && cur.meta.id === id)) {
              lb.pos = rb.pos; lb.posT = rb.posT; if (rb.pct != null) lb.pct = rb.pct; changedLocal = true;
            } else if ((lb.posT || 0) > (rb.posT || 0)) {
              rb.pos = lb.pos; rb.posT = lb.posT; rb.pct = lb.pct; changedRemote = true;
            }
            // reading time: each device's own total, keep the larger of each
            const lt = lb.tdev || (lb.tdev = {}), rt = rb.tdev || (rb.tdev = {});
            for (const d of new Set([...Object.keys(lt), ...Object.keys(rt)])) {
              const a = lt[d] || 0, b = rt[d] || 0;
              if (b > a + 1) { lt[d] = b; changedLocal = true; }
              else if (a > b + 1) { rt[d] = a; changedRemote = true; }
            }
          }
        }
        for (const b of library) {
          if (remote[b.id]) continue;
          showBookSync(`正在上传《${b.title}》…`);
          if (await uploadBook(b)) { remote[b.id] = { title: b.title, author: b.author || '', nch: b.nch, pos: b.pos, posT: b.posT || 0, pct: b.pct, tdev: b.tdev || {}, added: b.added }; changedRemote = true; }
        }
        if (changedLocal) { await saveLibrary(); if (!$('library').hidden) renderLibrary(); }
        if (changedRemote) {
          try { await ghPut('/contents/library.json', fflate.strToU8(JSON.stringify({ v: 1, books: remote }, null, 1)), sha, '书架同步'); }
          catch (e) { if ((e.status === 409 || e.status === 422) && attempt === 0) continue; throw e; }
        }
        // tombstones already recorded remotely can go
        const left = {}; for (const [id, t] of Object.entries(tombs)) if (!(remote[id] && remote[id].del)) left[id] = t;
        await kvSet('bookTombs', left);
        break;
      }
      bState = { ok: true, msg: '', time: Date.now() };
    } catch (e) {
      bState = { ok: false, msg: '书架同步出错：' + e.message, time: Date.now() };
    } finally { bsyncing = false; showBookSync(); }
  }
  $('bConnect').onclick = async () => {
    const repo = $('bRepo').value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '');
    const token = $('bToken').value.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !token) { showBookSync('要填仓库名（用户名/仓库名）和令牌'); return; }
    bauth = { repo, token };
    showBookSync('正在连接…');
    try {
      const r = await gh('');
      if (!r.ok) throw new Error(r.status === 404 ? '找不到这个仓库（名字不对，或者令牌没给它权限）' : 'GitHub ' + r.status);
      const j = await r.json();
      if (!j.private) { bauth = null; showBookSync('这个仓库是公开的。为了不让别人下载你的书，请用私有仓库。'); return; }
      await kvSet('booksAuth', bauth);
      $('bToken').value = '';
      await syncBooks();
    } catch (e) { bauth = null; showBookSync('连接失败：' + e.message); }
  };
  $('bSyncNow').onclick = () => { showBookSync('同步中…'); syncBooks(); };
  $('bDisconnect').onclick = async () => { bauth = null; await kvDel('booksAuth'); bState = { ok: null, msg: '', time: 0 }; showBookSync(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (bauth) syncBooks(); } else scheduleBookSync(3000); });
  setInterval(() => syncBooks(), 5 * 60 * 1000);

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
    readLog = (await kvGet('readLog')) || {};
    deviceId = await kvGet('deviceId');
    if (!deviceId) { deviceId = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); await kvSet('deviceId', deviceId); }
    bauth = (await kvGet('booksAuth')) || null;
    if (bauth) $('bRepo').value = bauth.repo;
    showBookSync();
    applyLook();
    initSettingsForm();
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* optional */ }
    await call('init', { words: wordsMap(), custom: customLists(), settings: { hskSet: settings.hskSet, splitKnown: settings.splitKnown } });
    $('loading').hidden = true;
    history.replaceState({ v: 'library' }, '');
    showView('library', false);
    syncNow(false);
    if (bauth) setTimeout(() => syncBooks(), 1500);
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
