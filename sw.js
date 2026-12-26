// Guarda tudo em cache na primeira abertura, para funcionar em modo avião.
// Mude VERSION sempre que algum arquivo mudar.
// Cada pasta publicada usa um prefixo próprio: não apaga o cache das outras, que dividem a origem.
const VERSION = 'xqtt-v4';
const FILES = [
  './', 'index.html', 'fase1.html',
  'src/ar/app.js', 'src/ar/camera-panel.js',
  'src/ar/pipeline.js', 'src/ar/xr.js', 'src/ar/panels.js', 'src/ar/board-ar.js', 'src/ar/anchor.js',
  'src/ar/calibration.js', 'src/ar/hint-arrow.js', 'src/ar/tracking.js', 'src/ar/timing.js', 'src/ar/sound.js', 'src/ar/angles.js', 'src/ar/diagnostic.js',
  'src/vision/finder.js', 'src/vision/homography.js', 'src/vision/image.js', 'src/vision/lines.js', 'src/vision/locator.js', 'src/vision/markers.js', 'src/vision/stability.js', 'src/vision/vendor/aruco.js', 'src/vision/vendor/cv.js', 'src/vision/worker.js',
  'src/chess/index.js', 'src/chess/game.js', 'src/chess/board.js', 'src/chess/engine.js', 
  'src/chess/panel.js', 'src/chess/pieces.js', 'src/chess/rules.js', 'src/chess/tracker.js',
  'src/chess/types.js', 'src/chess/vendor/chess.js/chess.js',
  'src/chess/vendor/stockfish/stockfish-19-lite-single.js',
  'src/chess/vendor/stockfish/stockfish-19-lite-single.wasm',
  'src/model/worker.js', 'src/model/frame-slot.js', 'src/model/geometry.js',
  'src/model/preprocess.js', 'src/model/reading.js', 'src/model/color.js', 'src/model/color-reader.js',
  'src/model/colors-synthetic.onnx',
  'app.js', 'camera.js', 'ar.js', 'markers-worker.js', 'model-worker.js',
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
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('xqtt-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.open(VERSION)
      .then((cache) => cache.match(event.request, { ignoreSearch: true }))
      .then((hit) => hit ?? fetch(event.request)),
  );
});
