(async function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const ask=(type,params={})=>browser.runtime.sendMessage({...params,type});
  const {settings:s={}}=await browser.storage.local.get('settings');
  const en=s.uiLang==='en', L=(zh,english)=>en?english:zh;
  document.documentElement.lang=en?'en':'zh-CN';
  document.documentElement.dataset.theme=s.uiTheme||'auto';
  const el=(tag,cls='',text='')=>{const node=document.createElement(tag);node.className=cls;node.textContent=text;return node};
  const notice=t=>{$('notice').textContent=t};
  function button(label,action,cls=''){
    const b=el('button',cls,label);
    b.onclick=async()=>{
      b.disabled=true;
      try{await action()}catch(err){notice(String(err.message||err))}finally{b.disabled=false}
    };
    return b;
  }
  const pretty=n=>n.toLocaleString();
  let days=7,tab='priority',limit=16,report,seq=0;
  const chosen=new Set();
  const tabs={
    priority:[L('推荐学习','For you'),L('按查词次数、出现频率和遇到它的天数排序。','Ranked by lookups, frequency and the number of days you encountered the word.')],
    frequency:[L('常见生词','Frequent unknowns'),L('按出现次数排序，最多显示 80 个生词。','Your most frequently encountered unknown words, up to 80.')],
    review:[L('需要复习','Revisit'),L('已标为认识，但查过至少三次。','Known words you looked up at least three times during this period.')],
    cards:[L('例句','Sentences'),L('每个生词留一句。i+1 表示除了目标词，其他词都认识。','One sentence per target. In an i+1 sentence, you know every other word.')]
  };
  $('heading').textContent=document.title=L('阅读记录','Reading journal');
  $('prefs').textContent=L('发音与隐私','Audio & privacy');
  $('prefs').onclick=()=>{$('controls').open=true;$('controls').scrollIntoView({block:'start'})};
  $('controlsName').textContent=L('发音、自动记录与隐私','Pronunciation, collection & privacy');
  $('estimate').textContent=L('按停留时可见的文字估算。词汇覆盖率按出现时的认识状态计算。','Counts estimate text in view after a pause. Coverage uses your word status at the time of each encounter.');
  $('more').textContent=L('显示更多','Show more');
  $('more').onclick=()=>{limit+=20;drawList()};
  async function refresh(){
    const id=++seq;
    const fresh=await ask('studyReport',{days});if(seq!==id||!fresh)return;
    report=fresh;
    for(const k of chosen)if(!report.cards.some(c=>c.key===k))chosen.delete(k);
    $('setup').textContent=report.sites.length?'':L('打开正在阅读的网页，点击字库图标，勾选记录次数或收集例句。','On a page you read, open the Zìkù toolbar menu and enable counting or sentence collection for that site.');
    $('period').replaceChildren(...[1,7,30].map(n=>{
      const b=button(n===1?L('今天','Today'):L('近 '+n+' 天',n+' days'),()=>{days=n;chosen.clear();limit=16;return refresh()});
      b.setAttribute('aria-pressed',n===days);return b;
    }));
    const {total,chars,unique,known,learned,unknown,timeline}=report;
    const metrics=[[L('看到的汉字','Characters seen'),pretty(chars)],[L('不同词语','Unique words'),pretty(unique)],[L('生词','Unknown words'),pretty(unknown)],
      [L('词汇覆盖率','Word coverage'),total?(100*known/total).toFixed(1)+'%':'—'],[L('近 7 天学会','Learned in 7 days'),pretty(learned)]];
    $('metrics').replaceChildren(...metrics.map(([label,value])=>{
      const d=el('div','metric');d.append(el('span','',label),el('strong','',value));return d
    }));
    $('graphs').replaceChildren();
    if(days>1)for(const field of ['chars','known']){
      const box=el('div','graph'), header=el('div','item'),bars=el('div','bars');
      const values=timeline.map(d=>d[field]).filter(v=>v!=null);
      const peak=Math.max(...values,1),min=field==='known'&&Math.min(...values)<peak?Math.min(...values):0;
      header.append(el('b','',field==='known'?L('认识的词','Known vocabulary'):L('每天看到的汉字','Daily characters')));
      if(field==='known'&&values.length>1){
        const diff=values.at(-1)-values[0];header.append(el('span','tag',(diff>0?'+':'')+pretty(diff)));
      }
      for(const day of timeline){
        const n=day[field],bar=el('div',n?'bar':'bar none');
        bar.title=day.date+' · '+(n==null?L('没有记录','No snapshot'):pretty(n));
        bar.setAttribute('aria-label',bar.title);bar.setAttribute('role','img');
        bar.style.height=n==null||!n?'2px':(10+90*(n-min)/Math.max(1,peak-min))+'%';
        bars.append(bar);
      }
      const caption=el('div','item');
      caption.append(el('small','',timeline[0].date.slice(5)),el('small','',field==='known'?pretty(values.at(-1))+' '+L('已认识','known'):L('最高 ','Peak ')+pretty(Math.max(...values))),el('small','',timeline.at(-1).date.slice(5)));
      box.append(header,bars,caption);$('graphs').append(box);
    }
    drawList();drawSettings();
  }
  function drawList(){
    $('tabs').replaceChildren(...Object.keys(tabs).map(id=>{
      const b=button(tabs[id][0]+(id==='cards'||id==='review'?' · '+report[id].length:''),()=>{tab=id;limit=16;notice('');drawList()});
      b.setAttribute('aria-pressed',tab===id);return b
    }));
    $('desc').textContent=tabs[tab][1];
    const rows=report[tab],cards=tab==='cards';
    $('actions').replaceChildren();
    if(cards&&rows.length){
      const choose=button(chosen.size===rows.length?L('取消全选','Deselect all'):L('全选','Select all'),()=>{
        if(chosen.size===rows.length)chosen.clear();else rows.forEach(c=>chosen.add(c.key));drawList()
      });
      const exportBtn=button(L('导出给 Anki','Export for Anki')+' ('+chosen.size+')',exportRows,'main');
      exportBtn.disabled=!chosen.size;
      $('actions').append(choose,exportBtn);
    }
    $('list').replaceChildren();$('more').hidden=rows.length<=limit;
    if(!rows.length){
      $('list').append(el('div','empty',cards?L('暂无例句。请在可信网站开启收集，阅读含生词的句子。','No sentences yet. Enable collection on a trusted site and read sentences with unknown words.'):
        tab==='review'?L('没有需要复习的熟词。','No known words need another look.'):L('这段时间没有符合条件的词。','No matching words in this period.')));
    }
    for(const item of rows.slice(0,limit)){
      const row=el('div','entry'),term=el('div','term'),actions=el('div','buttons');
      if(cards){
        const tick=el('input');tick.type='checkbox';tick.checked=chosen.has(item.key);
        tick.setAttribute('aria-label',L('选中 ','Select ')+item.key);
        tick.onchange=()=>{if(tick.checked)chosen.add(item.key);else chosen.delete(item.key);drawList()};row.append(tick);
      }
      term.append(el('b','',item.form||item.key),el('span','py',item.py));
      if(item.meaning)term.append(el('div','meaning',item.meaning));
      if(cards){
        const sent=el('div','sentence');sent.append(item.before,el('mark','',item.form),item.after);
        term.append(sent,el('span','tag','i+'+(1+item.extra)),el('small','','  '+item.date));
        actions.append(button(L('加到 Anki','Add to Anki'),async()=>{
          const answer=await ask('ankiAdd',item);
          notice(answer.ok?L('已添加 ','Added ')+item.form:answer.error);
          if(answer.ok)await refresh();
        },'main'),button(L('存词','Save'),async()=>{
          const r=await ask('saveWord',item);notice(r.dup?L('已存过','Already saved'):L('已存到词库','Saved to your word list'));await refresh();
        }),button(L('移除','Dismiss'),async()=>{await ask('studyDismiss',{key:item.key});await refresh()}));
      }else{
        const date=new Date(item.last).toLocaleDateString(en?'en-US':'zh-CN',{month:'short',day:'numeric'});
        term.append(el('small','',L('出现 '+item.seen+' 次 · 查词 '+item.lookups+' 次 · '+item.days+' 天 · 最近 '+date,
          'Seen '+item.seen+' · Looked up '+item.lookups+' · '+item.days+(item.days===1?' day':' days')+' · Last '+date)));
        for(const [status,label] of [[1,L('学习中','Learning')],[0,L('认识','Known')],[2,L('不认识','Unknown')]]){
          if(item.status===status)actions.append(el('span','tag',label));
          else actions.append(button(label,async()=>{await ask('setStatus',{key:item.key,status});await refresh()}));
        }
      }
      row.append(term,actions);$('list').append(row);
    }
  }
  async function exportRows(){
    const rows=await ask('studyExport',{keys:[...chosen]});
    if(!rows.length)return;
    const clean=x=>String(x).replace(/[\t\n\r]/g,' ').replace(/^[=+@-]/,"'$&");
    const tsv='#separator:tab\n#html:false\n#columns:Word\tPinyin\tMeaning\tSentence\n'+rows.map(r=>r.map(clean).join('\t')).join('\n');
    const a=el('a'),url=URL.createObjectURL(new Blob([tsv],{type:'text/tab-separated-values;charset=utf-8'}));
    a.href=url;a.download='Ziku-sentences.tsv';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
    notice(L('已导出 '+rows.length+' 个词。','Exported '+rows.length+(rows.length===1?' word':' words')+' for Anki.'));
  }
  async function save(patch){
    const cur=(await browser.storage.local.get('settings')).settings||{};
    await browser.storage.local.set({settings:{...cur,...patch}});Object.assign(s,patch);
  }
  function drawSettings(){
    const box=$('settings');box.replaceChildren();
    const note=t=>box.append(el('p','note',t));
    box.append(el('h2','',L('弹窗快捷键','Popup shortcuts')));
    const [p,v,b,x]=[s.keyPlay||'p',s.keyCompare||'v',s.keyBreak||'b',s.keyVerb||'x'].map(k=>k.toUpperCase());
    note(L(p+' 发音，Shift + '+p+' 切换地区试听，'+v+' 对比，'+b+' 拆字，'+x+' 保存离合词，Esc 返回。',
      p+' plays audio. Shift + '+p+' tries the other region. '+v+' compares words, '+b+' shows character meanings, '+x+' saves a split verb, and Esc returns.'));
    const region=el('select');
    for(const [k,name] of [['TW',L('台湾','Taiwan')],['CN',L('大陆','Mainland China')]])region.add(new Option(name,k));
    region.value=s.studyRegion||'TW';region.onchange=()=>save({studyRegion:region.value});
    const line=el('label','switch',L('首选普通话发音','Preferred Mandarin pronunciation'));line.append(region);box.append(line);
    const toggle=(name,key,initial)=>{
      const label=el('label','switch'),tick=el('input');tick.type='checkbox';tick.checked=initial;
      tick.onchange=()=>save({[key]:tick.checked});label.append(tick,name);box.append(label);
    };
    toggle(L('词本身按声调上色','Color the word itself by tone'),'colorHead',s.colorHead!==false);
    toggle(L('优先使用在线真人录音','Try online human recordings first'),'studyRecordings',!!s.studyRecordings);
    note(L('仅在手动播放时发送单个词。台湾录音来自萌典，大陆录音来自 GitHub。找不到录音时尝试本机中文语音，地区可能不同。','Only on playback, the selected word goes to Moedict for Taiwan or GitHub for mainland audio. Missing recordings fall back to an installed Mandarin voice, which may have a different accent.'));
    const credits=el('p','note');
    for(const [label,url] of [['萌典 · 教育部国语辞典','https://www.moedict.tw/'],['Yue Tan · Shtooka / audio-cmn · CC BY-SA','https://github.com/hugolpz/audio-cmn']]){
      const a=el('a','',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';credits.append(a,'  ');
    }
    box.append(credits,el('h2','',L('本机记录','Local collection')));
    note(L('只在勾选的网站记录。近 30 天的次数、最多 300 条例句仅保存在本机，不进入常规备份或同步。手动存下的词另行保存。','Enable each site in the toolbar menu. Counts and up to 300 sentence candidates stay on this device for 30 days, outside sync and backups. Manually saved words are separate.'));
    for(const host of report.sites){
      const line=el('div','item',host);
      line.append(button(L('停止记录','Stop collecting'),async()=>{await ask('studyOff',{host});await refresh()}));
      box.append(line);
    }
    box.append(button(L('清除阅读次数和候选例句','Clear reading counts and sentence candidates'),async()=>{
      if(confirm(L('确定清除？已存的词不会受影响。','Clear counts and candidates? Your saved words are unaffected.'))){
        await ask('studyClear');chosen.clear();await refresh();
      }
    },'danger'));
  }
  window.addEventListener('focus',()=>{if(report)refresh()});
  await refresh();
})().catch(err=>{document.getElementById('notice').textContent=err.message});
