# 字库阅读 (phone app)

## Offline dictionary · 1.27.0

The reader, Firefox popups, subtitle cards and domain list use the same dictionary. Tap a word for the first example and choose 更多 for a second example when available. In Firefox, press D for details. The dictionary distinguishes original reading context from sample sentences and word combinations from synonyms. A missing field means no match was found in the bundled data. It does not rule out a relationship in another sense.

Lookup uses the bundled files. Expanding the reader or Firefox definition can request a supplementary entry from 萌典. Only the headword is used for that request. Ministry of Education excerpts retain their original script. See [data sources and licenses](addon/credits/SOURCES.txt). Run node tests/lexicon.cjs from the repository root to check the index and both offline lookup paths.

## Reading progress and pop-up dictionary

The green bar in the pinned header tracks the current chapter or article. It follows scrolling in either direction on desktop and mobile. The smaller 熟词 value measures vocabulary familiarity. The bookshelf continues to show overall book progress.

Tap a word to see its meaning. Double-tap to change its status.

Settings → 阅读 has separate switches for 近义词 and 反义词. Tap a related word for its pronunciation and meaning. Literary quotations in 更多 are collapsed by default. See addon/RELATIONS-LICENSE.txt and addon/credits/SOURCES.txt for data credits.

Run the offline regression checks with `node tests/reading-help.cjs`.

An installable web app (PWA) for reading Chinese EPUB / TXT books with the same known / learning / unknown highlighting as the 字库 Firefox add-on, synced through a private GitHub Gist.

Host it with GitHub Pages: put these files at the root of a repository, then Settings → Pages → Deploy from branch → main / root. Open the Pages address in Chrome on the phone and choose "Install app" (or menu → Add to Home screen).

Dictionary data: CC-CEDICT (CC BY-SA 4.0), jieba word frequencies (MIT), complete-hsk-vocabulary (MIT). EPUB unzipping: fflate (MIT).

## Idiom Crossword · 成语填字

Open [Idiom Crossword](./addon/idioms.html) from the bookshelf or Firefox menu. Pick a blank, then a character from the bank. Crossings fill both idioms. Tap an unlocked tile to return it. There are 18 boards in each of three difficulty levels. Progress stays on this device. The game never edits vocabulary status.

In Firefox, hover over an unknown or learning word as usual. For a known word, hold Ctrl before or during hover. This includes YouTube subtitles. Off still disables hover lookups.

## Words by domain

Tap 领域词表 on the bookshelf, just above 成语填字. You can also open it from 设置 → 领域词表 or 词 → 按领域浏览词表. Choose a domain, then a subdomain. Look up simplified or traditional Chinese, pinyin (with or without tones), or an English gloss. The list includes 27,913 headwords across 47 domains and 172 subdomains, plus your personal words. Each word has one status across its topics. The reader may infer that a word is familiar from its parts. Those words have a separate count. Choosing a status saves it through the regular ZIKU word tracker.

Switch between List and Grid at the top. One tap leaves the word unchanged. Double-tap to toggle between Known and Unknown. Triple-tap to mark it Learning. To look up a word without changing its status, tap the three dots in Grid or the definition in List.

Choose **Word check** (划卡认词) to open a dedicated page. Select **Unknown** or **Learning** at the top to practice one group at a time. Switching groups starts a new pass through the selected domain, topic and search filters. The list's status filter chooses the starting group. With both available and no status selected, Unknown opens first. Known and Inferred words stay out of both groups. Below the pronunciation and meaning, cards show collocations, synonyms, antonyms, examples and the Chinese definition when available.

Swipe left for **Don’t know**, up for **Learning**, or right for **Know**. On long cards, swipe up on the word to mark it Learning or scroll through the notes to read more. You can also tap the buttons or use the left, up and right arrow keys. Each choice saves immediately to ZIKU. **Previous** skips words that have left this group. Use **Words** or Back to return to your filtered list. You can also open [Unknown](./#word-check/unknown) or [Learning](./#word-check/learning) across all domains directly.

[Open the grid](./?words=grid) or [browse all frequency ranges](./?words=ranges). Expand a range for its words. Green checks mean Known, blue dashes mean Learning, gray cards mean Unknown and purple dots mean Inferred. The text follows the reader’s tone color setting. Switching between simplified and traditional display keeps the same progress.

CSV includes all matches across pages. Ranks blend spoken and written word frequencies. The HSK 7–9 list is combined. Additional curated terms have no rank. See [method and checks](tools/wordlist/README.md) and [data credits](addon/WORDS-LICENSE.txt).
