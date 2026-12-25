// Popup themes, shared by the pages and the settings page. Tone colours come from Learn Tones.
(function (root) {
  'use strict';
  const LT = ['#e03a3e', '#f08a1c', '#2c9a4b', '#2f6bd8', '#8b8b8b'], LT_DARK = ['#ff7b7d', '#ffb054', '#6fd58c', '#86b0ff', '#b6b6b6'];
  const LIST = {
    yellow: { zh: '黄色（Zhongwen）', en: 'Yellow (Zhongwen)', bg: '#ffffbf', fg: '#000000', word: '#7070e0', label: '#00008b' },
    white: { zh: '白色', en: 'White', bg: '#ffffff', fg: '#111111', word: '#111111', label: '#444444' },
    dark: { zh: '深色', en: 'Dark', bg: '#1f2023', fg: '#f2f2f2', word: '#ffffff', label: '#c4b5fd' },
    black: { zh: '纯黑', en: 'Black', bg: '#000000', fg: '#ffffff', word: '#9d9dff', label: '#add8e6' },
    navy: { zh: '深蓝', en: 'Navy', bg: '#17223b', fg: '#eaf0ff', word: '#b7e7ff', label: '#ffd98a' },
    blue: { zh: '浅蓝', en: 'Light blue', bg: '#e6f4ff', fg: '#000000', word: '#3082bf', label: '#00008b' },
    cream: { zh: '米色', en: 'Cream', bg: '#f6ecd9', fg: '#3b2f20', word: '#7a4a1d', label: '#7a4a1d' },
    green: { zh: '浅绿', en: 'Mint', bg: '#e4f5e9', fg: '#10291a', word: '#1d6b42', label: '#1d6b42' },
    pink: { zh: '浅粉', en: 'Pink', bg: '#ffeef3', fg: '#33121e', word: '#a8325c', label: '#a8325c' }
  };
  const ok = (v) => /^#[0-9a-f]{6}$/i.test(v || '');
  const rgb = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => '#' + rgb(a).map((x, i) => Math.round(x + (rgb(b)[i] - x) * t).toString(16).padStart(2, '0')).join('');
  const isDark = (h) => { const [r, g, b] = rgb(h); return r * 0.299 + g * 0.587 + b * 0.114 < 128; };
  function get(s) {
    const base = LIST[s.popTheme] || LIST.yellow;
    const t = s.popTheme === 'custom' ? { bg: ok(s.customBg) ? s.customBg : base.bg, fg: ok(s.customFg) ? s.customFg : base.fg, word: ok(s.customWord) ? s.customWord : base.word, label: ok(s.customWord) ? s.customWord : base.label } : { ...base };
    t.dark = isDark(t.bg);
    t.mute = mix(t.fg, t.bg, 0.4);
    t.line = mix(t.bg, t.fg, 0.2);
    t.baseTones = t.dark ? LT_DARK : LT;
    t.tones = t.baseTones.map((c, i) => (ok(s['tone' + (i + 1)]) ? s['tone' + (i + 1)] : c));
    return t;
  }
  root.ZkThemes = { LIST, get };
})(typeof self !== 'undefined' ? self : globalThis);
