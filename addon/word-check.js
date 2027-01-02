// Quick self-assessment for the reader and Firefox word list.
(function(root) {
  'use strict';

  function open({dialog, deck, title, api, node, button, L, fmt, labels, traditional, onClose}) {
    const ratings = [];
    let index = 0, busy = false, drag = null;
    // Keep session totals, but skip cards marked Known in either direction.
    function nextIndex(step) {
      let i = index + step;
      while (ratings[i] === 0) i += step;
      return i;
    }
    const view = node('dialog','check');
    view.setAttribute('aria-label', L('划卡认词','Word check') + ' · ' + title);
    const head = node('div','check-head');
    const exit = button('plain', L('‹ 词表','‹ Words'), () => view.close());
    const previous = button('plain', L('上一张','Previous'), () => {
      const prior = nextIndex(-1);
      if (!busy && prior >= 0) { index = prior; draw(-1); }
    });
    const count = node('span','check-count');
    head.append(exit, node('strong','check-title',title), count, previous);
    const progress = node('progress','check-progress');
    progress.setAttribute('aria-label', L('已认词数','Words checked'));
    const card = node('div','check-card');
    card.tabIndex = 0;
    card.setAttribute('aria-live','polite');
    const error = node('div','check-error');
    error.role = 'alert';
    const hint = node('div','check-hint',matchMedia('(pointer:coarse)').matches
      ? L('左划不认识，右划认识。想学就点中间。','Swipe left or right, or tap Learning in the middle.')
      : L('左右拖动卡片，或按 ← 不认识 · ↓ 学习中 · → 认识','Drag the card or press ← Don’t know · ↓ Learning · → Know'));
    const actions = node('div','check-actions');
    const captions = [L('认识 →','Know →'), '＋ '+labels[1], L('← 不认识','← Don’t know')];
    const choices = [2,1,0].map(st => {
      const b = button('rate', captions[st], () => rate(st));
      b.dataset.rate = st;
      actions.append(b);
      return b;
    });
    const done = button('check-done', L('返回词表','Back to words'), () => view.close());
    view.append(head,progress,card,error,hint,actions,done);
    dialog.append(view);
    view.oncancel = e => { if (exit.disabled) e.preventDefault(); };
    view.onclose = () => { view.remove(); onClose(); };

    function details(r, box, info) {
      if (!info) {
        box.textContent = L('暂时无法加载词典。','Dictionary unavailable.');
        return;
      }
      function section(name, values, inline=false) {
        if (!values.length) return;
        const block = node('div','check-section');
        if (inline) block.classList.add('zw-check-terms');
        block.append(node('small','check-label',name));
        for (const value of values) {
          const line = node('div',inline?'check-phrase':'check-text');
          const at = value.indexOf(r.key);
          if (at < 0) line.textContent = value;
          else line.append(value.slice(0,at),node('b','check-match',r.key),value.slice(at+r.key.length));
          block.append(line);
        }
        box.append(block);
      }
      const terms = list => (list || []).slice(0,4).map(x => x.t || x);
      section(L('搭配','Collocations'), terms(info.colls), true);
      section(L('近义词','Synonyms'), terms(info.synonyms), true);
      section(L('反义词','Antonyms'), terms(info.antonyms), true);
      section(L('例句','Examples'), (info.examples || []).map(x => x.text));
      if (info.expl) section(L('中文释义','Chinese definition'), [info.expl]);
    }

    async function draw(step = 1) {
      resetDrag();
      error.textContent = '';
      busy = true;
      done.hidden = true;
      previous.disabled = true;
      for (const b of choices) b.disabled = true;
      card.replaceChildren();
      let info;
      // A swipe can make a later compound known by its parts. Both lookup
      // implementations return the live tracker status, including inference.
      while (deck[index]) {
        try { info = await api.lookup(deck[index].key); }
        catch { info = null; }
        if (!view.open) return;
        if (info?.status !== 0 && info?.status !== 3) break;
        deck.splice(index,1);
        ratings.splice(index,1);
        info = null;
        if (step < 0 && nextIndex(-1) >= 0) index = nextIndex(-1);
        else if (ratings[index] === 0) index = nextIndex(1);
      }
      busy = false;
      for (const b of choices) b.disabled = false;
      const r = deck[index];
      previous.disabled = nextIndex(-1) < 0;
      progress.max = Math.max(1,deck.length);
      count.textContent = fmt(Math.min(index+1,deck.length)) + ' / ' + fmt(deck.length);
      progress.value = ratings.length;
      hint.hidden = actions.hidden = !r;
      done.hidden = !!r;
      if (!r) {
        card.append(node('strong','check-finish',L('本组已完成','All words checked')));
        for (const st of [2,1,0]) {
          card.append(node('div','check-total',labels[st] + ' · ' + fmt(ratings.filter(x => x === st).length)));
        }
        done.focus();
        return;
      }
      const meta = [r.hsk ? 'HSK ' + (r.hsk===7?'7–9':r.hsk) : '', r.rank ? '#'+fmt(r.rank) : '',
        labels[info?.status ?? ratings[index] ?? r.status]].filter(Boolean);
      const forms = r.trad ? [r.key, ...r.trad.split(' · ')] : [r.key];
      if (traditional && forms.length > 1) [forms[0],forms[1]] = [forms[1],forms[0]];
      const word = node('strong','check-word',forms[0]);
      word.lang = traditional ? 'zh-Hant' : 'zh-Hans';
      card.append(node('div','check-meta',meta.join('  ·  ')),word);
      if (r.py) card.append(node('div','check-pinyin',r.py));
      if (forms.length>1) card.append(node('div','check-trad',forms.slice(1).join(' · ')));
      if (r.meaning) card.append(node('div','check-gloss',r.meaning));
      const box = node('div','check-notes');
      card.append(box);
      details(r,box,info);
      card.scrollTop = 0;
      card.focus({preventScroll:true});
    }

    async function rate(st) {
      if (busy || !deck[index]) return;
      busy = true;
      resetDrag();
      error.textContent = '';
      for (const b of [exit,previous,...choices]) b.disabled = true;
      try {
        await api.set(deck[index].key,st);
        ratings[index] = st;
        index = nextIndex(1);
      } catch {
        error.textContent = L('保存失败，请重试。','Could not save. Please try again.');
        return;
      } finally {
        busy = false;
        for (const b of [exit,previous,...choices]) b.disabled = false;
        previous.disabled = nextIndex(-1) < 0;
      }
      draw();
    }
    view.onkeydown = e => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !deck[index]) return;
      const st = {ArrowLeft:2,ArrowDown:1,ArrowRight:0}[e.key];
      if (st === undefined) return;
      e.preventDefault();
      if (!e.repeat && !drag) rate(st);
    };

    // Allow natural vertical scrolling on long cards. Only a deliberate horizontal
    // release commits a rating, including when a mouse leaves the card.
    function resetDrag() {
      drag = null;
      card.style.transform = '';
      delete card.dataset.direction;
    }
    function direction(dx,dy) {
      return Math.abs(dx) >= Math.min(86,card.clientWidth * .22) && Math.abs(dx) > 1.5*Math.abs(dy)
        ? (dx > 0 ? 'right' : 'left') : '';
    }
    card.onpointerdown = e => {
      if (!e.isPrimary || e.button !== 0 || busy || !deck[index]) return;
      drag = {x:e.clientX,y:e.clientY,id:e.pointerId};
      card.setPointerCapture(e.pointerId);
    };
    card.onpointermove = e => {
      if (drag?.id !== e.pointerId) return;
      const dx = e.clientX-drag.x, dy = e.clientY-drag.y;
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) return resetDrag();
      const x = Math.max(-120,Math.min(120,dx));
      card.style.transform = 'translateX('+x*.56+'px) rotate('+x*.025+'deg)';
      card.dataset.direction = direction(dx,dy);
    };
    card.onpointercancel = card.onlostpointercapture = e => {
      if (drag?.id === e.pointerId) resetDrag();
    };
    card.onpointerup = e => {
      if (drag?.id !== e.pointerId) return;
      const side = direction(e.clientX-drag.x,e.clientY-drag.y);
      resetDrag();
      if (side) rate(side === 'right' ? 0 : 2);
    };
    view.showModal();
    draw();
  }
  root.ZkWordCheck = {open};
})(self);
