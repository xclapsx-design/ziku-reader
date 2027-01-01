# 字库 Zìkù 1.27.0

## 离线词典

悬停时可直接查看中文释义和第一条例句。按 D 查看第二条例句和更多释义。在设置中可单独调整中文释义和例句的开关及显示顺序。已有的显示偏好会保留。视频字幕、领域词表和手机阅读共用同一份离线词典。

“原文”是你正在读的句子。没有独立例句时，原文仍会单独标明。展开时的“暂未收录”指当前词库没有这一项。有些名词没有常用反义词。台湾教育部的辞典内容保留原有字形，旧文引用默认收起。词典资料与授权见 [来源](credits/SOURCES.txt)。

## 近义词、反义词与现代例句

在设置的弹窗顺序列表里，可以单独开关或拖动“近义词”和“反义词”。点击一个词会打开下一层释义，按 Esc 返回。词义相近不代表在每句话里都能互换。没有匹配时隐藏该行。词对来自本地词表，不需要联网，也不会改变词汇状态。资料来源见 RELATIONS-LICENSE.txt 及 credits/SOURCES.txt。

打开中文释义后，优先显示现代解释。按 D 展开详情，有旧文引用时可手动展开“古文例句”。“打量”和“大量”分别提供口语解释和例句。

## 成语填字和悬停查词

点击字库菜单或设置顶部的“成语填字”。每种难度共 18 关。点选空格后，从下方选字。横竖成语共用交叉处的字，答对后整条变绿。再点未锁定的字可将其退回。游戏不修改词汇状态。

默认悬停只显示生词和学习中的词。要查已认识的词，请把鼠标放在词上并按住 Ctrl。网页和 YouTube 字幕都支持此操作。

## 领域词表

在设置顶部打开“领域词表”，选择领域，再选子领域。可搜简体、繁体、拼音或英文释义。词表收录 27,913 个完整词条，分为 47 个领域和 172 个子领域，也会显示你另加的词。同一词的繁简写法和各个分类共用学习状态。仅因认识组成部分而被推断认识的词单独统计。选“网格”可按每千词一组展开。单击词语不改变状态，双击切换认识与不认识，三击标为学习中。点网格右下角的“…”或列表里的释义查看详情。CSV 导出全部筛选结果。原有的“我的词表”和备份功能不变。

## Words by domain

In Settings choose Words by domain, then a subject and a subtopic. Search Chinese, pinyin or English. Grid groups the frequency list into ranges of 1,000 words. One tap leaves a word unchanged. Double-tap to toggle Known and Unknown. Triple-tap to mark it Learning. Click the ellipsis on a tile or the definition in List to see more details without marking the word. Changing a status updates the same word everywhere. Inferred means the reader recognized its parts, and is counted separately from Known. The CSV button exports the current selection across pages.

Ranks combine SUBTLEX-CH and jieba word frequencies. A dash marks additions outside the ranked selection. Categorization is partly automated. A word’s best topic can depend on context. See WORDS-LICENSE.txt for credits.

## YouTube 字幕阅读

在字库设置的 YouTube 视频部分开启“只显示字幕”，即可隐藏视频外的字库工具栏和字幕列表。在 YouTube 网站上也可以点浏览器工具栏中的字库图标，随时切换。悬停查词，单击字幕中的词标为学习中，双击标为认识，再双击标为不认识。

在 YouTube 视频页上，有中文字幕时，播放器下方会出现字库工具栏。可按句回放、循环、自动暂停或显示拼音。悬停查词，点击固定词卡。点 Mine 保存词语、例句和时间链接，点 Mine sentence 单独收藏整句。词卡里的省略号可以展开释义和 Anki 按钮。点击书本图标打开阅读模式，按 Esc 返回。点击工具栏上的 ZIKU 可以关闭或重新开启字幕。

## YouTube subtitle reader

Open a video on youtube.com/watch. On videos with a Chinese track, the reader adds clickable captions to the existing player, study controls below it, and a transcript beside it or underneath. Click the ZIKU wordmark to hide or restore the reader. Your global and per-site switches also apply.

- In ZIKU settings under YouTube, turn on Subtitles only to hide the toolbar and transcript. You can also toggle it in the extension menu on YouTube. The in-video dictionary and mining tools remain available. Turn it off to restore the previous transcript layout.
- Hover over an unknown or learning subtitle word to pause and look it up. Hold Ctrl for known words. A single click on a word in the video marks it Learning. A double-click changes an Unknown or Learning word to Known, or a Known word to Unknown. Clicking in the transcript still just opens the dictionary. Explore collocations and use Escape to step back. Known and Track update your existing vocabulary. Ignore suppresses automatic lookups in the YouTube reader.
- Mine or R saves a word and the sentence with its YouTube timestamp. Mine sentence or the bookmark saves the entire line without adding a vocabulary entry. Mined lists the saved lines for this video. The full list and TSV export are in ZIKU settings. The word card’s details menu includes Add to Anki for a configured AnkiConnect deck.
- Use the arrow and replay buttons to revisit a line. Loop and Auto-pause use the timings supplied by YouTube. The book button expands the transcript for reading on the same page. English is available when an English track can be loaded and matched to the Chinese lines.
- When full timings are unavailable, turn on the Chinese CC track in YouTube or press Use Chinese CC. The reader can collect visible lines during playback. In this mode, the transcript covers encountered captions only and timing is approximate. Text burned into the picture is unavailable.
- The reader uses the current video’s YouTube caption tracks. It does not send subtitles to a translation service. Existing watching and reading preferences remain in effect.

## 逐层查词

把鼠标移进词典，悬停在搭配或词组上就能继续查词，也可以直接点击。按 Esc 或点击左上角的上一个词返回，点击 × 或移出所有词卡即可关闭。没有整条释义时，词典会尽量显示各部分的意思。“相关词”会标明下一组搭配属于哪个词。

## Follow a collocation

Move from the highlighted word into its card. Pause on a phrase under Used with or Words, or click it to open immediately. You can keep going, for example 特殊 → 特殊情况 → 情况 → 了解情况. Use Esc to step back or select the previous word at the top of a card. Move away or click × to close the stack. Keyboard users can Tab to a phrase and press Enter or Space.

If the dictionary lacks a single translation, the card can show meanings of the individual words joined with +. Explore names the word behind the next suggestions. The deepest card receives shortcuts such as D for more, P for pronunciation and R to save the selected expression on its own.

## 常用搭配

悬停时，“搭配”会优先显示原文中出现的组合。默认显示四条，按 D 展开。可在设置里调整数量或关闭搭配。短语和固定句式沿用声调配色，繁体页面会显示繁体。数据随扩展安装，无需联网。词频因地区、语境而异。

## Common collocations

The first 5,000 rows of collocations.tsv are a frozen frequency-based study list. All entries in that set and in both bundled HSK lists have at least three distinct phrases. Each line has the simplified lookup key followed by tab-separated examples in display order. The text under the pointer takes priority. The list includes common compounds and sentence frames for single characters and grammar words. Press D to expand a lookup. The default preview shows up to four items. The collocation setting and tone palette still apply.

The core list combines written pair frequencies, conversational frequency, jieba word frequency and HSK membership. Ties and topic balance depend on the sample. Frequency, association strength, multiple surrounding contexts and independent usage checks influenced selection. Editorial examples supply common everyday combinations where news text or sparse counts were misleading. Rows are suggestions, not universal frequency rankings. Extra entries outside the study lists can have fewer than three suggestions.

Data credits for the offline phrase list

- Derived and edited from [APDPlat word](https://github.com/ysc/word) by 杨尚川, using word-pair and three-word counts from bigram.txt and trigram.txt under src/main/resources. Distributed with the Apache License 2.0 in Apache-2.0.txt. Changes include filtering, ranking, new examples and merging with the original Zìkù usage notes.
- [jieba](https://github.com/fxsjy/jieba) by Sun Junyi (MIT) for parts of speech and frequency. [Ansj](https://github.com/NLPchina/ansj_seg) and [Rime Ice](https://github.com/iDvel/rime-ice) as independent occurrence checks.
- Sentence frequency checks from [Tatoeba contributors](https://tatoeba.org/) via [Chinese Example Sentences](https://github.com/krmanik/Chinese-Example-Sentences) (CC BY 2.0 FR). Only aggregate counts were used. Source sentences are not included.

## 1.18 使用说明

悬停时按 V 对比近义词和例句，B 看单字含义，Esc 返回词典。未收录辨析的词会列出相关词。词义提示和离合词匹配依据本地词典和常见用法规则，可能有遗漏。遇到“帮了我一个大忙”等离合词时按 X 保存原词及原句。汉字和拼音默认按声调上色，可在设置中修改。

按 P 播放发音，Shift+P 切换到另一个地区。默认使用台湾普通话，可在“阅读记录”中切换。真人录音默认关闭，开启后按键才会向相应服务请求词语录音。没有录音时尝试使用设备上的普通话语音。

在扩展菜单中按网站单独开启词频统计和例句采集。只统计前台页面中停留可见的词语，次数为估算值。阅读记录保留最近 30 天，最多保存 300 条候选例句。请避免在敏感页面启用。可在阅读记录中关闭网站、清除数据、查看今日、7 天或 30 天的趋势，并选择例句导出到 Anki。

## Reading and pronunciation

Hover and press V for comparisons, B for character meanings, X to save a recognized separable verb, and Esc to return. P plays the preferred region and Shift+P plays the other region. Usage comparisons are curated for selected groups. Other words show related vocabulary. Context hints and the 24 separable verb patterns are rule-based.

Reading counts and sentence collection are separate opt-ins for each hostname. The journal ignores private tabs and frames. Visible occurrences are estimates. It stores 30 days of local counts and up to 300 sentence candidates outside backups and sync. Marking vocabulary known contributes to growth when counting is enabled. Review selected sentences before exporting a TSV or sending them to your configured AnkiConnect deck. Avoid enabling collection on sensitive sites.

Online audio is off by default. If enabled, playback requests send the word to [Moedict](https://www.moedict.tw/) for Taiwan recordings or [Yue Tan's audio-cmn collection](https://github.com/hugolpz/audio-cmn) via GitHub for Mainland recordings. Availability and regional voice support vary. Playback falls back to a local device voice.

## 简介

Firefox 扩展（需要 Firefox 140 或更新版本）。自动给网页上的中文分词，按你掌握的程度上色：认识的词没有颜色，学习中是黄色，不认识是红色（默认透明度 50%）。

网页把一个词的汉字分开上色时，鼠标移到其中任意一个字上也能查看整词。真实空格、标点和换行标签仍然分隔词语。

## 快捷键（鼠标放在词上）

双击一个词，在“认识”和“不认识”之间切换。学习中的词保持不变。

1 认识　2 学习中　3 不认识　` 循环切换
A 加到 Anki（词、拼音、注音、释义、网页原句、常见词组）
S 把这个词拆开（分词切错时用）
选中几个字再按 W：把它们合成一个词（比如“蚌埠住了”）
鼠标放在词上：弹出词典。设置页可以勾选要显示的内容、拖动改变顺序、换颜色和大小，右边有实时预览；设置页有中文和英文
D 更多（全部意思、用法说明、量词、台湾读音）　E 中文模式下显示英文　N 下一个词　C 复制
R 存下这个词、原句、搭配和网页链接，并设为学习中（在设置页导出给 Anki）
G 看这句话的语法解释（不会自己弹出）　Shift+G 或 Alt+Shift+G：开关语法下划线
Shift+4：把本页所有生词（红色）标成认识（工具栏图标里也有这个按钮，可以撤销）
Alt+Shift+Z：打开 / 关闭所有高亮

工具栏图标上的百分比是本页认识的词占多少。绿色 95% 以上，黄色 85% 到 95%，红色 85% 以下。

## YouTube 视频和 i+1 句子

在 YouTube 上看满 20 秒的视频会自动记下来（标题、频道、看了多久）。如果视频有中文字幕（人工或自动字幕，不用打开 CC），字库会在后台读字幕，挑出只有一个生词或学习中词的句子。点工具栏图标 →“YouTube 视频 · i+1 句子”查看，可以按词、按视频、按日期排，每句都能跳回视频那一秒，也能直接加到 Anki。连接了同步的话，电脑和手机上的视频记录会合在一起。字幕压在画面上的视频读不到。

## Anki

需要 Anki 开着，并装了 AnkiConnect 插件（代码 2055492159）。在设置页点“连接 Anki”，Anki 弹窗问是否允许时选允许，然后选牌组、笔记类型，再把词语、拼音、原句等对应到你的字段。

## 同步（手机阅读 App）

设置页“同步”一栏粘贴一个 GitHub 令牌（github.com/settings/tokens → Generate new token (classic) → 只勾选 gist）。手机上的“字库阅读”里粘贴同一个令牌。两边每分钟自动同步一次，改了词几秒后就会上传。手机上点“加到 Anki”的词会排队，等电脑上 Firefox 和 Anki 都开着时自动加进去。

## 安装和更新

永久安装：去 https://addons.mozilla.org/developers/ 用 Firefox 账号上传 ziku.xpi，分发方式选“在我自己的设备上分发”（On your own），自动签名后下载，拖进 Firefox 安装。

更新：每个新版本也一样上传签名，然后直接装在旧版本上面。词库会保留。不要先卸载，卸载会删掉词库。

## 数据和备份

词库存在浏览器本地。默认每周自动备份一次（只在有变化时）到“下载/ziku-backups”文件夹。设置页可以导出完整词表 CSV（每个词和它的状态，含 HSK 基础词），以后任何程序都能读，也可以直接上传给 Claude。导入 JSON 备份会和现有词库合并。

词典数据：CC-CEDICT（CC BY-SA 4.0）、jieba 词频（MIT）、complete-hsk-vocabulary（MIT）。

## Updates

The add-on lives in `addon/` of this repository. Raising `version` in `addon/manifest.json` and pushing makes the GitHub Action sign it with Mozilla, attach the signed `.xpi` to a release, and update `addon-updates.json` (served by GitHub Pages). Installed copies point at that file through `update_url`, so Firefox picks up new versions by itself. The dictionary files are shared with the phone app at the repository root and copied in during the build.

Chinese-Chinese definitions come from 萌典 (moedict.tw), which serves the Ministry of Education's 重編國語辭典修訂本 (CC BY-ND 3.0 TW).
