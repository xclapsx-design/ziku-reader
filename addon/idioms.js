(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const boards=self.ZK_CROSSWORDS, gloss=self.ZK_GLOSSES;
  const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem('zk.cross.1.'+key))??fallback}catch{return fallback}};
  const save=(key,value)=>{try{localStorage.setItem('zk.cross.1.'+key,JSON.stringify(value))}catch{}};
  const shuffle=list=>{
    const copy=[...list];
    for(let i=copy.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [copy[i],copy[j]]=[copy[j],copy[i]];
    }
    return copy;
  };
  const el=(tag,text)=>{const b=document.createElement(tag);b.textContent=text;return b};
  const buttons=[...$('levels').children];
  const t=(zh,eng)=>english?eng:zh;
  let english=read('english',!navigator.language.startsWith('zh'));
  let level,index,id,cells,words,gaps,rack,filled,history,locked,done,selected,focus,peek;
  const cleared=new Set(read('cleared',[]));
  function openBoard(l,n,reset=false){
    level=l;index=(n+boards[l].length)%boards[l].length;id=l+'-'+index;
    save('level',l);save('index'+l,index);
    const board=boards[l][index];gaps=board.gaps;
    cells=new Map();
    words=board.words.map(([word,x,y,d],i)=>{
      const keys=Array.from(word,(c,j)=>{
        const k=10*y+x+j*(d?10:1);
        if(!cells.has(k))cells.set(k,{c,ids:[]});
        cells.get(k).ids.push(i);return k;
      });
      return {word,keys,d};
    });
    const state=reset?null:read('board'+id,null);
    const order=state?.rack;
    rack=Array.isArray(order)&&order.length===gaps.length&&new Set(order).size===gaps.length&&order.every(k=>gaps.includes(k))?order:shuffle(gaps);
    filled=new Map();history=[];locked=new Set();done=new Set();
    for(const [k,tile] of state?.filled||[]){
      if(gaps.includes(k)&&gaps.includes(tile)&&!filled.has(k)&&![...filled.values()].includes(tile)){
        filled.set(k,tile);history.push(k);
      }
    }
    focus=0;peek=false;selected=null;
    update();labels();render();
  }
  const value=k=>gaps.includes(k)?cells.get(filled.get(k))?.c:cells.get(k).c;
  const solved=()=>done.size===words.length;
  const free=k=>gaps.includes(k)&&!filled.has(k);
  const editable=k=>filled.has(k)&&!locked.has(k);
  const wrong=k=>editable(k)&&value(k)!==cells.get(k).c;
  function update(){
    done=new Set();locked=new Set();
    words.forEach(({keys},i)=>{
      if(keys.every(k=>value(k)===cells.get(k).c)){
        done.add(i);keys.forEach(k=>locked.add(k));
      }
    });
    if(solved()){cleared.add(id);save('cleared',[...cleared])}
    if(!free(selected)){
      const route=[...words[focus].keys,...gaps];
      selected=route.find(free)??null;
      if(selected!==null&&!words[focus].keys.includes(selected))
        focus=cells.get(selected).ids.find(i=>!done.has(i))??0;
    }
    save('board'+id,{rack,filled:[...filled]});
  }
  function pick(k){
    if(editable(k)){remove(k);return}
    const ids=cells.get(k).ids;
    const next=ids[(ids.indexOf(focus)+1)%ids.length];
    if(locked.has(k)||solved()){
      const other=ids.find(i=>!done.has(i));
      if(other==null){review(ids);return}
      focus=other;
    }else focus=next;
    selected=free(k)?k:words[focus].keys.find(free)??selected;
    peek=false;render();
  }
  function remove(k){
    if(!editable(k))return;
    filled.delete(k);history=history.filter(v=>v!==k);
    selected=k;focus=cells.get(k).ids[0];peek=false;update();render();
  }
  function place(tile){
    if(!free(selected)||[...filled.values()].includes(tile))return;
    const before=locked;
    filled.set(selected,tile);history.push(selected);peek=false;
    update();render(before);
  }
  function hint(){
    if(solved())return;
    if(selected===null)remove(gaps.find(wrong));
    if(!free(selected))return;
    const key=selected;
    // A copy of the needed tile may already be in an incorrect square.
    const used=new Set(filled.values()),matches=k=>cells.get(k).c===cells.get(key).c;
    let tile=rack.find(k=>!used.has(k)&&matches(k));
    if(tile==null){
      const moved=gaps.find(k=>wrong(k)&&matches(filled.get(k)));
      tile=filled.get(moved);filled.delete(moved);history=history.filter(k=>k!==moved);
    }
    place(tile);
  }
  function labels(){
    document.documentElement.lang=t('zh-CN','en');
    $('language').textContent=t('English','中文');
    $('home').setAttribute('aria-label',t('返回字库','Back to ZIKU'));
    $('levels').setAttribute('aria-label',t('难度','Difficulty'));
    buttons.forEach((b,i)=>{
      b.textContent=t(['初级','中级','高级'][i],['Easy','Medium','Hard'][i]);
      b.setAttribute('aria-pressed',i===level);
    });
    for(const [key,zh,en] of [['hint','提示','Hint'],['clue','词义','Meaning'],['undo','撤回','Undo'],['shuffle','打乱','Shuffle']])
      $(key).querySelector('span').textContent=t(zh,en);
    $('prev').setAttribute('aria-label',t('上一关','Previous board'));
    $('next').setAttribute('aria-label',t('下一关','Next board'));
    $('stage').textContent=t('第 '+(index+1)+' 关','Board '+(index+1))+'  /  '+boards[level].length+'  ▾';
    $('stage').title=t('选择关卡','Select board');
    $('close').setAttribute('aria-label',t('关闭','Close'));
    $('reset').textContent=t('↻ 重新开始','↻ Restart board');
    $('winTitle').textContent=t('过关了！','Board complete!');
    $('advance').textContent=t('下一关 →','Next board →');
    $('review').textContent=t('复习成语','Review idioms');
  }
  function render(before){
    const grid=$('board'),bank=$('bank');
    const cols=1+Math.max(...[...cells.keys()].map(k=>k%10));
    const rows=1+Math.floor(Math.max(...cells.keys())/10);
    grid.style.setProperty('--cols',cols);grid.style.setProperty('--rows',rows);
    const missed=new Set();
    for(const {keys} of words)if(keys.every(value))for(const k of keys)if(wrong(k))missed.add(k);
    grid.replaceChildren();
    for(const k of [...cells.keys()].sort((a,b)=>a-b)){
      const c=value(k),b=el('button',c||'');
      b.style.gridColumn=k%10+1;b.style.gridRow=Math.floor(k/10)+1;
      b.lang='zh-CN';b.className='cell';
      if(locked.has(k))b.classList.add('locked');
      else if(free(k))b.classList.add('open');
      else if(editable(k))b.classList.add('placed');
      if(missed.has(k))b.classList.add('wrong');
      if(!solved()&&words[focus].keys.includes(k)&&!locked.has(k))b.classList.add('focusWord');
      if(selected===k)b.classList.add('active');
      if(before&&locked.has(k)&&!before.has(k))b.classList.add('just');
      b.setAttribute('aria-label',(c||t('空格','Blank'))+' · '+(Math.floor(k/10)+1)+','+(k%10+1));
      b.setAttribute('aria-pressed',selected===k);
      b.onclick=()=>pick(k);grid.append(b);
    }
    $('dots').replaceChildren(...words.map((_,i)=>el('i','')));
    [...$('dots').children].slice(0,done.size).forEach(i=>i.className='done');
    $('score').textContent=done.size+' / '+words.length+t(' 条成语',' idioms');
    $('total').textContent=t('已过关 ','Cleared ')+cleared.size+' / '+boards.flat().length;
    $('won').hidden=!solved();$('tray').hidden=solved();
    if(solved())return;
    const used=new Set(filled.values());
    const across=Math.ceil(rack.length/2);
    bank.style.setProperty('--across',across);bank.style.width='min(100%, '+(across*58-7)+'px)';
    bank.replaceChildren(...rack.map(k=>{
      const b=el('button',used.has(k)?'':cells.get(k).c);
      b.lang='zh-CN';b.className='piece';b.disabled=used.has(k)||selected===null;
      if(used.has(k))b.setAttribute('aria-hidden','true');
      b.onclick=()=>place(k);return b;
    }));
    $('undo').disabled=!history.some(editable);
    $('info').classList.toggle('error',missed.size>0&&!peek);
    if(peek){
      const w=words[focus];
      $('info').textContent=(w.d?'↓ ':'→ ')+gloss[w.word][1];
    }else if(missed.size)$('info').textContent=t('点红色的字退回，再试一次。','Tap a red tile to return it and try again.');
    else if(before&&locked.size>before.size){
      const w=words.find(({keys})=>keys.every(k=>locked.has(k))&&keys.some(k=>!before.has(k)));
      $('info').textContent=w.word+' · '+gloss[w.word][0];
    }else $('info').textContent=t('点空格，再选下方的字。横竖共用一个字。','Tap a blank, then a tile. Crossings share one character.');
  }
  function dialog(title,items,cls=''){
    $('dialogTitle').textContent=title;
    $('content').className=cls;$('content').replaceChildren(...items);$('dialog').showModal();
  }
  function review(ids){
    dialog(t('成语释义','Idiom meanings'),ids.filter(i=>done.has(i)).map(i=>{
      const {word}=words[i], [py,en]=gloss[word];
      const a=el('article','');a.append(el('b',word),el('small',py),el('p',en));return a;
    }));
  }
  $('stage').onclick=()=>dialog(t('选择关卡','Choose a board'),boards[level].map((_,n)=>{
    const b=el('button',n+1);
    if(cleared.has(level+'-'+n))b.className='cleared';
    if(n===index)b.className='current';
    b.onclick=()=>{$('dialog').close();openBoard(level,n)};return b;
  }),'levels');
  $('close').onclick=()=>$('dialog').close();
  $('review').onclick=()=>review([...done]);
  $('advance').onclick=$('next').onclick=()=>openBoard(level,index+1);
  $('prev').onclick=()=>openBoard(level,index-1);
  $('reset').onclick=()=>openBoard(level,index,true);
  $('hint').onclick=hint;
  $('clue').onclick=()=>{peek=!peek;render()};
  $('undo').onclick=()=>remove(history.findLast(editable));
  $('shuffle').onclick=()=>{rack=shuffle(rack);update();render()};
  $('language').onclick=()=>{english=!english;save('english',english);labels();render()};
  if(location.protocol==='moz-extension:')$('home').href='options.html';
  function resume(i){
    const n=read('index'+i,0);
    openBoard(i,Number.isInteger(n)&&boards[i][n]?n:0);
  }
  buttons.forEach((b,i)=>b.onclick=()=>resume(i));
  const start=read('level',0);resume([0,1,2].includes(start)?start:0);
})();
