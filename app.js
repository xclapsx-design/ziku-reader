'use strict';
/* global ZkSync, ZkBooks, ZkProgress */
(() => {
  const $ = (id) => document.getElementById(id);
  const KNOWN = 0, LEARNING = 1, UNKNOWN = 2;
  const DEFAULTS = {
    showSynonyms: true, showAntonyms: true,
    fontSize: 20, lineHeight: 1.9, theme: 'auto',
    learningColor: '#ffd400', learningOpacity: 0.5, unknownColor: '#ff6b6b', unknownOpacity: 0.5,
    hskSet: 'both', splitKnown: true, ankiSetLearning: true, toneColors: true, preRead: true, autoAsk: true,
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
    cancelWordTap();
    for (const v of ['library', 'reader', 'settings', 'stats', 'review', 'words']) $(v).hidden = v !== name;
    if (name === 'reader') progress.refresh();
    if (push && name !== 'library') history.pushState({ v: name }, '');
    if (name === 'library') renderLibrary();
    if (name === 'stats') renderStats();
    if (name === 'review') startReview();
    if (name === 'words') openWordTable();
  }
  window.addEventListener('popstate', () => {
    if (browserList.navigateCheck()) return;
    // a popup was open: close it and stay on this page (put the page's history step back)
    const stay = () => { for (const v of ['reader', 'settings', 'stats', 'review', 'words']) if (!$(v).hidden) { history.pushState({ v }, ''); return; } };
    if (!$('toc').hidden) { $('toc').hidden = true; stay(); return; }
    if (!$('sheet').hidden) { closeSheet(); stay(); return; }
    if (!$('settings').hidden && cur && cur.fromReader) { cur.fromReader = false; showView('reader', false); return; }
    showView('library', false);
  });

  // ---------------- library ----------------
  async function saveLibrary() { await kvSet('library', library); }

  async function refreshStats() {
    const st = await call('stats');
    $('libKnown').textContent = st.known.toLocaleString();
    $('libLearning').textContent = st.learning.toLocaleString();
    lastStats = st;
    const k = dayKey();
    if (!wordLog[k] || wordLog[k][0] !== st.known || wordLog[k][1] !== st.learning) { wordLog[k] = [st.known, st.learning]; kvSet('wordLog', wordLog); }
    const due = reviewQueue().length;
    $('openReview').hidden = !due;
    $('openReview').textContent = `复习学习中的词（${due} 个到期）`;
    scheduleCoverage();
  }

  let libTab = 'book';
  const kindOf = (b) => b.kind === 'article' ? 'article' : 'book';
  for (const b of $('libTabs').querySelectorAll('button')) b.onclick = () => { libTab = b.dataset.t; renderLibrary(); };
  function renderLibrary() {
    const list = library.filter(b => kindOf(b) === libTab).sort((a, b) => (b.opened || b.added) - (a.opened || a.added));
    for (const b of $('libTabs').querySelectorAll('button')) {
      const n = library.filter(x => kindOf(x) === b.dataset.t).length;
      b.textContent = (b.dataset.t === 'book' ? '书' : '文章') + (n ? ` (${n})` : '');
      b.classList.toggle('on', b.dataset.t === libTab);
    }
    $('importLbl').hidden = libTab !== 'book';
    $('pasteBtn').hidden = libTab !== 'article';
    $('emptyLib').textContent = libTab === 'book' ? '还没有书。点上面的按钮，从手机里选一个 EPUB 或 TXT 文件。' : '还没有文章。在浏览器或别的 App 里点“分享”，选“字库阅读”，文章就会出现在这里。';
    $('emptyLib').hidden = list.length > 0;
    $('books').replaceChildren(...list.map(b => {
      const el = document.createElement('div');
      el.className = 'book';
      const info = document.createElement('div');
      info.className = 'info';
      const t = document.createElement('div'); t.className = 't'; t.textContent = b.title;
      const m = document.createElement('div'); m.className = 'm';
      m.textContent = kindOf(b) === 'article'
        ? `${b.src ? b.src.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] + ' · ' : ''}${new Date(b.added).toLocaleDateString()} · ${Math.floor(bookPct(b))}%`
        : `${b.author ? b.author + ' · ' : ''}第 ${b.pos.ch + 1} / ${b.nch} 章 · ${Math.floor(bookPct(b))}%${bookTime(b) >= 60 ? ' · 读了 ' + fmtDur(bookTime(b)) : ''}`;
      const prog = document.createElement('div'); prog.className = 'prog';
      const bar = document.createElement('div'); bar.style.width = `${bookPct(b)}%`;
      prog.appendChild(bar);
      info.append(t, m, prog);
      const cov = document.createElement('span');
      if (b.cov && b.cov.total) {
        const p = Math.floor((b.cov.known / b.cov.total) * 100);
        cov.className = 'cov ' + (p >= 95 ? 'g' : p >= 85 ? 'y' : 'r');
        cov.textContent = '认识 ' + p + '%';
        cov.title = `全书 ${b.cov.unique.toLocaleString()} 个不同的生词`;
      }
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
      el.append(info, cov, del);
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
        setTimeout(scheduleCoverage, 500);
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
    // reading speed for this book: [characters, seconds] per device, both only counted from now on
    const rd = cur.meta.rd || (cur.meta.rd = {}), m = rd[deviceId] || (rd[deviceId] = [0, 0]);
    m[1] += s;
    cur.meta.timeT = now;
    const k = dayKey();
    readLog[k] = (readLog[k] || 0) + s;
    clearTimeout(logTimer);
    logTimer = setTimeout(() => { kvSet('readLog', readLog); saveLibrary(); }, 3000);
  }
  setInterval(tick, 10000);
  document.addEventListener('visibilitychange', () => { tick(); lastTick = Date.now(); if (document.hidden) { kvSet('readLog', readLog); saveLibrary(); } });

  // Time left for a book: characters still to read ÷ your reading speed.
  // Speed = characters you scrolled past in this book ÷ time spent on it (all devices); until there is
  // enough of that, your 7-day speed over all books; if neither exists, the older guess from % and time.
  const fmtChars = (n) => n >= 10000 ? (n / 10000).toFixed(n >= 100000 ? 0 : 1) + ' 万字' : Math.round(n).toLocaleString() + ' 字';
  function bookEta(b, pct, t, speed7, perDay) {
    if (pct >= 100) return '';
    let c = 0, sec = 0;
    for (const m of Object.values(b.rd || {})) { c += m[0] || 0; sec += m[1] || 0; }
    const own = c >= 2000 && sec >= 300 ? c / (sec / 60) : 0;
    const spd = own || speed7;
    let left, lead;
    if (b.chars && spd) {
      const rest = b.chars * (100 - pct) / 100;
      left = rest / spd * 60;
      lead = `还剩约 ${fmtChars(rest)}，按${own ? '你读这本书的' : '最近 7 天的'}速度 ${Math.round(spd)} 字/分，还要约 ${fmtDur(left)}`;
    } else if (t >= 600 && pct >= 3) {
      left = t * (100 - pct) / pct;
      lead = `照目前的进度还要约 ${fmtDur(left)}`;
    } else return b.chars ? `还剩约 ${fmtChars(b.chars * (100 - pct) / 100)}，多读一会儿就能算出要多久` : '';
    if (perDay >= 300) lead += `；按每天 ${fmtDur(perDay)}算，约 ${Math.max(1, Math.ceil(left / perDay))} 天读完`;
    return lead;
  }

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
    // reading speed, streak, characters
    let wSec = 0, wChars = 0;
    for (let i = 0; i < 7; i++) { const d = new Date(); d.setDate(d.getDate() - i); const k = dayKey(d); if (charLog[k] && readLog[k] >= 60) { wSec += readLog[k]; wChars += charLog[k]; } }
    const speed7 = wSec >= 120 ? wChars / (wSec / 60) : 0;
    $('stSpeed').textContent = speed7 ? Math.round(speed7) + ' 字/分' : '–';
    let d7 = 0, n7 = 0; for (let i = 1; i <= 7; i++) { const d = new Date(); d.setDate(d.getDate() - i); const v = readLog[dayKey(d)] || 0; d7 += v; if (v) n7++; }
    const perDay = n7 >= 2 ? d7 / 7 : 0; // average seconds a day over the last 7 full days
    $('stChars').textContent = Math.round(charLog[today] || 0).toLocaleString() + ' 字';
    let streak = 0;
    for (let i = 0; i < 3650; i++) {
      const d = new Date(); d.setDate(d.getDate() - i);
      if ((readLog[dayKey(d)] || 0) >= 60) streak++; else if (i > 0) break;
    }
    $('stStreak').textContent = streak + ' 天';
    // vocabulary over time
    const wl = (n) => { const d = new Date(); d.setDate(d.getDate() - n); let best = null; for (const [k, v] of Object.entries(wordLog)) if (k <= dayKey(d) && (!best || k > best[0])) best = [k, v]; return best ? best[1][0] : null; };
    const kn = lastStats ? lastStats.known : (wordLog[today] || [0])[0];
    $('stKnown').textContent = kn.toLocaleString();
    const w7 = wl(7), w30 = wl(30);
    const fmtNew = (x) => x == null ? '–' : (kn - x >= 0 ? '+' : '') + (kn - x).toLocaleString();
    $('stNewWeek').textContent = fmtNew(w7 != null ? w7 : firstLog());
    $('stNew30').textContent = fmtNew(w30 != null ? w30 : firstLog());
    const wdays = [];
    for (let i = 29; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); wdays.push({ d, v: wl(i) }); }
    const vals = wdays.map(x => x.v).filter(v => v != null);
    const lo = vals.length ? Math.min(...vals) : 0, hi = vals.length ? Math.max(...vals) : 1;
    $('stWords').replaceChildren(...wdays.map((x, i) => {
      const el = document.createElement('div'); el.className = 'd' + (i === 29 ? ' today' : '');
      const bar = document.createElement('i'); bar.style.height = x.v == null ? '0' : (12 + 88 * (x.v - lo) / Math.max(1, hi - lo)) + '%';
      el.title = `${x.d.getMonth() + 1}/${x.d.getDate()} · ${x.v == null ? '没有记录' : x.v.toLocaleString() + ' 个词'}`;
      const lab = document.createElement('em'); lab.textContent = i % 5 === 4 || i === 29 ? x.d.getDate() : '';
      el.append(bar, lab); return el;
    }));
    const top = library.filter(b => b.learned).sort((a, b) => b.learned - a.learned)[0];
    $('stTopBook').textContent = top ? `学到最多词的书：《${top.title}》，读的时候新认识了 ${top.learned} 个词。` : '在书里把词标成“认识”，这里会显示哪本书让你学到最多。';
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
      right.textContent = t ? '读了 ' + fmtDur(t) : '还没开始计时';
      r.append(left, right);
      const eta = bookEta(b, pct, t, speed7, perDay);
      const r2 = document.createElement('div'); r2.className = 'row2';
      const cv = document.createElement('span');
      cv.textContent = b.cov && b.cov.total ? `全书认识 ${Math.floor(b.cov.known / b.cov.total * 100)}% · ${b.cov.unique.toLocaleString()} 个不同的生词` : '难度还没算';
      const lr = document.createElement('span'); lr.textContent = b.learned ? `在这本书里新认识 ${b.learned} 个词` : '';
      r2.append(cv, lr);
      el.append(tt, prog, r);
      if (eta) { const r3 = document.createElement('div'); r3.className = 'eta'; r3.textContent = eta; el.appendChild(r3); }
      el.append(r2);
      const cp = b.chPct || {};
      if (Object.keys(cp).length >= 2) {
        const sp = document.createElement('div'); sp.className = 'spark';
        sp.title = '每一章认识的词的比例';
        for (let i = 0; i < b.nch; i++) { const x = document.createElement('i'); const v = cp[i]; x.style.height = v == null ? '0' : Math.max(4, (v - 60) / 40 * 100) + '%'; x.title = `第 ${i + 1} 章：${v == null ? '还没读' : v + '%'}`; sp.appendChild(x); }
        el.appendChild(sp);
      }
      el.onclick = () => openBook(b.id);
      return el;
    }) : [Object.assign(document.createElement('p'), { className: 'empty', textContent: '书架上还没有书。' })]));
  }
  $('openStats').onclick = () => showView('stats');
  $('closeStats').onclick = () => history.back();

  // ---------------- learning helpers: logs, pre-read, review, auto-ask, tone colors ----------------
  let charLog = {}, wordLog = {}, ctxs = {}, rev = {}, seen = {}, asked = {}, lastStats = null;
  const firstLog = () => { const ks = Object.keys(wordLog).sort(); return ks.length ? wordLog[ks[0]][0] : null; };

  // characters read: count paragraphs you scroll past (and the rest of a chapter when you go to the next one)
  function trackProgress(ch, p) {
    if (!lastPos || !cur) { lastPos = { ch, p }; return; }
    const chs = cur.book.chapters;
    let n = 0;
    const passed = [];
    if (ch === lastPos.ch && p > lastPos.p) { for (let i = lastPos.p; i < p; i++) { n += (chs[ch].paras[i] || '').length; passed.push(i); } }
    else if (ch === lastPos.ch + 1) {
      const prev = chs[lastPos.ch].paras;
      for (let i = lastPos.p; i < prev.length; i++) n += prev[i].length;
      for (let i = 0; i < p; i++) n += (chs[ch].paras[i] || '').length;
    }
    if (ch !== lastPos.ch || p > lastPos.p) lastPos = { ch, p };
    if (!n || n > 6000) return; // big jumps (table of contents) are not reading
    const k = dayKey();
    charLog[k] = (charLog[k] || 0) + n;
    { const rd = cur.meta.rd || (cur.meta.rd = {}), m = rd[deviceId] || (rd[deviceId] = [0, 0]); m[0] += n; }
    clearTimeout(logTimer2); logTimer2 = setTimeout(() => kvSet('charLog', charLog), 3000);
    if (settings.autoAsk) countSeen(passed);
  }
  let logTimer2 = null, seenTimer = null;
  const saveSeenSoon = () => { clearTimeout(seenTimer); seenTimer = setTimeout(() => kvSet('seen', seen), 3000); };
  function countSeen(paraIdxs) {
    let cand = null;
    for (const i of paraIdxs) {
      const p = $('content').querySelector(`p[data-i="${i}"]`); if (!p) continue;
      const once = new Set();
      for (const sp of p.querySelectorAll('.w.s1')) {
        const k = sp.dataset.k;
        if (once.has(k)) continue; // one count per paragraph
        once.add(k);
        if (doc.words[k] && Date.now() - doc.words[k][1] < 864e5) continue; // just marked 学习中: give it a day
        seen[k] = (seen[k] || 0) + 1;
        if (seen[k] >= 10 && !(asked[k] && Date.now() - asked[k] < 14 * 864e5)) cand = cand || [k, sp.textContent];
      }
    }
    saveSeenSoon();
    if (cand && $('ask').hidden && Date.now() - lastAskAt > 60000) showAsk(cand[0], cand[1]);
  }
  let lastAskAt = 0, askKey = null;
  function showAsk(key, form) {
    askKey = key; lastAskAt = Date.now();
    $('askText').textContent = `「${form}」你已经读过 ${seen[key]} 次都没查，是不是认识了？`;
    $('ask').hidden = false;
  }
  $('askYes').onclick = async () => { $('ask').hidden = true; if (askKey) { delete seen[askKey]; saveSeenSoon(); await setWordStatus(askKey, KNOWN); toast('标成认识了'); } };
  $('askNo').onclick = () => { $('ask').hidden = true; if (askKey) { asked[askKey] = Date.now(); seen[askKey] = 0; kvSet('asked', asked); saveSeenSoon(); } };

  // remember the sentence where you met a word, for review
  function rememberContext(sp) {
    const k = sp.dataset.k;
    if (ctxs[k] && ctxs[k].s) return;
    try {
      const { before, after } = sentenceFor(sp);
      ctxs[k] = { b: before, f: sp.textContent, a: after, t: cur ? cur.meta.title : '', at: Date.now() };
      const keys = Object.keys(ctxs);
      if (keys.length > 4000) { keys.sort((x, y) => ctxs[x].at - ctxs[y].at); for (const x of keys.slice(0, keys.length - 4000)) delete ctxs[x]; }
      kvSet('ctx', ctxs);
    } catch (e) { /* optional */ }
  }

  // pinyin colored by tone (same colors as the 声调练习 app)
  const TONE_MARKS = { 1: 'āēīōūǖĀĒĪŌŪǕ', 2: 'áéíóúǘÁÉÍÓÚǗ', 3: 'ǎěǐǒǔǚǍĚǏǑǓǙ', 4: 'àèìòùǜÀÈÌÒÙǛ' };
  const toneOf = (syl) => { for (const t of [1, 2, 3, 4]) for (const c of syl) if (TONE_MARKS[t].includes(c)) return t; return 5; };
  function setPinyin(el, text) {
    if (!settings.toneColors) { el.textContent = text; return; }
    el.replaceChildren(...text.split(/(\s+|\/)/).map(part => {
      if (!part.trim() || part === '/') return document.createTextNode(part);
      const s = document.createElement('span'); s.className = 'tn' + toneOf(part); s.textContent = part; return s;
    }));
  }

  // pre-read: unknown words that come up 3+ times in this chapter
  function preReadBox(chap, segs, paraIdx) {
    if (!settings.preRead) return null;
    const cnt = new Map(), form = new Map();
    segs.forEach((row, i) => { for (const [a, b, k, s] of row) if (s === UNKNOWN) { cnt.set(k, (cnt.get(k) || 0) + 1); if (!form.has(k)) form.set(k, chap.paras[i].slice(a, b)); } });
    const list = [...cnt].filter(([k, n]) => n >= 3 && /[\u3400-\u9fff]/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 20);
    if (!list.length) return null;
    const box = document.createElement('details'); box.className = 'pre';
    const seenPre = cur.meta.pre || (cur.meta.pre = {});
    box.open = paraIdx === 0 && !seenPre[cur.ch];
    const sm = document.createElement('summary'); sm.textContent = `本章生词预习：${list.length} 个词出现 3 次以上`;
    box.appendChild(sm);
    for (const [k, n] of list) {
      const row = document.createElement('div'); row.className = 'pw';
      const z = document.createElement('span'); z.className = 'z'; z.textContent = form.get(k);
      const d = document.createElement('span'); d.className = 'd'; d.textContent = `出现 ${n} 次`;
      call('lookup', { key: k }).then(info => {
        if (!info.entries.length) return;
        d.replaceChildren();
        const py = document.createElement('b'); setPinyin(py, info.entries[0].pinyin);
        d.append(py, document.createTextNode(` · ${info.entries[0].defs.split('; ').slice(0, 2).join('; ')} · ${n} 次`));
      });
      const bk = document.createElement('button'); bk.textContent = '认识';
      const bl = document.createElement('button'); bl.className = 'sec'; bl.textContent = '学习中';
      const mark = async (st) => { row.classList.add('done'); await setWordStatus(k, st, false); if (st === LEARNING) { const sp = $('content').querySelector(`.w[data-k="${CSS.escape(k)}"]`); if (sp) rememberContext(sp); } };
      bk.onclick = (e) => { e.stopPropagation(); mark(KNOWN); };
      bl.onclick = (e) => { e.stopPropagation(); mark(LEARNING); };
      row.append(z, d, bk, bl);
      row._k = k;
      box.appendChild(row);
    }
    const allK = document.createElement('button'); allK.className = 'sec done-all'; allK.textContent = '剩下的全部认识';
    allK.onclick = async (e) => {
      e.stopPropagation();
      const left = [...box.querySelectorAll('.pw:not(.done)')];
      if (!left.length) { toast('没有剩下的了'); return; }
      await markMany(left.map(r => r._k), KNOWN);
      for (const r of left) r.classList.add('done');
      toast(`改好了：${left.length} 个词标成认识`);
    };
    box.appendChild(allK);
    const done = document.createElement('button'); done.className = 'sec done-all'; done.textContent = '预习完了，开始读';
    done.onclick = (e) => { e.stopPropagation(); box.open = false; seenPre[cur.ch] = 1; saveLibrary(); };
    box.addEventListener('toggle', () => { if (!box.open) { seenPre[cur.ch] = 1; saveLibrary(); } });
    box.appendChild(done);
    return box;
  }

  // review: learning words, shown in the sentence you met them in. 记得 → longer gap; 忘了 → again soon.
  function reviewQueue() {
    const now = Date.now();
    return Object.entries(doc.words).filter(([k, v]) => v[0] === LEARNING && (!rev[k] || rev[k][1] <= now))
      .sort((a, b) => (ctxs[b[0]] ? 1 : 0) - (ctxs[a[0]] ? 1 : 0) || ((rev[a[0]] || [0, 0])[1] - (rev[b[0]] || [0, 0])[1])).map(([k]) => k);
  }
  let rq = [], rDone = 0;
  function startReview() { rq = reviewQueue().slice(0, 30); rDone = 0; showReviewCard(); }
  async function showReviewCard() {
    const card = $('revCard');
    $('revLeft').textContent = rq.length ? `还剩 ${rq.length} 个` : '';
    if (!rq.length) {
      card.replaceChildren(Object.assign(document.createElement('p'), { textContent: rDone ? `复习完了，今天复习了 ${rDone} 个词。` : '现在没有要复习的词。' }));
      const b = document.createElement('button'); b.textContent = '回书架'; b.onclick = () => history.back(); card.appendChild(b);
      return;
    }
    const k = rq[0], c = ctxs[k];
    card.replaceChildren();
    const sent = document.createElement('div'); sent.className = 'sent';
    if (c) { sent.append(document.createTextNode(c.b)); const b = document.createElement('b'); b.textContent = c.f; sent.append(b, document.createTextNode(c.a)); }
    else { const b = document.createElement('b'); b.textContent = k; sent.append(b); }
    card.appendChild(sent);
    if (c && c.t) { const src = document.createElement('div'); src.className = 'src'; src.textContent = '《' + c.t + '》'; card.appendChild(src); }
    const ans = document.createElement('div'); ans.className = 'ans'; ans.hidden = true;
    const show = document.createElement('button'); show.textContent = '看意思'; show.style.width = '100%'; show.style.marginTop = '16px';
    const btns = document.createElement('div'); btns.className = 'btns'; btns.hidden = true;
    const mk = (t, cls, fn) => { const b = document.createElement('button'); b.textContent = t; if (cls) b.className = cls; b.onclick = fn; btns.appendChild(b); };
    const next = () => { rq.shift(); rDone++; kvSet('rev', rev); showReviewCard(); };
    mk('忘了', 'sec', () => { rev[k] = [0, Date.now() + 10 * 60000]; rq.shift(); if (rq.length > 2) rq.splice(3, 0, k); else rq.push(k); showReviewCard(); kvSet('rev', rev); });
    mk('记得', '', () => { const iv = Math.max(1, Math.round(((rev[k] || [0])[0] || 0.4) * 2.5)); rev[k] = [iv, Date.now() + iv * 864e5]; next(); });
    mk('认识了', 'sec', async () => { await setWordStatus(k, KNOWN, false); next(); });
    show.onclick = async () => {
      show.hidden = true; ans.hidden = false; btns.hidden = false;
      const info = await call('lookup', { key: k });
      const w = document.createElement('div'); w.className = 'w'; w.textContent = k;
      const py = document.createElement('div'); if (info.entries.length) setPinyin(py, [...new Set(info.entries.map(x => x.pinyin))].join(' / '));
      const df = document.createElement('div'); df.textContent = info.entries.length ? info.entries.slice(0, 2).map(x => x.defs).join(' / ') : '（词典里没有）';
      const ex = document.createElement('div'); ex.className = 'expl'; showExpl(ex, k);
      ans.append(w, py, df, ex);
    };
    card.append(show, ans, btns);
  }
  $('openReview').onclick = () => showView('review');
  $('closeReview').onclick = () => history.back();

  // book difficulty: share of the book's words you know, worked out in the background one book at a time
  let covBusy = false, covTimer = null;
  function scheduleCoverage() { clearTimeout(covTimer); covTimer = setTimeout(runCoverage, 1500); }
  async function runCoverage() {
    if (covBusy || !lastStats) return;
    const b = library.find(x => !x.cov || Math.abs((x.cov.base || 0) - lastStats.known) > 150 || Date.now() - x.cov.at > 3 * 864e5);
    if (!b || (cur && !$('reader').hidden)) return;
    covBusy = true;
    try {
      const book = await bookGet(b.id);
      if (book) {
        const r = await call('coverage', { chapters: book.chapters.map(c => c.paras) });
        b.cov = { ...r, base: lastStats.known, at: Date.now() };
        await saveLibrary();
        if (!$('library').hidden) renderLibrary(); else scheduleCoverage();
      }
    } catch (e) { /* try again later */ } finally { covBusy = false; }
  }

  // ---------------- Claude-written explanations, shipped with the app (expl.json, free and offline) ----------------
  let EXPL = null, explLoading = null;
  function loadExpl() { return explLoading || (explLoading = fetch('expl.json').then(r => r.json()).then(j => (EXPL = j)).catch(() => (EXPL = {}))); }
  async function showExpl(el, key) {
    el.hidden = true; el.textContent = '';
    el.dataset.word=key;
    const e = ZkModern.note(key) || (await loadExpl())[key] || (await call('lookup',{key}).catch(()=>null))?.expl;
    if (el.dataset.word !== key) return;
    if (e) { el.textContent = e; el.hidden = false; }
  }

  // ---------------- 词表: HSK 1–9 and everything else, known or not ----------------
  const WL_TABS = [['1', 'HSK 1'], ['2', 'HSK 2'], ['3', 'HSK 3'], ['4', 'HSK 4'], ['5', 'HSK 5'], ['6', 'HSK 6'], ['7', 'HSK 7–9'],
    ['net', '网络用语'], ['idiom', '成语'], ['slang', '俚语'], ['coll', '口语·方言'], ['proper', '专有名词'], ['other', '其他']];
  let wl = null, wlTab = '1', wlF = 'all', wlSel = null;
  const wlList = (t) => wl ? (wl.levels[t] || wl.groups[t] || []) : [];
  const wlCount = (list) => { const c = [0, 0, 0]; for (const x of list) c[x[1]]++; return c; };
  async function openWordTable() {
    $('wlGrid').textContent = '正在整理…'; $('wlHead').replaceChildren(); $('wlTabs').replaceChildren();
    wl = await call('wordTable');
    renderWordTable();
  }
  function renderWordTable() {
    if (!wl) return;
    let knownAll = 0;
    for (const [t] of WL_TABS) knownAll += wlCount(wlList(t))[0];
    $('wlTotal').textContent = `一共认识 ${knownAll.toLocaleString()} 个词`;
    if ($('wlBulk')) $('wlBulk').remove();
    $('wlTabs').replaceChildren(...WL_TABS.map(([t, name]) => {
      const list = wlList(t), c = wlCount(list);
      const b = document.createElement('button'); b.className = t === wlTab ? 'on' : '';
      b.append(name);
      const sm = document.createElement('small'); sm.textContent = /^\d$/.test(t) ? Math.floor(c[0] / Math.max(1, list.length) * 100) + '%' : c[0].toLocaleString();
      b.appendChild(sm);
      b.onclick = () => { wlTab = t; wlF = 'all'; renderWordTable(); window.scrollTo(0, 0); b.scrollIntoView({ inline: 'center', block: 'nearest' }); };
      return b;
    }));
    const list = wlList(wlTab), c = wlCount(list), n = list.length || 1, isHsk = /^\d$/.test(wlTab);
    const head = $('wlHead'); head.replaceChildren();
    const big = document.createElement('div'); big.className = 'big';
    big.textContent = isHsk ? `${Math.floor(c[0] / n * 100)}% 认识` : `${c[0].toLocaleString()} 个认识`;
    const barx = document.createElement('div'); barx.className = 'barx';
    for (const [i, col] of [[0, '#2ecc71'], [1, 'var(--learn)'], [2, 'var(--unk)']]) { const x = document.createElement('i'); x.style.width = c[i] / n * 100 + '%'; x.style.background = col; barx.appendChild(x); }
    const sub = document.createElement('div'); sub.className = 'sub';
    sub.textContent = `认识 ${c[0]} · 学习中 ${c[1]} · 不认识 ${c[2]} · 共 ${list.length} 个词`;
    head.append(big, barx, sub);
    $('wlFilter').replaceChildren(...[['all', '全部'], ['0', '认识'], ['1', '学习中'], ['2', '不认识'], ['imp', '没手动标过的“认识”']].map(([f, name]) => {
      const b = document.createElement('button'); b.textContent = name; b.className = f === wlF ? 'on' : '';
      b.onclick = () => { wlF = f; renderWordTable(); };
      return b;
    }));
    const shown = list.filter(x => wlF === 'all' || (wlF === 'imp' ? x[1] === 0 && !x[2] : String(x[1]) === wlF));
    const frag = document.createDocumentFragment();
    for (const x of shown) {
      const sp = document.createElement('span');
      sp.className = 's' + x[1] + (x[1] === 0 && !x[2] ? ' imp' : '');
      sp.textContent = x[0]; sp._x = x;
      frag.appendChild(sp);
    }
    $('wlGrid').replaceChildren(frag);
    if (!shown.length) $('wlGrid').textContent = '这里没有词。';
    if (wlF === 'imp' && shown.length) {
      const bulk = document.createElement('button'); bulk.className = 'danger'; bulk.style.cssText = 'width:100%;margin-bottom:10px';
      bulk.textContent = `把这 ${shown.length} 个自动算“认识”的词都改成不认识`;
      bulk.onclick = async () => {
        if (!confirm(`把 ${shown.length} 个词改成“不认识”？以后在书里遇到你认识的，双击就能改回来。`)) return;
        const now = Date.now(), changes = {};
        for (const x of shown) { doc.words[x[0]] = [UNKNOWN, now]; changes[x[0]] = UNKNOWN; x[1] = UNKNOWN; x[2] = 1; }
        await saveDoc(); await call('setWords', { changes }); scheduleSync();
        toast(`改好了：${shown.length} 个词现在是“不认识”`); renderWordTable();
      };
      $('wlGrid').before(bulk); bulk.id = 'wlBulk';
    }
    $('wlNote').textContent = isHsk
      ? (wlTab === '7' ? '官方的 HSK 7、8、9 级是同一个词表（高等），没有分开。' : '') + ' 虚线框 = 你没手动标过、是按词表或“拆开都认识”自动算成认识的词。点任何词可以改。'
      : '这些是 HSK 3.0 词表以外、你标过或默认算认识的词，按词典的标注分类（成语、俚语、网络用语…），分不出来的放在“其他”。点任何词可以改。';
  }
  $('wlGrid').addEventListener('click', async (e) => {
    const sp = e.target.closest('span'); if (!sp || !sp._x) return;
    wlSel = sp;
    $('wlpWord').textContent = sp._x[0]; $('wlpPy').textContent = ''; $('wlpDef').textContent = '';
    for (const b of $('wlPop').querySelectorAll('button')) b.classList.toggle('sec', Number(b.dataset.st) !== sp._x[1]);
    $('wlPop').hidden = false;
    const info = await call('lookup', { key: sp._x[0] });
    if (wlSel !== sp) return;
    if (info.entries.length) { setPinyin($('wlpPy'), [...new Set(info.entries.map(x => x.pinyin))].join(' / ')); $('wlpDef').textContent = info.entries[0].defs; }
    showExpl($('wlpExpl'), sp._x[0]);
  });
  for (const b of $('wlPop').querySelectorAll('button')) b.onclick = async () => {
    if (!wlSel) return;
    const st = Number(b.dataset.st), x = wlSel._x;
    await setWordStatus(x[0], st, false);
    x[1] = st; x[2] = 1;
    $('wlPop').hidden = true; wlSel = null;
    renderWordTable();
  };
  document.addEventListener('click', (e) => { if (!$('wlPop').hidden && !e.target.closest('#wlPop') && !e.target.closest('#wlGrid')) { $('wlPop').hidden = true; wlSel = null; } });
  const browserList = ZkWordList.mount($('wordDomains'), {
    lang: 'zh',
    tones: () => settings.toneColors,
    lookup: key => call('lookup',{key}),
    get: includeWords => call('wordCatalog', {includeWords}),
    async set(key, status) {
      await setWordStatus(key, status, false);
      refreshStats();
    },
    onClose() { if (!$('words').hidden) openWordTable(); }
  });
  $('openDomains').onclick = browserList.open;
  $('wlDomains').onclick = browserList.open;
  $('openWords').onclick = () => showView('words');
  $('closeWords').onclick = () => history.back();

  // ---------------- articles: shared from other apps (Android share sheet) or pasted ----------------
  const CJK = /[\u3400-\u9fff]/;
  function cleanMd(t) {
    return t.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^#{1,6}\s*/gm, '')
      .replace(/[*_`>]{1,3}/g, '').replace(/^\s*[-+]\s+/gm, '').replace(/https?:\/\/\S+/g, '');
  }
  function textToParas(t) {
    return t.replace(/\r/g, '').split(/\n+/).map(l => l.replace(/[\s　]+/g, ' ').trim()).filter(l => l.length >= 2 && CJK.test(l));
  }
  async function fetchArticle(url) {
    // r.jina.ai turns a web page into plain text and allows apps like this one to read it
    const r = await fetch('https://r.jina.ai/' + url, { headers: { Accept: 'text/plain' } });
    if (!r.ok) throw new Error('网页打不开（' + r.status + '）');
    const raw = await r.text();
    const title = ((raw.match(/^Title:\s*(.+)$/m) || [])[1] || '').trim();
    const body = raw.includes('Markdown Content:') ? raw.split('Markdown Content:').slice(1).join('') : raw;
    return { title, paras: textToParas(cleanMd(body)) };
  }
  async function addArticle({ title, text, url }) {
    url = (url || '').trim();
    if (!url && /^https?:\/\/\S+$/.test((text || '').trim())) { url = text.trim(); text = ''; }
    if (!url) { const m = (text || '').match(/https?:\/\/\S+/); if (m && textToParas(text.replace(m[0], '')).join('').length < 40) { url = m[0]; text = ''; } }
    let paras = textToParas(text || ''), t = (title || '').trim();
    if (paras.join('').length < 40 && url) {
      toast('正在打开网页…', 60000);
      try { const a = await fetchArticle(url); paras = a.paras; t = t || a.title; }
      catch (e) { toast('网页内容拿不到：' + e.message + '。可以在网页上全选文字再分享。', 6000); return; }
    }
    if (!paras.length) { toast('没找到中文内容。可以在网页上选中文字再分享。', 5000); return; }
    t = t || paras[0].slice(0, 24);
    const id = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const chapters = [];
    for (let i = 0, n = 1; i < paras.length; n++) { let c = 0; const ps = []; while (i < paras.length && (c < 6000 || !ps.length)) { c += paras[i].length; ps.push(paras[i++]); } chapters.push({ title: chapters.length || i < paras.length ? `${t}（${n}）` : t, paras: ps }); }
    if (chapters.length === 1) chapters[0].title = t;
    await bookPut({ id, chapters });
    library.push({ id, title: t, author: '', kind: 'article', src: url || '', nch: chapters.length, pos: { ch: 0, p: 0 }, added: Date.now(), opened: 0 });
    await saveLibrary();
    scheduleBookSync(2000);
    libTab = 'article';
    toast(`加好了：《${t}》`);
    renderLibrary();
    setTimeout(scheduleCoverage, 500);
    return id;
  }
  $('pasteBtn').onclick = () => { $('pasteText').value = ''; $('pasteBox').hidden = false; $('pasteText').focus(); };
  $('pasteCancel').onclick = () => { $('pasteBox').hidden = true; };
  $('pasteGo').onclick = async () => { const v = $('pasteText').value; $('pasteBox').hidden = true; if (v.trim()) await addArticle({ text: v }); };
  async function handleShare() {
    const q = new URLSearchParams(location.search);
    if (!q.has('share_text') && !q.has('share_url') && !q.has('share_title')) return;
    history.replaceState({ v: 'library' }, '', location.pathname);
    await addArticle({ title: q.get('share_title') || '', text: q.get('share_text') || '', url: q.get('share_url') || '' });
  }

  // ---------------- weekly report ----------------
  let tapLog = {};
  function logTap(key) {
    const k = dayKey(); const d = tapLog[k] || (tapLog[k] = {}); d[key] = (d[key] || 0) + 1;
    clearTimeout(tapTimer2); tapTimer2 = setTimeout(() => {
      const cut = dayKey(new Date(Date.now() - 60 * 864e5));
      for (const x of Object.keys(tapLog)) if (x < cut) delete tapLog[x];
      kvSet('tapLog', tapLog);
    }, 3000);
  }
  let tapTimer2 = null;
  const mondayOf = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  async function weekReport(force) {
    const thisMon = mondayOf(new Date()), lastMon = new Date(thisMon); lastMon.setDate(lastMon.getDate() - 7);
    const wk = dayKey(lastMon);
    if (!force && (await kvGet('reportSeen')) === wk) return;
    const days = []; for (let i = 0; i < 7; i++) { const d = new Date(lastMon); d.setDate(d.getDate() + i); days.push(d); }
    const secs = days.map(d => readLog[dayKey(d)] || 0), total = secs.reduce((a, b) => a + b, 0);
    if (!force && total < 60) return;
    const chars = days.reduce((a, d) => a + (charLog[dayKey(d)] || 0), 0);
    const best = secs.indexOf(Math.max(...secs));
    const before = (k) => { let b = null; for (const [x, v] of Object.entries(wordLog)) if (x <= k && (!b || x > b[0])) b = [x, v]; return b ? b[1][0] : null; };
    const sunday = new Date(thisMon); sunday.setDate(sunday.getDate() - 1);
    const kStart = before(dayKey(new Date(lastMon.getTime() - 864e5))) ?? before(dayKey(lastMon)), kEnd = before(dayKey(sunday));
    const learned = kStart != null && kEnd != null ? kEnd - kStart : null;
    const taps = {}; for (const d of days) for (const [k, n] of Object.entries(tapLog[dayKey(d)] || {})) taps[k] = (taps[k] || 0) + n;
    const tops = Object.entries(taps).filter(([k]) => !doc.words[k] || doc.words[k][0] !== KNOWN).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const DN = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
    const el = $('reportInner'); el.replaceChildren();
    const h = document.createElement('h2'); h.textContent = '上周报告';
    const sub = document.createElement('div'); sub.className = 'sub'; sub.textContent = `${lastMon.getMonth() + 1}/${lastMon.getDate()} – ${sunday.getMonth() + 1}/${sunday.getDate()}`;
    const g = document.createElement('div'); g.className = 'rg';
    for (const [v, l] of [[fmtDur(total), '阅读时间'], [Math.round(chars).toLocaleString() + ' 字', '读了'], [learned == null ? '–' : (learned >= 0 ? '+' : '') + learned, '新认识的词'], [secs[best] ? DN[best] + ' · ' + fmtDur(secs[best]) : '–', '读得最多的一天']]) {
      const c = document.createElement('div'); const b = document.createElement('b'); b.textContent = v; const s = document.createElement('span'); s.textContent = l; c.append(b, s); g.appendChild(c);
    }
    el.append(h, sub, g);
    const th = document.createElement('div'); th.innerHTML = '<b>查得最多、还没学会的词</b>';
    const tw = document.createElement('div'); tw.className = 'tw';
    if (tops.length) for (const [k, n] of tops) { const s = document.createElement('span'); s.textContent = k; const sm = document.createElement('small'); sm.textContent = n + '次'; s.appendChild(sm); tw.appendChild(s); }
    else tw.textContent = '上周没有反复查的词。';
    const ok = document.createElement('button'); ok.textContent = '好'; ok.style.width = '100%';
    ok.onclick = () => { $('report').hidden = true; };
    el.append(th, tw);
    if (tops.length) {
      const add = document.createElement('button'); add.className = 'sec'; add.style.cssText = 'width:100%;margin-bottom:8px';
      add.textContent = '把这些都设成“学习中”，放进复习';
      add.onclick = async () => { for (const [k] of tops) if (!doc.words[k] || doc.words[k][0] !== LEARNING) await setWordStatus(k, LEARNING, false); add.disabled = true; add.textContent = '好了'; refreshStats(); };
      el.appendChild(add);
    }
    el.appendChild(ok);
    $('report').hidden = false;
    await kvSet('reportSeen', wk);
  }
  $('openReport').onclick = () => weekReport(true);
  $('report').onclick = (e) => { if (e.target === $('report')) $('report').hidden = true; };

  // ---------------- reader ----------------
  const progress = ZkProgress.mount($('reader'), $('content'), $('readProgress'), $('readFill'), $('readPct'));
  let renderId = 0;
  function resetChapter() {
    cancelWordTap();
    progress.clear();
    return ++renderId;
  }
  async function openBook(id) {
    const meta = library.find(b => b.id === id);
    const book = await bookGet(id);
    if (!meta || !book) { toast('找不到这本书'); return; }
    meta.opened = Date.now();
    meta.clen = book.chapters.map(c => c.paras.reduce((n, t) => n + t.length, 0));
    meta.chars = meta.clen.reduce((a, b) => a + b, 0);
    saveLibrary();
    cur = { meta, book, ch: meta.pos.ch };
    lastPos = null;
    lastAct = Date.now(); lastTick = Date.now();
    $('bookTitle').textContent = meta.title;
    showView('reader');
    if (!meta.bookPre && settings.preRead) await showBookPreview();
    else await renderChapter(meta.pos.ch, meta.pos.p);
  }

  // mark many words at once (one save, one sync)
  async function markMany(keys, st) {
    if (!keys.length) return;
    const now = Date.now(), changes = {};
    for (const k of keys) { doc.words[k] = [st, now]; changes[k] = st; if (st !== LEARNING && rev[k]) delete rev[k]; }
    kvSet('rev', rev);
    await saveDoc();
    await call('setWords', { changes });
    for (const k of keys) updateSpans(k, st);
    scheduleSync();
  }

  // 全书生词预习: before you start a book, the words in the whole book you don't know yet
  async function showBookPreview() {
    if (!cur) return;
    const request = resetChapter();
    const meta = cur.meta;
    $('chapTitle').textContent = '全书生词预习';
    $('chapPct').textContent = ''; $('chapPct').className = 'pct';
    const wrap = document.createElement('div'); wrap.className = 'pre bookpre';
    wrap.textContent = '正在整理这本书的生词…';
    $('content').replaceChildren(wrap);
    window.scrollTo(0, 0);
    const r = await call('bookPreview', { chapters: cur.book.chapters.map(c => c.paras) });
    if (request !== renderId || !cur || cur.meta !== meta) return;
    wrap.replaceChildren();
    const start = () => { meta.bookPre = 1; saveLibrary(); renderChapter(meta.pos.ch, meta.pos.p); };
    const h = document.createElement('h3'); h.textContent = '全书生词预习';
    const pctOf = (n) => Math.floor(n / Math.max(1, r.total) * 100);
    const sum = document.createElement('p'); sum.className = 'bpSum';
    if (!r.list.length) {
      sum.textContent = `这本书你认识 ${pctOf(r.known)}%，没有出现 ${r.min} 次以上的生词。`;
    } else {
      const top = Math.min(30, r.list.length);
      const gainTop = r.list.slice(0, top).reduce((n, x) => n + x[2], 0);
      const gainAll = r.list.reduce((n, x) => n + x[2], 0);
      sum.textContent = `这本书你认识 ${pctOf(r.known)}%。下面是出现 ${r.min} 次以上、你还不认识或在学习的 ${r.list.length} 个词。`
        + `学会前 ${top} 个：${pctOf(r.known)}% → ${pctOf(r.known + gainTop)}%`
        + (r.list.length > top ? `；全部学会：→ ${pctOf(r.known + gainAll)}%。` : '。');
    }
    const startBtn = document.createElement('button'); startBtn.className = 'done-all'; startBtn.textContent = '开始读';
    startBtn.onclick = start;
    wrap.append(h, sum);
    const rows = [];
    for (const [k, form, n, st, before, after] of r.list) {
      const row = document.createElement('div'); row.className = 'pw bp';
      const top = document.createElement('div'); top.className = 'bpTop';
      const z = document.createElement('span'); z.className = 'z'; z.textContent = form;
      const d = document.createElement('span'); d.className = 'd'; d.textContent = `${n} 次`;
      call('lookup', { key: k }).then(info => {
        if (!info.entries.length) return;
        d.replaceChildren();
        const py = document.createElement('b'); setPinyin(py, info.entries[0].pinyin);
        d.append(py, document.createTextNode(` · ${info.entries[0].defs.split('; ').slice(0, 2).join('; ')} · ${n} 次`));
      });
      const bk = document.createElement('button'); bk.textContent = '认识';
      const bl = document.createElement('button'); bl.className = 'sec'; bl.textContent = '学习中';
      let cur2 = st;
      const paint = () => { bl.classList.toggle('on', cur2 === LEARNING); bk.classList.toggle('on', cur2 === KNOWN); row.classList.toggle('done', cur2 === KNOWN); };
      const mark = async (s2) => { cur2 = s2; paint(); await setWordStatus(k, s2, false); };
      bk.onclick = (e) => { e.stopPropagation(); mark(cur2 === KNOWN ? st : KNOWN); };
      bl.onclick = (e) => { e.stopPropagation(); mark(LEARNING); };
      top.append(z, d, bk, bl);
      const sent = document.createElement('div'); sent.className = 'bpSent';
      const bw = document.createElement('b'); bw.textContent = form;
      sent.append(document.createTextNode(before), bw, document.createTextNode(after));
      const ex = document.createElement('div'); ex.className = 'expl'; ex.hidden = true;
      z.onclick = () => { if (ex.hidden && !ex.textContent) showExpl(ex, k); else ex.hidden = !ex.hidden; };
      row.append(top, sent, ex);
      paint();
      rows.push({ k, get st() { return cur2; }, set st(v) { cur2 = v; paint(); } });
      wrap.appendChild(row);
    }
    if (r.list.length) {
      const all = document.createElement('button'); all.className = 'sec done-all'; all.textContent = '剩下的全部认识';
      all.onclick = async () => {
        const left = rows.filter(x => x.st !== KNOWN && x.st !== LEARNING);
        if (!left.length) { toast('没有剩下的了'); return; }
        if (!confirm(`把剩下 ${left.length} 个没标“学习中”的词都改成“认识”？`)) return;
        await markMany(left.map(x => x.k), KNOWN);
        for (const x of left) x.st = KNOWN;
        toast(`改好了：${left.length} 个词标成认识`);
      };
      wrap.appendChild(all);
    }
    wrap.appendChild(startBtn);
    const note = document.createElement('p'); note.className = 'bpNote';
    note.textContent = '点词可以看解释。“学习中”的词也在这里，标“认识”就不再出现。右上角的“词”随时可以打开这个列表。';
    wrap.appendChild(note);
  }
  $('openPre').onclick = () => { if (cur) showBookPreview(); };

  async function renderChapter(ch, paraIdx = 0) {
    if (!cur) return;
    const request = resetChapter();
    ch = Math.max(0, Math.min(ch, cur.book.chapters.length - 1));
    cur.ch = ch;
    const chap = cur.book.chapters[ch];
    $('chapTitle').textContent = chap.title;
    selSpan = null;
    const segs = await call('segment', { paras: chap.paras });
    if (request !== renderId) return;
    const frag = document.createDocumentFragment();
    const h = document.createElement('h3');
    h.textContent = chap.title;
    frag.appendChild(h);
    const pre = preReadBox(chap, segs, paraIdx);
    if (pre) frag.appendChild(pre);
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
    progress.start(nav, kindOf(cur.meta) === 'article');
    savePos(paraIdx);
  }

  function updatePct() {
    const spans = $('content').querySelectorAll('.w');
    let known = 0;
    for (const s of spans) if (s.classList.contains('s0')) known++;
    const el = $('chapPct');
    if (spans.length < 20) { el.textContent = ''; el.className = 'pct'; return; }
    const pct = Math.floor((known / spans.length) * 100);
    if (cur) { const cp = cur.meta.chPct || (cur.meta.chPct = {}); if (cp[cur.ch] !== pct) { cp[cur.ch] = pct; clearTimeout(posTimer); posTimer = setTimeout(saveLibrary, 600); } }
    el.textContent = '熟词 ' + pct + '%';
    el.className = 'pct ' + (pct >= 95 ? 'g' : pct >= 85 ? 'y' : 'r');
  }

  let posTimer = null;
  let lastPos = null;
  function savePos(p) {
    if (!cur) return;
    trackProgress(cur.ch, p);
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
    if ($('reader').hidden || $('readProgress').hidden || scrollRaf) return;
    const request = renderId;
    scrollRaf = true;
    setTimeout(() => {
      scrollRaf = false;
      if (request !== renderId || $('reader').hidden || $('readProgress').hidden) return;
      const top = $('reader').querySelector('.bar').getBoundingClientRect().bottom;
      for (const p of $('content').querySelectorAll('p[data-i]')) {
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
  function cancelWordTap() {
    clearTimeout(tapTimer); tapSpan = null; tapAt = 0; closeSheet();
  }
  $('content').addEventListener('click', (e) => {
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && $('content').contains(selection.anchorNode)) {
      cancelWordTap();
      return;
    }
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
    if (!j) { if(!lastInfo?.expl){ head.textContent = '萌典暂时没有结果或网络不可用。'; zh.appendChild(head); } placeBubble(sp); return; }
    head.textContent = '萌典（国语辞典）'; zh.appendChild(head);
    const {list,quotes} = ZkModern.parse(j);
    for (const [i,d] of list.filter(d=>d.def!==lastInfo?.expl).slice(0,4).entries()) {
      const div = document.createElement('div');
      div.textContent = (i+1) + '. ' + (d.type ? '〔' + d.type + '〕' : '') + d.def;
      zh.appendChild(div);
      const ex = d.ex;
      if (ex) { const e2 = document.createElement('div'); e2.className = 'ex'; e2.textContent = ex; zh.appendChild(e2); }
    }
    if (quotes.length) {
      const details = document.createElement('details');
      details.append(Object.assign(document.createElement('summary'),{textContent:'古文例句 · 萌典'}));
      for (const quote of quotes) details.append(Object.assign(document.createElement('div'),{className:'ex',textContent:quote}));
      details.ontoggle=()=>{if(selSpan===sp)placeBubble(sp);};
      zh.append(details);
    }
    if(zh.children.length===1)zh.replaceChildren();
    placeBubble(sp);
  }
  $('sMoreBtn').onclick = showMore;

  function statusOfSpan(sp) { return Number((sp.className.match(/s(\d)/) || [0, 0])[1]); }

  async function openSheet(sp) {
    $('wordRelations').replaceChildren();
    $('sExample').hidden=true;
    $('sExpl').hidden=true;
    $('sheet').scrollTop = 0;
    lastInfo = null;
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
    if (statusOfSpan(sp) !== KNOWN) rememberContext(sp);
    if (seen[key]) { delete seen[key]; saveSeenSoon(); }
    $('sheet').hidden = false;
    placeBubble(sp);
    $('sExamples').replaceChildren();
    let ctx={form};
    if(sp.closest('p'))ctx={form,...sentenceFor(sp)};
    logTap(key);
    const info = await call('lookup', { key,ctx });
    if (selSpan !== sp) return;
    lastInfo = info;
    $('sExpl').textContent=info.expl||'暂无离线释义，点“更多”可查萌典。';
    $('sExpl').hidden=false;
    const examples=info.examples||[];
    const primary=examples[0]?.text||info.context;
    $('sExample').textContent=primary?((examples.length?'例句':'原文')+' · '+primary):'';
    $('sExample').hidden=!primary;
    const add=(text,cls='s-example')=>$('sExamples').append(Object.assign(document.createElement('div'),{textContent:text,className:cls}));
    for(const x of examples.slice(1))add('例句 · '+x.text);
    if(info.context&&examples.length)add('原文 · '+info.context);
    const missing=[[settings.showSynonyms&&!info.synonyms?.length,'近义词'],[settings.showAntonyms&&!info.antonyms?.length,'反义词'],[!info.colls?.length,'搭配'],[!examples.length,'独立例句']].filter(([absent])=>absent).map(x=>x[1]);
    if(missing.length)add('暂未收录 · '+missing.join('、'),'s-credit');
    const credits=[info.source,...examples.map(x=>x.id)].filter(id=>id&&id!=='Z').map(id=>id==='K'?'教育部《国语辞典简编本》':id==='A'?'教育部《重编国语辞典修订本》':'Tatoeba #'+id);
    if(credits.length)add([...new Set(credits)].join(' · '),'s-credit');
    if (info.entries.length) {
      setPinyin($('sPy'), [...new Set(info.entries.map(x => x.pinyin))].join(' / '));
      $('sZy').textContent = [...new Set(info.entries.map(x => x.zhuyin))].join(' / ');
      $('sDef1').textContent = info.entries[0].defs.split('; ').slice(0, 2).join('; ');
      $('sDefs').replaceChildren(...info.entries.slice(0, 3).map(x => { const d = document.createElement('div'); d.textContent = x.defs; return d; }));
    } else {
      $('sPy').textContent = '';
      $('sDef1').textContent = '（英文词典里没有这个词，点“更多”看萌典）';
    }
    $('sCombos').textContent = info.combos.length ? '常见词组：' + info.combos.join('  ') : '';
    drawRelations(sp, key, info);
    placeBubble(sp);
  }

  // Browsing related words leaves the original word and its Anki/status controls intact.
  function drawRelations(anchor, key, info) {
    const panel = $('wordRelations');
    const related = info.synonyms ? info : ZkRelations.get(key);
    const detail = document.createElement('div');
    detail.className = 'relation-detail';
    detail.hidden = true;
    let picked;
    for (const [show, name, list] of [
      [true, '搭配', info.colls || []],
      [settings.showSynonyms, '近义词', related.synonyms],
      [settings.showAntonyms, '反义词', related.antonyms]
    ]) {
      if (!show || !list.length) continue;
      const line = document.createElement('div');
      line.className = 'relation-line';
      line.append(name);
      for (const word of list.slice(0, 4)) {
        if(name==='搭配'){
          const phrase=document.createElement('span');
          phrase.textContent=word;phrase.className='s-phrase';
          line.appendChild(phrase);continue;
        }
        const btn = document.createElement('button');
        btn.textContent = word;
        btn.onclick = async () => {
          const hide = picked === btn;
          picked?.setAttribute('aria-expanded', 'false');
          picked = hide ? null : btn;
          detail.hidden = hide;
          if (hide) return placeBubble(anchor);
          btn.setAttribute('aria-expanded', 'true');
          detail.textContent = word + '…';
          const item = await call('lookup', {key:word}).catch(() => null);
          if (selSpan !== anchor || picked !== btn) return;
          const first = item?.entries?.[0];
          const py = document.createElement('span');
          setPinyin(py, first?.pinyin || '');
          detail.replaceChildren(word + ' ', py, ' ' + (first?.defs || '暂无释义'));
          placeBubble(anchor);
        };
        line.appendChild(btn);
      }
      panel.appendChild(line);
    }
    panel.appendChild(detail);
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

  async function setWordStatus(key, st, fromBook = true) {
    const was = doc.words[key] ? doc.words[key][0] : null;
    if (fromBook && st === KNOWN && was !== KNOWN && cur && !$('reader').hidden) { cur.meta.learned = (cur.meta.learned || 0) + 1; saveLibrary(); }
    if (st !== LEARNING && rev[key]) { delete rev[key]; kvSet('rev', rev); }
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
            library.push({ id, title: rb.title, author: rb.author || '', nch: rb.nch, kind: rb.kind, src: rb.src, pos: rb.pos || { ch: 0, p: 0 }, posT: rb.posT || 0, pct: rb.pct, tdev: { ...(rb.tdev || {}) }, rd: JSON.parse(JSON.stringify(rb.rd || {})), chars: rb.chars, added: rb.added || Date.now(), opened: 0 });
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
            // reading speed counters: per device, keep whichever copy has counted more time
            const lr = lb.rd || (lb.rd = {}), rr = rb.rd || (rb.rd = {});
            for (const d of new Set([...Object.keys(lr), ...Object.keys(rr)])) {
              const a = lr[d] || [0, 0], b = rr[d] || [0, 0];
              if (b[1] > a[1] + 1) { lr[d] = [b[0], b[1]]; changedLocal = true; }
              else if (a[1] > b[1] + 1) { rr[d] = [a[0], a[1]]; changedRemote = true; }
            }
            if (!lb.chars && rb.chars) { lb.chars = rb.chars; changedLocal = true; }
            else if (lb.chars && rb.chars !== lb.chars) { rb.chars = lb.chars; changedRemote = true; }
          }
        }
        for (const b of library) {
          if (remote[b.id]) continue;
          showBookSync(`正在上传《${b.title}》…`);
          if (await uploadBook(b)) { remote[b.id] = { title: b.title, author: b.author || '', nch: b.nch, kind: b.kind, src: b.src, pos: b.pos, posT: b.posT || 0, pct: b.pct, tdev: b.tdev || {}, rd: b.rd || {}, chars: b.chars, added: b.added }; changedRemote = true; }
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
    if (changed.words.length || changed.custom.length) {
      refreshStats();
      browserList.refresh();
    }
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
    for (const id of ['toneColors', 'preRead', 'autoAsk', 'showSynonyms', 'showAntonyms']) {
      $(id).checked = !!settings[id];
      $(id).onchange = () => saveSettings({ [id]: $(id).checked });
    }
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
    // Remove the retired integration's local data without touching books, words or sync.
    try { sessionStorage.removeItem('ziku.reader.openrouter'); } catch (_) {}
    try { localStorage.removeItem('ziku.prior'); localStorage.removeItem('ziku.hints'); } catch (_) {}
    db = await openDb();
    settings = { ...DEFAULTS, ...((await kvGet('settings')) || {}) };
    doc = ZkSync.normalize(await kvGet('doc'));
    auth = (await kvGet('auth')) || null;
    library = (await kvGet('library')) || [];
    readLog = (await kvGet('readLog')) || {};
    charLog = (await kvGet('charLog')) || {};
    wordLog = (await kvGet('wordLog')) || {};
    ctxs = (await kvGet('ctx')) || {};
    rev = (await kvGet('rev')) || {};
    seen = (await kvGet('seen')) || {};
    asked = (await kvGet('asked')) || {};
    tapLog = (await kvGet('tapLog')) || {};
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
    if (!history.state?.zwCheck) history.replaceState({ v: 'library' }, '');
    showView('library', false);
    syncNow(false);
    if (bauth) setTimeout(() => syncBooks(), 1500);
    const q = new URLSearchParams(location.search);
    const checkingWords = browserList.navigateCheck();
    if (!checkingWords && ['grid','ranges'].includes(q.get('words')) && !['share_text','share_url','share_title'].some(k=>q.has(k))) {
      // A link opens the actual tracker without writing a view, language or theme preference.
      history.replaceState({v:'library'},'',location.pathname);
      showView('settings');
      showSyncState();
      const rank=Number(q.get('start'));
      browserList.open({view:'grid',lang:q.get('lang'),dark:q.get('theme')==='dark',
        rank:q.get('words')==='ranges'?0:(Number.isSafeInteger(rank) && rank>0?rank:1)});
    } else if (!checkingWords) handleShare().catch(e => toast('分享失败：' + e.message, 5000));
    setTimeout(() => weekReport(false).catch(() => {}), 1200);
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
