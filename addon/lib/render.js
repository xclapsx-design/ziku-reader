// Draws the dictionary popup. Used by the page popup, the phone panel and the live preview in settings,
// so the preview is always the real thing. Every part can be switched on or off in settings.
(function (root) {
  'use strict';
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  const STATUS = { zh: ['认识', '学习中', '不认识'], en: ['Known', 'Learning', 'Unknown'] };
  const HAN = /[\u3400-\u9fff\uf900-\ufaff]|[\ud840-\ud8bf][\udc00-\udfff]/;

  // characters in their tone colours; `tones` has one entry per character
  function toned(cls, text, tones) {
    const box = el('span', cls), chars = [...text];
    if (!tones || tones.length !== chars.length) { box.textContent = text; return box; }
    chars.forEach((c, i) => box.appendChild(el('span', HAN.test(c) && tones[i] ? 'zk-h zk-t' + tones[i] : 'zk-h', c)));
    return box;
  }
  // tones of a word's characters from its syllables (punctuation has no syllable)
  function tonesFor(word, syl) {
    const chars = [...word], n = chars.filter(c => HAN.test(c)).length, s = (syl || []).filter(x => x[1]);
    if (s.length !== n) return null;
    let i = 0;
    return chars.map(c => (HAN.test(c) ? s[i++][1] : 0));
  }

  // The parts of the popup in the order they are drawn; settings can hold any order of these.
  const ORDER = ['colls', 'synonyms', 'antonyms', 'words', 'phrase', 'word', 'en', 'zh', 'examples', 'note'];
  // a saved order stays valid when parts are added or removed in a later version
  function orderOf(s) {
    const list = [...new Set(Array.isArray(s.popOrder) ? s.popOrder : ORDER)].filter(x => ORDER.includes(x));
    // Migrate old custom layouts without changing the relative order of existing rows.
    if (!list.includes('synonyms') && !list.includes('antonyms') && list.includes('colls'))
      list.splice(list.indexOf('colls') + 1, 0, 'synonyms', 'antonyms');
    if(!list.includes('examples') && list.includes('zh'))list.splice(list.indexOf('zh')+1,0,'examples');
    for (const x of ORDER) if (!list.includes(x)) list.push(x);
    return list;
  }

  // o: { word, form, settings, status, more, english, getZh, onLate }
  function build(info, o) {
    const s = o.settings, more = !!o.more, zhUi = s.uiLang !== 'en';
    const L = (zh, en) => (zhUi ? zh : en);
    const on = (k) => more || s[k] !== false; // D shows every part, whatever is ticked...
    const en = s.showEn !== false || !!o.english, zhDef = s.showZh !== false; // ...except definitions switched off on purpose
    const out = document.createDocumentFragment();
    let f = out; // the part being drawn
    const K = (k, d) => String(s[k] || d).toUpperCase();

    const reading = (syl, cls) => {
      const box = el('span', cls);
      syl.forEach(([t, n], i) => box.appendChild(el('span', 'zk-s' + (n && s.toneColors !== false ? ' zk-t' + n : ''), (i ? ' ' : '') + t)));
      return box;
    };
    const zhuyin = (zy, syl) => reading(zy.split(' ').map((z, i) => [z, syl[i] ? syl[i][1] : 0]), 'zk-zy');
    // one entry the way Zhongwen lays it out: 剑 劍 jiàn
    const head = (word, trads, syl, zy) => {
      const h = el('div', 'zk-hd');
      const name = (cls, w) => (s.colorHead !== false ? toned(cls, w, tonesFor(w, syl)) : el('span', cls, w));
      h.appendChild(name('zk-word', word));
      if (on('showTrad')) for (const t of new Set(trads)) if (t && t !== word) h.appendChild(name('zk-alt', t));
      if (syl && on('showPinyin')) h.appendChild(reading(syl, 'zk-py'));
      if (zy && (more || s.showZhuyin)) h.appendChild(zhuyin(zy, syl));
      return h;
    };
    const meanings = (senses, mw, max) => {
      const list = en ? senses.slice(0, max).map(x => (more ? x : x.replace(/^\([^)]{40,}\) /, ''))) : [];
      if (mw && mw.length && on('showCL')) list.push('CL:' + mw.join(','));
      if (list.length) f.appendChild(el('div', 'zk-def', list.join(' ◆ ')));
    };
    const words = (list, label, source=o.word, partner=null) => {
      if (!list.length) return;
      const box = el('div', 'zk-colls');
      box.appendChild(el('span', 'zk-lb', label));
      if (partner) {
        const peer=toned('zk-c',partner.t,s.colorColls!==false?partner.tones:null);
        o.link?.(peer,partner,source);
        box.append(peer,el('span','zk-lb','›'));
      }
      for (const c of list) {
        const e = s.colorColls !== false ? toned('zk-c', c.t, c.tones) : el('span', 'zk-c', c.t);
        if (c.here) e.classList.add('zk-here');
        o.link?.(e,c,partner?.key||source);
        box.appendChild(e);
      }
      f.appendChild(box);
    };
    // with the traditional form hidden, a traditional page still shows the word as written
    const main = (simp) => (s.showTrad === false && !more && o.form && o.form !== o.word && simp === o.word ? o.form : simp);
    const max = Number(s.senseCount) || 5, nColl = more ? 10 : Number(s.collCount) || 4;

    const first = info.entries[0], parts = {}, order = orderOf(s);
    const part = (name, draw) => { f = parts[name] = document.createDocumentFragment(); draw(); f = out; };

    part('phrase', () => {
      const c = info.chunk;
      if (!c || !on('showPhrase')) return;
      f.appendChild(head(c.w, [c.trad], c.syl, c.zy));
      if (en) f.appendChild(el('div', 'zk-def', c.en));
      if (more && c.tip && en) f.appendChild(el('div', 'zk-note', c.tip));
      if (more && c.ex) f.appendChild(el('div', 'zk-note', c.ex));
    });
    part('word', () => {
      f.appendChild(first ? head(main(o.word), info.via ? [info.via] : first.trads, first.syl, first.zhuyin) : head(main(o.word), [o.form], null));
      if (first && first.tw.length && on('showTw')) {
        const t = el('div', 'zk-def', L('台湾读音 ', 'Taiwan '));
        for (const [syl, zy] of first.tw) { if (on('showPinyin') || !s.showZhuyin) t.appendChild(reading(syl, 'zk-py')); if (more || s.showZhuyin) t.appendChild(zhuyin(zy, syl)); }
        f.appendChild(t);
      }
    });
    part('en', () => { if (first) meanings(first.senses, first.mw, more ? 20 : max); });
    // other readings (还 huán) are whole entries: they follow the word and its meaning, whichever is lower
    if (first) {
      const surname = (e) => /^[A-Z]/.test(e.pinyin) && !/^[A-Z]/.test(first.pinyin);
      f = parts[order.indexOf('word') > order.indexOf('en') ? 'word' : 'en'];
      for (const e of info.entries.filter(e => more || !surname(e)).slice(1, more ? 4 : s.showOther === false ? 1 : 2)) {
        f.appendChild(head(main(o.word), info.via ? [info.via] : e.trads, e.syl, e.zhuyin));
        meanings(e.senses, e.mw, more ? 20 : Math.min(3, max));
      }
      f = out;
    }
    part('zh', () => {
      if (!zhDef) return;
      if (info.expl) f.appendChild(el('div', 'zk-def', info.expl));
      // Only an explicit request for more detail uses the existing online dictionary.
      if (!more && !info.expl) f.appendChild(el('div','zk-note',L('暂无离线释义，展开可查萌典','No offline Chinese definition · expand to check 萌典')));
      if (o.getZh && more) {
        const z = el('div', 'zk-def', '…');
        f.appendChild(z);
        o.getZh().catch(() => null).then(r => {
          const defs = r?.ok ? (r.list || r.entries.flatMap(h => h.defs)).filter(d=>d.def!==info.expl) : [];
          z.textContent = defs.length ? defs.slice(0, more ? 5 : 2).map(d => d.def+(d.ex?' '+d.ex:'')).join(' ◆ ') :
            info.expl ? '' : L('暂无现代释义（或未联网）', 'No current definition available, or offline');
          if (more && r?.quotes?.length) {
            const panel=el('details','zk-literary');
            panel.append(el('summary','zk-lb',L('古文例句 · 萌典','Literary quotations · 萌典')));
            for (const line of r.quotes) panel.append(el('div','zk-example',line));
            panel.ontoggle=()=>o.onLate?.();
            z.append(panel);
          }
          if (o.onLate) o.onLate();
        });
      }
    });
    part('examples', () => {
      if (s.showExamples===false) return;
      const examples=info.examples||[];
      for(const x of examples.slice(0,more?2:1)){
        const line=el('div','zk-example');
        line.append(el('span','zk-lb',L('例句','Example')),document.createTextNode(x.text));
        const label=x.id==='K'?'教育部《国语辞典简编本》':x.id==='A'?'教育部《重编国语辞典修订本》':x.id==='Z'?'ZIKU':'Tatoeba #'+x.id;
        line.title=label;
        f.appendChild(line);
      }
      if(info.context&&(more||!examples.length)){
        const line=el('div','zk-example');
        line.append(el('span','zk-lb',L('原文','In context')),document.createTextNode(info.context));
        f.appendChild(line);
      }
    });
    part('note', () => {
      if (info.note && (more || s.showNote)) f.appendChild(el('div', 'zk-note', info.note));
      if (more && info.expl && !zhDef) f.appendChild(el('div', 'zk-note', info.expl));
      if (more && info.own) f.appendChild(el('div', 'zk-note', [info.own.reg, en && info.own.en, en && info.own.tip, !info.examples?.some(x=>x.text===info.own.ex)&&info.own.ex].filter(Boolean).join(' ◆ ')));
    });
    part('colls', () => { if (on('showColls')) words(info.colls.slice(0, nColl), info.partner?L('相关词','Explore'):L('搭配','Used with'),o.word,info.partner); });
    part('synonyms', () => { if (s.showSynonyms !== false) words((info.synonyms || []).slice(0, more ? 8 : 3), L('近义词','Synonyms')); });
    part('antonyms', () => { if (s.showAntonyms !== false) words((info.antonyms || []).slice(0, more ? 8 : 3), L('反义词','Antonyms')); });
    part('words', () => { if (more || (s.showWords !== false && !(info.colls.length && on('showColls')))) words(info.compounds.slice(0, nColl), L('词组', 'Words')); });
    if(info.split && on('showPhrase') && !o.nested){
      const line=el('div','zk-hd');
      line.append(el('span','zk-lb',L('离合词','Split verb')),
        toned('zk-word',info.split.base,info.split.tones),on('showPinyin')?reading(info.split.syl,'zk-py'):'');
      out.append(line,el('div','zk-example',info.split.original+(en?' · '+info.split.en:'')+(!o.panel && s.showHints!==false?' · '+K('keyVerb','x')+L(' 存离合词',' Save verb'):'')));
    }
    if(o.detail){
      out.append(parts.word);
      const d=o.detail;
      out.append(el('div','zk-section', d.mode==='break'? L('逐字看','Character meanings'):
        d.related?L('相关词（不一定是近义词）','Related words · not necessarily synonyms'):L('近义词辨析','Compare usage')));
      for(const item of d.rows){
        const line=el('div','zk-detail');
        const term=toned('zk-word',item.word,tonesFor(item.word,item.syl));
        if(item.word!==o.word)o.link?.(term,{key:item.key||item.word,t:item.word},o.word);
        line.append(term);
        if(item.syl?.length&&on('showPinyin'))line.append(reading(item.syl,'zk-py'));
        if(item.meaning)line.append(document.createTextNode(item.meaning));
        if(item.example)line.append(el('div','zk-example',item.example));
        out.append(line);
      }
      if(!d.rows.length)out.append(el('div','zk-note',L('暂无相关词。','No related entries found.')));
      if(!o.panel)out.append(el('div','zk-st',L('Esc 返回词典','Esc · Back to dictionary')));
      return out;
    }
    for (const name of order) out.appendChild(parts[name]);
    if(more){
      const gaps=[
        [s.showSynonyms!==false&&!info.synonyms?.length,L('近义词','synonyms')],
        [s.showAntonyms!==false&&!info.antonyms?.length,L('反义词','antonyms')],
        [s.showColls!==false&&(!info.colls.length||info.partner),L('搭配','collocations')],
        [s.showExamples!==false&&!info.examples?.length,L('独立例句','example sentences')]
      ].filter(([missing])=>missing).map(([,label])=>label);
      if(gaps.length)out.append(el('div','zk-st',L('暂未收录 · ','No entries yet · ')+gaps.join(zhUi?'、':', ')));
      if(info.source)out.append(el('div','zk-st',info.source==='K'?'教育部《国语辞典简编本》':'教育部《重编国语辞典修订本》'));
    }

    // a joined word: the words inside it, only after D (or when nothing else is known)
    if (info.parts && info.parts.length && (more || !first)) {
      for (const p of info.parts) {
        f.appendChild(head(p.w, [p.trad], p.syl, p.zy));
        meanings(p.senses, p.mw, more ? 12 : Math.min(2, max));
        if (on('showColls')) words(p.colls.slice(0, nColl), L('搭配', 'Used with'),p.w);
      }
    }
    if (more && info.variants.length) f.appendChild(el('div', 'zk-def', L('异体字 ', 'Variants ') + info.variants.join('、')));

    const activity=info.activity;
    if(activity && (activity.seen||activity.lookups)) {
      const when=L('共 '+activity.days+' 天',activity.days+(activity.days===1?' day':' days'));
      const label=L('近 30 天 · 出现 '+activity.seen+' 次 · 查过 '+activity.lookups+' 次',
        '30d · Seen '+activity.seen+' · Looked up '+activity.lookups);
      out.append(el('div','zk-st',label+' · '+when));
      if(o.status===0 && activity.lookups>=3)
        out.append(el('div','zk-section',L('常查的熟词 · '+K('keyLearning','2')+' 改为学习中','Worth reviewing · '+K('keyLearning','2')+' to move to Learning')));
    }
    const st = STATUS[zhUi ? 'zh' : 'en'][o.status] || '', bits = [];
    if (st && on('showStatus') && !o.panel) bits.push(st);
    if (!o.panel) {
      if (more && !o.nested) bits.push([['keyKnown', '1', '认识', 'known'], ['keyLearning', '2', '学习中', 'learning'], ['keyUnknown', '3', '不认识', 'unknown'], ['keySave', 'r', '存词和句子', 'save word + sentence'],
        ['keyAnki', 'a', '加到 Anki', 'add to Anki'], ['keyCopy', 'c', '复制', 'copy'], ['keyNext', 'n', '下一个词', 'next word'], ['keyGram', 'g', '语法', 'grammar'], ['keyLang', 'q', '中/英释义', 'definition language'],
        ['keyMerge', 'm', '合并', 'join'], ['keySplit', 's', '拆开', 'split']].map(([k, d, z, e]) => `${K(k, d)} ${L(z, e)}`).join('  '));
      else if (!more && s.showHints !== false) bits.push(`${K('keyMore', 'd')} ${L('更多', 'more')}` + (en ? '' : `  ${K('keyEnglish', 'e')} ${L('英文', 'English')}`));
    }
    if(!o.panel && (more || s.showHints!==false)){
      bits.push(K('keyPlay','p')+L(' 发音',' Listen'),K('keyCompare','v')+L(' 辨析',' Compare'));
      if([...o.form].length>1)bits.push(K('keyBreak','b')+L(' 拆字',' Characters'));
    }
    if (bits.length) f.appendChild(el('div', 'zk-st', bits.join(' · ')));
    return out;
  }
  root.ZkRender = { ORDER, orderOf, build, el, toned, tonesFor };
})(typeof self !== 'undefined' ? self : globalThis);
