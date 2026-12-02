// Chinese word segmenter: jieba-style DAG + max log-probability route.
// Works on simplified and traditional text (traditional forms map to a simplified key).
(function (root) {
  'use strict';

  const HAN_RUN = /[㐀-鿿豈-﫿〇\u{20000}-\u{3134f}]+/gu;

  class Segmenter {
    constructor(segTsv) {
      this.logp = new Map();   // form -> log probability
      this.simpOf = new Map(); // traditional form -> simplified key
      this.maxLen = 1;
      let total = 0;
      const rows = [];
      for (const line of segTsv.split('\n')) {
        if (!line) continue;
        const parts = line.split('\t');
        const f = Number(parts[1]) || 1;
        total += f;
        rows.push([parts[0], f, parts[2]]);
      }
      const logTotal = Math.log(total);
      this.logTotal = logTotal;
      for (const [w, f, s] of rows) {
        this.logp.set(w, Math.log(f) - logTotal);
        if (s) this.simpOf.set(w, s);
        if (w.length > this.maxLen) this.maxLen = w.length;
      }
      this.maxLen = Math.min(this.maxLen, 16);
      this.minLogp = Math.log(1) - logTotal; // unknown single character
    }

    // Add a user word (e.g. slang missing from the dictionary) so it segments as one unit.
    addWord(form, key, freq = 2000) {
      if (this.logp.has(form)) return;
      this.logp.set(form, Math.log(freq) - this.logTotal);
      if (key && key !== form) this.simpOf.set(form, key);
      if (form.length > this.maxLen && form.length <= 16) this.maxLen = form.length;
    }

    // Force a word to segment as one unit (user said "this is a word").
    boost(form, key, freq = 50000) {
      this.logp.set(form, Math.log(freq) - this.logTotal);
      if (key && key !== form) this.simpOf.set(form, key);
      if (form.length > this.maxLen && form.length <= 16) this.maxLen = form.length;
    }

    // Remove a multi-character word so it splits into smaller pieces.
    remove(form) {
      if (form.length > 1) this.logp.delete(form);
    }

    // Simplified key for a word missing from the dictionary, converting character by character.
    keyForNewWord(form) {
      return [...form].map(ch => this.keyOf(ch)).join('');
    }

    keyOf(form) {
      return this.simpOf.get(form) || form;
    }

    has(form) {
      return this.logp.has(form);
    }

    // Segment a run of Han characters. Returns [[start, end], ...] relative to the run.
    segmentRun(s) {
      const n = s.length;
      const route = new Float64Array(n + 1);
      const next = new Int32Array(n + 1);
      route[n] = 0;
      for (let i = n - 1; i >= 0; i--) {
        const c = s.charCodeAt(i);
        if (c >= 0xdc00 && c <= 0xdfff) { route[i] = -Infinity; next[i] = i + 1; continue; }
        const step = (c >= 0xd800 && c <= 0xdbff) ? 2 : 1;
        let best = -Infinity, bj = Math.min(n, i + step);
        const lim = Math.min(this.maxLen, n - i);
        for (let L = step; L <= lim; L++) {
          const w = s.substr(i, L);
          let lp = this.logp.get(w);
          if (lp === undefined) {
            if (L !== step) continue;
            lp = this.minLogp;
          }
          const v = lp + route[i + L];
          if (v > best) { best = v; bj = i + L; }
        }
        route[i] = best;
        next[i] = bj;
      }
      const out = [];
      let i = 0;
      while (i < n) { const j = next[i]; out.push([i, j]); i = j; }
      return out;
    }

    // Segment arbitrary text. Returns [[start, end, form, key], ...] for Han words only.
    segment(text) {
      const out = [];
      HAN_RUN.lastIndex = 0;
      let m;
      while ((m = HAN_RUN.exec(text))) {
        const base = m.index;
        for (const [a, b] of this.segmentRun(m[0])) {
          const form = m[0].slice(a, b);
          out.push([base + a, base + b, form, this.keyOf(form)]);
        }
      }
      return out;
    }
  }

  root.ZkSegmenter = Segmenter;
  if (typeof module !== 'undefined') module.exports = Segmenter;
})(typeof self !== 'undefined' ? self : globalThis);
