// One browser for the phone reader and Firefox Settings. No remote queries.
(function(root) {
  'use strict';
  const PAGE = 50;
  const node = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = 'zw-' + cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const button = (cls, text, fn) => {
    const b = node('button', cls, text);
    b.type = 'button'; b.onclick = fn; return b;
  };
  const fold = s => s.normalize('NFKC').toLowerCase().trim();
  const loose = s => fold(s).replace(/u:|v/g,'ü').normalize('NFD')
    .replace(/u\u0308/g, 'v').replace(/\p{M}/gu,'').replace(/[\s'’1-5-]/g,'');
  function tones(s) {
    return fold(s).split(/\s+/).map(p => {
      const d = p.normalize('NFD');
      return loose(p) + (['\u0304','\u0301','\u030c','\u0300'].findIndex(t=>d.includes(t))+1 || 5);
    }).join('');
  }
  function row([key, trad, py, meaning, hsk, topics], i, ranked) {
    return {key, trad, py, meaning, hsk, topics, rank:i<ranked?i+1:0, extra:i<0,
      plain:loose(py), numbered:tones(py), gloss:fold(meaning), status:2, source:2,
      multi:[...key].length > 1};
  }
  function score(r, query) {
    if (!query.text) return 1;
    const {text, pin, numbered, usePy} = query;
    if (r.key === text || (r.trad && r.trad.split(' · ').includes(text))) return 7;
    if (r.key.startsWith(text) || r.trad.startsWith(text)) return 6;
    if (r.key.includes(text) || r.trad.includes(text)) return 5;
    const p = numbered ? r.numbered : r.plain;
    if (usePy && p === pin) return 4;
    if (r.gloss === text || r.gloss.startsWith(text+' ') || r.gloss.startsWith('to '+text+' ')) return 3;
    if (usePy && p.startsWith(pin)) return 2;
    return r.gloss.includes(text) || (usePy && p.includes(pin)) ? 1 : 0;
  }
  function mount(trigger, api) {
    // Only view choices are device-local. Word states still go to the existing tracker.
    function readPref(k) { try { return localStorage.getItem('ziku.words.'+k); } catch { return null; } }
    function writePref(k,v) { try { localStorage.setItem('ziku.words.'+k,v); } catch { /* private mode */ } }
    let compact = readPref('view')==='grid';
    let en = api.lang === 'en';
    const L = (zh,english) => en?english:zh;
    const fmt = n => n.toLocaleString('en-US');
    let data, base, records, totals, found = [], current = -1, sub = -1, filter = -1, page = 0;
    let request = 0, timer, expanded = '', saving = false, labels;
    const dialog = node('dialog','dialog');
    dialog.setAttribute('data-raw','');
    dialog.setAttribute('aria-labelledby','zw-title');
    document.body.append(dialog);
    const logo = node('span','logo','词');
    const callout = node('span','entry');
    const launchTitle = node('strong','entry-title');
    const caption = node('small','entry-sub');
    callout.append(launchTitle,caption);
    trigger.replaceChildren(logo,callout,node('span','go','›'));
    function launch() {
      launchTitle.textContent=L('领域词表','Words by domain');
      caption.textContent=L('47 个领域 · 172 个子领域 · 按词频浏览','47 domains · 172 subdomains · Browse by word frequency');
    }
    launch();
    const top = node('div','top');
    const name = node('strong','name');
    name.id='zw-title';
    const desc = node('span','count');
    const views=node('div','switch');
    views.setAttribute('role','group');
    const asList=button('as-list','',()=>setView(false));
    const asGrid=button('as-grid','',()=>setView(true));
    views.append(asList,asGrid);
    const switchLang = button('minor','',() => {
      en=!en; translate(); buildNav(); render(true);
    });
    const close = button('close','×',()=>dialog.close());
    top.append(name, desc, views, switchLang, close);
    const waiting = node('div','waiting');
    const body = node('div','body');
    const left = node('aside','aside');
    const topicSearch = node('input','find-topic'); topicSearch.type='search';
    const nav = node('nav','nav');
    left.append(topicSearch,nav);
    const main = node('div','main');
    const tools = node('div','tools');
    const pickerBar=node('div','picker-bar'), clearMobile=button('plain','',resetAll);
    const picker = button('picker','',() => setNav(true));
    const heading = node('div','heading'), title = node('strong','domain');
    const reset = button('plain','',resetAll);
    const check = button('start-check','',startCheck);
    const mobileCheck = button('start-check','',startCheck);
    heading.append(title,check,reset);
    const topics = node('div','topics');
    const legend = node('div','legend'), bar = node('div','progress');
    const fields = node('div','fields');
    const search = node('input','search'); search.type='search'; search.autocomplete='off';
    const scope = node('select','scope'), size = node('select','size');
    const exportBtn = button('export','CSV ↓',exportRows);
    const notice = node('div','notice'); notice.role='status';
    const inferredHelp = node('div','notice');
    inferredHelp.hidden=true;
    const explainInferred=()=>L('这个词的各部分你都认识，所以字库推测你可能认识整个词。这些词单独统计，不计入“认识”。',
      'When all parts of a word are Known, ZIKU guesses you may know the whole word. Inferred words are counted separately.');
    fields.append(search,scope,size,exportBtn);
    pickerBar.append(picker,mobileCheck,clearMobile);
    tools.append(pickerBar,heading,topics,bar,legend,fields,notice,inferredHelp);
    const list = node('div','list'); list.setAttribute('role','list'); list.tabIndex=0;
    const footer = node('div','footer'), summary = node('span','summary');
    const gestureHint=node('span','gesture-hint');
    gestureHint.id='zw-gesture-hint';
    summary.setAttribute('aria-live','polite');
    const prev = button('page','‹',()=>flip(page-1)), next = button('page','›',()=>flip(page+1));
    const at = node('input','at'); at.inputMode='numeric'; at.type='number'; at.min='1';
    const last = node('span','last');
    footer.append(summary,gestureHint,prev,at,last,next);
    main.append(tools,list,footer);
    body.append(left,main);
    dialog.append(top,waiting,body);
    function setNav(on) {
      body.classList.toggle('zw-picker-open',on);
      picker.setAttribute('aria-expanded',String(on));
      if (on) topicSearch.focus();
    }
    const label = (item) => item[en?3:2];
    const all = () => L('全部词语','All words');
    // Each opening owns its own container, even when two lookups finish out of order.
    function studyNotes(r) {
      const box=node('div','notes');
      if (!api.lookup) return box;
      box.setAttribute('aria-live','polite');
      api.lookup(r.key).then(data=>{
        if(!box.isConnected || !data)return;
        const missing=[];
        function append(label,value){
          if(!value){missing.push(label);return;}
          const line=node('div','study-line');
          line.append(node('span','study-label',label),document.createTextNode(value));
          box.append(line);
        }
        const terms=list=>(list||[]).slice(0,4).map(x=>x.t||x).join('、');
        append(L('中文释义','Chinese'),data.expl);
        append(L('近义词','Synonyms'),terms(data.synonyms));
        append(L('反义词','Antonyms'),terms(data.antonyms));
        append(L('搭配','Used with'),terms(data.colls));
        const examples=data.examples||[];
        if(!examples.length)missing.push(L('例句','examples'));
        for(const x of examples)append(L('例句','Example'),x.text);
        if(missing.length)box.append(node('small','study-label',L('暂未收录 · ','No entries yet · ')+missing.join(en?', ':'、')));
      }).catch(()=>{box.textContent=L('词典未加载，请重试。','Dictionary unavailable. Try again.');});
      return box;
    }
    const grid=root.ZkWordGrid.mount({dialog,main,node,button,L,fmt,readPref,writePref,studyNotes,
      label,save,resetAll,bindWord,gestureHint,tones:api.tones,
      jump:(i,j)=>{search.value='';choose(i,j);}});
    function setView(value) {
      writePref('view',value?'grid':'list');
      if (compact===value) return;
      compact=value;
      expanded='';
      setLayout();
      render();
    }
    function setLayout() {
      asList.setAttribute('aria-pressed',String(!compact));
      asGrid.setAttribute('aria-pressed',String(compact));
      dialog.classList.toggle('zw-gridding',compact);
      list.hidden=footer.hidden=compact;
      if (compact) {
        if (fields.nextSibling!==bar) tools.insertBefore(fields,bar);
        list.replaceChildren();
      } else {
        if (gestureHint.parentNode!==footer) footer.insertBefore(gestureHint,prev);
        if (fields.nextSibling!==notice) tools.insertBefore(fields,notice);
        grid.hide();
      }
    }
    function options(el,values,caption) {
      const old=el.value; el.setAttribute('aria-label',caption);
      el.replaceChildren(...values.map(([v,text]) => new Option(text,v)));
      if (values.some(([v])=>v===old)) el.value=old;
    }
    function translate() {
      labels=en?['Known','Learning','Unknown','Inferred']:['认识','学习中','不认识','推断认识'];
      gestureHint.textContent=matchMedia('(pointer:coarse)').matches
        ? L('双击 认识 ↔ 不认识 · 三击 学习中','Double-tap Known ↔ Unknown · Triple-tap Learning')
        : L('双击 认识 ↔ 不认识 · 三击 学习中','Double-click Known ↔ Unknown · Triple-click Learning');
      dialog.lang=en?'en':'zh-CN';
      name.textContent=L('领域词表','Words by domain');
      if (records) desc.textContent=fmt(records.length)+L(' 词',' words');
      views.hidden=!data;
      views.setAttribute('aria-label',L('显示方式','View'));
      asList.textContent=L('列表','List');
      asGrid.textContent=L('网格','Grid');
      setLayout();
      switchLang.textContent=L('English','中文');
      switchLang.hidden=!data;
      close.setAttribute('aria-label',L('关闭词表','Close word list'));
      nav.setAttribute('aria-label',L('领域','Domains'));
      list.setAttribute('aria-label',L('词语','Words'));
      topicSearch.placeholder=L('查找领域或子领域','Find a domain or topic');
      topicSearch.setAttribute('aria-label',topicSearch.placeholder);
      search.placeholder=L('简体、繁体、拼音或英文','Hanzi, pinyin or English');
      search.setAttribute('aria-label',L('搜索词语','Search words'));
      reset.textContent=L('重置筛选','Reset filters');
      clearMobile.textContent=L('重置','Reset');
      check.textContent=mobileCheck.textContent=L('划卡认词','Word check');
      exportBtn.title=L('导出全部筛选结果','Export all matching words');
      exportBtn.setAttribute('aria-label',exportBtn.title);
      prev.setAttribute('aria-label',L('上一页','Previous page'));
      next.setAttribute('aria-label',L('下一页','Next page'));
      at.setAttribute('aria-label',L('页码','Page number'));
      options(scope,[['all',L('全部范围','All ranges')],...['1000','5000','10000','20000','25000'].map(n=>[n,L('前 '+fmt(+n)+' 词','Top '+fmt(+n))]),
        ['marked',L('手动标记','Manually marked')],['unmarked',L('未手动标记','Unmarked')],['implicit',L('由已知部分推断','Known by parts')],
        ['personal',L('自添词语','My extra words')],...['1','2','3','4','5','6','7'].map(v=>['h'+v,'HSK '+(v==='7'?'7–9':v)]),
        ['outside',L('HSK 以外','Outside HSK')]],L('词频、来源或 HSK','Frequency, source or HSK'));
      options(size,[['all',L('全部词长','All lengths')],['multi',L('仅多字词','2+ characters')]],L('词长','Word length'));
    }
    function resetAll() {
      scope.value=size.value='all'; search.value=topicSearch.value=''; filter=-1;
      choose(-1);
    }
    function choose(domain,topic=-1) {
      current=domain; sub=topic; page=0; expanded=''; topicSearch.value='';
      const drawer = body.classList.contains('zw-picker-open');
      setNav(false); buildNav(); render();
      if (drawer) picker.focus({preventScroll:true});
      const active = topics.querySelector('[aria-pressed=true]');
      if (active && active.scrollIntoView) active.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    function buildNav() {
      const y=nav.scrollTop, q=fold(topicSearch.value);
      const frag=document.createDocumentFragment();
      function entry(i,text,number,to=-1) {
        const b=button(to===-1?'item':'subitem',text,()=>choose(i,to));
        b.setAttribute('aria-pressed',String(i===current && (to===-1 || sub===to)));
        if (number!=null) b.append(node('span','num',fmt(number)));
        frag.append(b);
      }
      entry(-1,all(),records.length);
      data.groups.forEach((g,k)=>{
        let seen=false;
        data.domains.forEach((d,i)=>{
          if (d[1]!==k) return;
          const match=!q || fold(d[2]+' '+d[3]).includes(q);
          const subs=[];
          if (q) data.topics.forEach((t,j)=>{
            if (t[1]===i && fold(t[2]+' '+t[3]).includes(q)) subs.push(j);
          });
          if (!match && !subs.length) return;
          if (!seen) {frag.append(node('div','group',g[en?1:0]));seen=true;}
          entry(i,label(d),totals.dom[i]);
          for (const j of subs) entry(i,label(data.topics[j]),totals.topic[j],j);
        });
      });
      if (frag.childNodes.length===1) frag.append(node('div','empty',L('没找到领域','No domains found')));
      nav.replaceChildren(frag); nav.scrollTop=q?0:y;
    }
    topicSearch.oninput=buildNav;
    function matches(r,f) {
      if (size.value==='multi' && !r.multi) return false;
      if (f==='all') return true;
      if (f==='personal') return r.extra;
      if (f==='marked') return r.source>=3 && r.source<=5;
      if (f==='unmarked') return r.source<3 || r.source===6;
      if (f==='implicit') return r.source===6;
      if (f==='outside') return !r.hsk;
      if (f.startsWith('h')) return r.hsk===Number(f.slice(1));
      return r.rank>0 && r.rank<=Number(f);
    }
    function collect(status) {
      const buckets=[[],[],[],[],[],[],[],[]], counts=[0,0,0,0];
      const text=fold(search.value), f=scope.value;
      const numbered=/[1-5]/.test(text);
      const query={text,numbered,pin:numbered?text.replace(/u:|ü/g,'v').replace(/[\s'’-]/g,''):loose(text),
        usePy:/^[a-z]+$/.test(loose(text))};
      for (const r of records) {
        if (current>=0 && (sub>=0 ? !r.topics.includes(sub) : !r.domains.includes(current))) continue;
        if (!matches(r,f)) continue;
        const n=score(r,query);
        if (!n) continue;
        ++counts[r.status];
        if (status===-1 || r.status===status) buckets[n].push(r);
      }
      return {rows:buckets.reverse().flat(),counts,text,f};
    }
    function render(keepScroll=false) {
      if (!data) return;
      const selected = current<0?all():label(data.domains[current]);
      title.textContent=selected;
      picker.textContent=L('领域  ·  ','Domain  ·  ')+selected+'  ▾';
      const {rows,counts,text,f}=collect(filter);
      found=rows;
      const count=counts.reduce((a,b)=>a+b,0);
      topics.replaceChildren();
      if (current>=0) {
        const tab=(id,n,num) => {
          const b=button('tag',n,()=>choose(current,id));
          b.append(node('small','n',' '+fmt(num)));
          b.setAttribute('aria-pressed',String(sub===id));topics.append(b);
        };
        tab(-1,L('全部','All'),totals.dom[current]);
        data.topics.forEach((t,j)=>{ if(t[1]===current) tab(j,label(t),totals.topic[j]); });
      }
      topics.hidden=current<0;
      bar.replaceChildren();legend.replaceChildren();
      [count,...counts].forEach((n,i)=>{
        const j=i-1;
        const b=button('filter',null,()=>{
          filter=j===filter?-1:j; page=0; expanded='';render();
          legend.children[i].focus({preventScroll:true});
        });
        b.setAttribute('aria-pressed',String(filter===j)); b.dataset.st=j;
        if (j===3) b.title=explainInferred();
        b.append(node('span','key',i?labels[j]:L('全部','All')),node('b','amount',fmt(n)));
        legend.append(b);
        if (i) {
          const seg=node('span','seg');seg.dataset.st=j;
          seg.style.width=(n/Math.max(1,count)*100)+'%';bar.append(seg);
        }
      });
      inferredHelp.hidden=filter!==3 && f!=='implicit';
      inferredHelp.textContent=inferredHelp.hidden?'':explainInferred();
      exportBtn.disabled=!found.length;
      const available=found.some(checkable);
      check.disabled=mobileCheck.disabled=!available || saving || checkStale;
      check.title=mobileCheck.title=available
        ? L('只检查不认识和学习中的词','Check only Unknown and Learning words')
        : L('筛选结果中没有不认识或学习中的词','No Unknown or Learning words match these filters');
      if (compact) {
        const byRank=current===-1 && !text && (f==='all' || /^\d+$/.test(f));
        grid.render(found,data,labels,byRank,JSON.stringify([current,sub,filter,f,size.value,text]),keepScroll);
      } else draw(keepScroll);
    }
    function flip(to) {
      page=Math.max(0,Math.min(Math.ceil(found.length/PAGE)-1,Math.trunc(to)||0));
      expanded='';draw(false);
    }
    at.onchange=()=>flip(Number(at.value)-1);
    at.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();at.blur();}};
    function draw(keepScroll) {
      const scroll=list.scrollTop;
      const pages=Math.max(1,Math.ceil(found.length/PAGE));
      page=Math.min(page,pages-1);
      const start=page*PAGE,end=Math.min(start+PAGE,found.length);
      const frag=document.createDocumentFragment();
      for (let i=start;i<end;i++) {
        const r=found[i], line=node('div','word'), focus=r.key===expanded;
        line.setAttribute('role','listitem');
        const key=node('div','word-key');
        const info=button('info',null,()=>{
          expanded=focus?'':r.key;draw(true);
          list.children[i-start]?.querySelector('.zw-info')?.focus({preventScroll:true});
        });
        info.setAttribute('aria-expanded',String(focus));
        key.dataset.open=String(focus);
        const core=button('terms');
        bindWord(core,r);
        core.title=gestureHint.textContent;
        core.append(node('strong','han',r.key),node('span','py',r.py));
        if (r.trad) core.append(node('span','trad',r.trad));
        const t=current<0 ? r.topics[0]:r.topics.find(j=>data.topics[j][1]===current && (sub<0 || j===sub));
        const category=t==null?L('自添词语','My extra words'):
          (current<0?label(data.domains[data.topics[t][1]])+' › ':'')+label(data.topics[t]);
        const source = r.source===6 ? L('未单独标记','Reader infers known from parts') :
          r.source===0 ? L('基础词库','HSK default') : '';
        info.append(node('span','meaning',r.meaning||L('自添词语','Personal entry')),
          node('small','meta',[category,r.hsk?'HSK '+(r.hsk===7?'7–9':r.hsk):'',source].filter(Boolean).join(' · ')));
        key.append(node('span','rank',r.rank?fmt(r.rank):'—'),core,info);
        const select=node('select','status');select.dataset.st=r.status;
        select.setAttribute('aria-label',r.key+' · '+L('学习状态','Status'));
        labels.slice(0,3).forEach((label,n)=>select.add(new Option(label,n)));
        if (r.status===3) {
          const inferred=new Option(labels[3],3);
          inferred.disabled=true;select.add(inferred);
        }
        select.value=String(r.status);
        select.onchange=()=>save(r,+select.value);
        line.append(key,select);
        if (focus) {
          const related=node('div','related');
          const code=r.source===6?L('根据已认识的词推断','Inferred from known parts'):r.source>=3?L('手动标记','Manually marked'):
            r.source===0?L('根据基础词库标记','Known from your HSK baseline'):L('未标记','Unmarked');
          related.append(studyNotes(r),node('span','source',code));
          r.topics.forEach(j=>{
            const topic=data.topics[j];
            related.append(button('jump',label(data.domains[topic[1]])+' › '+label(topic),()=>choose(topic[1],j)));
          });
          line.append(related);
        }
        frag.append(line);
      }
      if (!found.length) {
        const blank=node('div','empty',L('没有符合条件的词。','No words match these filters.'));
        blank.append(button('plain',L('重置筛选','Reset filters'),resetAll));frag.append(blank);
      }
      const key=document.activeElement?.dataset?.key;
      list.replaceChildren(frag);
      if (keepScroll && key) Array.from(list.querySelectorAll('.zw-terms')).find(b=>b.dataset.key===key)?.focus({preventScroll:true});
      list.scrollTop=keepScroll?scroll:0;
      summary.textContent=(found.length?fmt(start+1)+'–'+fmt(end):'0')+' / '+fmt(found.length)+L(' 词',found.length===1?' word':' words');
      prev.disabled=page===0; next.disabled=page===pages-1;
      at.value=page+1;at.max=pages; last.textContent='/ '+pages;
    }
    const refilter=()=>{page=0;expanded='';render();};
    scope.onchange=size.onchange=refilter;
    search.oninput=()=>{clearTimeout(timer);timer=setTimeout(refilter,100);};
    // Only Unknown and Learning qualify. Inferred is separate from Unknown.
    const checkable=r=>r.status===2 || r.status===1;
    let checking=false, checkStale=false, checkPage, oldTitle;
    const checkPath=mode=>mode===1?'#word-check/learning':'#word-check/unknown';
    function startCheck() {
      if (checking || saving || checkStale) return;
      clearTimeout(timer);
      render(true);
      if (!found.some(checkable)) return;
      const mode=filter===1 || !found.some(r=>r.status===2) ? 1 : 2;
      // Keep personal search text and list settings out of the address.
      const zwCheck={current,sub,filter,page,compact,en,scope:scope.value,size:size.value,
        search:search.value,dark:dialog.classList.contains('zw-dark')};
      history.pushState({zwCheck},'',checkPath(mode));
      enterCheck(mode,false);
    }
    function enterCheck(mode,reload) {
      checking=true;
      clearTimeout(timer);
      if (dialog.open) dialog.close();
      const state=history.state?.zwCheck;
      if (state) {
        ({current,sub,filter,page,compact,en}=state);
        translate();
        scope.value=state.scope; size.value=state.size; search.value=state.search;
        dialog.classList.toggle('zw-dark',state.dark);
      }
      oldTitle=document.title;
      document.title=L('划卡认词','Word check')+' · ZIKU';
      checkPage=node('main','check-page');
      checkPage.lang=dialog.lang;
      checkPage.setAttribute('data-raw','');
      checkPage.classList.toggle('zw-dark',dialog.classList.contains('zw-dark'));
      document.body.append(checkPage);
      showDeck(mode,reload);
    }
    function backToWords() {
      if (history.state?.zwCheck) history.back();
      else {
        history.replaceState(history.state,'',location.pathname+location.search);
        navigateCheck();
      }
    }
    async function showDeck(mode,reload) {
      const ticket=++request;
      const host=checkPage;
      host.onkeydown=null;
      host.replaceChildren();
      if (reload) {
        host.append(node('div','waiting',L('正在整理词表…','Loading words…')));
        try {
          const snapshot=await api.get(!data);
          if (ticket!==request) return;
          apply(snapshot);
        } catch {
          if (ticket!==request) return;
          host.replaceChildren(node('div','waiting',L('无法读取词表。','Could not load words.')),
            button('plain',L('重试','Try again'),()=>showDeck(mode,true)),
            button('plain',L('返回词表','Back to words'),backToWords));
          return;
        }
      }
      const {rows,counts}=collect(mode);
      const domain=current<0 ? all() : label(data.domains[current]);
      const name=sub<0 ? domain : domain+' › '+label(data.topics[sub]);
      host.replaceChildren();
      root.ZkWordCheck.open({host,deck:rows,counts,mode,title:name,api,node,button,L,fmt,labels,
        unmarkedOnly:scope.value==='unmarked',
        traditional:compact && readPref('script')==='traditional',backToWords,
        switchMode(next) {
          history.replaceState(history.state,'',checkPath(next));
          showDeck(next,true);
        }});
    }
    // The reader and Firefox settings share the same page and history behavior.
    function navigateCheck() {
      if (/^#word-check(\/(learning|unknown))?$/.test(location.hash)) {
        const mode=location.hash.endsWith('/learning')?1:2;
        if (checking) showDeck(mode,true);
        else enterCheck(mode,true);
        return true;
      }
      if (!checking) return false;
      ++request;
      checking=false;
      checkPage.remove();
      document.title=oldTitle;
      checkStale=check.disabled=mobileCheck.disabled=true;
      dialog.showModal();
      refresh();
      return true;
    }
    function exportRows() {
      clearTimeout(timer); render(true);
      const esc = v => {
        const x=String(v);
        return '"'+(/^[\s]*[=+@-]/.test(x)?"'":"")+x.replace(/"/g,'""')+'"';
      };
      const out=[['rank','word','traditional','pinyin','meaning','HSK','domain / subdomain','status','source']];
      for (const r of found) out.push([r.rank||'',r.key,r.trad,r.py,r.meaning,r.hsk===7?'7-9':r.hsk||'',
        r.topics.map(i=>label(data.domains[data.topics[i][1]])+' / '+label(data.topics[i])).join(' | '),
        ['known','learning','unknown','inferred'][r.status],r.source===6?'inferred':r.source>=3?'manual':r.source===0?'HSK':'unmarked']);
      const file=new Blob(['\uFEFF',out.map(line=>line.map(esc).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
      const a=node('a'); a.href=URL.createObjectURL(file);
      a.download='ZIKU-'+(sub>=0?data.topics[sub][0]:current>=0?data.domains[current][0]:'words')+'.csv';
      dialog.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    }
    function apply(snapshot) {
      if (snapshot.catalog && !data) {
        const c=snapshot.catalog;
        base=c.rows.map((raw,i)=>{
          const r=row(raw,i,c.ranked);
          r.domains=[...new Set(r.topics.map(n=>c.topics[n][1]))];return r;
        });
        totals={dom:c.domains.map(()=>0), topic:c.topics.map(()=>0)};
        for (const r of base) {
          r.domains.forEach(j=>totals.dom[j]++);
          r.topics.forEach(j=>totals.topic[j]++);
        }
        data={groups:c.groups,domains:c.domains,topics:c.topics,ranked:c.ranked};
      }
      if (!data || snapshot.status.length!==base.length) throw Error('Stale catalog');
      base.forEach((r,i)=>{r.source=snapshot.status[i];r.status=r.source===6?3:r.source%3;});
      const extra=snapshot.extras.map(([w,src,trad,py,g])=>{
        const r=row([w,trad,py,g,0,[]],-1,-1);r.domains=[];r.source=src;r.status=src===6?3:src%3;
        return r;
      });
      records=base.concat(extra);
    }
    const intended=new Map(), TAP_GAP=330;
    let writes=Promise.resolve(), gesture=null, refreshDeferred=false;
    // Count consecutive clicks on one button. Touch browsers can report detail=1
    // on every tap. Hold a double until a possible third tap has been ruled out.
    function takeGesture() {
      const g=gesture;
      gesture=null;
      if (g) {
        clearTimeout(g.timer);
        g.el.classList.remove('zw-pending');
      }
      return g;
    }
    function finishGesture() {
      const g=takeGesture();
      if (g?.count===2) return save(g.row,g.from===0?2:0);
      if (refreshDeferred) return refresh();
    }
    dialog.addEventListener('click',event=>{
      if (gesture && !gesture.el.contains(event.target)) finishGesture();
    },true);
    function bindWord(el,r) {
      el.dataset.key=r.key;
      el.setAttribute('aria-describedby',gestureHint.id);
      el.onclick=()=>{
        if (gesture && gesture.el!==el) finishGesture();
        if (!gesture) gesture={el,row:r,from:intended.get(r.key) ?? r.status,count:0};
        clearTimeout(gesture.timer);
        gesture.count++;
        if (gesture.count===3) {
          takeGesture();
          return save(r,1);
        }
        if (gesture.count===2) el.classList.add('zw-pending');
        gesture.timer=setTimeout(finishGesture,TAP_GAP);
      };
    }
    async function refresh() {
      if (!dialog.open || saving || checking) return;
      if (gesture) { refreshDeferred=true; return; }
      refreshDeferred=false;
      const ticket=++request, initial=body.hidden;
      try {
        const snapshot=await api.get(!data);
        if (ticket!==request || !dialog.open) return;
        if (gesture) { refreshDeferred=true; return; }
        apply(snapshot);
        checkStale=false;
        intended.clear();
        waiting.hidden=true;body.hidden=false;
        translate();buildNav();render(!initial);
        if (initial && !compact && matchMedia('(min-width:761px)').matches) search.focus();
      } catch(err) {
        if(ticket!==request || !dialog.open) return;
        const el=body.hidden?waiting:notice;
        el.textContent=L('无法读取词表。','Could not load words.');
        el.append(button('plain',L('重试','Try again'),refresh));
        console.error('Word list',err);
      }
    }
    async function save(r,st) {
      if (gesture?.row.key===r.key) takeGesture();
      if (!saving) notice.textContent='';
      saving=true; ++request;
      checkStale=check.disabled=mobileCheck.disabled=true;
      intended.set(r.key,st);
      // Serialize quick edits so a slow save never drops another word's click.
      const write=writes=writes.then(()=>api.set(r.key,st)).catch(err=>{
        notice.textContent=L('保存失败，请重试。','Could not save. Please try again.');
        console.error('Word status',err);
      });
      await write;
      if (write!==writes) return;
      saving=false;
      await refresh();
    }
    function open(options={}) {
      if (dialog.open || checking) return;
      if (options.view==='grid') {
        compact=true;
        grid.start(options.rank ?? 1);
        if (options.lang==='en') en=true;
      }
      dialog.classList.toggle('zw-dark',options.dark===true);
      notice.textContent='';waiting.textContent=L('正在整理词表…','Loading words…');
      waiting.hidden=false;body.hidden=true;setNav(false);
      translate();dialog.showModal();refresh();
    }
    dialog.addEventListener('close',()=>{
      if (checking || dialog.open) return;
      ++request;finishGesture();grid.hide();api.onClose?.();
    });
    dialog.addEventListener('cancel',e=>{
      if (body.classList.contains('zw-picker-open')) {e.preventDefault();setNav(false);picker.focus();}
    });
    trigger.onclick=open;
    translate();
    return {open,refresh,navigateCheck,isOpen:()=>dialog.open};
  }
  root.ZkWordList={mount};
})(self);
