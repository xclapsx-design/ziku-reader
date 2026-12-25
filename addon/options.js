(async () => {
  const $ = (id) => document.getElementById(id);
  {
    const r = self.ZK_RELEASE || {}, v = browser.runtime.getManifest().version;
    $('ver').textContent = `v${v}${r.title ? ' · ' + r.title : ''}${r.date ? ' · ' + r.date : ''}`;
  }
  const msg = (m) => browser.runtime.sendMessage(m);
  $('openVideos').onclick = () => browser.tabs.create({ url: browser.runtime.getURL('videos.html') });
  $('openVideoLog').onclick = () => browser.tabs.create({ url: browser.runtime.getURL('videos.html?tab=videos') });
  const DEFAULTS = {
    hskSet: 'both', splitKnown: true, learningColor: '#ffd400', learningOpacity: 0.5, unknownColor: '#ff6b6b', unknownOpacity: 0.5,
    keyKnown: '1', keyLearning: '2', keyUnknown: '3', keyCycle: '`', keyAnki: 'a', keyDefine: 'w', keySplit: 's', keyMerge: 'm', keyLang: 'q', defLang: 'en', touchPanel: true,
    keyMore: 'd', keyEnglish: 'e', keySave: 'r', keyCopy: 'c', keyNext: 'n', keyGram: 'g', popMode: 'hover', toneColors: true, ankiFieldSource: '',
    hoverUnderline: true, showBadge: true, enabled: true, disabledSites: [], backup: 'weekly',
    ankiUrl: 'http://127.0.0.1:8765', ankiDeck: '', ankiModel: '', ankiFieldWord: '', ankiFieldPinyin: '', ankiFieldZhuyin: '',
    ankiFieldMeaning: '', ankiFieldSentence: '', ankiFieldCombos: '', ankiTags: 'ziku', ankiSetLearning: true
  };
  let s = { ...DEFAULTS, ...((await browser.storage.local.get('settings')).settings || {}) };
  // only write what changed, so the popup's site toggles are never overwritten with stale values
  const save = async (patch) => {
    Object.assign(s, patch);
    const cur = (await browser.storage.local.get('settings')).settings || {};
    await browser.storage.local.set({ settings: { ...cur, ...patch } });
  };

  const rgba = (hex, a) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };
  function demo() {
    $('demoL').style.background = rgba(s.learningColor, s.learningOpacity);
    $('demoU').style.background = rgba(s.unknownColor, s.unknownOpacity);
    $('lo').textContent = Math.round(s.learningOpacity * 100) + '%';
    $('uo').textContent = Math.round(s.unknownOpacity * 100) + '%';
  }

  for (const id of ['hskSet', 'popMode', 'keyMore', 'keyEnglish', 'keySave', 'keyCopy', 'keyNext', 'keyGram', 'defLang', 'backup', 'learningColor', 'unknownColor', 'keyKnown', 'keyLearning', 'keyUnknown', 'keyCycle', 'keyAnki', 'keyDefine', 'keySplit', 'keyMerge', 'keyLang', 'ankiUrl', 'ankiTags']) {
    $(id).value = s[id];
    $(id).addEventListener('input', () => {
      const v = $(id).value;
      if (id.startsWith('key') && !v) return;
      save({ [id]: id.startsWith('key') ? v.toLowerCase() : v }); demo();
    });
  }
  for (const id of ['learningOpacity', 'unknownOpacity']) {
    $(id).value = s[id];
    $(id).addEventListener('input', () => { save({ [id]: Number($(id).value) }); demo(); });
  }
  for (const id of ['splitKnown', 'hoverUnderline', 'showBadge', 'ankiSetLearning', 'touchPanel', 'toneColors']) {
    $(id).checked = s[id];
    $(id).onchange = () => save({ [id]: $(id).checked });
  }
  // ---------- grammar ----------
  const G0 = { on: true, lv: { 5: false, 6: true, 7: true }, hidden: [] };
  const gram = () => ({ ...G0, ...(s.gram || {}), lv: { ...G0.lv, ...((s.gram || {}).lv || {}) }, hidden: (s.gram || {}).hidden || [] });
  function showGram() {
    const g = gram();
    $('gOn').checked = g.on; $('g5').checked = !!g.lv[5]; $('g6').checked = !!g.lv[6]; $('g7').checked = !!g.lv[7];
    $('gHidden').textContent = g.hidden.length ? g.hidden.length + ' 个' : '没有';
    $('gReset').disabled = !g.hidden.length;
  }
  const saveGram = () => { const g = gram(); g.on = $('gOn').checked; g.lv = { 5: $('g5').checked, 6: $('g6').checked, 7: $('g7').checked }; save({ gram: g }); showGram(); };
  for (const id of ['gOn', 'g5', 'g6', 'g7']) $(id).onchange = saveGram;
  $('gReset').onclick = () => { const g = gram(); g.hidden = []; save({ gram: g }); showGram(); };
  // the lines can also be switched from a page (Shift+G) or the toolbar while this tab is open
  browser.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.settings && c.settings.newValue) { s.gram = c.settings.newValue.gram; showGram(); } });
  showGram();
  $('hskSet').addEventListener('change', () => setTimeout(() => { loadList(); loadStats(); }, 600));
  demo();

  // ---------- progress ----------
  async function loadStats() {
    const st = await msg({ type: 'stats' });
    $('known').textContent = st.known.toLocaleString();
    $('learning').textContent = st.learning.toLocaleString();
    $('added').textContent = st.added.toLocaleString();
    drawChart(await msg({ type: 'history' }));
  }
  function drawChart(h) {
    const svg = $('chart');
    const days = Object.keys(h).sort();
    svg.replaceChildren();
    const NS = 'http://www.w3.org/2000/svg';
    const mk = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; svg.appendChild(e); return e; };
    svg.style.display = days.length < 2 ? 'none' : '';
    if (days.length < 2) { $('chartNote').textContent = '用几天以后这里会出现“认识的词”的增长曲线。'; return; }
    const vals = days.map(d => h[d].known);
    const min = Math.min(...vals), max = Math.max(...vals);
    const lo = min - Math.max(5, (max - min) * 0.1), hi = max + Math.max(5, (max - min) * 0.1);
    const X = (i) => 40 + (i / (days.length - 1)) * 640, Y = (v) => 160 - ((v - lo) / (hi - lo)) * 140;
    mk('line', { x1: 40, y1: 160, x2: 680, y2: 160, stroke: 'currentColor', 'stroke-opacity': 0.2 });
    mk('polyline', { points: vals.map((v, i) => `${X(i)},${Y(v)}`).join(' '), fill: 'none', stroke: '#3a6df0', 'stroke-width': 2.5, 'vector-effect': 'non-scaling-stroke' });
    mk('text', { x: 4, y: Y(max) + 4 }, String(max));
    mk('text', { x: 4, y: Y(min) + 4 }, String(min));
    mk('text', { x: 40, y: 176 }, days[0]);
    mk('text', { x: 680, y: 176, 'text-anchor': 'end' }, days[days.length - 1]);
    const first = vals[0], last = vals[vals.length - 1];
    $('chartNote').textContent = `${days.length} 天里认识的词从 ${first} 变成 ${last}（${last - first >= 0 ? '+' : ''}${last - first}）。`;
  }
  loadStats();

  // ---------- anki ----------
  const FIELD_IDS = ['ankiFieldWord', 'ankiFieldPinyin', 'ankiFieldZhuyin', 'ankiFieldMeaning', 'ankiFieldSentence', 'ankiFieldCombos', 'ankiFieldSource'];
  function fillSelect(sel, values, current, blank) {
    sel.replaceChildren();
    if (blank) sel.add(new Option(blank, ''));
    for (const v of values) sel.add(new Option(v, v));
    if (current && !values.includes(current)) sel.add(new Option(current + '（未找到）', current));
    sel.value = current || '';
  }
  async function loadFields() {
    if (!s.ankiModel) { for (const id of FIELD_IDS) fillSelect($(id), [], s[id], '（不填）'); return; }
    let fields = [];
    try { fields = await msg({ type: 'ankiFields', model: s.ankiModel }); } catch (e) {}
    for (const id of FIELD_IDS) fillSelect($(id), fields, s[id], '（不填）');
  }
  async function connectAnki(ask) {
    try {
      if (ask) await msg({ type: 'ankiPermission' });
      const { decks, models } = await msg({ type: 'ankiDecks' });
      fillSelect($('ankiDeck'), decks, s.ankiDeck, '选择牌组');
      fillSelect($('ankiModel'), models, s.ankiModel, '选择笔记类型');
      await loadFields();
      $('ankiMsg').textContent = '已连接';
    } catch (e) {
      $('ankiMsg').textContent = ask ? '连不上：确认 Anki 开着、装了 AnkiConnect，并在弹窗里点了允许' : '';
      fillSelect($('ankiDeck'), [], s.ankiDeck, '先连接 Anki');
      fillSelect($('ankiModel'), [], s.ankiModel, '先连接 Anki');
      for (const id of FIELD_IDS) fillSelect($(id), [], s[id], '（不填）');
    }
  }
  $('ankiConnect').onclick = () => connectAnki(true);
  $('ankiDeck').onchange = () => save({ ankiDeck: $('ankiDeck').value });
  $('ankiModel').onchange = async () => { await save({ ankiModel: $('ankiModel').value }); loadFields(); };
  for (const id of FIELD_IDS) $(id).onchange = () => save({ [id]: $(id).value });
  connectAnki(false);

  // ---------- sync ----------
  function showSync(st) {
    const when = st.time ? new Date(st.time).toLocaleString() : '';
    let t = st.connected ? (st.ok ? `已连接，${when} 同步` : `已连接，但上次同步出错：${st.msg}`) : (st.ok === false ? st.msg : '未连接');
    if (st.queued) t += `；手机上排队等着加到 Anki 的词：${st.queued} 个`;
    $('syncMsg').textContent = t;
  }
  $('syncConnect').onclick = async () => {
    $('syncMsg').textContent = '连接中…';
    const st = await msg({ type: 'syncConnect', token: $('syncToken').value });
    $('syncToken').value = '';
    showSync(st); loadStats(); loadList();
  };
  $('syncNow').onclick = async () => { $('syncMsg').textContent = '同步中…'; showSync(await msg({ type: 'syncNow' })); showSync(await msg({ type: 'syncStatus' })); loadStats(); loadList(); };
  $('syncDisconnect').onclick = async () => showSync(await msg({ type: 'syncDisconnect' }));
  showSync(await msg({ type: 'syncStatus' }));

  // ---------- bulk ----------
  for (const b of document.querySelectorAll('[data-bulk]')) {
    b.onclick = async () => {
      const words = $('bulk').value.split(/[\s,，、;；|]+/).map(w => w.trim()).filter(Boolean);
      if (!words.length) return;
      const n = await msg({ type: 'setMany', words, status: Number(b.dataset.bulk) });
      $('bulkMsg').textContent = `已更新 ${n} 个词`;
      loadList(); loadStats();
    };
  }

  // ---------- lists ----------
  let current = [];
  async function loadList() {
    current = await msg({ type: 'list', status: Number($('listSel').value) });
    render();
  }
  function render() {
    const f = $('filter').value.trim();
    const shown = f ? current.filter(w => w.includes(f)) : current;
    $('list').replaceChildren(...shown.map(w => { const e = document.createElement('span'); e.textContent = w; return e; }));
    $('listCount').textContent = `${shown.length} 个`;
  }
  $('listSel').onchange = loadList;
  $('filter').oninput = render;
  $('copyList').onclick = () => navigator.clipboard.writeText(current.join('\n'));
  loadList();

  function renderCustom(c) {
    const mk = (w) => {
      const e = document.createElement('span');
      e.className = 'rm'; e.textContent = w; e.title = '点击撤销';
      e.onclick = async () => renderCustom(await msg({ type: 'removeCustom', word: w }));
      return e;
    };
    $('customAdd').replaceChildren(...c.add.map(mk));
    $('customBlock').replaceChildren(...c.block.map(mk));
  }
  renderCustom(await msg({ type: 'getCustom' }));

  // ---------- saved words ----------
  let savedRows = [];
  function renderSaved(list) {
    savedRows = list;
    $('savedCount').textContent = list.length ? `${list.length} 个` : '还没有';
    $('savedExport').disabled = !list.length;
    $('saved').replaceChildren(...list.slice(0, 200).map(x => {
      const d = document.createElement('div'), w = document.createElement('b'), p = document.createElement('p'), rm = document.createElement('button');
      d.className = 'sv';
      w.textContent = `${x.w}  ${x.pinyin}`;
      p.append(x.before, Object.assign(document.createElement('mark'), { textContent: x.w }), x.after);
      rm.className = 'sec'; rm.textContent = '删除';
      rm.onclick = async () => renderSaved(await msg({ type: 'removeSaved', t: x.t }));
      d.append(w, p);
      if (/^https?:/.test(x.url)) { const a = document.createElement('a'); a.href = x.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = x.title || x.url; d.append(a, ' '); }
      d.append(rm);
      return d;
    }));
  }
  $('savedExport').onclick = () => {
    const h = (t) => String(t || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/[\t\n\r]+/g, ' ');
    const rows = savedRows.map(x => [h(x.w), h(x.pinyin), h(x.zhuyin), h(x.def), `${h(x.before)}<b>${h(x.w)}</b>${h(x.after)}`, h(x.colls.join('、')), h(x.note), h(x.url)].join('\t'));
    download(`ziku-saved-${day()}.txt`, '#separator:tab\n#html:true\n#columns:词\t拼音\t注音\t释义\t例句\t搭配\t说明\t链接\n' + rows.join('\n'), 'text/plain');
  };
  renderSaved(await msg({ type: 'savedList' }));

  // ---------- backup ----------
  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const day = () => new Date().toISOString().slice(0, 10);
  $('backupNow').onclick = async () => {
    try { await msg({ type: 'backupNow' }); $('bkMsg').textContent = '已存到 下载/ziku-backups'; }
    catch (e) { $('bkMsg').textContent = '备份失败'; }
  };
  $('export').onclick = async () => download(`ziku-backup-${day()}.json`, JSON.stringify(await msg({ type: 'export' }), null, 1), 'application/json');
  $('exportCsv').onclick = async () => download(`ziku-words-${day()}.csv`, await msg({ type: 'exportCsv' }), 'text/csv');
  $('importBtn').onclick = () => $('importFile').click();
  $('importFile').onchange = async () => {
    const file = $('importFile').files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const n = await msg({ type: 'import', data, merge: true });
      $('bkMsg').textContent = `导入了 ${n} 个词`;
      loadList(); loadStats(); renderCustom(await msg({ type: 'getCustom' }));
    } catch (e) { $('bkMsg').textContent = '文件格式不对'; }
    $('importFile').value = '';
  };
  $('reset').onclick = async () => {
    if (!confirm('确定清空所有手动改动吗？基础 HSK 词库会保留。建议先导出备份。')) return;
    await msg({ type: 'resetWords' });
    $('bkMsg').textContent = '已清空';
    loadList(); loadStats();
  };
})();
