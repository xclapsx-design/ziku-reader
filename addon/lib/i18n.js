// English for the settings page and the toolbar menu. The pages are written in Chinese; every text
// node, placeholder and title is swapped through this table, so switching back needs no reload.
(function (root) {
  'use strict';
  const EN = {
    '字库 设置': '字库 Settings', '改动会自动保存，所有打开的网页马上生效。': 'Changes save by themselves and apply to every open page right away.',
    '弹窗': 'Popup', '勾选你想看到的内容，右边马上能看到效果。按 D 可以临时看全部。': 'Tick what you want to see. The preview updates right away. On a page, D shows everything for a moment.',
    '一键设置': 'Quick setups', '只看读音和搭配': 'Sound + collocations only', '像 Zhongwen': 'Like Zhongwen', '中文释义': 'Chinese definitions', '全部显示': 'Show everything',
    '词': 'Word', '繁体 / 简体另一种写法': 'Traditional form next to simplified', '更长的词组（毫无悬念）': 'Longer phrase it belongs to (毫无悬念)', '其他读音（还 hái / huán）': 'Other readings (还 hái / huán)', '认识 / 学习中 / 不认识': 'Known / Learning / Unknown',
    '读音': 'Pronunciation', '拼音': 'Pinyin', '注音符号': 'Zhuyin (注音符號)', '台湾读音': 'Taiwan reading',
    '释义': 'Definitions', '英文释义': 'English definitions', '中文释义（Claude 解释 + 萌典）': 'Chinese definitions (Claude notes + 萌典)', '用法说明': 'Usage notes (in Chinese)', '量词（CL）': 'Measure words (CL)',
    '搭配和词组': 'Collocations and words', '搭配': 'Collocations', '词组（没有搭配时显示）': 'Common words (when there are no collocations)',
    '声调颜色': 'Tone colors', '拼音和注音上色': 'Color pinyin and zhuyin', '搭配和词组的字上色': 'Color the characters in collocations and words', '词本身的字上色': 'Color the characters of the word itself',
    '一声': '1st', '二声': '2nd', '三声': '3rd', '四声': '4th', '轻声': 'Neutral', '恢复 Learn Tones 的颜色': 'Reset to Learn Tones colors',
    '内容和顺序': 'What shows, and in what order', '拖动一行，或者用箭头，改变从上到下的顺序。': 'Drag a row, or use the arrows, to change the order from top to bottom.', '恢复默认顺序': 'Reset order', '细节': 'Details',
    '主题': 'Theme', '背景': 'Background', '文字': 'Text', '词的颜色': 'Word', '设置页的颜色': 'Settings page colors', '跟随系统': 'Same as system', '浅色': 'Light', '深色': 'Dark',
    '样子': 'Look', '字的大小': 'Text size', '最多几个释义': 'Most definitions', '最多几个搭配': 'Most collocations', '底部显示快捷键': 'Show key hints at the bottom',
    '什么时候显示': 'When it shows', '鼠标悬停就显示': 'When the mouse is on a word', '按住 Shift 时显示': 'Only while holding Shift', '关闭': 'Off',
    '预览': 'Preview', '试一个词': 'Try a word', '按 D 之后': 'After pressing D', '平时': 'Normal',
    '进度': 'Progress', '认识的词': 'Known words', '学习中': 'Learning', 'HSK以外新认识的': 'Known beyond HSK',
    'YouTube 视频': 'YouTube videos', '字库会记下你在 YouTube 上看的中文视频，在后台读中文字幕，再挑出只有一个生词的 i+1 句子。': '字库 logs the Chinese videos you watch on YouTube, reads their Chinese subtitles in the background, and picks out i+1 sentences with a single new word.',
    '打开 i+1 句子': 'Open i+1 sentences', '看过的视频': 'Watched videos',
    '基础词库（默认算“认识”的词）': 'Starting words (count as known)', '词表': 'Word list', 'HSK 2.0 + HSK 3.0 一到六级（约7400词，推荐）': 'HSK 2.0 + HSK 3.0, levels 1–6 (about 7,400 words, recommended)', '只用 HSK 2.0 一到六级（约5000词）': 'HSK 2.0 only, levels 1–6 (about 5,000 words)', '只用 HSK 3.0 一到六级（约5400词）': 'HSK 3.0 only, levels 1–6 (about 5,400 words)', '不预设，全部从零开始': 'None, start from zero',
    '拆分复合词': 'Compounds', '词表外的词如果能拆成认识的词（这个＝这＋个，看起来＝看＋起来），就默认算认识（还是当一个完整的词显示和查词）': 'A word outside the list counts as known if it splits into known words (这个 = 这 + 个). It still shows and looks up as one word.',
    'HSK 2.0 词表里很多常用单字只以词组形式出现（比如有“打篮球”没有“打”），所以默认两个词表一起用。': 'The HSK 2.0 list often has a common character only inside a longer word (打篮球 but not 打), so both lists are used together by default.',
    '颜色和显示': 'Highlights', '不认识': 'Unknown', '透明度': 'Opacity', '悬停下划线': 'Hover underline', '鼠标放在词上时显示下划线': 'Underline the word under the mouse', '理解率': 'Comprehension', '在工具栏图标上显示本页认识百分比': 'Show how much of the page you know on the toolbar icon',
    '手机': 'Phone', '在手机版 Firefox 上长按一个词，打开“认识 / 学习中 / 不认识”面板': 'In Firefox for Android, press and hold a word to open the Known / Learning / Unknown panel',
    '语法（句型雷达）': 'Grammar (句型雷达)', '标出语法': 'Grammar lines', '在网页上给语法结构画紫色下划线（虚线 = HSK 5/6，实线 = HSK 7–9），也可以按 Shift+G 或 Alt+Shift+G 开关': 'Underline grammar patterns in purple (dashed = HSK 5/6, solid = HSK 7–9). Shift+G or Alt+Shift+G also switches this.',
    '级别': 'Levels', '看语法解释': 'Explain grammar', '鼠标放在句子上按这个键才显示，不会自己弹出来。下划线关着也能用': 'Shows only when you press this key on a sentence, never by itself. Works with the lines off too.', '不再标的语法': 'Hidden patterns', '全部恢复': 'Restore all', '没有': 'None',
    '快捷键（鼠标放在词上时按）': 'Keys (with the mouse on a word)', '设为认识': 'Mark known', '设为学习中': 'Mark learning', '设为不认识': 'Mark unknown', '循环切换': 'Cycle status', '弹窗：更多': 'Popup: more', '弹窗：显示英文': 'Popup: show English', '存词和句子': 'Save word + sentence', '复制词条': 'Copy entry', '看下一个词': 'Next word', '加到 Anki': 'Add to Anki', '把词拆开': 'Split word', '和后一个词合并': 'Join with next word', '切换中/英释义': 'Switch definition language', '选中的字合成一个词': 'Make selection one word',
    '在输入框里打字时快捷键不会触发。开关高亮默认是 Alt+Shift+Z，可以在 about:addons → 齿轮 → 管理扩展快捷键 里改。': 'Keys do nothing while you type in a text box. Alt+Shift+Z switches highlights; change it in about:addons → gear → Manage Extension Shortcuts.',
    '需要电脑上开着 Anki，并装了 AnkiConnect 插件（插件代码 2055492159）。第一次点“连接”时 Anki 会弹窗问是否允许，选允许。': 'Needs Anki open on this computer with the AnkiConnect add-on (code 2055492159). The first time you connect, Anki asks for permission: allow it.',
    '连接 Anki': 'Connect Anki', '牌组': 'Deck', '笔记类型': 'Note type', '词语 → 字段': 'Word → field', '拼音 → 字段': 'Pinyin → field', '注音 → 字段': 'Zhuyin → field', '英文释义 → 字段': 'English → field', '网页原句 → 字段': 'Sentence → field', '常见词组 → 字段': 'Collocations → field', '网页链接 → 字段': 'Page link → field', '标签': 'Tags', '状态': 'Status', '加到 Anki 的生词自动设为“学习中”': 'Mark new words added to Anki as Learning',
    '选择牌组': 'Choose a deck', '选择笔记类型': 'Choose a note type', '先连接 Anki': 'Connect Anki first', '（不填）': '(leave empty)',
    '同步（手机阅读 App）': 'Sync (phone reading app)', '用一个私密的 GitHub Gist 在电脑和手机之间同步词库。到 github.com/settings/tokens 生成一个 classic 令牌，只勾选 gist 权限，粘贴到下面。手机 App 里粘贴同一个令牌，两边就会自动找到同一个 Gist。手机上点“加到 Anki”的词，会在电脑开着 Firefox 和 Anki 时自动加进去。': 'Your words sync between computer and phone through a private GitHub Gist. Create a classic token at github.com/settings/tokens with only the gist permission and paste it below. Paste the same token in the phone app and both find the same Gist. Words you add to Anki on the phone go in when Firefox and Anki are open on the computer.',
    '连接': 'Connect', '立即同步': 'Sync now', '断开': 'Disconnect',
    '批量设置': 'Bulk edit', '粘贴词语（换行、空格、逗号分开都行，繁简都可以），比如从 Anki 或 Pleco 导出的词表。词典里没有的词也会被当成一个完整的词。': 'Paste words separated by lines, spaces or commas, simplified or traditional, such as an Anki or Pleco export. Words missing from the dictionary are kept whole too.', '全部设为认识': 'Mark all known', '全部设为学习中': 'Mark all learning', '全部设为不认识': 'Mark all unknown',
    '我的词表': 'My words', '自己加的认识词': 'Known words I added', '手动设为不认识的词': 'Words I marked unknown', '搜索': 'Search', '复制列表': 'Copy list',
    '存下来的词和句子': 'Saved words and sentences', '网页上把鼠标放在词上按 R，就会存下这个词、那句话、搭配和网页链接，并设为“学习中”。可以导出成 Anki 能直接导入的文件。': 'On a page, press R with the mouse on a word to save it with its sentence, collocations and link, and mark it Learning. The export file imports straight into Anki.', '导出给 Anki（TSV）': 'Export for Anki (TSV)', '删除': 'Delete',
    '分词修正': 'Word splitting fixes', '网页上选中几个字按 W 合成一个词，鼠标放在词上按 S 拆开。点下面的词可以撤销。': 'On a page, select characters and press W to make them one word, or press S on a word to split it. Click a word below to undo.', '合成的词': 'Joined words', '拆开的词': 'Split words',
    '备份和导出': 'Backup and export', '词库存在浏览器本地，更新扩展不会丢，但卸载会丢。自动备份会存到“下载”文件夹里的 ziku-backups 文件夹，只在词库有变化时才存。CSV 包含每个词和它的状态（含 HSK 基础词），任何程序都能读。': 'Your words are stored in this browser. Updating keeps them; removing the add-on deletes them. Automatic backups go to the ziku-backups folder in Downloads, only when something changed. The CSV has every word with its status, including the HSK words.',
    '自动备份': 'Automatic backup', '每周': 'Weekly', '每天': 'Daily', '立即备份': 'Back up now', '导出 JSON': 'Export JSON', '导出完整词表 CSV': 'Export all words (CSV)', '导入备份（合并）': 'Import backup (merge)', '清空我的所有改动': 'Erase all my changes',
    '词典数据：CC-CEDICT（CC BY-SA 4.0）、jieba 词频（MIT）、complete-hsk-vocabulary（MIT）。': 'Dictionary data: CC-CEDICT (CC BY-SA 4.0), jieba word frequencies (MIT), complete-hsk-vocabulary (MIT).',
    // toolbar menu
    '双击一个词，在“认识”和“不认识”之间切换。学习中的词保持不变。': 'Double-click a word to switch between Known and Unknown. Words marked Learning stay unchanged.',
    '全局开启': 'On everywhere', '在': 'On for', '开启': '', '本网站': 'this site', '语法下划线': 'Grammar lines', '（': '(', '看解释）': 'explains)', '鼠标放在词上：': 'With the mouse on a word: ', '更多': 'more', '认识': 'known', '循环': 'cycle', '加到Anki': 'Anki', '拆开。选中几个字按': 'split. Select characters and press', '合成一个词。': 'to join them.', '把本页所有生词标成认识。': 'marks every unknown word on the page known.', 'YouTube 视频 · i+1 句子': 'YouTube videos · i+1 sentences', '设置 / 词库管理': 'Settings / word list'
  };
  const orig = new WeakMap();
  const swap = (raw, lang) => {
    const key = raw.trim();
    if (lang !== 'en' || EN[key] === undefined) return raw;
    return raw.replace(key, () => EN[key]);
  };
  function apply(rootEl, lang) {
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
    const w = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (n.parentElement.closest('script,style,[data-raw]')) continue;
      if (!orig.has(n)) { if (!/[\u4e00-\u9fff（]/.test(n.data)) continue; orig.set(n, n.data); }
      n.data = swap(orig.get(n), lang);
    }
    for (const e of rootEl.querySelectorAll('[placeholder]')) {
      if (!e.dataset.ph) e.dataset.ph = e.placeholder;
      e.placeholder = swap(e.dataset.ph, lang);
    }
  }
  root.ZkI18n = { apply, EN };
})(typeof self !== 'undefined' ? self : globalThis);
