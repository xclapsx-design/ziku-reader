// 字库 · YouTube watch log. Runs on youtube.com (desktop and mobile site).
// Counts how long each video actually plays, and for Chinese videos grabs the Chinese subtitle
// track in the background (captions don't need to be turned on) so 字库 can find i+1 sentences.
(() => {
  'use strict';
  if (window.top !== window || window.__zikuYt) return;
  window.__zikuYt = true;
  /* global ZkVids, cloneInto */

  const send = (m) => browser.runtime.sendMessage(m).catch(() => null);
  const page = window.wrappedJSObject || window;
  const MIN_SEC = 20;           // a video goes into the log after it has played this long
  const TICK = 1000;

  let curId = null, played = 0, unsent = 0, logged = false, subsTried = false;

  const pageFetch = (url) => {
    try { if (typeof content !== 'undefined' && content.fetch) return content.fetch(url, { credentials: 'include' }); } catch (e) {}
    return fetch(url, { credentials: 'include' });
  };

  function findPlayer(id) {
    for (const el of document.querySelectorAll('#movie_player, #shorts-player, .html5-video-player')) {
      const p = el.wrappedJSObject || el;
      try {
        if (typeof p.getVideoData !== 'function') continue;
        const d = p.getVideoData();
        if (!id || (d && d.video_id === id)) return p;
      } catch (e) {}
    }
    return null;
  }

  // Player response as a plain object (copied out of the page with the page's own JSON).
  function playerResponse(id) {
    const p = findPlayer(id);
    try {
      if (p && typeof p.getPlayerResponse === 'function') {
        const r = JSON.parse(page.JSON.stringify(p.getPlayerResponse()));
        if (r && r.videoDetails && r.videoDetails.videoId === id) return r;
      }
    } catch (e) {}
    try {
      const r = JSON.parse(page.JSON.stringify(page.ytInitialPlayerResponse));
      if (r && r.videoDetails && r.videoDetails.videoId === id) return r;
    } catch (e) {}
    return null;
  }

  // Fallback: read the watch page itself.
  async function responseFromHtml(id) {
    try {
      const html = await (await pageFetch(`https://www.youtube.com/watch?v=${id}&hl=zh-CN`)).text();
      const i = html.indexOf('ytInitialPlayerResponse = ');
      if (i < 0) return null;
      const start = html.indexOf('{', i);
      let depth = 0, inStr = false, esc = false;
      for (let j = start; j < html.length; j++) {
        const c = html[j];
        if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
        if (c === '"') inStr = true;
        else if (c === '{') depth++;
        else if (c === '}' && --depth === 0) return JSON.parse(html.slice(start, j + 1));
      }
    } catch (e) {}
    return null;
  }

  function info(resp, id) {
    const d = (resp && resp.videoDetails) || {};
    const tracks = (((resp || {}).captions || {}).playerCaptionsTracklistRenderer || {}).captionTracks || [];
    return { id, title: d.title || document.title.replace(/ - YouTube$/, ''), channel: d.author || '', length: Number(d.lengthSeconds) || 0, tracks };
  }

  const withFmt = (url) => { const u = new URL(url, location.origin); u.searchParams.set('fmt', 'json3'); return u.toString(); };

  async function tryUrl(url) {
    try {
      const r = await pageFetch(withFmt(url));
      if (!r.ok) return [];
      return ZkVids.parseSubs(await r.text());
    } catch (e) { return []; }
  }

  // Newer YouTube only answers subtitle requests that carry a token the player adds itself.
  // So, if the plain request comes back empty, ask the player to load the Chinese track for a
  // moment (with the captions hidden), take the address it requested, and request it ourselves.
  function timedtextUrls() {
    let list = [];
    try { list = page.performance.getEntriesByType('resource'); } catch (e) {
      try { list = performance.getEntriesByType('resource'); } catch (e2) {}
    }
    const out = [];
    for (let i = 0; i < list.length; i++) { const n = String(list[i].name); if (n.includes('/api/timedtext')) out.push(n); }
    return out;
  }

  async function viaPlayer(id, track, read=tryUrl) {
    const p = findPlayer(id);
    if (!p) return [];
    const matches = (u) => { try { const q = new URL(u).searchParams; return q.get('v') === id && q.get('lang') === track.languageCode && !q.get('tlang'); } catch (e) { return false; } };
    const already = timedtextUrls().filter(matches);
    if (already.length) { const lines = await read(already[already.length - 1]); if (lines.length) return lines; }

    let prev = null;
    try { prev = JSON.parse(page.JSON.stringify(p.getOption('captions', 'track') || {})); } catch (e) {}
    const wasOn = !!(prev && prev.languageCode);
    const hide = document.createElement('style');
    hide.textContent = '.ytp-caption-window-container, .caption-window, .ytp-caption-segment { visibility: hidden !important; }';
    if (!wasOn) document.documentElement.appendChild(hide);
    const seen = new Set(timedtextUrls());
    try {
      try { p.loadModule('captions'); } catch (e) {}
      const arg = { languageCode: track.languageCode };
      if (track.kind === 'asr') arg.kind = 'asr';
      p.setOption('captions', 'track', typeof cloneInto === 'function' ? cloneInto(arg, page) : arg);
      for (let t = 0; t < 18 && ZkVids.videoIdFrom(location.href)===id; t++) {
        await new Promise(r => setTimeout(r, 300));
        const fresh = timedtextUrls().filter(u => !seen.has(u) && matches(u));
        if (fresh.length) { const lines = await read(fresh[fresh.length - 1]); if (lines.length) return lines; }
      }
      return [];
    } finally {
      try {
        if (ZkVids.videoIdFrom(location.href)!==id) { /* a new player owns the controls */ }
        else if (wasOn) p.setOption('captions', 'track', typeof cloneInto === 'function' ? cloneInto(prev, page) : prev);
        else p.unloadModule('captions');
      } catch (e) {}
      setTimeout(() => hide.remove(), 800);
    }
  }

  // Per-watch-page reader. Don't wait for the logging threshold or change which
  // videos count toward i+1. Even a non-Mandarin video can have a Chinese track.
  let reader=null, liveId=null, feed=null, inFlight=null, nextAttempt=0;
  const current = id => id && id===liveId && ZkVids.videoIdFrom(location.href)===id;
  function selected(p) {
    try {return JSON.parse(page.JSON.stringify(p.getOption('captions','track')||{}))}catch(_){return {}}
  }
  async function timed(url,english=false) {
    try {
      const u=new URL(url,location.origin);
      if(u.protocol!=='https:'||!/(^|\.)youtube\.com$/i.test(u.hostname)||u.pathname!=='/api/timedtext')return [];
      const r=await pageFetch(withFmt(u.href));
      if(r.ok)return ZkYtCues.parse(await r.text(),english);
    }catch(_){}
    return [];
  }
  async function readTrack(id,tracks,preferred,owner) {
    const {chinese,english}=ZkYtCues.select(tracks,preferred);
    if(!chinese)return null;
    const lang=chinese.languageCode;
    let lines=await timed(chinese.baseUrl);
    if(!lines.length&&current(id)&&reader===owner&&reader?.enabled()&&(!preferred||ZkYtCues.zh(preferred))){
      lines=await viaPlayer(id,chinese,timed);
    }
    if(!current(id)||reader!==owner||!reader?.enabled())return null;
    if(lines.length){
      reader.install(lines,lang);
      if(english)timed(english.baseUrl,true).then(en=>{
        if(en.length&&current(id))reader?.translate(lines,en);
      });
    }else reader.available(lang,()=>{
      const p=findPlayer(id);if(!p||!current(id))return;
      try{
        const arg={languageCode:lang};if(chinese.kind==='asr')arg.kind='asr';
        p.loadModule('captions');
        p.setOption('captions','track',typeof cloneInto==='function'?cloneInto(arg,page):arg);
      }catch(_){}
      nextAttempt=0;
    });
    return {id,lang,lines};
  }
  function updateReader(id) {
    if(liveId!==id){
      reader?.dispose();reader=feed=inFlight=null;liveId=id;nextAttempt=0;
    }
    if(!id||!/^\/(?:watch|live)(?:\/|$)/.test(location.pathname))return;
    const host=document.getElementById('movie_player')||document.querySelector('.html5-video-player');
    const video=host?.querySelector('video.html5-main-video, video');
    if(!video)return;
    if(reader&&!reader.attached(host,video)){
      reader.dispose();reader=feed=inFlight=null;nextAttempt=0;
    }
    const p=findPlayer(id);
    if(!reader)reader=ZkYoutubeReader({id,host,video,send,retry:()=>{feed=null;nextAttempt=0}});
    const active=selected(p),lang=active.languageCode||'';
    reader.check(active);
    if(!reader.enabled()&&reader.canShow()&&Date.now()>=nextAttempt){
      reader.check(active,!!ZkYtCues.select(info(playerResponse(id),id).tracks,lang).chinese);
      nextAttempt=Date.now()+6000;
    }
    if(!reader.enabled()||host.classList.contains('ad-showing')||inFlight)return;
    if(feed?.lines.length&&(!ZkYtCues.zh(lang)||lang===feed.lang))return;
    if(Date.now()<nextAttempt)return;
    const tracks=info(playerResponse(id),id).tracks;
    if(!tracks.length){nextAttempt=Date.now()+2200;return}
    const selectedTrack=ZkYtCues.select(tracks,lang).chinese;
    if(!selectedTrack){nextAttempt=Date.now()+8000;return}
    nextAttempt=Date.now()+60000;
    const job=inFlight=readTrack(id,tracks,lang,reader);
    job.then(result=>{
      if(inFlight===job&&current(id)){feed=result;nextAttempt=result?.lines.length?0:Infinity}
    }).catch(()=>{}).finally(()=>{if(inFlight===job)inFlight=null});
  }

  async function grabSubs(id) {
    let resp = playerResponse(id);
    let vi = info(resp, id);
    if (!vi.tracks.length) { const r2 = await responseFromHtml(id); if (r2) { resp = r2; vi = info(r2, id); } }
    await send({ type: 'ytSeen', video: { id, title: vi.title, channel: vi.channel, length: vi.length } });
    const need = await send({ type: 'ytNeedSubs', id });
    if (!need) return;
    const track = ZkVids.pickTrack(vi.tracks);
    if (!track) {
      await send({ type: 'ytSubs', id, lines: [], kind: vi.tracks.length ? 'notzh' : 'none' });
      return;
    }
    if(current(id)&&reader?.enabled()&&!feed&&!inFlight&&vi.tracks.length){
      const owner=reader;
      const job=inFlight=readTrack(id,vi.tracks,selected(findPlayer(id)).languageCode||'',owner);
      try{const result=await job;if(inFlight===job)feed=result}catch(_){}finally{if(inFlight===job)inFlight=null}
    }
    if (inFlight && current(id)) await inFlight.catch(()=>null);
    let lines = feed?.id===id && feed.lang===track.languageCode ? feed.lines.map(c=>[c.start,c.text]) : [];
    if (!lines.length && track.baseUrl) lines=await tryUrl(track.baseUrl);
    if (!lines.length && id === curId && feed?.id!==id && !reader) lines = await viaPlayer(id, track);
    await send({ type: 'ytSubs', id, lines: ZkVids.joinCues(lines), lang: track.languageCode, kind: lines.length ? track.kind : 'failed' });
  }

  function flush() {
    if (curId && logged && unsent >= 1) { send({ type: 'ytWatch', id: curId, add: Math.round(unsent) }); unsent = 0; }
  }

  function tick() {
    const id = ZkVids.videoIdFrom(location.href);
    if (id !== curId) {
      flush();
      curId = id; played = 0; unsent = 0; logged = false; subsTried = false;
    }
    if (!curId) return;
    const p = findPlayer(curId);
    let playing = false;
    if (p) { try { playing = p.getPlayerState() === 1; } catch (e) {} }
    else { const v = document.querySelector('video'); playing = !!(v && !v.paused && !v.ended && v.readyState > 2); }
    if (!playing) return;
    played += TICK / 1000;
    if (logged) unsent += TICK / 1000;
    if (!logged && played >= MIN_SEC) {
      logged = true; unsent = played;
      if (!subsTried) { subsTried = true; grabSubs(curId).finally(flush); }
    }
    if (unsent >= 15) flush();
  }

  const watch=()=>updateReader(ZkVids.videoIdFrom(location.href));
  setInterval(watch,750);
  document.addEventListener('yt-navigate-finish',watch);
  window.addEventListener('pagehide',()=>updateReader(null));
  watch();
  setInterval(tick, TICK);
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
})();
