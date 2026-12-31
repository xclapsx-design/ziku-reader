(async () => {
  const $ = (id) => document.getElementById(id);
  $('ver').textContent='v'+browser.runtime.getManifest().version;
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
  $('options').textContent=L('设置 / 词库管理','Settings / word list');
  $('videos').title=L('YouTube 视频 · i+1 句子','YouTube videos · i+1 sentences');
  $('shortcuts').textContent=L('快捷键','Keyboard shortcuts');
  $('extraKeys').textContent=[[s.keyPlay||'p',L('发音','Listen')],[s.keyCompare||'v',L('辨析','Compare')],[s.keyBreak||'b',L('拆字','Characters')],[s.keyVerb||'x',L('保存离合词','Save split verb')]].map(([k,t])=>k.toUpperCase()+' '+t).join(' · ');
  const openReading=()=>{browser.tabs.create({url:browser.runtime.getURL('study.html')});window.close()};
  $('study').textContent=L('阅读记录和例句','Reading & sentences');
  $('study').onclick=openReading;
  $('idioms').textContent=L('成语填字','Idiom Crossword');
  $('idioms').onclick=()=>{browser.tabs.create({url:browser.runtime.getURL('idioms.html')});window.close()};
  $('hoverHelp').textContent=L('已认识的词按住 Ctrl 悬停查词。','Hold Ctrl over a known word to see its definition.');
  $('localTitle').textContent=L('仅保存在本机 · 当前网站','On this site · stored locally');
  $('statsLabel').textContent=L('记录阅读和查词次数','Count words and lookups');
  $('mineLabel').textContent=L('自动收集生词例句','Collect sentences for unknown words');
  const enabledHere=!!host && /^https?:/.test(tab.url) && !tab.incognito;
  const savedSites=(await browser.storage.local.get('studySites')).studySites||{};
  $('statsHere').checked=!!savedSites[host]?.stats;
  $('mineHere').checked=!!savedSites[host]?.mine;
  $('studyNote').textContent=enabledHere?L('仅当前域名，保留 30 天。请勿在敏感网站开启。','This site only · 30 days. Avoid sensitive sites.'):L('请在普通网页上开启。','Available on regular web pages only.');
  for(const id of ['statsHere','mineHere']){
    $(id).disabled=!enabledHere;
    $(id).onchange=async()=>{
      const ok=await browser.runtime.sendMessage({type:'studySet',tabId:tab.id,host,stats:$('statsHere').checked,mine:$('mineHere').checked});
      if(!ok){$(id).checked=!$(id).checked;$('studyNote').textContent=L('请重新打开弹窗。','Reopen this menu and try again.')}
    };
  }
  function showMarkAll(n) {
    $('markAll').hidden = !n || !s.enabled;
    if(n) $('markAll').textContent = L(`本页 ${n} 个生词全部标成认识`, `Mark ${n} unknown ${n===1?'word':'words'} as known`);
  }
  if (page.total > 0 && s.enabled) {
    $('page').hidden = false;
    const pct = Math.floor((page.known / page.total) * 100);
    const level=L(['轻松','适合泛读','有挑战','需精读'],['Comfortable','Productive','Challenging','Intensive'])[page.level];
    $('pct').textContent=pct+'% · '+level;
    $('pct').className = 'pct ' + (pct >= 95 ? 'g' : pct >= 90 ? 'y' : 'r');
    if(page.top?.length){
      $('impact').hidden=false;
      $('impactTitle').textContent=L('学会这 '+page.top.length+' 个词','Learn '+page.top.length+(page.top.length===1?' word':' words'))+' · +'+page.gain.toFixed(1)+L(' 个百分点',' pts');
      for(const {key,n,py,meaning} of page.top){
        const row=document.createElement('div');
        const label=document.createElement('b');label.textContent=key+'  ×'+n;
        row.append(label,'  '+py+' · '+meaning);$('focusWords').append(row);
      }
    }
    $('pageInfo').textContent = L(`生词 ${page.unknown} 个，学习中 ${page.learning} 个（共 ${page.total} 个词次）`, `${page.unknown} unknown · ${page.learning} learning · ${page.total.toLocaleString()} total`);
    showMarkAll(page.unknown);
  }
  async function showUndo() {
    const n = await browser.runtime.sendMessage({ type: 'canUndoPageKnown', tabId: tab.id });
    $('undoAll').hidden = !n;
    if (n) { $('page').hidden = false; $('undoAll').textContent = L(`撤销（把刚才的 ${n} 个词改回生词）`, `Undo · Restore ${n} unknown ${n===1?'word':'words'}`); }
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
    if (r.n) showMarkAll(page.unknown || r.n);
    $('pageInfo').textContent = L(`已撤销，${r.n} 个词改回生词`, `Undone, ${r.n} words are unknown again`);
    const st = await browser.runtime.sendMessage({ type: 'stats' });
    $('known').textContent = st.known.toLocaleString();
  };
  showUndo();
  async function save(patch) {
    const cur = (await browser.storage.local.get('settings')).settings || {};
    await browser.storage.local.set({ settings: { ...cur, ...patch } });
  }
  if(/(^|\.)youtube\.com$/i.test(host)){
    $('ytQuick').hidden=false;
    $('ytModeLabel').textContent=L('YouTube 只显示字幕','YouTube · Subtitles only');
    $('clickHint').textContent=L('视频字幕：单击标为学习中，双击在认识和不认识之间切换。','In video subtitles, click for Learning. Double-click to switch between Known and Unknown.');
    $('ytSubtitlesOnly').checked=!!s.ytSubtitlesOnly;
    $('ytSubtitlesOnly').onchange=()=>save({ytSubtitlesOnly:$('ytSubtitlesOnly').checked});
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
