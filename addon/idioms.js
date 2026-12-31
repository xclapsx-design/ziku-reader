(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const levels=[...$('levels').children], bank=self.ZK_IDIOMS;
  const extension=location.protocol==='moz-extension:';
  const read=(k,d)=>{try{return localStorage.getItem('zk.tiles.'+k)??d}catch{return d}};
  const save=(k,v)=>{try{localStorage.setItem('zk.tiles.'+k,v)}catch{}};
  let en=read('lang',navigator.language.startsWith('zh')?'zh':'en')==='en';
  const t=(zh,eng)=>en?eng:zh;
  const count=5;
  let level,deck,results,rack,picked,tries,hints,solved,feedback;
  const entry=()=>deck[results.length-(solved?1:0)];
  const points=()=>results.reduce((sum,r)=>sum+r.points,0);
  const best=()=>Number(read('best'+level,0))||0;
  const shuffled=items=>{
    const a=[...items];
    for(let i=a.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [a[i],a[j]]=[a[j],a[i]];
    }
    return a;
  };
  const distractors=[...new Set(bank.flat().flatMap(r=>[...r[0]]))];
  function mix(){
    // Keep indices distinct, including two tiles showing the same character.
    const original=rack.join('');
    const order=shuffled(rack.keys());
    const first=()=>order.slice(0,4).map(i=>rack[i]).join('');
    if(first()===entry()[0] || order.map(i=>rack[i]).join('')===original){
      const j=order.findIndex(i=>rack[i]!==rack[order[0]]);
      [order[0],order[j]]=[order[j],order[0]];
    }
    if(first()===entry()[0]){
      const j=order.findIndex(i=>rack[i]!==rack[order[0]]);
      [order[0],order[j]]=[order[j],order[0]];
    }
    picked=picked.map(i=>order.indexOf(i));
    rack=order.map(i=>rack[i]);
  }
  function start(n,repeat=false){
    if(!repeat && n===level)return;
    level=n;save('level',n);
    const previous=deck||[];
    deck=shuffled(bank[n].filter(row=>!previous.includes(row))).slice(0,count);
    results=[];
    $('finish').hidden=true;$('play').hidden=false;
    next();
  }
  function next(){
    solved=false;tries=hints=0;picked=[];feedback='';
    const word=entry()[0];
    rack=[...word,...shuffled(distractors.filter(c=>!word.includes(c))).slice(0,level*2)];
    mix();render();
  }
  function choose(i){
    if(solved||picked.includes(i)||picked.length>=4)return;
    picked.push(i);feedback='';drawTiles();
  }
  function undo(i){
    if(solved||i<0||i>=picked.length)return;
    picked.splice(i,1);feedback='';drawTiles();
  }
  function complete(reveal){
    if(solved)return;
    const row=entry();
    if(!reveal && picked.map(i=>rack[i]).join('')!==row[0]){
      tries++;feedback='retry';drawTiles();return;
    }
    solved=true;
    const value=reveal?0:Math.max(1,10-tries*2-hints*3);
    results.push({row,points:value});
    if(results.length===count && points()>best())save('best'+level,points());
    render();$('check').focus({preventScroll:true});
  }
  function check(){
    if($('play').hidden)return;
    if(solved){
      if(results.length===count){$('play').hidden=true;$('finish').hidden=false;render();$('again').focus({preventScroll:true})}
      else next();
    }else if(picked.length===4)complete(false);
  }
  function tile(c,i,slot,disabled,fn){
    const b=document.createElement('button');
    b.className='tile'+(c?'':' empty');b.disabled=disabled;
    b.textContent=c||String(i+1);b.lang='zh-CN';
    if(c)b.setAttribute('aria-label',(slot?t('移除','Remove '):t('选择','Choose '))+c);
    if(!slot){
      const key=document.createElement('small');key.textContent=i+1;
      b.append(key);
    }
    b.onclick=fn;return b;
  }
  function drawTiles(){
    const [word,py,meaning,sentence]=entry();
    const answer=picked.map(i=>rack[i]);
    const [before,after]=sentence.split('～');
    const blank=document.createElement('b');
    blank.textContent=solved?word:'＿＿＿＿';
    $('sentence').replaceChildren(before,blank,after);
    $('gloss').textContent=solved||level<2||hints?meaning:t('根据句意选择四个字','Use the sentence to choose four tiles');
    $('gloss').lang=!solved&&level===2&&!hints&&!en?'zh-CN':'en';
    $('slots').replaceChildren(...Array.from({length:4},(_,i)=>
      tile(solved?word[i]:answer[i],i,true,solved||i>=picked.length,()=>undo(i))));
    $('rack').classList.toggle('six',rack.length===6);
    $('rack').replaceChildren(...rack.map((c,i)=>tile(c,i,false,picked.includes(i),()=>choose(i))));
    $('note').textContent=solved?py+'  ·  +'+results.at(-1).points:
      feedback==='retry'?t('还差一点，点选上方的字可撤回。','Try again. Tap a placed tile to remove it.'):
      hints>(level===2?1:0)?t('首字是 ','Starts with ')+word[0]:
      t('已选 ','Selected ')+picked.length+' / 4';
    $('play').classList.toggle('done',solved);
    $('hint').disabled=hints>=(level===2?2:1);
    $('clear').disabled=!picked.length;
    $('check').disabled=!solved&&picked.length!==4;
    $('check').textContent=solved?(results.length===count?t('查看成绩','Results'):t('下一题','Next')):t('确认','Check');
    $('reveal').hidden=solved;
  }
  function render(){
    document.documentElement.lang=en?'en':'zh-CN';
    $('lang').textContent=en?'中文':'English';
    $('lang').lang=en?'zh-CN':'en';
    $('title').textContent=t('成语拼字','Idiom Tiles');
    $('home').setAttribute('aria-label',t('返回字库','Back to ZIKU'));
    $('levels').setAttribute('aria-label',t('难度','Difficulty'));
    levels.forEach((b,i)=>{
      b.textContent=t(['初级','中级','高级'][i],['Easy','Medium','Hard'][i]);
      b.setAttribute('aria-pressed',i===level);
    });
    $('best').textContent=t('最高分 ','Best ')+best()+' / 50';
    if(!$('finish').hidden){
      $('total').textContent=points()+' / 50';
      $('result').textContent=t('本局得分','Round complete');
      $('summary').textContent=t('答对 ','Solved ')+results.filter(r=>r.points).length+' / '+count;
      $('review').replaceChildren(...results.map(({row,points})=>{
        const box=document.createElement('div');
        for(const [tag,content] of [['b',row[0]],['small',row[1]],['strong','+'+points],['span',row[2]]]){
          const el=document.createElement(tag);el.textContent=content;box.append(el);
        }
        return box;
      }));
      $('again').textContent=t('再来一局','Play again');
      return;
    }
    const n=results.length+(solved?0:1);
    $('round').textContent=t('第 '+n+' / 5 题','Puzzle '+n+' / 5');
    $('score').textContent=points()+t(' 分',' pts');
    $('steps').replaceChildren(...deck.map((_,i)=>{
      const el=document.createElement('i');el.className=i===n-1?'active':i<n?'past':'';return el;
    }));
    $('prompt').textContent=t('依次点选四个字','Tap four tiles in order');
    $('shuffle').textContent=t('换个顺序 ↻','Shuffle ↻');
    $('clear').textContent=t('清空','Clear');
    $('hint').textContent=t('提示 −3','Hint −3');
    $('reveal').textContent=t('看答案（本题零分）','Show answer · 0 pts');
    drawTiles();
  }
  levels.forEach((b,i)=>b.onclick=()=>start(i));
  $('hint').onclick=()=>{hints++;feedback='';drawTiles()};
  $('clear').onclick=()=>{picked=[];feedback='';drawTiles()};
  $('shuffle').onclick=()=>{mix();drawTiles()};
  $('reveal').onclick=()=>complete(true);
  $('check').onclick=check;
  $('again').onclick=()=>start(level,true);
  $('lang').onclick=()=>{en=!en;save('lang',en?'en':'zh');render()};
  if(extension)$('home').href='options.html';
  document.addEventListener('keydown',e=>{
    if($('play').hidden||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||e.repeat)return;
    if(/^[1-8]$/.test(e.key)&&Number(e.key)<=rack.length){
      choose(Number(e.key)-1);
      if(picked.length===4 && !solved)$('check').focus({preventScroll:true});
    }
    else if(e.key==='Backspace'){e.preventDefault();undo(picked.length-1)}
    else if(e.key==='Enter' && (e.target===document.body||e.target===$('check'))){e.preventDefault();check()}
  });
  const saved=Number(read('level',0));
  start([0,1,2].includes(saved)?saved:0);
})();
