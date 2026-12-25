(async () => {
  const $ = (id) => document.getElementById(id);
  {
    const r = self.ZK_RELEASE || {}, v = browser.runtime.getManifest().version;
    $('ver').textContent = `v${v}${r.title ? ' · ' + r.title : ''}${r.date ? ' · ' + r.date : ''}`;
  }
  const stats = await browser.runtime.sendMessage({ type: 'stats' });
  $('known').textContent = stats.known.toLocaleString();
  $('learning').textContent = stats.learning.toLocaleString();
  const { settings = {} } = await browser.storage.local.get('settings');
  const s = { enabled: true, disabledSites: [], keyKnown: '1', keyLearning: '2', keyUnknown: '3', keyCycle: '`',
    keyAnki: 'a', keySplit: 's', keyDefine: 'w', keyMore: 'd', keySave: 'r', keyGram: 'g', ...settings };
  for (const [id, k] of [['k1', 'keyKnown'], ['k2', 'keyLearning'], ['k3', 'keyUnknown'], ['kc', 'keyCycle'], ['ka', 'keyAnki'], ['ks', 'keySplit'], ['kw', 'keyDefine'], ['kd', 'keyMore'], ['kr', 'keySave'], ['kg', 'keyGram']]) {
    $(id).textContent = String(s[k]).toUpperCase();
  }
  const L = (zh, en) => (s.uiLang === 'en' ? en : zh);
  ZkI18n.apply(document.body, s.uiLang);
  document.documentElement.dataset.theme = s.uiTheme || 'auto';
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  let host = '';
  try { host = new URL(tab.url).hostname; } catch (e) {}
  $('host').textContent = host || L('本网站', 'this site');
  $('enabled').checked = s.enabled;
  $('site').checked = !s.disabledSites.includes(host);
  $('site').disabled = !host;
  const page = await browser.runtime.sendMessage({ type: 'pageSummary', tabId: tab.id });
  if (page.total >= 20 && s.enabled) {
    $('page').hidden = false;
    const pct = Math.floor((page.known / page.total) * 100);
    $('pct').textContent = L(`本页认识 ${pct}%`, `You know ${pct}% of this page`);
    $('pct').className = 'pct ' + (pct >= 95 ? 'g' : pct >= 85 ? 'y' : 'r');
    $('pageInfo').textContent = L(`生词 ${page.unknown} 个，学习中 ${page.learning} 个（共 ${page.total} 个词次）`, `${page.unknown} unknown, ${page.learning} learning (${page.total} words in all)`);
    if (page.unknown) { $('markAll').hidden = false; $('markAll').textContent = L(`本页 ${page.unknown} 个生词全部标成认识`, `Mark all ${page.unknown} unknown words known`); }
  }
  async function showUndo() {
    const n = await browser.runtime.sendMessage({ type: 'canUndoPageKnown', tabId: tab.id });
    $('undoAll').hidden = !n;
    if (n) { $('page').hidden = false; $('undoAll').textContent = L(`撤销（把刚才的 ${n} 个词改回生词）`, `Undo (make those ${n} words unknown again)`); }
  }
  $('markAll').onclick = async () => {
    const r = await browser.runtime.sendMessage({ type: 'markPageKnown', tabId: tab.id });
    $('markAll').hidden = true;
    $('pageInfo').textContent = L(`已把 ${r.n} 个生词标成认识`, `${r.n} words marked known`);
    const st = await browser.runtime.sendMessage({ type: 'stats' });
    $('known').textContent = st.known.toLocaleString();
    showUndo();
  };
  $('undoAll').onclick = async () => {
    const r = await browser.runtime.sendMessage({ type: 'undoPageKnown', tabId: tab.id });
    $('undoAll').hidden = true;
    $('pageInfo').textContent = L(`已撤销，${r.n} 个词改回生词`, `Undone, ${r.n} words are unknown again`);
    const st = await browser.runtime.sendMessage({ type: 'stats' });
    $('known').textContent = st.known.toLocaleString();
  };
  showUndo();
  async function save(patch) {
    const cur = (await browser.storage.local.get('settings')).settings || {};
    await browser.storage.local.set({ settings: { ...cur, ...patch } });
  }
  $('enabled').onchange = () => save({ enabled: $('enabled').checked });
  const G0 = { on: true, lv: { 5: false, 6: true, 7: true }, hidden: [] };
  $('gram').checked = { ...G0, ...(s.gram || {}) }.on;
  $('gram').onchange = async () => {
    const cur = (await browser.storage.local.get('settings')).settings || {};
    save({ gram: { ...G0, ...(cur.gram || {}), on: $('gram').checked } });
  };
  $('site').onchange = async () => {
    const cur = (await browser.storage.local.get('settings')).settings || {};
    const list = new Set(cur.disabledSites || []);
    if ($('site').checked) list.delete(host); else list.add(host);
    save({ disabledSites: [...list] });
  };
  $('videos').onclick = () => { browser.tabs.create({ url: browser.runtime.getURL('videos.html') }); window.close(); };
  $('options').onclick = () => { browser.runtime.openOptionsPage(); window.close(); };
})();
