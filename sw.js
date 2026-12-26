// Guarda tudo em cache na primeira abertura, para funcionar em modo avião.
// Mude VERSION sempre que algum arquivo mudar.
const VERSION = 'xq-fase1-v4';
const FILES = [
  './', 'index.html', 'app.js', 'camera.js', 'ar.js', 'markers-worker.js', 'model-worker.js',
  'marcadores.html', 'manifest.webmanifest', 'icon.svg',
  'vendor/three.module.js', 'vendor/three.core.js',
  'vendor/aruco/cv.js', 'vendor/aruco/aruco.js',
  'vendor/ort/ort.webgpu.min.mjs', 'vendor/ort/ort-wasm-simd-threaded.asyncify.mjs',
  'vendor/ort/ort-wasm-simd-threaded.asyncify.wasm',
  'models/yolox_nano.onnx', 'models/yolox_tiny.onnx',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('xq-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((hit) => hit ?? fetch(event.request)),
  );
});
