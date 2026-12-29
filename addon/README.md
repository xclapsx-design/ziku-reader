# 字库 Zìkù 1.18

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
