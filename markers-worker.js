// Detecção dos marcadores ArUco (dicionário MIP 36h12) fora da thread principal.
importScripts('./vendor/aruco/cv.js', './vendor/aruco/aruco.js');

const detector = new AR.Detector({ dictionaryName: 'ARUCO_MIP_36h12', maxHammingDistance: 5 });
let canvas = null;
let ctx = null;

onmessage = ({ data: bitmap }) => {
  const start = performance.now();
  const { width, height } = bitmap;
  if (!canvas || canvas.width !== width || canvas.height !== height) {
    canvas = new OffscreenCanvas(width, height);
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  }
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  let found = [];
  try {
    found = detector.detect(ctx.getImageData(0, 0, width, height))
      .filter((m) => m.id < 4)
      .map((m) => ({ id: m.id, corners: m.corners.map((c) => [c.x / width, c.y / height]) }));
  } catch (error) {
    console.warn('Falha na detecção de marcadores', error);
  }
  postMessage({ found, ms: performance.now() - start });
};
