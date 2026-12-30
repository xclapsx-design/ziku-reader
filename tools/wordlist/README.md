# ZIKU word catalog

One simplified dictionary headword is one record. Readings, traditional spellings and topic links share a status. No record is made by splitting another entry into characters.

Use `node tools/wordlist/check.cjs` at the repository root to exercise both the reader worker and the extension background code with isolated storage and local inputs. No installed add-on or credentials are required. The app uses the checked-in catalog, so these steps are only needed to edit or regenerate it.

## Editing

The group, domain and subdomain labels in `topics.txt` have Chinese and English forms. A subdomain line contains an ID, the two labels, explicitly included words, and English sense hints. Underscores in hints denote spaces. `review.txt` takes precedence over hints and supports cross-listing. Add missing headwords with their traditional spelling, numbered pinyin and meaning to `supplement.txt`. Try a term in both scripts after rebuilding.

Rank uses 60% normalized SUBTLEX-CH word counts and 40% normalized ZIKU jieba word counts. The first 25,000 are the highest blended scores among eligible dictionary entries. The ranked selection also includes the top 20,000 eligible headwords from each individual source, sorted by that blended score. A dash marks extra HSK or curated topic terms without a rank in that selection. A common single-character word is eligible on its own. The filter screens out rare character fragments, many proper names, and variant-only entries. Region, era, segmentation, corpus and genre affect ranks. The list does not claim a universal order.

The five featured subjects rely on explicit lists and direct gaming labels. Other words can also be classified by dictionary senses, parts of speech, and Chinese and Princeton WordNet categories and broader concepts. These are study suggestions. Multiple senses and corpus artifacts can cause misclassifications. Counts within one domain are deduplicated even when an entry appears in several subdomains.

## Rebuilding

Run `PYTHONHASHSEED=0 python3 tools/wordlist/build.py /path/to/inputs` at the repository root with Python 3.11 or newer. An optional second argument writes a plain-text audit report. Re-run the check above. Keep these source datasets outside the repository. The app never downloads them.

| Local filename | Source | Git blob at build time |
| --- | --- | --- |
| subtlex.tsv | [SUBTLEX-CH-WF](https://github.com/leonsilicon/subtlex-ch-wf/blob/main/data/SUBTLEX-CH-WF) in GB18030 | 90145d27f50f54a91144a51fa771fb6aa8400117 |
| pos.tsv | [jieba/dict.txt](https://github.com/fxsjy/jieba/blob/master/jieba/dict.txt) | fc6075f64943e1861c420db4da38063de9d8afc5 |
| cow.tsv | [Chinese Open Wordnet](https://github.com/omwn/omw-data/blob/main/wns/cow/wn-data-cmn.tab) | 66e1993d2580281e2e5b41a2a1e76173a9aa75e6 |
| data.noun | [Princeton WordNet](https://github.com/nltk/wordnet/tree/master/wn/data/wordnet-3.0) | 4575737e5b3b832f52c18842ff5e195d83deeb54 |
| data.verb | Same WordNet folder | 2044482198d66167ae5654d87c9b6ed9c00fb280 |
| data.adj | Same WordNet folder | 62eafc5a643ffb2446cc8b2884cc3134d486fbee |

See [WORDS-LICENSE.txt](../../addon/WORDS-LICENSE.txt) for data credits and licenses.
