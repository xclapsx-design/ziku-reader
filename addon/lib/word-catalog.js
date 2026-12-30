// Shared by the Firefox background page and the phone reader worker.
// The catalog never seeds the user's word history, HSK baseline or sync file.
(function (root) {
  'use strict';
  const dict = root.ZkDict;
  let supplement = {}, pending;

  function loadSupplement(json) {
    supplement = JSON.parse(json);
  }
  function extendDictionary(table) {
    for (const [key, row] of Object.entries(supplement)) {
      if (!table.has(key)) table.set(key, [row]);
    }
  }
  function extendSegmenter(seg) {
    for (const [key, [trad]] of Object.entries(supplement)) {
      // Preserve existing frequencies and explicit user segmentation rules.
      seg.addWord(key, key, 6);
      if (trad !== key) seg.addWord(trad, key, 6);
    }
  }

  const specific = {
    台风: ['颱風', 'typhoon', 'tai2 feng1'],
    的: ['的', 'possessive or modifying particle', 'de5'],
    了: ['了', 'completed action or change of state', 'le5'],
    皮肤: ['皮膚', 'skin / cosmetic appearance in a game', 'pi2 fu1'],
    粉丝: ['粉絲', 'fan, follower / bean vermicelli', 'fen3 si1'],
    弹幕: ['彈幕', 'comments scrolling over a video / barrage', 'dan4 mu4'],
    直播: ['直播', 'to broadcast live / livestream', 'zhi2 bo1'],
    直播间: ['直播間', 'live studio / livestream room', 'zhi2 bo1 jian1'],
    副本: ['副本', 'copy / dungeon or instance in a game', 'fu4 ben3'],
    外挂: ['外掛', 'plug-in / game cheat', 'wai4 gua4'],
    主播: ['主播', 'news anchor / streamer', 'zhu3 bo1'],
    选举: ['選舉', 'election / to elect', 'xuan3 ju3'],
    穿搭: ['穿搭', 'to put an outfit together / outfit', 'chuan1 da1'],
    干: ['幹', 'to do / dry (gān)', 'gan4'],
    行: ['行', 'okay / to go / line of business (háng)', 'xing2'],
    都: ['都', 'all / both / even', 'dou1'],
    还: ['還', 'still / also / to return (huán)', 'hai2'],
    在: ['在', 'to be at / in the process of', 'zai4'],
    地: ['地', 'ground / adverbial particle (de)', 'di4'],
    是: ['是', 'to be / yes', 'shi4'],
    会: ['會', 'can / will / meeting', 'hui4'],
    不: ['不', 'not / no', 'bu4'],
    得: ['得', 'complement marker / to get (dé) / must (děi)', 'de5'],
    着: ['著', 'ongoing action marker', 'zhe5'],
    没: ['沒', 'not / have not', 'mei2'],
    为: ['為', 'for / to be (wéi)', 'wei4'],
    中: ['中', 'middle / in / among', 'zhong1'],
    个: ['個', 'general classifier', 'ge4']
  };

  // One backing key even when a word has several pronunciations or written forms.
  function describe(word, table) {
    const entries = table.get(word);
    if (!entries || !entries.length) return ['', '', ''];
    const preferred = specific[word];
    const wanted = preferred ? preferred[2] : dict.reading(word, '', '');
    const score = ([, py, g]) =>
      (wanted === py ? 14 : 0) - (/^[A-Z]/.test(py) ? 5 : 0) -
      (/^(?:surname |(?:old |archaic )?variant of |used in |see )/i.test(g) ? 10 : 0) -
      (/^\((?:bound form|archaic|old|dialect)\)/i.test(g) ? 2 : 0);
    const sorted = entries.length > 1 ? [...entries].sort((a,b) => score(b)-score(a)) : entries;
    const trads = [...new Set([preferred?.[0], ...sorted.map(row => row[0])].filter(t => t && t !== word))];
    const senses = sorted[0][2].split('/').filter(g => g && !/^(?:CL:|also pr\.|Taiwan pr\.)/i.test(g));
    const gloss = preferred ? preferred[1] : dict.readable(senses.slice(0, 3).map(s=>s.trim()).join(' / ') || sorted[0][2], false);
    return [trads.join(' · '), dict.marks(preferred ? preferred[2] : sorted[0][1]), gloss];
  }

  async function load(read) {
    if (!pending) pending = read().then(JSON.parse).then(data => {
      if (!data.words || data.words.length < 20000) throw Error('Incomplete word catalog');
      return {data, keys: new Set(data.words.map(row => row[0]))};
    }).catch(err => { pending = null; throw err; });
    return pending;
  }

  async function view(read, loadDict, getState, includeWords) {
    const [{data,keys}, table] = await Promise.all([load(read), loadDict()]);
    const {statusOf, explicit, baseKnown, personal, segmenter} = getState();
    // 0–2 = default/HSK, 3–5 = marked, 6 = inferred from known parts.
    function state(k) {
      const st = statusOf(k);
      if (Object.hasOwn(explicit,k)) return st + 3;
      return st === 0 && !baseKnown.has(k) ? 6 : st;
    }
    const status = new Uint8Array(data.words.length);
    data.words.forEach(([w], i) => { status[i] = state(w); });
    const more = new Set();
    for (const w of personal) {
      if (!w || typeof w !== 'string' || !/\p{Script=Han}/u.test(w)) continue;
      const key = segmenter.keyOf(w);
      if (!keys.has(key)) more.add(key);
    }
    const extras = Array.from(more, w => [w, state(w), ...describe(w,table)]);
    const result = {status, extras};
    if (includeWords) {
      result.catalog = {
        groups:data.groups, domains:data.domains, topics:data.topics, ranked:data.ranked,
        rows:data.words.map(([w, hsk, ...ids]) => [w, ...describe(w,table), hsk, ids])
      };
    }
    return result;
  }
  root.ZkCatalog = {view, loadSupplement, extendDictionary, extendSegmenter, describe};
})(self);
