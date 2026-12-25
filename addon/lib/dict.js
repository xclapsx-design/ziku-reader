// Turns raw CC-CEDICT rows into what the popup shows: variants folded in, measure words and
// Taiwan readings pulled out, cross references readable, and the senses ordered for the sentence.
(function (root) {
  'use strict';
  const TONE_MARKS = { a: 'āáǎàa', e: 'ēéěèe', i: 'īíǐìi', o: 'ōóǒòo', u: 'ūúǔùu', 'ü': 'ǖǘǚǜü' };
  function mark(syl) {
    const m = syl.match(/^([a-zA-Zü:]+)([1-5])$/);
    if (!m) return syl;
    const s = m[1].replace(/u:/g, 'ü').replace(/U:/g, 'Ü'), tone = Number(m[2]) - 1, lower = s.toLowerCase();
    let idx = -1;
    if (lower.includes('a')) idx = lower.indexOf('a');
    else if (lower.includes('e')) idx = lower.indexOf('e');
    else if (lower.includes('ou')) idx = lower.indexOf('o');
    else for (let i = lower.length - 1; i >= 0; i--) if ('iouü'.includes(lower[i])) { idx = i; break; }
    if (idx < 0) return s;
    let c = TONE_MARKS[lower[idx]][tone];
    if (s[idx] !== lower[idx]) c = c.toUpperCase();
    return s.slice(0, idx) + c + s.slice(idx + 1);
  }
  const marks = (p) => p.split(' ').map(mark).join(' ');
  // [['jiàn', 4], ...] so the popup can colour each syllable
  const syllables = (p) => p.split(' ').map(s => { const m = s.match(/([1-5])$/); return [mark(s), m ? Number(m[1]) : 0]; });

  // 劍|剑[jian4] -> 剑 (jiàn); in a traditional page the traditional form is kept
  const REF = /([^\s\x00-\x7f，。；、（）]+)(?:\|([^\s\x00-\x7f，。；、（）]+))?\[([^\]]+)\]/g;
  const BARE = /([\u3400-\u9fff]+)\|([\u3400-\u9fff]+)/g;
  const readable = (t, trad) => t.replace(REF, (_, a, b, p) => `${trad ? a : (b || a)} (${marks(p)})`).replace(BARE, (_, a, b) => (trad ? a : b));

  const VARIANT = /^(?:\([^)]*\) ?)?(?:(?:old|archaic|erroneous|Japanese|ancient|obsolete|nonstandard|common|alternative) )*(?:variant|form) of /i;
  const RARE = /\((?:old|archaic|dialect|bird species|chemistry|botany|zoology|Buddhism|Tw\) \(archaic|bound form|loanword|geology|taxonomy|typography)|^(?:old |archaic|surname |abbr\. for|used in |see (?!also))/i;

  // rows: [[trad, pinyin, defs], ...] of one simplified word
  function clean(rows, form, isTrad) {
    let list = rows.map(([t, p, d]) => {
      const e = { trad: t, py: p, senses: [], mw: [], tw: [], proper: /^[A-Z]/.test(p), variantOf: null };
      for (const raw of d.split('/')) {
        const s = raw.trim();
        if (!s) continue;
        if (s.startsWith('CL:')) {
          for (const x of s.slice(3).split(',')) { const m = x.match(/^([^\[|]+)(?:\|([^\[]+))?/); if (m) e.mw.push(isTrad ? m[1] : (m[2] || m[1])); }
          continue;
        }
        const tw = s.match(/^(?:also |Also )?Taiwan pr\. \[([^\]]+)\]$/);
        if (tw) { e.tw.push(tw[1]); continue; }
        if (VARIANT.test(s)) { const m = s.match(/of ([^\s|\[]+)/); e.variantOf = m && m[1]; continue; }
        // a reading note at the end of a real sense
        const t2 = s.match(/^(.*?)[;,]? ?\(?Taiwan pr\. \[([^\]]+)\]\)?$/);
        if (t2 && t2[1]) { e.tw.push(t2[2]); e.senses.push(t2[1]); continue; }
        e.senses.push(s);
      }
      return e;
    });
    // on a traditional page 髮 and 發 are different words
    if (form && list.some(e => e.trad === form && e.senses.length) && list.some(e => e.trad !== form)) {
      const exact = list.filter(e => e.trad === form);
      if (isTrad) list = exact;
    }
    const real = list.filter(e => e.senses.length), variants = [];
    const out = [];
    for (const e of list) {
      if (!e.senses.length) { if (e.trad) variants.push(e.trad); continue; }
      const same = out.find(o => o.py.toLowerCase() === e.py.toLowerCase() && o.proper === e.proper);
      if (same) {
        for (const s of e.senses) if (!same.senses.includes(s)) same.senses.push(s);
        for (const m of e.mw) if (!same.mw.includes(m)) same.mw.push(m);
        if (!same.trads.includes(e.trad)) same.trads.push(e.trad);
        continue;
      }
      out.push({ ...e, trads: [e.trad] });
    }
    return { entries: out, variants: real.length ? [...new Set(variants)] : [], variantOf: real.length ? null : (list.find(e => e.variantOf) || {}).variantOf || null };
  }

  // Which reading a common 多音字 has here. [test on text before, test on text after, pinyin]
  const READ = {
    还: [[/(没|已|已经|来|去|得|快|先|记得|忘了)$/, /^(你|我|他|她|钱|给|人)/, 'huan2'], [, /^(你|我|他|她|人家)?的?(钱|书|给|债|贷|款|清|掉|了)/, 'huan2'], [/(归|偿|退|要|该)$/, /^(?![是有没在要会能可不])/, 'huan2'], [, , 'hai2']],
    得: [[/(我|你|他|她|们|就|还|总|也|都|可|必)$/, /^[\u4e00-\u9fff]/, 'dei3'], [/[\u4e00-\u9fff]$/, , 'de5']],
    地: [[/(土|大|在|这|那|此|本|当|外|各|产|场|块)$/, , 'di4'], [/[\u4e00-\u9fff]{2}$/, /^[\u4e00-\u9fff]/, 'de5']],
    着: [[/(睡|找|猜|点|见|用不|够不|睡不)$/, , 'zhao2'], [/[\u4e00-\u9fff]$/, , 'zhe5']],
    了: [[/(不|得|受不|忘不)$/, , 'liao3'], [, , 'le5']],
    长: [[/(校|市|家|会|部|队|班|成|生|增|助|院|局|船)$/, , 'zhang3'], [, /^(大|高|得|出|满|胖|相|辈|在)/, 'zhang3'], [, , 'chang2']],
    行: [[/(银|同|内|外|各|一|两|几|第.|每)$/, , 'hang2'], [, /^(业|列|情|家|长)/, 'hang2'], [, , 'xing2']],
    重: [[, /^(新|复|来|做|写|看|启|建|逢|叠|申|返|播|读|回)/, 'chong2'], [, , 'zhong4']],
    都: [[/(首|古|帝|迁)$/, , 'du1'], [, /^(市|城)/, 'du1'], [, , 'dou1']],
    为: [[/(成|认|作|变|称|分|视|以|名|改|评|定|译)$/, , 'wei2'], [, /^(了|什么|何|你|我|他|她|此|人民|谁)/, 'wei4']],
    背: [[, /^(着|包|了|书包|起|负|锅)/, 'bei1'], [, , 'bei4']],
    差: [[/(出|公)$/, , 'chai1'], [, /^(距|别|异|价)/, 'cha1'], [, , 'cha4']],
    当: [[, /^(作|成|真|回事|做)/, 'dang4'], [/(上|恰|适)$/, , 'dang4'], [, , 'dang1']],
    教: [[, /^(我|你|他|她|人|书|课|会|过|中文|英文|汉语|学生|得)/, 'jiao1'], [, , 'jiao4']],
    空: [[/(有|没|抽|没有)$/, , 'kong4'], [, /^(闲|白|位|格|缺)/, 'kong4'], [, , 'kong1']],
    只: [[/(一|两|三|四|五|六|七|八|九|十|几|这|那|每|\d)$/, , 'zhi1'], [, , 'zhi3']],
    种: [[, /^(菜|花|树|地|田|草|下|了|植|在)/, 'zhong4'], [, , 'zhong3']],
    中: [[, /^(奖|了|毒|计|招|弹|枪|暑|风)/, 'zhong4'], [, , 'zhong1']],
    转: [[/(打|团团|旋)$/, , 'zhuan4'], [, , 'zhuan3']],
    倒: [[, /^(是|不|也|水|茶|车|数|退|垃圾|挺|没)/, 'dao4'], [/(反|颠)$/, , 'dao4'], [, , 'dao3']],
    看: [[, /^(门|家|守|孩子)/, 'kan1'], [, , 'kan4']],
    好: [[/(爱|癖|喜)$/, , 'hao4'], [, /^(奇|学|客|色|战|吃懒)/, 'hao4'], [, , 'hao3']],
    干: [[, /^(净|燥|杯|旱|脆|饭)/, 'gan1'], [, , 'gan4']],
    难: [[/(灾|遇|逃|苦|落)$/, , 'nan4'], [, , 'nan2']],
    乐: [[/(音|器|民|声|奏)$/, , 'yue4'], [, /^(队|器|曲|谱|团)/, 'yue4'], [, , 'le4']],
    假: [[/(放|请|暑|寒|休|年|病|度)$/, , 'jia4'], [, /^(期|日|条)/, 'jia4'], [, , 'jia3']],
    量: [[, /^(体温|一下|身高|血压|尺寸)/, 'liang2'], [, , 'liang4']],
    分: [[/(水|成|过|充|本|身|部|养)$/, , 'fen4'], [, , 'fen1']],
    少: [[, /^(年|女|爷|妇)/, 'shao4'], [, , 'shao3']],
    数: [[, /^(一|了|数|不清|着)/, 'shu3'], [, , 'shu4']],
    相: [[/(照|真|长|亮|面|洋)$/, , 'xiang4'], [, , 'xiang1']]
  };
  // the everyday reading of other characters with several, so 说 never opens with shuì
  const USUAL = {};
  for (const x of ('说shuo1 觉jue2 见jian4 角jiao3 给gei3 会hui4 和he2 没mei2 大da4 上shang4 那na4 哪na3 不bu4 应ying1 切qie1 答da2 发fa1 传chuan2 调tiao2 弹dan4 曾ceng2 处chu4 便bian4 正zheng4 强qiang2 兴xing4 系xi4 结jie2 ' +
    '间jian1 将jiang1 血xue4 色se4 石shi2 薄bao2 折zhe2 省sheng3 落luo4 几ji3 夹jia1 降jiang4 任ren4 藏cang2 朝chao2 称cheng1 冲chong1 创chuang4 恶e4 更geng4 划hua4 奇qi2 卷juan3 似si4 吐tu3 鲜xian1 校xiao4 与yu3 扎zha1 炸zha4 ' +
    '占zhan4 涨zhang3 挣zheng4 钻zuan1 作zuo4 读du2 食shi2 车che1 万wan4 单dan1 合he2 家jia1 红hong2 被bei4 把ba3 打da3 过guo4 什shen2 们men5 吗ma5 呢ne5 吧ba5 啊a5 其qi2 可ke3 比bi3 能neng2 要yao4 有you3 是shi4 尽jin4 供gong1 ' +
    '参can1 担dan1 度du4 服fu2 观guan1 号hao4 荷he2 喝he1 华hua2 晃huang4 济ji4 据ju4 圈quan1 勒le4 俩lia3 陆lu4 露lu4 论lun4 模mo2 磨mo2 宁ning2 迫po4 铺pu1 舍she3 盛sheng4 刺ci4 散san4 扫sao3 杀sha1 熟shu2 帖tie3 通tong1 王wang2 吓xia4 旋xuan2 咽yan4 饮yin3 脏zang1 粘zhan1 症zheng4 殖zhi2 属shu3 仔zi3').split(' ')) USUAL[x[0]] = x.slice(1);
  for (const x of ('的de5 这zhe4 着zhe5 为wei4 得de5 个ge4 听ting1 无wu2 同tong2 头tou2 约yue1 南nan2 派pai4 子zi3 写xie3 若ruo4 台tai2 边bian1 儿er2 别bie2 远yuan3 拉la1 场chang3 跑pao3 么me5 亲qin1 待dai4 提ti2 啦la5 离li2 体ti3 呀ya5 令ling' +
    '4 足zu2 罢ba4 居ju1 率lu:4 六liu4 底di3 洞dong4 阿a1 片pian4 奔ben1 解jie3 抢qiang3 弄nong4 厂chang3 追zhui1 板ban3 页ye4 咱zan2 节jie2 广guang3 叶ye4 压ya1 语yu3 稍shao1 雨yu3 骑qi2 泥ni2 渐jian4 横heng2 汗han4 格ge2 遂su' +
    'i4 乘cheng2 汤tang1 夫fu1 圣sheng4 骨gu3 绿lu:4 丁ding1 炮pao4 侧ce4 哦o4 嘛ma5 载zai4 般ban1 衣yi1 岭ling3 洗xi3 劲jin4 术shu4 哼heng1 脉mai4 价jia4 蒙meng2 卡ka3 挡dang3 沙sha1 塞sai1 尾wei3 累lei4 曲qu3 浅qian3 挑tiao1' +
    ' 扇shan4 识shi2 怔zheng4 氏shi4 哈ha1 监jian1 蛇she2 唉ai1 埋mai2 泡pao4 涌yong3 嗯en4 抹mo3 喂wei4 壳ke2 采cai3 刷shua1 猫mao1 撒sa1 颈jing3 哄hong3 赚zhuan4 臭chou4 摩mo2 踏ta4 尿niao4 溜liu1 禁jin4 铅qian1 乌wu1 挨ai1 ' +
    '隐yin3 妻qi1 凉liang2 阙que4 伯bo2 隆long2 仇chou2 砌qi4 胖pang4 冠guan4 委wei3 劈pi1 堡bao3 缝feng4 杆gan1 俊jun4 削xiao1 咋za3 叉cha1 拾shi2 虾xia1 囊nang2 轴zhou2 哟yo1 搂lou3 晕yun1 爪zhua3 蹲dun1 舌she2 喷pen1 歪wai1' +
    ' 侯hou2 熬ao2 姆mu3 菌jun1 闷men4 谜mi2 肚du4 拽zhuai4 仆pu2 扒ba1 粥zhou1 耶ye1 予yu3 娜na4 菲fei1 哇wa1 坊fang1 剥bo1 秘mi4 丧sang4 否fou3 唯wei2 泊bo2 乙yi3 搁ge1 屏ping2 笼long2 嵌qian4 倘tang3 渠qu2 佣yong1 棱leng2 龟g' +
    'ui1 芯xin1 荫yin1 宿su4 尺chi3 禅chan2 扛kang2 屯tun2 卜bu3 咳ke2 荤hun1 藉jie4 嚼jiao2 喇la3 适shi4 匾bian3 耙ba4 剿jiao3 姥lao3 哗hua1 栖qi1 呛qiang1 咧lie3 柜gui4 畜chu4 磅bang4 趟tang4 拧ning3 腊la4 澄cheng2 刨bao4 芥' +
    'jie4 苔tai1 褪tui4 糊hu2 逮dai3 甭beng2 翘qiao4 揣chuai1 驮tuo2 镐gao3 兹zi1 捋lu:3 雀que4 蹬deng1 攒zan3 溃kui4 淋lin2 幢chuang2 络luo4 眯mi1 撇pie3 腌yan1 撩liao2 绷beng1 吱zhi1').split(' ')) if (!USUAL[x[0]]) USUAL[x[0]] = x.slice(1);
  // two-character words whose first dictionary entry is not the everyday word (东西 'things', 结果 'result')
  for (const x of '地方di4_fang5 东西dong1_xi5 结果jie2_guo3 重点zhong4_dian3 告诉gao4_su5 人家ren2_jia5 故事gu4_shi5 教学jiao4_xue2 好处hao3_chu5 大夫dai4_fu5 便宜pian2_yi5 媳妇xi2_fu5 买卖mai3_mai5 生意sheng1_yi5 本事ben3_shi5 得罪de2_zui5 工夫gong1_fu5 琢磨zuo2_mo5 分量fen4_liang4 看好kan4_hao3 结实jie1_shi5 地道di4_dao5 失调shi1_tiao2 出息chu1_xi5 大方da4_fang5 单子dan1_zi5 卷子juan4_zi5 落空luo4_kong1 差事chai1_shi5 所长suo3_zhang3 照应zhao4_ying5 字帖zi4_tie4 中招zhong4_zhao1 裁缝cai2_feng5 不了bu4_liao3 世故shi4_gu5 过来guo4_lai5 行头xing2_tou5 乖乖guai1_guai1 杆子gan1_zi5 大爷da4_ye5 摆设bai3_she5'.split(' ')) USUAL[x.slice(0, 2)] = x.slice(2).replace(/_/g, ' ');
  function reading(key, before, after) {
    for (const [b, a, py] of READ[key] || []) if ((!b || b.test(before)) && (!a || a.test(after))) return py;
    return USUAL[key] || null;
  }

  // Order the senses for this sentence. Cheap grammar cues, not understanding: the rest stay one key away.
  function rank(entries, key, before, after) {
    const py = reading(key, before, after);
    const last2 = before.slice(-2), num = /[一二两兩三四五六七八九十百千几幾这這那每半数數第\d]$/.test(before);
    const verbCue = /^(了|着|著|过|過|一下|起来|起來|下去|出)/.test(after) || /(不|没|沒|别|別|想|要|会|會|能|可以|去|来|應該|应该|把.{1,4}|开始|開始|正在|在|一起|互相|地)$/.test(before);
    const adjCue = /(很|太|真|更|最|非常|挺|特别|特別|好|有点|有點|比较|比較|这么|這麼|那么|那麼|越来越|越來越|十分)$/.test(before);
    const nounCue = !adjCue && (/(的|个|個|种|種|把|条|條|张|張|位|场|場|份|项|項|些|有|家|门|門)$/.test(last2) || (num && !/^[了过過]/.test(after)));
    const all = [];
    entries.forEach((e, ei) => e.senses.forEach((s, si) => {
      let v = -si * 0.6 - ei * 1.2;
      const isVerb = /^(\([^)]*\) ?)*to /.test(s), isCl = /classifier for|measure word/i.test(s), isNoun = !isVerb && !isCl;
      if (py) v += e.py.toLowerCase() === py ? 6 : -4;
      if (e.proper && entries.some(x => !x.proper)) v -= 8;
      if (RARE.test(s)) v -= 2.5;
      if (isCl) v += num ? 5 : -3;
      if (isVerb && verbCue) v += 2.2;
      if (isVerb && adjCue) v -= 1.2;
      if (isNoun && nounCue) v += 2;
      if (isNoun && adjCue) v += 1;
      if (isNoun && verbCue && !nounCue) v -= 0.8;
      all.push({ e: ei, s, v, i: all.length });
    }));
    all.sort((a, b) => b.v - a.v || a.i - b.i);
    return all;
  }

  // Longest phrase that covers the hovered word. `text` is already simplified, one char per char.
  function longest(text, a, b, has, max = 14) {
    for (let L = Math.min(max, text.length); L > b - a; L--) {
      for (let s = Math.max(0, b - L); s <= a && s + L <= text.length; s++) {
        const w = text.slice(s, s + L), hit = has(w, L, s);
        if (hit) return { start: s, end: s + L, w, hit };
      }
    }
    return null;
  }

  // 随着…的增长 counts as present when its parts appear in order
  function collInText(c, text) {
    let at = 0;
    for (const part of c.split('…')) { if (!part) continue; const i = text.indexOf(part, at); if (i < 0) return false; at = i + part.length; }
    return true;
  }

  root.ZkDict = { marks, syllables, readable, clean, rank, reading, longest, collInText };
  if (typeof module !== 'undefined') module.exports = root.ZkDict;
})(typeof self !== 'undefined' ? self : globalThis);
