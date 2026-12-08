(async () => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const msg = (m) => browser.runtime.sendMessage(m);
  const KNOWN = 0, LEARNING = 1, UNKNOWN = 2;
  {
    const r = self.ZK_RELEASE || {}, v = browser.runtime.getManifest().version;
    $('ver').textContent = `v${v}${r.title ? ' · ' + r.title : ''}${r.date ? ' · ' + r.date : ''}`;
  }
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const mmss = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const day = (ts) => new Date(ts).toLocaleDateString();
  const dur = (s) => s >= 3600 ? `${(s / 3600).toFixed(1)} 小时` : `${Math.round(s / 60)} 分钟`;
  const watchUrl = (vid, ms) => `https://www.youtube.com/watch?v=${vid}&t=${Math.max(0, Math.floor(ms / 1000) - 1)}s`;

  // ---------- tabs ----------
  function show(which) {
    $('tabI').classList.toggle('on', which === 'i');
    $('tabV').classList.toggle('on', which === 'v');
    $('paneI').hidden = which !== 'i';
    $('paneV').hidden = which !== 'v';
    if (which === 'v') loadVideos(); else loadIPlus();
  }
  $('tabI').onclick = () => show('i');
  $('tabV').onclick = () => show('v');

  // ---------- i+1 sentences ----------
  let data = { items: [], defs: {}, videos: {} };
  let onlyVid = null;
  const openWords = new Set();
  let reloadTimer = null;

  async function loadIPlus() {
    $('count').textContent = '计算中…';
    data = await msg({ type: 'iplusList' });
    render();
  }
  const scheduleReload = () => { clearTimeout(reloadTimer); reloadTimer = setTimeout(loadIPlus, 400); };

  function sentence(it) {
    const d = el('div', 'sent');
    d.append(it.before);
    d.append(el('b', it.status === LEARNING ? 'l' : '', it.form));
    d.append(it.after);
    return d;
  }
  function meta(it, withTitle = true) {
    const m = el('div', 'meta');
    const a = el('a', '', `▶ ${withTitle ? (data.videos[it.vid].title || it.vid) + ' · ' : ''}${mmss(it.ms)}`);
    a.href = watchUrl(it.vid, it.ms); a.target = '_blank'; a.rel = 'noopener';
    m.append(a);
    return m;
  }
  function buttons(it, box) {
    const row = el('div', 'sbtn');
    const mark = (st) => async () => {
      await msg({ type: 'setStatus', key: it.key, status: st });
      box.classList.add('done');
      scheduleReload();
    };
    const mk = (label, cls, fn) => { const b = el('button', cls, label); b.onclick = fn; row.append(b); return b; };
    mk('认识', 'k', mark(KNOWN));
    if (it.status !== LEARNING) mk('学习中', 'l', mark(LEARNING));
    if (it.status !== UNKNOWN) mk('不认识', 'u', mark(UNKNOWN));
    const ab = mk('加到 Anki', 'a', async () => {
      ab.disabled = true; ab.textContent = '…';
      const r = await msg({ type: 'ankiAdd', key: it.key, form: it.form, sentence: it.text, before: it.before, after: it.after });
      ab.textContent = r && r.ok ? '已加入 ✓' : (r && r.error) || '失败';
      if (r && r.ok) scheduleReload(); else ab.disabled = false;
    });
    return row;
  }
  function wordHead(key, it) {
    const h = el('div', 'whead');
    h.append(el('span', 'w', key));
    const d = data.defs[key] || {};
    if (d.py) h.append(el('span', 'py', d.py));
    h.append(el('span', 'chip ' + (it.status === LEARNING ? 'l' : 'u'), it.status === LEARNING ? '学习中' : '生词'));
    if (d.def) h.append(el('span', 'def', d.def));
    return h;
  }

  function filtered() {
    const w = $('which').value, q = $('q').value.trim();
    return data.items.filter(it =>
      (w === 'all' || (w === 'u' ? it.status === UNKNOWN : it.status === LEARNING)) &&
      (!onlyVid || it.vid === onlyVid) &&
      (!q || it.text.includes(q) || it.key.includes(q)));
  }

  function render() {
    const items = filtered();
    const list = $('list');
    list.replaceChildren();
    const words = new Set(items.map(i => i.key));
    $('count').textContent = `${words.size} 个词，${items.length} 个句子`;
    $('vfilter').hidden = !onlyVid;
    if (onlyVid) $('vfName').textContent = '只看：' + ((data.videos[onlyVid] || {}).title || onlyVid);
    if (!items.length) {
      list.append(el('div', 'empty', data.items.length ? '没有符合条件的句子' : '还没有 i+1 句子。在 YouTube 上看几个有中文字幕的视频（每个至少 20 秒），这里就会出现。'));
      return;
    }
    const sort = $('sort').value;
    if (sort === 'word') {
      // words that show up in the most sentences first: you'll keep running into them
      const by = new Map();
      for (const it of items) { if (!by.has(it.key)) by.set(it.key, []); by.get(it.key).push(it); }
      const keys = [...by.keys()].sort((a, b) => by.get(b).length - by.get(a).length || a.localeCompare(b, 'zh'));
      for (const k of keys.slice(0, 400)) {
        const its = by.get(k).sort((a, b) => a.text.length - b.text.length);
        const card = el('div', 'card');
        card.append(wordHead(k, its[0]));
        const shown = openWords.has(k) ? its : its.slice(0, 2);
        for (const it of shown) { card.append(sentence(it)); card.append(meta(it)); }
        if (its.length > shown.length) {
          const m = el('span', 'more', `还有 ${its.length - shown.length} 句`);
          m.onclick = () => { openWords.add(k); render(); };
          card.append(m);
        }
        card.append(buttons(its[0], card));
        list.append(card);
      }
      if (keys.length > 400) list.append(el('div', 'empty', `只显示前 400 个词（共 ${keys.length} 个）`));
      return;
    }
    const sorted = items.slice().sort((a, b) => (data.videos[b.vid].last - data.videos[a.vid].last) || (a.ms - b.ms));
    let lastVid = null;
    for (const it of sorted.slice(0, 600)) {
      if (sort === 'video' && it.vid !== lastVid) {
        lastVid = it.vid;
        const v = data.videos[it.vid];
        list.append(el('div', 'gh', `${v.title || it.vid}`));
        list.append(el('div', 'meta', `${v.channel ? v.channel + ' · ' : ''}${day(v.last)}`));
      }
      const card = el('div', 'card');
      card.append(wordHead(it.key, it));
      card.append(sentence(it));
      card.append(sort === 'video' ? meta(it, false) : meta(it));
      if (sort === 'date') card.querySelector('.meta').append(` · ${day(data.videos[it.vid].last)}`);
      card.append(buttons(it, card));
      list.append(card);
    }
    if (sorted.length > 600) list.append(el('div', 'empty', `只显示前 600 句（共 ${sorted.length} 句）`));
  }
  for (const id of ['sort', 'which']) $(id).onchange = render;
  $('q').oninput = render;
  $('vfClear').onclick = () => { onlyVid = null; render(); };

  $('missing').onclick = async () => {
    const words = await msg({ type: 'iplusMissing' });
    if (!words.length) { $('missMsg').textContent = '每个学习中的词都有视频例句了'; return; }
    await navigator.clipboard.writeText(words.join('、'));
    $('missMsg').textContent = `已复制 ${words.length} 个词`;
  };

  // ---------- watched videos ----------
  const KIND = { manual: '人工中文字幕', asr: '自动中文字幕', none: '没有字幕', notzh: '不是中文视频', failed: '字幕没读到（下次看时会再试）', '': '读取字幕中…' };
  async function loadVideos() {
    const o = await msg({ type: 'videosOverview' });
    const zh = o.videos.filter(v => v.kind !== 'notzh');
    $('vCount').textContent = zh.length;
    $('vWeek').textContent = dur(o.weekSec);
    $('vTotal').textContent = dur(o.sec);
    const s = o.sync;
    $('vSync').textContent = s.connected
      ? (s.ok === false ? `同步出错：${s.msg}` : s.time ? `和其他设备同步：${new Date(s.time).toLocaleString()}` : '同步：等待第一次同步')
      : '没有连接同步（在设置页“同步”里粘贴 GitHub 令牌后，电脑和手机上的视频记录会合在一起）';
    const box = $('vlist');
    box.replaceChildren();
    if (!o.videos.length) { box.append(el('div', 'empty', '还没有记录。去 YouTube 看一个中文视频，至少看 20 秒。')); return; }
    for (const v of o.videos) {
      const row = el('div', 'vrow');
      const img = el('img'); img.src = `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`; img.alt = ''; img.loading = 'lazy';
      row.append(img);
      const body = el('div');
      const t = el('a', 't', v.title || v.id); t.href = `https://www.youtube.com/watch?v=${v.id}`; t.target = '_blank'; t.rel = 'noopener';
      body.append(t);
      body.append(el('div', 'meta', `${v.channel ? v.channel + ' · ' : ''}${day(v.last)} · 看了 ${dur(v.sec)}${v.length ? ' / 视频 ' + dur(v.length) : ''}`));
      const m2 = el('div', 'meta', KIND[v.kind] || v.kind);
      if (v.pct != null) m2.append(` · 认识 ${Math.round(v.pct * 100)}%`);
      if (v.iplus) {
        m2.append(' · ');
        const ip = el('span', 'ip', `i+1 句子 ${v.iplus} 个`);
        ip.onclick = () => { onlyVid = v.id; show('i'); };
        m2.append(ip);
      }
      body.append(m2);
      row.append(body);
      const x = el('button', 'x', '✕'); x.title = '删除这条记录';
      x.onclick = async () => { if (!confirm(`删除「${v.title || v.id}」的记录？`)) return; await msg({ type: 'videoDelete', id: v.id }); loadVideos(); };
      row.append(x);
      box.append(row);
    }
  }

  show(new URLSearchParams(location.search).get('tab') === 'videos' ? 'v' : 'i');
})();
