'use strict';
/* global fflate */
// Turns an EPUB or TXT file into { title, author, chapters: [{ title, paras: [string] }] }.
(function (root) {
  const MAX_PARAS = 250; // split very long chapters so a page stays fast on the phone

  // ---------- TXT ----------
  function decodeText(buf) {
    const b = new Uint8Array(buf);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { /* not UTF-8 */ }
    return new TextDecoder('gb18030').decode(b); // most Chinese TXT novels
  }

  const HEADING = /^\s*(第[0-9０-９零〇一二两三四五六七八九十百千万]+[章节節回卷集部篇]|序章|序言|序|楔子|引子|前言|尾声|尾聲|后记|後記|番外)/;

  function parseTxt(buf, name) {
    const raw = decodeText(buf).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    const lines = raw.split('\n').map(l => l.replace(/[\s　]+/g, ' ').trim()).filter(Boolean);
    const isHead = (l) => l.length <= 40 && HEADING.test(l);
    const heads = lines.filter(isHead).length;
    const chapters = [];
    if (heads >= 3) {
      let cur = { title: '开头', paras: [] };
      for (const l of lines) {
        if (isHead(l)) {
          if (cur.paras.length) chapters.push(cur);
          cur = { title: l, paras: [] };
        } else cur.paras.push(l);
      }
      if (cur.paras.length) chapters.push(cur);
    } else {
      let cur = [], chars = 0, n = 1;
      for (const l of lines) {
        cur.push(l); chars += l.length;
        if (cur.length >= 150 || chars >= 6000) { chapters.push({ title: `第 ${n++} 部分`, paras: cur }); cur = []; chars = 0; }
      }
      if (cur.length) chapters.push({ title: `第 ${n} 部分`, paras: cur });
    }
    return { title: name.replace(/\.[^.]+$/, ''), author: '', chapters: splitLong(chapters) };
  }

  // ---------- EPUB ----------
  const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'PRE', 'DT', 'DD', 'TD', 'TH', 'TR', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'ASIDE', 'FIGCAPTION', 'TABLE', 'UL', 'OL', 'HR', 'BODY']);
  const SKIP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'RT', 'RP', 'NOSCRIPT', 'SVG']);

  function blocksOf(body) {
    const out = [];
    let buf = '';
    const flush = () => { const t = buf.replace(/[\s　]+/g, ' ').trim(); if (t) out.push(t); buf = ''; };
    (function walk(node) {
      for (const n of node.childNodes) {
        if (n.nodeType === 3) buf += n.data;
        else if (n.nodeType === 1) {
          const tag = n.localName.toUpperCase();
          if (SKIP.has(tag)) continue;
          if (tag === 'BR') { flush(); continue; }
          const block = BLOCK.has(tag);
          if (block) flush();
          walk(n);
          if (block) flush();
        }
      }
    })(body);
    flush();
    return out;
  }

  function resolve(base, href) {
    const parts = (base + href).split('/');
    const out = [];
    for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.') out.push(p); }
    return out.join('/');
  }

  function parseXml(str, type) {
    const doc = new DOMParser().parseFromString(str, type);
    if (doc.getElementsByTagName('parsererror').length && type !== 'text/html') return new DOMParser().parseFromString(str, 'text/html');
    return doc;
  }

  function byLocal(doc, name) {
    return [...doc.getElementsByTagName('*')].filter(e => e.localName === name);
  }

  function parseEpub(buf, name) {
    const files = fflate.unzipSync(new Uint8Array(buf));
    const get = (p) => {
      if (files[p]) return files[p];
      const lower = p.toLowerCase();
      const k = Object.keys(files).find(f => f.toLowerCase() === lower || decodeURIComponent(f).toLowerCase() === lower);
      return k ? files[k] : null;
    };
    const str = (u8) => new TextDecoder('utf-8').decode(u8);
    const container = get('META-INF/container.xml');
    if (!container) throw new Error('不是有效的 EPUB 文件');
    const rootPath = byLocal(parseXml(str(container), 'application/xml'), 'rootfile')[0].getAttribute('full-path');
    const opf = parseXml(str(get(rootPath)), 'application/xml');
    const base = rootPath.includes('/') ? rootPath.slice(0, rootPath.lastIndexOf('/') + 1) : '';
    const meta = (n) => { const e = byLocal(opf, n)[0]; return e ? e.textContent.trim() : ''; };
    const items = {};
    for (const it of byLocal(opf, 'item')) items[it.getAttribute('id')] = { href: it.getAttribute('href'), type: it.getAttribute('media-type') || '', props: it.getAttribute('properties') || '' };

    // chapter titles from the table of contents when available
    const tocTitles = {};
    try {
      const navItem = Object.values(items).find(i => i.props.includes('nav'));
      const ncxItem = Object.values(items).find(i => i.type === 'application/x-dtbncx+xml');
      if (navItem) {
        const navPath = resolve(base, navItem.href);
        const navBase = navPath.includes('/') ? navPath.slice(0, navPath.lastIndexOf('/') + 1) : '';
        const nav = parseXml(str(get(navPath)), 'application/xhtml+xml');
        for (const a of byLocal(nav, 'a')) {
          const h = a.getAttribute('href'); if (!h) continue;
          const p = resolve(navBase, decodeURIComponent(h.split('#')[0]));
          if (!tocTitles[p]) tocTitles[p] = a.textContent.replace(/\s+/g, ' ').trim();
        }
      } else if (ncxItem) {
        const ncxPath = resolve(base, ncxItem.href);
        const ncxBase = ncxPath.includes('/') ? ncxPath.slice(0, ncxPath.lastIndexOf('/') + 1) : '';
        const ncx = parseXml(str(get(ncxPath)), 'application/xml');
        for (const np of byLocal(ncx, 'navPoint')) {
          const label = byLocal(np, 'text')[0], content = byLocal(np, 'content')[0];
          if (!label || !content) continue;
          const p = resolve(ncxBase, decodeURIComponent(content.getAttribute('src').split('#')[0]));
          if (!tocTitles[p]) tocTitles[p] = label.textContent.trim();
        }
      }
    } catch (e) { /* no usable TOC */ }

    const chapters = [];
    let n = 1;
    for (const ref of byLocal(opf, 'itemref')) {
      const it = items[ref.getAttribute('idref')];
      if (!it || !/x?html/.test(it.type)) continue;
      const path = resolve(base, decodeURIComponent(it.href));
      const data = get(path);
      if (!data) continue;
      const doc = parseXml(str(data), 'application/xhtml+xml');
      const body = byLocal(doc, 'body')[0] || doc.documentElement;
      const paras = blocksOf(body);
      if (!paras.length) continue;
      const heading = byLocal(doc, 'h1')[0] || byLocal(doc, 'h2')[0] || byLocal(doc, 'h3')[0];
      const title = tocTitles[path] || (heading && heading.textContent.trim()) || `第 ${n} 部分`;
      chapters.push({ title: title.slice(0, 60), paras });
      n++;
    }
    if (!chapters.length) throw new Error('这本 EPUB 里没找到文字');
    return { title: meta('title') || name.replace(/\.[^.]+$/, ''), author: meta('creator'), chapters: splitLong(chapters) };
  }

  function splitLong(chapters) {
    const out = [];
    for (const c of chapters) {
      if (c.paras.length <= MAX_PARAS) { out.push(c); continue; }
      const parts = Math.ceil(c.paras.length / MAX_PARAS);
      for (let i = 0; i < parts; i++) out.push({ title: `${c.title}（${i + 1}/${parts}）`, paras: c.paras.slice(i * MAX_PARAS, (i + 1) * MAX_PARAS) });
    }
    return out;
  }

  async function parseBook(file) {
    const buf = await file.arrayBuffer();
    const isEpub = /\.epub$/i.test(file.name) || (new Uint8Array(buf.slice(0, 2))[0] === 0x50 && /zip|epub/.test(file.type));
    return isEpub ? parseEpub(buf, file.name) : parseTxt(buf, file.name);
  }

  root.ZkBooks = { parseBook, parseTxt, parseEpub };
})(typeof self !== 'undefined' ? self : globalThis);
