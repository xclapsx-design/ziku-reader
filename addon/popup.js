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
    keyAnki: 'a', keySplit: 's', keyDefine: 'w', ...settings };
  for (const [id, k] of [['k1', 'keyKnown'], ['k2', 'keyLearning'], ['k3', 'keyUnknown'], ['kc', 'keyCycle'], ['ka', 'keyAnki'], ['ks', 'keySplit'], ['kw', 'keyDefine']]) {
    $(id).textContent = String(s[k]).toUpperCase();
  }
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  let host = '';
  try { host = new URL(tab.url).hostname; } catch (e) {}
  $('host').textContent = host || '本网站';
  $('enabled').checked = s.enabled;
  $('site').checked = !s.disabledSites.includes(host);
  $('site').disabled = !host;
  const page = await browser.runtime.sendMessage({ type: 'pageSummary', tabId: tab.id });
  if (page.total >= 20 && s.enabled) {
    $('page').hidden = false;
    const pct = Math.floor((page.known / page.total) * 100);
    $('pct').textContent = `本页认识 ${pct}%`;
    $('pct').className = 'pct ' + (pct >= 95 ? 'g' : pct >= 85 ? 'y' : 'r');
    $('pageInfo').textContent = `生词 ${page.unknown} 个，学习中 ${page.learning} 个（共 ${page.total} 个词次）`;
  }
  async function save(patch) {
    const cur = (await browser.storage.local.get('settings')).settings || {};
    await browser.storage.local.set({ settings: { ...cur, ...patch } });
  }
  $('enabled').onchange = () => save({ enabled: $('enabled').checked });
  $('site').onchange = async () => {
    const cur = (await browser.storage.local.get('settings')).settings || {};
    const list = new Set(cur.disabledSites || []);
    if ($('site').checked) list.delete(host); else list.add(host);
    save({ disabledSites: [...list] });
  };
  $('videos').onclick = () => { browser.tabs.create({ url: browser.runtime.getURL('videos.html') }); window.close(); };
  $('options').onclick = () => { browser.runtime.openOptionsPage(); window.close(); };
})();
