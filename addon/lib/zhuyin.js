// Numbered pinyin (CC-CEDICT style, e.g. "nu:3 hai2 r5") -> zhuyin (注音).
(function (root) {
  'use strict';
  const INITIALS = {
    b: 'ㄅ', p: 'ㄆ', m: 'ㄇ', f: 'ㄈ', d: 'ㄉ', t: 'ㄊ', n: 'ㄋ', l: 'ㄌ', g: 'ㄍ', k: 'ㄎ', h: 'ㄏ',
    j: 'ㄐ', q: 'ㄑ', x: 'ㄒ', zh: 'ㄓ', ch: 'ㄔ', sh: 'ㄕ', r: 'ㄖ', z: 'ㄗ', c: 'ㄘ', s: 'ㄙ'
  };
  const FINALS = {
    '': '', a: 'ㄚ', o: 'ㄛ', e: 'ㄜ', 'ê': 'ㄝ', ai: 'ㄞ', ei: 'ㄟ', ao: 'ㄠ', ou: 'ㄡ', an: 'ㄢ', en: 'ㄣ',
    ang: 'ㄤ', eng: 'ㄥ', ong: 'ㄨㄥ', er: 'ㄦ', i: 'ㄧ', ia: 'ㄧㄚ', ie: 'ㄧㄝ', iao: 'ㄧㄠ', iu: 'ㄧㄡ',
    iou: 'ㄧㄡ', ian: 'ㄧㄢ', in: 'ㄧㄣ', iang: 'ㄧㄤ', ing: 'ㄧㄥ', iong: 'ㄩㄥ', io: 'ㄧㄛ', u: 'ㄨ',
    ua: 'ㄨㄚ', uo: 'ㄨㄛ', uai: 'ㄨㄞ', ui: 'ㄨㄟ', uei: 'ㄨㄟ', uan: 'ㄨㄢ', un: 'ㄨㄣ', uen: 'ㄨㄣ',
    uang: 'ㄨㄤ', ueng: 'ㄨㄥ', 'ü': 'ㄩ', 'üe': 'ㄩㄝ', 'üan': 'ㄩㄢ', 'ün': 'ㄩㄣ'
  };
  const YW = {
    yi: 'i', ya: 'ia', yo: 'io', ye: 'ie', yai: 'iai', yao: 'iao', you: 'iou', yan: 'ian', yin: 'in',
    yang: 'iang', ying: 'ing', yong: 'iong', yu: 'ü', yue: 'üe', yuan: 'üan', yun: 'ün',
    wu: 'u', wa: 'ua', wo: 'uo', wai: 'uai', wei: 'uei', wan: 'uan', wen: 'uen', wang: 'uang', weng: 'ueng'
  };
  const TONES = ['', 'ˊ', 'ˇ', 'ˋ'];

  function syllable(syl) {
    const m = syl.match(/^([a-zA-Zü:vê]+?)([1-5])?$/);
    if (!m) return syl;
    let s = m[1].toLowerCase().replace(/u:|v/g, 'ü');
    const tone = Number(m[2] || 5);
    let body;
    if (s === 'r') body = 'ㄦ';
    else if (s === 'er') body = 'ㄦ';
    else if (YW[s] !== undefined) body = FINALS[YW[s]];
    else {
      let ini = '';
      if (/^(zh|ch|sh)/.test(s)) ini = s.slice(0, 2);
      else if (INITIALS[s[0]]) ini = s[0];
      let fin = s.slice(ini.length);
      if (!ini) {
        if (!fin || FINALS[fin] === undefined || fin === 'i' || fin === 'u' || fin === 'ü') return syl;
      }
      if ('jqx'.includes(ini) && fin.startsWith('u')) fin = 'ü' + fin.slice(1);
      if (['zh', 'ch', 'sh', 'r', 'z', 'c', 's'].includes(ini) && fin === 'i') fin = '';
      if (FINALS[fin] === undefined) return syl;
      body = (ini ? INITIALS[ini] : '') + FINALS[fin];
    }
    if (tone === 5) return '˙' + body;
    return body + TONES[tone - 1];
  }

  function zhuyin(pinyin) {
    return pinyin.split(' ').map(syllable).join(' ');
  }

  root.ZkZhuyin = zhuyin;
  if (typeof module !== 'undefined') module.exports = zhuyin;
})(typeof self !== 'undefined' ? self : globalThis);
