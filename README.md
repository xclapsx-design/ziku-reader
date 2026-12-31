# 字库阅读 (phone app)

## Reading assistant and pop-up dictionary

Open a chapter or article. On a phone, tap AI and then a sentence, or long-press and drag to select a passage. On desktop, drag over the text and choose AI 解读. A single tap outside selection mode still looks up a word. Double-tapping still changes its status.

Choose 简单解释, 意思解析, 语法分析 or 英文翻译. Ask a follow-up in the bottom field. Select a name for 人物线索 or use 本章回顾 for a recap through the selection. The assistant never appends later text. It can still make mistakes or use outside knowledge. Long chapters are sampled. 逐句读 uses the local dictionary offline.

The AI connection is optional. Authorize OpenRouter and then choose an action to send a request. The reader requests only openrouter/free with zero maximum prompt and completion prices. Free capacity and model quality vary. Authorization uses PKCE and a per-session key. Disconnect in AI 设置与隐私 and revoke unwanted keys in your OpenRouter account. The reader never uses the GitHub sync credential for AI.

An explicit request sends the selected text (up to 1,600 UTF-16 units) to OpenRouter and its model provider. With 参考前文 on, regular requests include up to 600 preceding units, character lookups can use 12 preceding name matches, and recaps can use up to 12,000 preceding units from the current chapter. With vocabulary hints on, the request can include up to 24 selected terms in each learning category. Follow-ups include the last three exchanges. Changing either preference clears the conversation. 复制提问 copies a prompt locally.

Settings → 阅读 has separate switches for 近义词 and 反义词. Tap a related word for its pronunciation and meaning. Literary quotations in 更多 are collapsed by default. See addon/RELATIONS-LICENSE.txt for data credits.

Run the offline regression checks with `node tests/reading-help.cjs`.

An installable web app (PWA) for reading Chinese EPUB / TXT books with the same known / learning / unknown highlighting as the 字库 Firefox add-on, synced through a private GitHub Gist.

Host it with GitHub Pages: put these files at the root of a repository, then Settings → Pages → Deploy from branch → main / root. Open the Pages address in Chrome on the phone and choose "Install app" (or menu → Add to Home screen).

Dictionary data: CC-CEDICT (CC BY-SA 4.0), jieba word frequencies (MIT), complete-hsk-vocabulary (MIT). EPUB unzipping: fflate (MIT).

## Idiom Crossword · 成语填字

Open [Idiom Crossword](./addon/idioms.html) from the bookshelf or Firefox menu. Pick a blank, then a character from the bank. Crossings fill both idioms. Tap an unlocked tile to return it. There are 18 boards in each of three difficulty levels. Progress stays on this device. The game never edits vocabulary status.

In Firefox, hover over an unknown or learning word as usual. For a known word, hold Ctrl before or during hover. This includes YouTube subtitles. Off still disables hover lookups.

## Words by domain

Open 设置 → 领域词表 or tap 词 → 按领域浏览词表. Choose a domain, then a subdomain. Look up simplified or traditional Chinese, pinyin (with or without tones), or an English gloss. The list includes 27,913 headwords across 47 domains and 172 subdomains, plus your personal words. Each word has one status across its topics. The reader may infer that a word is familiar from its parts. Those words have a separate count. Choosing a status saves it through the regular ZIKU word tracker.

Switch between List and Grid at the top. One tap leaves the word unchanged. Double-tap to toggle between Known and Unknown. Triple-tap to mark it Learning. To look up a word without changing its status, tap the three dots in Grid or the definition in List.

[Open the grid](./?words=grid) or [browse all frequency ranges](./?words=ranges). Expand a range for its words. Green checks mean Known, blue dashes mean Learning, gray cards mean Unknown and purple dots mean Inferred. The text follows the reader’s tone color setting. Switching between simplified and traditional display keeps the same progress.

CSV includes all matches across pages. Ranks blend spoken and written word frequencies. The HSK 7–9 list is combined. Additional curated terms have no rank. See [method and checks](tools/wordlist/README.md) and [data credits](addon/WORDS-LICENSE.txt).
