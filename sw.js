// Bump CACHE when any file changes so the iPad picks up the new version.
const CACHE = 'rollpad-v1';
const ASSETS = [
  './',
  'index.html',
  'style.css',
  'app.js',
  'sounds.js',
  'onset-worklet.js',
  'manifest.webmanifest',
  'samples/kick.wav',
  'samples/snare.wav',
  'samples/clap.wav',
  'samples/hihat.wav',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
