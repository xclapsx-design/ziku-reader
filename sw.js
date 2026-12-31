// Offline support: keep the app and dictionary on the phone.
const VERSION = 'ziku-reader-1.26.0';
const FILES = [
  'reader-help.js', 'reader-tutor.js', 'reader-help.css', 'addon/lib/relations.js', 'addon/lib/modern.js',
  './', 'index.html', 'release.js', 'addon/lib/patterns.js', 'addon/lib/engine.js', 'app.css', 'app.js', 'books.js', 'worker.js', 'manifest.webmanifest',
  'addon/idioms.html', 'addon/idioms.css', 'addon/idioms.js', 'addon/idiom-bank.js',
  'addon/word-list.css', 'addon/word-grid.js', 'addon/word-list.js', 'addon/lib/word-catalog.js',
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
  if (url.pathname.endsWith('/reader-auth.html')) return; // Never store OAuth callback URLs.
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // GitHub sync goes straight to the network
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
      return res;
    }))
  );
});
