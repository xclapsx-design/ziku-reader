// Offline support: keep the app and dictionary on the phone.
const VERSION = 'ziku-reader-1.29.0-word-check-page';
const FILES = [
  'addon/usage.json', 'addon/collocations.tsv', 'addon/lib/lexicon.js',
  'addon/credits/SOURCES.txt', 'addon/credits/conciseddict_10312.pdf', 'addon/credits/reviseddict_10312.pdf',
  'addon/lexicon/0.json', 'addon/lexicon/1.json', 'addon/lexicon/2.json', 'addon/lexicon/3.json',
  'addon/lexicon/4.json', 'addon/lexicon/5.json', 'addon/lexicon/6.json', 'addon/lexicon/7.json',
  'addon/lexicon/8.json', 'addon/lexicon/9.json', 'addon/lexicon/10.json', 'addon/lexicon/11.json',
  'addon/lexicon/12.json', 'addon/lexicon/13.json', 'addon/lexicon/14.json', 'addon/lexicon/15.json',
  'addon/lexicon/16.json', 'addon/lexicon/17.json', 'addon/lexicon/18.json', 'addon/lexicon/19.json',
  'addon/lexicon/20.json', 'addon/lexicon/21.json', 'addon/lexicon/22.json', 'addon/lexicon/23.json',
  'addon/lexicon/24.json', 'addon/lexicon/25.json', 'addon/lexicon/26.json', 'addon/lexicon/27.json',
  'addon/lexicon/28.json', 'addon/lexicon/29.json', 'addon/lexicon/30.json', 'addon/lexicon/31.json',
  'reader-progress.js', 'addon/lib/relations.js', 'addon/lib/modern.js',
  './', 'index.html', 'release.js', 'addon/lib/patterns.js', 'addon/lib/engine.js', 'app.css', 'app.js', 'books.js', 'worker.js', 'manifest.webmanifest',
  'addon/idioms.html', 'addon/idioms.css', 'addon/idioms.js', 'addon/idiom-bank.js',
  'addon/word-list.css', 'addon/word-grid.js', 'addon/word-check.js', 'addon/word-list.js', 'addon/lib/word-catalog.js',
  'addon/lib/dict.js', 'addon/word-catalog.json', 'addon/word-supplement.json',
  'fflate.min.js', 'sync.js', 'segmenter.js', 'zhuyin.js',
  'seg.tsv', 'cedict.tsv', 'hsk.json', 'hsk9.json', 'expl.json',
  'icon-192.png', 'icon-512.png', 'maskable-512.png'
];

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's HTTP cache, so a new version never stores old copies of files
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('ziku-reader-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // GitHub sync goes straight to the network
  e.respondWith(
    caches.match(e.request, { cacheName: VERSION, ignoreSearch: true }).then(hit => hit || fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
      return res;
    }))
  );
});
