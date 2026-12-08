// 字库 · YouTube video log helpers (pure functions, shared by yt.js and background.js, tested in node).
(function (root) {
  'use strict';

  const HAN = /[㐀-鿿豈-﫿〇]/g;
  const hanCount = (s) => (String(s).match(HAN) || []).length;

  // Pick the Chinese subtitle track to use. Returns null when the video isn't Chinese.
  // If YouTube made auto captions, their language is the spoken language, so a video whose
  // auto captions aren't Chinese is not a Chinese video even if it has Chinese subtitles.
  function pickTrack(tracks) {
    if (!Array.isArray(tracks) || !tracks.length) return null;
    const isZh = (t) => /^(zh|cmn)/i.test(t.languageCode || '');
    const asr = tracks.find(t => t.kind === 'asr');
    if (asr && !isZh(asr)) return null;
    const manual = tracks.filter(t => t.kind !== 'asr' && isZh(t));
    const rank = (t) => {
      const c = (t.languageCode || '').toLowerCase();
      return c === 'zh-hans' || c === 'zh-cn' ? 0 : c === 'zh' || c === 'zh-sg' ? 1 : c === 'zh-hant' || c === 'zh-tw' ? 2 : 3;
    };
    manual.sort((a, b) => rank(a) - rank(b));
    const pick = manual[0] || (asr && isZh(asr) ? asr : null);
    if (!pick) return null;
    return { baseUrl: pick.baseUrl || '', languageCode: pick.languageCode, kind: pick.kind === 'asr' ? 'asr' : 'manual' };
  }

  // YouTube json3 subtitles -> [[startMs, text], ...]
  function parseJson3(data) {
    const out = [];
    const events = data && Array.isArray(data.events) ? data.events : [];
    for (const ev of events) {
      if (!ev.segs) continue;
      const text = ev.segs.map(s => s.utf8 || '').join('').replace(/\s+/g, ' ').trim();
      if (!text || !hanCount(text)) continue;
      out.push([Math.round(ev.tStartMs || 0), text]);
    }
    return out;
  }

  // srv1 / srv3 XML fallback -> [[startMs, text], ...]
  function parseXml(xml) {
    const out = [];
    const dec = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n)));
    const re = /<(text|p)\b([^>]*)>([\s\S]*?)<\/\1>/g;
    let m;
    while ((m = re.exec(xml))) {
      const attrs = m[2];
      const t = /\bt="(\d+)"/.exec(attrs), st = /\bstart="([\d.]+)"/.exec(attrs);
      const ms = t ? Number(t[1]) : st ? Math.round(Number(st[1]) * 1000) : 0;
      const text = dec(m[3]).replace(/\s+/g, ' ').trim();
      if (text && hanCount(text)) out.push([ms, text]);
    }
    return out;
  }

  function parseSubs(text) {
    const s = String(text || '').trim();
    if (!s) return [];
    if (s[0] === '{') { try { return parseJson3(JSON.parse(s)); } catch (e) { return []; } }
    if (s[0] === '<') return parseXml(s);
    return [];
  }

  // Subtitle cues are often fragments. Join a very short cue with the next one, drop repeats
  // (auto captions roll and repeat), and cap the length of a joined line.
  function joinCues(lines) {
    const out = [];
    let cur = null, lastRaw = null;
    for (const [ms, text] of lines) {
      if (text === lastRaw || (cur && cur[1] === text)) continue;
      lastRaw = text;
      if (cur && hanCount(cur[1]) < 6 && !/[。！？!?]$/.test(cur[1]) && hanCount(cur[1] + text) <= 40 && ms - cur[2] < 3000) {
        cur[1] = cur[1] + (/[a-z0-9]$/i.test(cur[1]) && /^[a-z0-9]/i.test(text) ? ' ' : '') + text;
        cur[2] = ms;
        continue;
      }
      if (cur) out.push([cur[0], cur[1]]);
      cur = [ms, text, ms];
    }
    if (cur) out.push([cur[0], cur[1]]);
    return out;
  }

  // Video id from a YouTube URL (watch, shorts, youtu.be, live, embed).
  function videoIdFrom(url) {
    try {
      const u = new URL(url);
      const v = u.searchParams.get('v');
      if (v && /^[\w-]{11}$/.test(v)) return v;
      const m = /^\/(?:shorts|live|embed)\/([\w-]{11})/.exec(u.pathname);
      if (m) return m[1];
      if (/youtu\.be$/.test(u.hostname)) { const id = u.pathname.slice(1, 12); if (/^[\w-]{11}$/.test(id)) return id; }
    } catch (e) {}
    return null;
  }

  // Look through segmented lines for i+1 sentences: every word known except exactly one
  // unknown or learning word that is a real dictionary word.
  //   lines:  [{ vid, ms, text, toks: [[start, end, form, key], ...] }]
  //   status(key) -> 0 known / 1 learning / 2 unknown
  //   isWord(key) -> true if it's worth learning (in the dictionary, not only a name)
  // Returns [{ key, form, status, vid, ms, text, before, after }]
  function findIPlus(lines, status, isWord, opts = {}) {
    const minHan = opts.minHan || 5, maxHan = opts.maxHan || 40;
    const out = [];
    for (const ln of lines) {
      const n = hanCount(ln.text);
      if (n < minHan || n > maxHan || ln.toks.length < 3) continue;
      let target = null, extra = false;
      for (const t of ln.toks) {
        const st = status(t[3]);
        if (st === 0) continue;
        if (target) { extra = true; break; }
        target = t;
      }
      if (extra || !target || !isWord(target[3])) continue;
      out.push({
        key: target[3], form: target[2], status: status(target[3]), vid: ln.vid, ms: ln.ms, text: ln.text,
        before: ln.text.slice(0, target[0]), after: ln.text.slice(target[1])
      });
    }
    return out;
  }

  // How many words in a line aren't known (used to decide which lines are worth syncing).
  function unknownCount(toks, status) {
    let n = 0;
    for (const t of toks) if (status(t[3]) !== 0) n++;
    return n;
  }

  const api = { hanCount, pickTrack, parseJson3, parseXml, parseSubs, joinCues, videoIdFrom, findIPlus, unknownCount };
  root.ZkVids = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
