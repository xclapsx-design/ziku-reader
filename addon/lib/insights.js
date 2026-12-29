// Local usage notes. Keep a label, constraint and natural example together.
const ZkInsights = (() => {
  'use strict';
  const groups = new Map();
  const lessons = [
    ['特殊|outside the normal rules or circumstances|情况特殊，这次就破例吧。','特别|special, or especially before an adjective|她今天特别开心。','独特|distinctive, unlike others|这家店的风格很独特。','特定|specified or restricted to a particular set|优惠只在特定时段有效。'],
    ['妥协|compromise to reach agreement|双方都不肯妥协。','让步|give ground on a particular point|价格方面我们可以让步。','迁就|accommodate someone at a cost to yourself|你不用事事都迁就我。'],
    ['明白|grasp a point or instruction|我明白你为什么生气了。','理解|understand reasoning or feelings|我能理解你的心情。','了解|be familiar with facts or a person|你了解这家公司吗？','懂|understand, often a skill or language|我听得懂一点台语。'],
    ['知道|know a fact|我知道他住在哪儿。','认识|recognize or be acquainted with|我跟她认识十年了。','熟悉|know well through experience|我对这一带很熟悉。'],
    ['觉得|express a personal impression|我觉得有点冷。','认为|state a considered opinion|专家认为还有风险。','以为|believe something, often mistakenly|我还以为你走了。'],
    ['突然|abruptly, or sudden as an adjective|这个决定太突然了。','忽然|all of a sudden, before a verb|他忽然笑了起来。','猛然|a sudden, forceful change|我猛然回过头。'],
    ['终于|finally after a wait or effort|我们终于到家了。','最后|the last step or outcome|最后再加一点盐。','总算|finally, with relief|雨总算停了。'],
    ['发现|notice or discover|我发现钥匙不见了。','发觉|become aware of something|他这才发觉自己说错了。','意识到|realize the significance|我意识到问题比想象中严重。'],
    ['适合|suit a person or purpose|这份工作适合你。','合适|be a good fit|这双鞋大小正合适。','恰当|appropriate in a particular context|这个词用得不太恰当。'],
    ['帮忙|help out, often separated|你能帮我一个忙吗？','帮助|help someone directly, also a noun|谢谢你的帮助。','协助|assist in a task, more formal|请协助我们调查。'],
    ['见面|meet one another, often with 跟|明天我们在哪儿见面？','碰面|meet up, conversational|下班后在门口碰面吧。','遇见|come across someone|我在车站遇见了老同学。'],
    ['生气|get angry in everyday speech|别生我的气。','气愤|angry about something unfair|听到这件事我很气愤。','恼火|annoyed or exasperated|一直断网真让人恼火。'],
    ['影响|affect something|别影响别人休息。','干扰|disrupt an activity or signal|噪音干扰了录音。','妨碍|get in the way of an action|车停在这里会妨碍通行。'],
    ['保持|keep a condition unchanged|请保持安静。','维持|sustain something with effort|他打两份工维持生计。','坚持|persist despite difficulty|我坚持每天读中文。'],
    ['提高|raise a level or standard|我想提高阅读速度。','改善|improve an existing condition|他的睡眠改善了。','改进|refine a method or product|我们得改进流程。','提升|boost quality, capacity or standing|这次培训提升了效率。'],
    ['解决|resolve a problem|问题已经解决了。','处理|deal with something|我先处理几封邮件。','应付|cope with a demand|我一个人应付不过来。','应对|respond to a situation strategically|我们该怎么应对变化？'],
    ['经过|pass through a place or process|我每天都经过这里。','通过|by means of, or pass a test|我通过了考试。','经历|experience an event personally|他经历过一次地震。'],
    ['尽管|although, or feel free to|有问题尽管问。','虽然|although, often paired with 但是|虽然很累，我还是去了。','即使|even if, hypothetical|即使下雨我也去。'],
    ['反而|instead, contrary to expectations|吃完饭反而更饿了。','反倒|instead, conversational|你这么一说我反倒放心了。','相反|introduce the opposite point|恰恰相反，我很喜欢。'],
    ['原来|originally, or a new realization|原来你也住这儿！','本来|initial intention or normal state|我本来不想去的。','起初|at first, followed by a change|起初我不太习惯。'],
    ['马上|right away in conversation|我马上就到。','立刻|immediately, more emphatic|请立刻停下来。','赶紧|hurry, often urging action|快下雨了，赶紧走吧。'],
    ['经常|regularly or frequently|他经常加班。','往往|a repeated pattern in given conditions|便宜的东西往往不耐用。','总是|always, sometimes a complaint|你怎么总是迟到？'],
    ['继续|continue an action|休息一下再继续吧。','持续|last for a period|大雨持续了三天。','连续|in succession without a break|我连续跑了五天。'],
    ['估计|estimate from limited information|我估计还得等半小时。','预计|forecast, often in a report|列车预计下午到站。','预料|anticipate an outcome|结果出乎我的预料。'],
    ['避免|avoid an unwanted outcome|尽量避免重复。','防止|prevent something from happening|锁好门，防止小偷进来。','防范|guard against a risk|大家要防范诈骗。'],
    ['反映|reflect or report a situation|数据反映了实际情况。','反应|respond or react|他半天才反应过来。'],
    ['权利|a right someone is entitled to|你有拒绝的权利。','权力|power to control or decide|没人能滥用权力。'],
    ['导致|cause an outcome, often negative|大雨导致航班取消。','造成|bring about a concrete effect|施工造成了不便。','引发|trigger a response or event|这句话引发了争议。'],
    ['折磨|cause prolonged pain or distress|失眠折磨了他好几个月。','折腾|wear someone out or keep fussing|别再折腾了，早点睡吧。','煎熬|the experience of suffering|等消息的日子很煎熬。'],
    ['努力|put in effort|我会继续努力。','尽力|do all one can|我已经尽力了。','争取|work to secure an opportunity|我争取周五之前交稿。'],
    ['忽略|overlook a detail|我忽略了一个细节。','忽视|fail to give enough attention|别忽视身体发出的信号。','无视|deliberately disregard|他无视了警告。'],
    ['承担|take on responsibility or cost|运费由谁承担？','承受|bear pressure or pain|他承受了很大的压力。','担任|hold a role or position|她担任这次活动的主持人。'],
    ['打算|intend to do something|你周末打算干吗？','计划|a concrete plan, or plan ahead|我们正在计划旅行。','准备|prepare, or be about to|我正准备出门。'],
    ['到底|press for an answer|你到底想说什么？','究竟|ask what is really the case|究竟发生了什么事？'],
    ['容易|easy to do or likely to happen|这里很容易迷路。','简单|uncomplicated|这道菜做法很简单。','轻松|without strain|这次考试很轻松。'],
    ['安全|safe from danger|这里晚上很安全。','安心|feel at ease|这样我就安心了。','放心|stop worrying about something|你放心，我会照顾他。'],
    ['机会|an opportunity|给我一次机会吧。','时机|the right moment|现在还不是好时机。','机遇|a significant favorable opening|这是难得的发展机遇。'],
    ['重要|of great importance|健康很重要。','主要|main or principal|主要原因是什么？','关键|decisive for the outcome|关键是时间不够。'],
    ['办法|a way to solve something|我再想想办法。','方式|the manner in which something is done|我喜欢他的说话方式。','方法|a systematic method|这个方法很有效。']
  ];
  for (const row of lessons) {
    const group = row.map(t => { const [word, meaning, example] = t.split('|'); return {word, meaning, example}; });
    for (const item of group) if (!groups.has(item.word)) groups.set(item.word, group);
  }

  // Match only when the cursor touches a lexical endpoint, never a pronoun in the gap.
  const person = '(?:我|你|他|她|您|大家|朋友|同事|别人|对方|老王)(?:们)?';
  const patterns = [
    ['帮忙','帮(?:了|过)?(?:'+person+')?(?:一?个|一点|这么个)?(?:大|小)?忙','help out'],
    ['见面','见(?:了|过)?(?:'+person+')?(?:一|两|几|三|最后一|个|一次|过|了)面','meet someone'],
    ['洗澡','洗(?:了|过)?(?:个|一个|了个|了|完|过|完了|过了)(?:热水|冷水)?澡','take a shower or bath'],
    ['生气','生(?:了|过)?'+person+'的气','be angry with someone'],
    ['睡觉','睡(?:了|过)?(?:个|一|一大|了|过|了个)(?:午|懒|好|大)?觉','sleep'],
    ['吃饭','吃(?:了|过)?(?:一?顿|个|完|了|过)(?:早|午|晚|好|大)?饭','have a meal'],
    ['聊天','聊(?:了|过)?(?:一会儿?|半天|个|了|过)天','chat'],
    ['打电话','打(?:了|过)?(?:一?个|两通|一通|几通|过|了)电话','make a phone call'],
    ['请假','请(?:了|过)?(?:一|两|三|几|半|个|一天|两天|三天|几天|半天)(?:天|年|病|事)?假','ask for time off'],
    ['散步','散(?:了|过)?(?:个|一会儿?|了|过|完)步','take a walk'],
    ['开会','开(?:了|过)?(?:一?个|了|过|完|几次)(?:短|长)?会','hold a meeting'],
    ['结婚','结(?:了|过|过一次|过两次|完)婚','get married'],
    ['离婚','离(?:了|过|过一次|过两次|完)婚','get divorced'],
    ['道歉','道(?:了|过)?(?:个|了|过|一次)歉','apologize'],
    ['迟到','迟(?:了)?(?:几|十|五|两|三)分钟到','arrive late'],
    ['跳舞','跳(?:了|过)?(?:个|一支|了|过|完|一会儿?)舞','dance'],
    ['唱歌','唱(?:了|过)?(?:一首|几首|了|过|完|一会儿?)歌','sing'],
    ['拍照','拍(?:了|过)?(?:一张|几张|个|了|过|完)照','take a photo'],
    ['排队','排(?:了|过)?(?:个|了|过|半天|好久|一会儿?)队','queue up'],
    ['吵架','吵(?:了|过)?(?:一?场|一|了|过)架','argue'],
    ['游泳','游(?:了|过)?(?:个|了|过|一会儿?)泳','swim'],
    ['上课','上(?:了|过)?(?:一节|两节|几节|完|过|了)课','attend class'],
    ['握手','握(?:了|过)?(?:个|了|过|一下)手','shake hands'],
    ['鞠躬','鞠(?:了|过)?(?:一?个|了|过)躬','bow']
  ].map(([base,pattern,en])=>[base,new RegExp(pattern,'g'),en]);
  function separated(key,before,after,ctx) {
    const text=before+key+after, start=before.length, end=start+key.length;
    for(const [base,re,en] of patterns) {
      if(!key.includes(base[0]) && !key.includes(base.at(-1))) continue;
      re.lastIndex=0;
      let m;
      while((m=re.exec(text))) {
        const a=m.index,b=a+m[0].length;
        if(m[0]===base || (a<start||a>=end) && (b-1<start||b-1>=end)) continue;
        if(base==='帮忙' && /碌|着/.test(text[b]||'')) continue;
        if(base==='见面' && /^面(?:包|条|粉|试)/.test(text.slice(b-1)))continue;
        const raw=ctx.before+ctx.form+ctx.after;
        return {base,en,offset:a-start,original:raw.slice(a,b),tones:tonesOf(base),syl:ZkDict.syllables(syllablesOf(base).join(' ')),py:ZkDict.marks(syllablesOf(base).join(' '))};
      }
    }
    return null;
  }
  const cues = [
    ['打',/^(?:了|过|个|了个)?电话/,'make a phone call'],['打',/^(?:了|过)?(?:篮球|网球|羽毛球|乒乓球|排球|棒球|游戏)/,'play a game or sport'],
    ['打',/^(?:了|过)?(?:人|他|她|我|你|孩子)/,'hit someone'],['打',/^(?:[一二三四五六七八九]|半|对)?折/,'give a discount'],
    ['打',/^(?:了|个|了个)?招呼/,'greet someone'],['打',/^车/,'hail a taxi'],['打',/^算/,'intend or plan'],
    ['开',/^(?:了|过)?(?:车|卡车|出租车)/,'drive'],['开',/^(?:了|过)?(?:会|会议)/,'hold a meeting'],['开',/^(?:门|窗|灯|空调)/,'open or switch on'],
    ['看',/^病/,'see a doctor'],['看',/^(?:书|报纸|杂志)/,'read'],['看',/^(?:电视|电影|比赛|视频)/,'watch'],
    ['花',/^(?:了|掉|光)?(?:钱|时间|[一二三四五六七八九十百千万两几\d])/,'spend'],
    ['吃',/^药/,'take medicine'],['带',/^(?:我|他|她|你|孩子)(?:去|来|到)/,'take someone along'],
    ['做',/^(?:饭|菜)/,'cook'],['上',/^(?:班|课|学)/,'go to work or class'],
    ['下',/^(?:雨|雪)/,'fall (of rain or snow)'],['坐',/^(?:车|火车|高铁|地铁|飞机|公交)/,'travel by'],
    ['换',/^(?:钱|外币|美元|人民币)/,'exchange currency'],['发',/^(?:信息|消息|邮件|短信)/,'send'],
    ['接',/^(?:电话|听)/,'answer a call'],['请',/^(?:客|你吃|大家吃|我吃)/,'treat someone'],
    ['还',/^(?:给|钱|书|债|款)/,'give back or repay'],['还',/^(?:没|在|有|要|能|会|不)/,'still or yet'],
    ['折',/^(?:衣服|纸|被子)/,'fold'],['地道',/^(?:的)?(?:中文|英语|口音|说法|台湾味)/,'authentic or idiomatic'],
    ['便宜',/^(?:了|点|一点|很多|得多)/,'inexpensive'],['特别',/^(?:好|贵|漂亮|难|开心|多|喜欢|想|高兴|累|忙)/,'especially'],
    ['方便',/^(?:的时候|吗|的话)/,'convenient or available']
  ];
  const fixed = {打篮球:'play basketball',打电话:'make a phone call',打人:'hit someone',打折:'give a discount',打车:'hail a taxi',打招呼:'greet someone',打游戏:'play video games',看电影:'watch a movie',吃药:'take medicine'};
  function meaning(key,before,after){
    if(fixed[key])return fixed[key];
    if(key==='花' && /朵$/.test(before))return 'flower';
    if(key==='打' && /^电话/.test(after) && /拨$/.test(before))return 'dial a number';
    if(key==='特别' && /^(?:的)?(?:情况|待遇|安排|要求|原因)/.test(after))return 'special or exceptional';
    if(key==='东西' && /买|拿|吃|卖|什么|个|些|找|收拾|带/.test(before.slice(-2)))return 'thing or object';
    if(key==='行' && /^(吗|不行|啊|吧|得通)/.test(after))return 'work or be acceptable';
    if(key==='开' && /把(?:门|窗|灯|空调)打?$/.test(before))return 'open or switch on';
    for (const [k,re,en] of cues) if(k===key && re.test(after))return en;
    return '';
  }
  function enrich(key,ctx,entries,before,after){
    const first=entries[0];
    const sense=meaning(key,before,after);
    if(first && sense) {
      first.senses=[sense,...first.senses.filter(x=>x.replace(/^to /,'')!==sense)];
      first.defs=first.senses.slice(0,4).join('; ');
    }
    const split=separated(key,before,after,{before:ctx?.before||'',after:ctx?.after||'',form:ctx?.form||key});
    return {split,contextSense:sense,compare:groups.has(key)};
  }

  // Prefer the reading in the compound over a character's standalone reading.
  function brief(key, wanted, before='',after=''){
    const rows=ZkDict.clean(dict.get(key)||[],key,false).entries;
    const ordered=ZkDict.rank(rows,key,before,after);
    const match=wanted && rows.find(x=>ZkDict.syllables(x.py)[0]?.[0].toLowerCase()===wanted[0].toLowerCase());
    const first=match||rows[ordered[0]?.e];
    const m=match?.senses[0]||ordered[0]?.s;
    return {word:key,syl:wanted?[wanted]:first?ZkDict.syllables(first.py):[],meaning:m?ZkDict.readable(m,false):gloss(key,before,after)};
  }
  function details(key,form,syllables,mode) {
    if(mode==='break') return {rows:[...form].map((word,i)=>{
      const simple=[...key][i]||segmenter.keyOf(word);
      const row=brief(simple,syllables?.[i],key.slice(0,i),key.slice(i+1));
      const notes={妥:'suitable, settled',协:'cooperate or coordinate',特:'special, particular',殊:'distinct, different',银:'silver',行:syllables?.[i]?.[0]==='háng'?'line of business or establishment':'go, travel or be acceptable'};
      return {...row,word,meaning:notes[simple]||row.meaning};
    })};
    const group=groups.get(key);
    if(group)return {rows:[...group].sort((a,b)=>Number(b.word===key)-Number(a.word===key)).map(item=>({...brief(item.word),...item}))};
    // When we have no hand-written contrast, show actual related compounds,
    // never label them synonyms solely because they share a character.
    const seen=new Set([key]), rows=[];
    for(const k of [...(usage[key]?.[0]||[]),...combosFor(key),...[...key].flatMap(c=>combosFor(c))]){
      if(seen.has(k)||!dict.has(k))continue;
      seen.add(k); const row=brief(k);
      if(row.meaning)rows.push({...row,example:chunks[k]?.[5]||''});
      if(rows.length>=4)break;
    }
    return {rows,related:true};
  }
  function detailsBrief(key,before='',after=''){
    const row=brief(key,null,before,after);
    return {py:row.syl.map(x=>x[0]).join(' '),meaning:meaning(key,before,after)||row.meaning};
  }
  return {enrich,details,detailsBrief};
})();
