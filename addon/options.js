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
    keyKnown: '1', keyLearning: '2', keyUnknown: '3', keyCycle: '`', keyAnki: 'a', keyDefine: 'w', keySplit: 's', keyMerge: 'm', keyLang: 'q', touchPanel: true,
    keyPlay:'p',keyBreak:'b',keyCompare:'v',keyVerb:'x',keyMore: 'd', keyEnglish: 'e', keySave: 'r', keyCopy: 'c', keyNext: 'n', keyGram: 'g', popMode: 'hover', toneColors: true,
    showTrad: true, showPinyin: true, showZhuyin: false, showEn: true, showZh: true, showExamples: true, showColls: true, showSynonyms: true, showAntonyms: true, showWords: true, showPhrase: true, showOther: true, showCL: true, showTw: false,
    showNote: false, showStatus: true, showHints: true, colorHead: true, colorColls: true, tone1: '', tone2: '', tone3: '', tone4: '', tone5: '', popOrder: [...ZkRender.ORDER], popTheme: 'yellow', customBg: '#ffffbf', customFg: '#000000', customWord: '#7070e0', uiTheme: 'auto', popSize: 18, senseCount: 5, collCount: 4, uiLang: 'zh', ankiFieldSource: '',
    hoverUnderline: true, showBadge: true, enabled: true, disabledSites: [], backup: 'weekly',
    ankiUrl: 'http://127.0.0.1:8765', ankiDeck: '', ankiModel: '', ankiFieldWord: '', ankiFieldPinyin: '', ankiFieldZhuyin: '',
    ankiFieldMeaning: '', ankiFieldSentence: '', ankiFieldCombos: '', ankiTags: 'ziku', ankiSetLearning: true
  };
  let s = { ...DEFAULTS, ...((await browser.storage.local.get('settings')).settings || {}) };
  // only write what changed, so the popup's site toggles are never overwritten with stale values
  // one save at a time: quick changes (dragging a slider or colour) must not overwrite each other
  let saving = Promise.resolve();
  const save = (patch) => {
    Object.assign(s, patch);
    saving = saving.catch(() => {}).then(async () => {
      const cur = (await browser.storage.local.get('settings')).settings || {};
      await browser.storage.local.set({ settings: { ...cur, ...patch } });
    });
    return saving;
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

  for (const id of ['hskSet', 'popMode', 'keyPlay','keyCompare','keyBreak','keyVerb','keyMore', 'keyEnglish', 'keySave', 'keyCopy', 'keyNext', 'keyGram', 'uiTheme', 'backup', 'learningColor', 'unknownColor', 'keyKnown', 'keyLearning', 'keyUnknown', 'keyCycle', 'keyAnki', 'keyDefine', 'keySplit', 'keyMerge', 'keyLang', 'ankiUrl', 'ankiTags']) {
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
  for (const id of ['splitKnown', 'hoverUnderline', 'showBadge', 'ankiSetLearning', 'touchPanel', 'ytSubtitlesOnly']) {
    $(id).checked = s[id];
    $(id).onchange = () => save({ [id]: $(id).checked });
  }
  // ---------- popup: tick boxes with a live preview ----------
  const L = (zh, en) => (s.uiLang === 'en' ? en : zh);
  $('ytModeLabel').textContent=L('只显示字幕','Subtitles only');
  $('ytModeHelp').textContent=L('隐藏播放器下方的字库工具栏和旁边的字幕列表，仍可在视频中查词和摘句。','Hide the ZIKU toolbar and transcript. You can still look up words and mine sentences in the video.');
  $('ytClicks').textContent=L('悬停查词，单击字幕中的词标为“学习中”。双击标为“认识”，再双击切换为“不认识”。','Hover to look up a word. Click once to mark it Learning. Double-click to mark it Known, then double-click again to mark it Unknown.');
  browser.storage.onChanged.addListener((changes,area)=>{
    if(area==='local'&&changes.settings)$('ytSubtitlesOnly').checked=!!changes.settings.newValue?.ytSubtitlesOnly;
  });
  // One list holds what the popup shows and the order it shows it in: drag a row, or use its arrows.
  const ROWS = {
    examples: ['showExamples', '例句', 'Example sentences'],
    synonyms: ['showSynonyms', '近义词', 'Synonyms'], antonyms: ['showAntonyms', '反义词', 'Antonyms'],
    colls: ['showColls', '搭配', 'Collocations'], words: ['showWords', '词组（没有搭配时显示）', 'Common words (when there are no collocations)'], phrase: ['showPhrase', '更长的词组（毫无悬念）', 'Longer phrase it belongs to (毫无悬念)'],
    word: [null, '词和读音', 'The word and its sound'], en: ['showEn', '英文释义', 'English definitions'], zh: ['showZh', '中文释义（离线词典及萌典）', 'Chinese definitions (offline + 萌典)'], note: ['showNote', '用法说明', 'Usage notes (in Chinese)']
  };
  const mk = (tag, props) => Object.assign(document.createElement(tag), props);
  for (const id of ZkRender.orderOf(s)) {
    const [tick, zh, en] = ROWS[id], li = mk('li', {}), name = L(zh, en);
    li.dataset.id = id;
    const grip = mk('span', { className: 'grip', textContent: '⠿', title: L('拖动', 'Drag') });
    const label = mk('label', {});
    const box = mk('input', { type: 'checkbox', checked: true, disabled: !tick });
    if (tick) box.id = tick; else box.title = L('这一行一直显示', 'Always shown');
    label.append(box, mk('span', { textContent: name }));
    const up = mk('button', { className: 'arrow', textContent: '↑' }), down = mk('button', { className: 'arrow', textContent: '↓' });
    up.setAttribute('aria-label', L(`${name}：上移`, `Move ${name} up`)); down.setAttribute('aria-label', L(`${name}：下移`, `Move ${name} down`));
    up.onclick = () => { if (li.previousElementSibling) { li.previousElementSibling.before(li); saveOrder(); up.focus(); } };
    down.onclick = () => { if (li.nextElementSibling) { li.nextElementSibling.after(li); saveOrder(); down.focus(); } };
    // pointer events, so dragging works with a mouse and with a finger
    grip.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      li.classList.add('drag');
      const move = (ev) => {
        // The neighbours move around the dragged row; moving the row itself would make the browser drop it.
        const mid = (x) => { const r = x.getBoundingClientRect(); return r.top + r.height / 2; };
        let moved = false, n;
        while ((n = li.nextElementSibling) && ev.clientY > mid(n)) { li.before(n); moved = true; }
        if (!moved) while ((n = li.previousElementSibling) && ev.clientY < mid(n)) { li.after(n); moved = true; }
        if (moved) saveOrder();
      };
      const end = () => { li.classList.remove('drag'); grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', end); grip.removeEventListener('pointercancel', end); };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
    });
    li.append(grip, label, up, down);
    $('order').appendChild(li);
  }
  function saveOrder() { setPop({ popOrder: [...$('order').children].map(x => x.dataset.id) }); }
  $('orderReset').onclick = () => setPop({ popOrder: [...ZkRender.ORDER] });
  for(const [id,zh,en] of [['keyPlay','朗读（Shift 切换地区）','Listen (Shift for other region)'],['keyBreak','逐字解释','Character meanings'],['keyCompare','近义词辨析','Compare usage'],['keyVerb','保存离合词','Save split verb']]){
    document.querySelector('label[for="'+id+'"]').textContent=L(zh,en);
  }
  $('openStudy').textContent=L('阅读记录、例句和发音设置','Reading, sentences & pronunciation');
  $('openIdioms').textContent=L('成语填字','Idiom Crossword');
  $('openIdioms').onclick=()=>browser.tabs.create({url:browser.runtime.getURL('idioms.html')});
  $('hoverHelp').textContent=L('悬停和 Shift 模式适用于生词和学习中的词。已认识的词请按住 Ctrl 查看。关闭后不再悬停查词。','Hover and Shift apply to unknown and learning words. Hold Ctrl over known words. Off disables all hover lookups.');
  $('openStudy').onclick=()=>browser.tabs.create({url:browser.runtime.getURL('study.html')});
  const TICKS = ['showTrad', 'showPhrase', 'showOther', 'showStatus', 'showPinyin', 'showZhuyin', 'showTw', 'showEn', 'showZh', 'showExamples', 'showNote', 'showCL', 'showColls', 'showSynonyms', 'showAntonyms', 'showWords', 'toneColors', 'colorColls', 'colorHead', 'showHints'];
  const RANGES = ['popSize', 'senseCount', 'collCount'];
  const SAMPLES = [['特殊', '这次情况特殊。'],['忙','你帮了我一个大忙。'],['剑', '他买了一把剑。'], ['控制', '他学会了控制情绪。'], ['悬念', '这场比赛毫无悬念。'], ['还', '我还没还你钱呢。'], ['垃圾', '这里不能丢垃圾。'], ['穩定', '他的情緒很穩定。']];
  const css = document.createElement('style');
  document.head.appendChild(css);
  let pv = { word: SAMPLES[0][0], sentence: SAMPLES[0][1], more: false }, pvInfo = null, pvRun = 0;
  function showPopSettings() {
    // redraw the list only when the order really differs, so a drag in progress isn't disturbed
    const want = ZkRender.orderOf(s), rows = [...$('order').children];
    if (rows.map(x => x.dataset.id).join() !== want.join()) $('order').append(...want.map(id => rows.find(x => x.dataset.id === id)));
    const all = [...$('order').children];
    all.forEach((x, i) => { x.querySelector('.arrow').disabled = i === 0; x.querySelector('.arrow:last-child').disabled = i === all.length - 1; });
    for (const id of TICKS) $(id).checked = !!s[id];
    for (const id of RANGES) { $(id).value = s[id]; $(id + 'V').textContent = s[id] + (id === 'popSize' ? ' px' : ''); }
    for (let i = 1; i <= 5; i++) $('tone' + i).value = ZkThemes.get(s).tones[i - 1];
    for (const b of $('themes').children) b.classList.toggle('on', b.dataset.t === s.popTheme);
    $('customRow').hidden = s.popTheme !== 'custom';
    for (const id of ['customBg', 'customFg', 'customWord']) $(id).value = s[id];
    $('popMode').value = s.popMode;
    $('pvNormal').classList.toggle('on', !pv.more); $('pvMore').classList.toggle('on', pv.more);
    $('langZh').classList.toggle('on', s.uiLang !== 'en'); $('langEn').classList.toggle('on', s.uiLang === 'en');
  }
  async function preview(newWord) {
    const run = ++pvRun;
    if (newWord || !pvInfo) {
      const info = await msg({ type: 'previewWord', word: pv.word, sentence: pv.sentence });
      if (run !== pvRun) return;
      pvInfo = info;
    }
    const style = await msg({ type: 'popupCss' });
    if (run !== pvRun) return;
    css.textContent = style;
    const w = pvInfo ? pvInfo.form : pv.word, i = pv.sentence.indexOf(w);
    $('pvSentence').replaceChildren(pv.sentence.slice(0, i), Object.assign(document.createElement('mark'), { textContent: w }), pv.sentence.slice(i + w.length));
    const box = document.querySelector('#pvStage #zk-tooltip');
    if (pvInfo) box.replaceChildren(ZkRender.build(pvInfo, { word: pvInfo.key, form: pvInfo.form, settings: s, status: pvInfo.status, more: pv.more, getZh: () => msg({ type: 'lookupZh', key: pvInfo.key }) }));
    else box.textContent = L('没有找到这个词', 'Word not found');
    for (const b of $('pvWords').children) b.classList.toggle('on', b.textContent === pv.word);
  }
  // every change is saved, then drawn again with the same code the pages use
  const setPop = async (patch) => { await save(patch); showPopSettings(); setTimeout(preview, 30); };
  for (const id of TICKS) $(id).onchange = () => setPop({ [id]: $(id).checked });
  for (const id of RANGES) $(id).oninput = () => setPop({ [id]: Number($(id).value) });
  for (let i = 1; i <= 5; i++) $('tone' + i).oninput = () => setPop({ ['tone' + i]: $('tone' + i).value });
  $('toneReset').onclick = () => setPop({ tone1: '', tone2: '', tone3: '', tone4: '', tone5: '' });
  for (const [id, t] of [...Object.entries(ZkThemes.LIST), ['custom', { zh: '自己选颜色…', en: 'My own colors…' }]]) {
    const b = Object.assign(document.createElement('button'), { textContent: L(t.zh, t.en) });
    b.dataset.t = id;
    if (t.bg) { b.style.background = t.bg; b.style.color = t.word; } else { b.style.background = 'transparent'; b.style.color = 'inherit'; }
    // your own colours start from the theme you were on
    b.onclick = () => { const now = ZkThemes.get(s); setPop(id === 'custom' && s.popTheme !== 'custom' ? { popTheme: id, customBg: now.bg, customFg: now.fg, customWord: now.word } : { popTheme: id }); };
    $('themes').appendChild(b);
  }
  for (const id of ['customBg', 'customFg', 'customWord']) $(id).oninput = () => setPop({ [id]: $(id).value });
  const pageTheme = () => { document.documentElement.dataset.theme = s.uiTheme; };
  $('uiTheme').addEventListener('input', () => setTimeout(pageTheme, 0));
  pageTheme();
  const every = (v) => Object.fromEntries(['showTrad', 'showPhrase', 'showOther', 'showStatus', 'showPinyin', 'showZhuyin', 'showTw', 'showEn', 'showZh', 'showExamples', 'showNote', 'showCL', 'showColls', 'showSynonyms', 'showAntonyms', 'showWords', 'showHints'].map(k => [k, v]));
  const PRESETS = {
    sound: { ...every(false), showPinyin: true, showColls: true, showWords: true, toneColors: true, colorColls: true },
    zhongwen: { ...every(false), showTrad: true, showPhrase: true, showOther: true, showPinyin: true, showEn: true, showCL: true, toneColors: true, popTheme: 'yellow', popOrder: ['phrase', 'word', 'en', 'zh', 'note', 'colls', 'words'] },
    zh: { ...every(true), showEn: false, showZhuyin: s.showZhuyin, showTw: false },
    all: every(true)
  };
  for (const b of document.querySelectorAll('[data-preset]')) b.onclick = () => setPop(PRESETS[b.dataset.preset]);
  $('pvNormal').onclick = () => { pv.more = false; showPopSettings(); preview(); };
  $('pvMore').onclick = () => { pv.more = true; showPopSettings(); preview(); };
  for (const [w, sent] of SAMPLES) $('pvWords').appendChild(Object.assign(document.createElement('button'), { textContent: w, onclick: () => { pv = { ...pv, word: w, sentence: sent }; preview(true); } }));
  $('pvTry').addEventListener('input', () => { const w = $('pvTry').value.trim(); if (/[\u3400-\u9fff]/.test(w)) { pv = { ...pv, word: w, sentence: w }; preview(true); } });
  showPopSettings();
  preview(true);

  // ---------- language of this page ----------
  // dynamic texts are redrawn after a switch by loading the page again; saved settings are untouched
  const setLang = async (l) => { if (l === (s.uiLang === 'en' ? 'en' : 'zh')) return; await save({ uiLang: l }); sessionStorage.setItem('zkScroll', String(window.scrollY)); location.reload(); };
  $('langZh').onclick = () => setLang('zh');
  $('langEn').onclick = () => setLang('en');
  ZkI18n.apply(document.body, s.uiLang);
  document.title = L('字库 设置', '字库 Settings');
  { const y = sessionStorage.getItem('zkScroll'); if (y) { sessionStorage.removeItem('zkScroll'); setTimeout(() => window.scrollTo(0, Number(y)), 50); } }

  // ---------- grammar ----------
  const G0 = { on: true, lv: { 5: false, 6: true, 7: true }, hidden: [] };
  const gram = () => ({ ...G0, ...(s.gram || {}), lv: { ...G0.lv, ...((s.gram || {}).lv || {}) }, hidden: (s.gram || {}).hidden || [] });
  function showGram() {
    const g = gram();
    $('gOn').checked = g.on; $('g5').checked = !!g.lv[5]; $('g6').checked = !!g.lv[6]; $('g7').checked = !!g.lv[7];
    $('gHidden').textContent = g.hidden.length ? String(g.hidden.length) : L('没有', 'None');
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

  // The complete catalog is separate from the manually edited lists below.
  const browserList = ZkWordList.mount($('wordDomains'), {
    lang: s.uiLang,
    tones: () => s.toneColors !== false && s.colorHead !== false && [s.tone1,s.tone2,s.tone3,s.tone4,s.tone5],
    lookup: key => msg({type:'lookup', key}),
    get: includeWords => msg({type: 'wordCatalog', includeWords}),
    async set(key, status) {
      await msg({type: 'setStatus', key, status});
      loadStats(); loadList();
    }
  });
  window.addEventListener('popstate',browserList.navigateCheck);
  browserList.navigateCheck();
  let refreshListTimer;
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !browserList.isOpen()) return;
    const settings = changes.settings;
    if (changes.words || changes.custom || changes.saved || changes.syncDoc ||
        (settings && ['splitKnown','hskSet'].some(k=>settings.oldValue?.[k]!==settings.newValue?.[k]))) {
      clearTimeout(refreshListTimer);
      refreshListTimer = setTimeout(browserList.refresh, 150);
    }
  });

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
    if (days.length < 2) { $('chartNote').textContent = L('用几天以后这里会出现“认识的词”的增长曲线。', 'After a few days, a chart of your known words appears here.'); return; }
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
    $('chartNote').textContent = L(`${days.length} 天里认识的词从 ${first} 变成 ${last}（${last - first >= 0 ? '+' : ''}${last - first}）。`, `Known words went from ${first} to ${last} in ${days.length} days (${last - first >= 0 ? '+' : ''}${last - first}).`);
  }
  loadStats();

  // ---------- anki ----------
  const FIELD_IDS = ['ankiFieldWord', 'ankiFieldPinyin', 'ankiFieldZhuyin', 'ankiFieldMeaning', 'ankiFieldSentence', 'ankiFieldCombos', 'ankiFieldSource'];
  function fillSelect(sel, values, current, blank) {
    sel.replaceChildren();
    if (blank) sel.add(new Option(blank, ''));
    for (const v of values) sel.add(new Option(v, v));
    if (current && !values.includes(current)) sel.add(new Option(current + L('（未找到）', ' (not found)'), current));
    sel.value = current || '';
  }
  async function loadFields() {
    if (!s.ankiModel) { for (const id of FIELD_IDS) fillSelect($(id), [], s[id], L('（不填）', '(leave empty)')); return; }
    let fields = [];
    try { fields = await msg({ type: 'ankiFields', model: s.ankiModel }); } catch (e) {}
    for (const id of FIELD_IDS) fillSelect($(id), fields, s[id], L('（不填）', '(leave empty)'));
  }
  async function connectAnki(ask) {
    try {
      if (ask) await msg({ type: 'ankiPermission' });
      const { decks, models } = await msg({ type: 'ankiDecks' });
      fillSelect($('ankiDeck'), decks, s.ankiDeck, L('选择牌组', 'Choose a deck'));
      fillSelect($('ankiModel'), models, s.ankiModel, L('选择笔记类型', 'Choose a note type'));
      await loadFields();
      $('ankiMsg').textContent = L('已连接', 'Connected');
    } catch (e) {
      $('ankiMsg').textContent = ask ? L('连不上：确认 Anki 开着、装了 AnkiConnect，并在弹窗里点了允许', 'Can\'t connect: check that Anki is open, AnkiConnect is installed, and you allowed access') : '';
      fillSelect($('ankiDeck'), [], s.ankiDeck, L('先连接 Anki', 'Connect Anki first'));
      fillSelect($('ankiModel'), [], s.ankiModel, L('先连接 Anki', 'Connect Anki first'));
      for (const id of FIELD_IDS) fillSelect($(id), [], s[id], L('（不填）', '(leave empty)'));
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
    let t = st.connected ? (st.ok ? L(`已连接，${when} 同步`, `Connected, synced ${when}`) : L(`已连接，但上次同步出错：${st.msg}`, `Connected, but the last sync failed: ${st.msg}`)) : (st.ok === false ? st.msg : L('未连接', 'Not connected'));
    if (st.queued) t += L(`；手机上排队等着加到 Anki 的词：${st.queued} 个`, `; words waiting on the phone for Anki: ${st.queued}`);
    $('syncMsg').textContent = t;
  }
  $('syncConnect').onclick = async () => {
    $('syncMsg').textContent = L('连接中…', 'Connecting…');
    const st = await msg({ type: 'syncConnect', token: $('syncToken').value });
    $('syncToken').value = '';
    showSync(st); loadStats(); loadList();
  };
  $('syncNow').onclick = async () => { $('syncMsg').textContent = L('同步中…', 'Syncing…'); showSync(await msg({ type: 'syncNow' })); showSync(await msg({ type: 'syncStatus' })); loadStats(); loadList(); };
  $('syncDisconnect').onclick = async () => showSync(await msg({ type: 'syncDisconnect' }));
  showSync(await msg({ type: 'syncStatus' }));

  // ---------- bulk ----------
  for (const b of document.querySelectorAll('[data-bulk]')) {
    b.onclick = async () => {
      const words = $('bulk').value.split(/[\s,，、;；|]+/).map(w => w.trim()).filter(Boolean);
      if (!words.length) return;
      const n = await msg({ type: 'setMany', words, status: Number(b.dataset.bulk) });
      $('bulkMsg').textContent = L(`已更新 ${n} 个词`, `${n} words updated`);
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
    $('listCount').textContent = L(`${shown.length} 个`, `${shown.length}`);
  }
  $('listSel').onchange = loadList;
  $('filter').oninput = render;
  $('copyList').onclick = () => navigator.clipboard.writeText(current.join('\n'));
  loadList();

  function renderCustom(c) {
    const mk = (w) => {
      const e = document.createElement('span');
      e.className = 'rm'; e.textContent = w; e.title = L('点击撤销', 'Click to undo');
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
    $('savedCount').textContent = L(list.length ? `${list.length} 个` : '还没有', list.length ? `${list.length} saved` : 'Nothing yet');
    $('savedExport').disabled = !list.length;
    $('saved').replaceChildren(...list.slice(0, 200).map(x => {
      const d = document.createElement('div'), w = document.createElement('b'), p = document.createElement('p'), rm = document.createElement('button');
      d.className = 'sv';
      w.textContent = `${x.w}  ${x.pinyin}`;
      p.append(x.before, Object.assign(document.createElement('mark'), { textContent: x.surface||x.w }), x.after);
      rm.className = 'sec'; rm.textContent = L('删除', 'Delete');
      rm.onclick = async () => renderSaved(await msg({ type: 'removeSaved', t: x.t }));
      d.append(w, p);
      if (/^https?:/.test(x.url)) { const a = document.createElement('a'); a.href = x.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = x.title || x.url; d.append(a, ' '); }
      d.append(rm);
      return d;
    }));
  }
  $('savedExport').onclick = () => {
    const h = (t) => String(t || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/[\t\n\r]+/g, ' ');
    const rows = savedRows.map(x => [h(x.w), h(x.pinyin), h(x.zhuyin), h(x.def), `${h(x.before)}<b>${h(x.surface||x.w)}</b>${h(x.after)}`, h(x.colls.join('、')), h(x.note), h(x.url)].join('\t'));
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
    try { await msg({ type: 'backupNow' }); $('bkMsg').textContent = L('已存到 下载/ziku-backups', 'Saved to Downloads/ziku-backups'); }
    catch (e) { $('bkMsg').textContent = L('备份失败', 'Backup failed'); }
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
      $('bkMsg').textContent = L(`导入了 ${n} 个词`, `${n} words imported`);
      loadList(); loadStats(); renderCustom(await msg({ type: 'getCustom' }));
    } catch (e) { $('bkMsg').textContent = L('文件格式不对', 'Wrong file format'); }
    $('importFile').value = '';
  };
  $('reset').onclick = async () => {
    if (!confirm(L('确定清空所有手动改动吗？基础 HSK 词库会保留。建议先导出备份。', 'Erase every change you made by hand? The HSK starting words stay. Export a backup first.'))) return;
    await msg({ type: 'resetWords' });
    $('bkMsg').textContent = L('已清空', 'Erased');
    loadList(); loadStats();
  };
})();
