// Quick self-assessment for the reader and Firefox word list.
(function(root) {
  'use strict';

  function open({host, deck, counts, mode, title, api, node, button, L, fmt, labels,
      traditional, unmarkedOnly, backToWords, switchMode}) {
    const ratings = [];
    let index = 0, busy = false, drag = null;
    // Keep session totals, but skip cards that have left this group.
    function nextIndex(step) {
      let i = index + step;
      while (ratings[i] != null && ratings[i] !== mode) i += step;
      return i;
    }
    const view = node('section','check');
    const bar = node('div','check-bar');
    const exit = button('plain', L('‹ 词表','‹ Words'), backToWords);
    const pageTitle = node('h1','check-name',L('划卡认词','Word check'));
    const modes = node('div','check-modes');
    modes.setAttribute('role','group');
    modes.setAttribute('aria-label',L('选择学习状态','Choose word status'));
    const tabs = [2,1].map(st=>{
      const b=button('check-mode',labels[st],()=>{
        if (st!==mode && !exit.disabled) switchMode(st);
      });
      b.setAttribute('aria-pressed',String(mode===st));
      b.dataset.mode=st;
      const amount=node('span','check-amount');
      b.append(amount);
      modes.append(b);
      return {b,amount,st};
    });
    function updateCounts() {
      for (const {amount,st} of tabs) amount.textContent=fmt(counts[st]);
    }
    function recordChange(status) {
      // A manual rating always removes a word from the Unmarked filter.
      if (unmarkedOnly) {
        if (ratings[index] == null) counts[mode]--;
      } else if (status !== mode) {
        counts[mode]--;
        counts[status]++;
      }
      updateCounts();
    }
    updateCounts();
    bar.append(exit,pageTitle,modes);
    const head = node('div','check-head');
    const previous = button('plain', L('上一张','Previous'), () => {
      const prior = nextIndex(-1);
      if (!busy && prior >= 0) { index = prior; draw(-1); }
    });
    const count = node('span','check-count');
    head.append(node('strong','check-title',title), count, previous);
    const progress = node('progress','check-progress');
    progress.setAttribute('aria-label', L('已认词数','Words checked'));
    const card = node('div','check-card');
    card.tabIndex = 0;
    card.setAttribute('aria-live','polite');
    const error = node('div','check-error');
    error.role = 'alert';
    const hint = node('div','check-hint',matchMedia('(pointer:coarse)').matches
      ? L('滑动词语：左划不认识，上划学习中，右划认识。','Swipe the word left, up or right to rate it.')
      : L('拖动卡片，或按 ← 不认识 · ↑ 学习中 · → 认识','Drag the card or press ← Don’t know · ↑ Learning · → Know'));
    const actions = node('div','check-actions');
    const captions = [L('认识 →','Know →'), '↑ '+labels[1], L('← 不认识','← Don’t know')];
    const choices = [2,1,0].map(st => {
      const b = button('rate', captions[st], () => rate(st));
      b.dataset.rate = st;
      actions.append(b);
      return b;
    });
    const done = button('check-done', L('返回词表','Back to words'), backToWords);
    view.append(head,progress,card,error,hint,actions,done);
    host.append(bar,view);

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
      resize.disconnect();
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
        if (!view.isConnected) return;
        if (info?.status == null || info.status === mode) break;
        recordChange(info.status);
        deck.splice(index,1);
        ratings.splice(index,1);
        info = null;
        if (step < 0 && nextIndex(-1) >= 0) index = nextIndex(-1);
        else if (ratings[index] != null && ratings[index] !== mode) index = nextIndex(1);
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
        if (!ratings.length) {
          card.append(node('strong','check-finish',mode===1
            ? L('没有学习中的词','No Learning words') : L('没有不认识的词','No Unknown words')),
            node('div','check-meta',L('切换学习状态，或返回词表更改筛选。','Switch groups or go back to change your filters.')));
        } else {
          card.append(node('strong','check-finish',L('本组已完成','All words checked')));
          for (const st of [2,1,0]) {
            card.append(node('div','check-total',labels[st] + ' · ' + fmt(ratings.filter(x => x === st).length)));
          }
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
      const face = node('div','check-face');
      face.append(node('div','check-meta',meta.join('  ·  ')),word);
      if (r.py) face.append(node('div','check-pinyin',r.py));
      if (forms.length>1) face.append(node('div','check-trad',forms.slice(1).join(' · ')));
      if (r.meaning) face.append(node('div','check-gloss',r.meaning));
      const box = node('div','check-notes');
      card.append(face,box);
      details(r,box,info);
      card.scrollTop = 0;
      updateScroll();
      resize.observe(card);
      resize.observe(face);
      resize.observe(box);
      card.focus({preventScroll:true});
    }

    async function rate(st) {
      if (busy || !deck[index]) return;
      busy = true;
      resetDrag();
      error.textContent = '';
      const controls = [exit,previous,...choices,...tabs.map(tab=>tab.b)];
      for (const b of controls) b.disabled = true;
      try {
        await api.set(deck[index].key,st);
        if (!view.isConnected) return;
        recordChange(st);
        ratings[index] = st;
        index = nextIndex(1);
      } catch {
        error.textContent = L('保存失败，请重试。','Could not save. Please try again.');
        return;
      } finally {
        busy = false;
        for (const b of controls) b.disabled = false;
        previous.disabled = nextIndex(-1) < 0;
      }
      draw();
    }
    host.onkeydown = e => {
      if (e.key==='Escape' && !exit.disabled) { e.preventDefault(); backToWords(); return; }
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !deck[index]) return;
      const st = {ArrowLeft:2,ArrowUp:1,ArrowDown:1,ArrowRight:0}[e.key];
      if (st === undefined) return;
      e.preventDefault();
      if (!e.repeat && !drag) rate(st);
    };

    // Touch-action is decided before pointerdown. Reserve vertical drags in
    // overflowing notes for native scrolling, keeping the word swipeable.
    function updateScroll() {
      card.classList.toggle('zw-scrollable',card.scrollHeight > card.clientHeight + 1);
    }
    const resize = new ResizeObserver(updateScroll);
    function resetDrag() {
      drag = null;
      card.style.transform = '';
      delete card.dataset.direction;
    }
    function direction(dx,dy) {
      const threshold = Math.min(86,card.clientWidth * .22);
      if (Math.abs(dx) >= threshold && Math.abs(dx) > 1.5*Math.abs(dy)) return dx > 0 ? 'right' : 'left';
      if (drag.allowUp && -dy >= threshold && -dy > 1.5*Math.abs(dx)) return 'up';
      return '';
    }
    card.onpointerdown = e => {
      if (!e.isPrimary) return resetDrag();
      if (e.button !== 0 || busy || !deck[index]) return;
      const allowUp = e.pointerType === 'mouse' || !card.classList.contains('zw-scrollable') ||
        !!e.target.closest('.zw-check-face');
      drag = {x:e.clientX,y:e.clientY,id:e.pointerId,allowUp};
      card.setPointerCapture(e.pointerId);
    };
    card.onpointermove = e => {
      if (drag?.id !== e.pointerId) return;
      const dx = e.clientX-drag.x, dy = e.clientY-drag.y;
      const vertical = Math.abs(dy) > Math.abs(dx);
      if (vertical && (dy > 12 || (!drag.allowUp && dy < -12))) return resetDrag();
      const x = vertical ? 0 : Math.max(-120,Math.min(120,dx));
      const y = vertical ? Math.max(-120,Math.min(0,dy)) : 0;
      card.style.transform = 'translate('+x*.56+'px,'+y*.48+'px) rotate('+x*.025+'deg)';
      card.dataset.direction = direction(dx,dy);
    };
    card.onpointercancel = card.onlostpointercapture = e => {
      if (drag?.id === e.pointerId) resetDrag();
    };
    card.onpointerup = e => {
      if (drag?.id !== e.pointerId) return;
      const side = direction(e.clientX-drag.x,e.clientY-drag.y);
      resetDrag();
      if (side) rate({left:2,up:1,right:0}[side]);
    };
    draw();
  }
  root.ZkWordCheck = {open};
})(self);
