// Frequency ranges and compact cards for the shared word browser.
// Cards point to the list's rows. A spelling or a tone never owns a status.
(function (root) {
  'use strict';
  const STEP = 1000;
  function group(rows, ranked, byRank) {
    const groups = new Map();
    let extras = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const type = !byRank ? 'matches' : r.rank ? 'rank' : r.extra ? 'own' : 'bonus';
      const pos = type === 'matches' ? i : type === 'own' ? extras++ : r.rank ? r.rank-1 : 0;
      const start = Math.floor(pos / STEP) * STEP;
      const id = type + start;
      let g = groups.get(id);
      if (!g) {
        g = {id, type, start, rows:[], counts:[0,0,0,0]};
        groups.set(id,g);
      }
      g.rows.push(r);
      g.counts[r.status]++;
    }
    for (const g of groups.values()) {
      g.end = g.type === 'rank' ? Math.min(g.start+STEP,ranked) : g.start+g.rows.length;
    }
    return [...groups.values()];
  }

  // Show the preferred traditional variant. The detail dialog lists the others.
  function spelling(r, traditional) {
    if (!traditional || !r.trad) return r.key;
    return r.trad.split(' · ')[0] || r.key;
  }
  function tone(syllable) {
    const mark = syllable.normalize('NFD').match(/[\u0304\u0301\u030c\u0300]/u);
    return mark ? '\u0304\u0301\u030c\u0300'.indexOf(mark[0])+1 : 5;
  }
  function mount(opts) {
    const {dialog,main,button,node,L,fmt,save,resetAll,jump,readPref,writePref} = opts;
    const host = node('div','ranges');
    host.tabIndex=0;
    host.setAttribute('role','region');
    const foot = node('div','grid-foot');
    const summary = node('span','grid-summary');
    summary.setAttribute('aria-live','polite');
    const scripts = node('div','switch');
    const simple = button('script','简体',()=>script(false));
    const trad = button('script','繁體',()=>script(true));
    scripts.append(simple,trad);
    let traditional = readPref('script')==='traditional';
    let groups=[], active, flat=false, current, lastKey='', labels, terms, colors;
    const visible=new Map();
    const overview = button('overview','',()=> {
      active = active == null ? groups[0]?.id : null;
      draw(false);
      host.scrollTop=0;
    });
    foot.append(summary,overview,scripts);
    main.append(host,foot);
    const detail = node('dialog','detail');
    detail.setAttribute('aria-labelledby','zw-detail-title');
    dialog.append(detail);
    detail.onclick = e => {
      if (e.target !== detail) return;
      const b = detail.getBoundingClientRect();
      if (e.clientX<b.left || e.clientX>b.right || e.clientY<b.top || e.clientY>b.bottom) detail.close();
    };
    function hide() {
      host.hidden=foot.hidden=true;
      if (detail.open) detail.close();
      host.replaceChildren();
      visible.clear();
      groups=[]; current=null;
    }
    hide();

    function script(value) {
      traditional=value;
      writePref('script',value?'traditional':'simplified');
      draw(true);
    }
    function highlight(word,r) {
      const text=spelling(r,traditional);
      const chars=Array.from(text);
      const readings=r.py.trim().split(/\s+/);
      word.lang=traditional?'zh-Hant':'zh-Hans';
      word.dataset.len=Math.min(5,chars.length);
      if (!colors || !r.py || chars.length!==readings.length) {
        word.textContent=text;
        return;
      }
      // Preserve a single text selection, focus target and action per complete word.
      for (const [i,ch] of chars.entries()) {
        const part=node('span','syllable',ch);
        part.dataset.tone=tone(readings[i]);
        word.append(part);
      }
    }
    function inspect(r) {
      if (detail.open) return;
      const head=node('div','detail-head');
      const meta=node('span','detail-meta',[r.rank?'#'+fmt(r.rank):L('未排名','Unranked'),
        r.hsk?'HSK '+(r.hsk===7?'7–9':r.hsk):'',labels[r.status]].filter(Boolean).join('  ·  '));
      const close=button('close','×',()=>detail.close());
      close.setAttribute('aria-label',L('关闭词义','Close word details'));
      head.append(meta,close);
      const word=node('strong','big-word');
      word.id='zw-detail-title';
      highlight(word,r);
      const other=[r.key,...r.trad.split(' · ')].filter(s=>s && s!==spelling(r,traditional));
      const line=node('div','detail-line');
      line.append(word);
      if (other.length) line.append(node('span','alternate',other.join(' · ')));
      const meaning=node('div','definition',r.meaning || L('自添词语','Personal entry'));
      const links=node('div','detail-topics');
      for (const id of r.topics) {
        const topic=terms.topics[id];
        links.append(button('jump',opts.label(terms.domains[topic[1]])+' › '+opts.label(topic),()=>{
          detail.close();jump(topic[1],id);
        }));
      }
      const actions=node('div','set-status');
      const source=node('div','detail-note',r.source===6 ?
        L('根据已知部分推断，尚未单独标记。','Inferred from familiar parts. Choose a status for the whole word.') :
        r.source===0 ? L('来自你的 HSK 基础词库','Known from your HSK baseline') :
        r.source>=3 ? L('已手动标记','Manually marked') : L('还没标记','Unmarked'));
      labels.slice(0,3).forEach((label,n)=>{
        const b=button('mark',label,async()=>{
          detail.close();
          await save(r,n);
        });
        b.dataset.st=n;
        b.setAttribute('aria-pressed',String(r.status===n));
        actions.append(b);
      });
      detail.replaceChildren(head,line,node('div','reading',r.py),meaning,opts.studyNotes?.(r)||'',links,source,actions);
      detail.showModal();
    }

    function showStatus(b,r) {
      b.dataset.st=r.status;
      b.setAttribute('aria-label',[spelling(r,traditional),r.py,labels[r.status],r.rank?'#'+fmt(r.rank):''].filter(Boolean).join(' · '));
      b.title=[r.py,r.meaning,labels[r.status]].filter(Boolean).join(' · ')+ '\n'+opts.gestureHint.textContent;
    }
    function tile(r) {
      const cell=node('div','cell');
      const b=button('tile');
      visible.set(r,b);
      showStatus(b,r);
      opts.bindWord(b,r);
      const word=node('span','tile-word');
      highlight(word,r);
      b.append(word,node('span','tile-rank',r.rank?fmt(r.rank):'—'));
      const more=button('dots','…',()=>inspect(r));
      more.setAttribute('aria-haspopup','dialog');
      more.title=L('查看词义','Word details')+' · '+spelling(r,traditional);
      more.setAttribute('aria-label',more.title);
      cell.append(b,more);
      return cell;
    }
    function tiles(g) {
      const box=node('div','tiles');
      box.id='zw-tiles-'+g.id;
      for (const r of g.rows) box.append(tile(r));
      return box;
    }
    function title(g) {
      const range=fmt(g.start+1)+'–'+fmt(g.end);
      if (g.type==='rank') return range;
      if (g.type==='bonus') return L('补充词汇','Unranked');
      if (g.type==='own') return L('自添词语','My words')+(g.start || g.rows.length===STEP?' '+range:'');
      return L('匹配 ','Results ')+range;
    }
    function anchor(section) {
      if (!section?.getBoundingClientRect) return;
      host.scrollTop += section.getBoundingClientRect().top-host.getBoundingClientRect().top-6;
    }
    function headerFor(g) {
      const expanded=g.id===active;
      const header=button('range',null,()=>{
        active=expanded?null:g.id;
        draw(false);
        const s=host.querySelector('[data-band="'+g.id+'"]');
        s.querySelector('button').focus({preventScroll:true});
        anchor(s);
      });
      header.setAttribute('aria-expanded',String(expanded));
      if (expanded) header.setAttribute('aria-controls','zw-tiles-'+g.id);
      const text=title(g);
      header.setAttribute('aria-label',[text,...g.counts.map((n,i)=>labels[i]+' '+fmt(n))].join(' · '));
      const left=node('span','range-info');
      const progress=node('span','stack');
      left.append(node('strong','bounds',text),progress);
      header.append(left);
      for (const [i,n] of g.counts.entries()) {
        if (n) {
          const segment=node('span','seg');
          segment.dataset.st=i;
          segment.style.flexGrow=n;
          progress.append(segment);
        }
        const count=node('span','range-count',fmt(n));
        count.dataset.st=i;
        count.title=labels[i]+' · '+fmt(n);
        if (!n) count.classList.add('zw-zero');
        header.append(count);
      }
      return header;
    }
    function sectionFor(g) {
      const section=node('section','pack');
      section.dataset.band=g.id;
      section.append(headerFor(g));
      if (g.id===active) section.append(tiles(g));
      return section;
    }
    function draw(keep) {
      visible.clear();
      const y=host.scrollTop, focused=document.activeElement;
      const focusKey=focused?.dataset?.key;
      const focusRange=focused?.parentElement?.dataset?.band;
      simple.setAttribute('aria-pressed',String(!traditional));
      trad.setAttribute('aria-pressed',String(traditional));
      scripts.setAttribute('aria-label',L('字形','Script'));
      scripts.setAttribute('role','group');
      overview.hidden=flat || !groups.length;
      overview.textContent=active==null?L('展开第一组','Expand first range'):L('收起全部','Collapse all');
      summary.textContent=fmt(current.length)+L(' 词',current.length===1?' word':' words');
      host.setAttribute('aria-label',L('按词频分组','Words by frequency'));
      if (!current.length) {
        const blank=node('div','empty',L('没有符合条件的词。','No words match these filters.'));
        blank.append(button('plain',L('重置筛选','Reset filters'),resetAll));
        host.replaceChildren(blank);
      } else if (flat) host.replaceChildren(tiles(groups[0]));
      else host.replaceChildren(...groups.map(sectionFor));
      if (keep) {
        host.scrollTop=y;
        if (focusKey) {
          const same=Array.from(host.querySelectorAll('.zw-tile')).find(b=>b.dataset.key===focusKey);
          (same || host).focus({preventScroll:true});
        } else if (focusRange) host.querySelector('[data-band="'+focusRange+'"] button')?.focus({preventScroll:true});
      } else host.scrollTop=0;
    }
    // Keep the scroll container and focused button intact on progress updates.
    // Only a change of membership, labels or presentation requires new cards.
    function updateStatus(next) {
      if (groups.length!==next.length || !groups.length) return false;
      for (let i=0;i<groups.length;i++) {
        const was=groups[i], now=next[i];
        if (was.id!==now.id || was.rows.length!==now.rows.length) return false;
        if ((flat || active===now.id) && was.rows.some((r,k)=>r!==now.rows[k])) return false;
      }
      for (const [r,b] of visible) {
        b.classList.remove('zw-pending');
        if (+b.dataset.st!==r.status) showStatus(b,r);
      }
      if (!flat) next.forEach((g,i)=>{
        if (g.counts.some((n,j)=>n!==groups[i].counts[j])) {
          host.children[i].firstElementChild.replaceWith(headerFor(g));
        }
      });
      groups=next;
      return true;
    }
    let initialBand;
    function render(rows,data,states,byRank,key,keep) {
      if (opts.gestureHint.parentNode!==foot) foot.insertBefore(opts.gestureHint,overview);
      host.hidden=foot.hidden=false;
      const palette=opts.tones?.();
      const sameStyle=labels?.[0]===states[0] && colors===(palette!==false);
      labels=states; terms=data; current=rows;
      colors=palette!==false;
      for (let t=1;t<=5;t++) {
        const c=palette?.[t-1];
        if (/^#[a-f0-9]{6}$/i.test(c)) dialog.style.setProperty('--zw-tone'+t,c);
        else dialog.style.removeProperty('--zw-tone'+t);
      }
      const next=group(rows,data.ranked,byRank);
      const reset=key!==lastKey || initialBand!==undefined;
      if (keep && !reset && sameStyle && updateStatus(next)) return;
      groups=next;
      flat=!byRank && groups.length===1;
      if (reset) {
        active=initialBand!==undefined ? initialBand : groups[0]?.id;
        lastKey=key;
      }
      if (active!==null && !groups.some(g=>g.id===active)) active=groups[0]?.id;
      draw(keep && !reset);
      if (active && !flat && (reset || !keep)) anchor(host.querySelector('[data-band="'+active+'"]'));
      initialBand=undefined;
    }
    function start(rank) {
      initialBand=rank===0 ? null : 'rank'+(Math.floor((rank-1)/STEP)*STEP);
    }
    return {render,hide,start};
  }
  root.ZkWordGrid={mount,group,tone};
})(self);
