// Model Worker (ES module). Receives `frame`, `boardCorners` and `position`, returns
// `boardReading` and `frameDone`. Sends `modelReady` once loaded, or `modelError` if it fails.
//
//   new Worker('./src/model/worker.js', { type: 'module' })
//
// Game mode: reads only empty, white or black (color/pColor); piece comes null. There is only a reading
// after calibrating with the confirmed `position` (a few stable frames).
// With `oriented: false`, compares the 4 rotations with the last position and returns
// `{type:'whiteSide', frameId, whiteEdge, confidence}` when one stands out.
// Uses WASM with one thread. WebGPU only comes in after being measured on the headset.
import * as ort from '../../vendor/ort/ort.webgpu.min.mjs';
import { boardTensor, TENSOR_SHAPE } from './preprocess.js';
import { boardReading } from './reading.js';
import { createColorReader, orientCorners } from './color-reader.js';
import { createFrameSlot } from './frame-slot.js';

ort.env.wasm.wasmPaths = new URL('../../vendor/ort/', import.meta.url).href;
ort.env.wasm.numThreads = 1;

const session = ort.InferenceSession.create(new URL('./colors-synthetic.onnx', import.meta.url).href, {
  executionProviders: ['wasm'],
});
let ready = false;
session.then(
  () => { ready = true; postMessage({ type: 'modelReady' }); },
  (error) => postMessage({ type: 'modelError', message: String(error?.message ?? error) }),
);

const tensor = new Float32Array(TENSOR_SHAPE.reduce((a, b) => a * b));
let canvas = null;
// Stores the color calibration in IndexedDB (the Worker has no localStorage). If the browser
// does not allow it, reading goes on without storing.
const DB = 'xq-model';
const STORE = 'color';
const VERSION = 1; // change if the calibration format changes

function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, VERSION);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run(mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const request = action(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).finally(() => db.close());
}

const loadCalibration = () => run('readonly', (s) => s.get('last')).then((v) => v ?? null, () => null);
const saveCalibration = (calibration) => run('readwrite', (s) => s.put(calibration, 'last')).catch(() => {});

// The color calibration is stored on the headset: resuming the game does not ask for another.
const reader = createColorReader({ save: saveCalibration });
loadCalibration().then((saved) => reader.restore(saved));

async function read(frame, corners) {
  const start = performance.now();
  const { width, height, image } = frame;
  if (canvas?.width !== width || canvas?.height !== height) canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const oriented = corners.oriented ? corners.corners : orientCorners(corners.corners, 0);
  boardTensor(data, width, height, oriented, tensor);
  const prepared = performance.now();
  const s = await session;
  const output = await s.run({ crops: new ort.Tensor('float32', tensor, TENSOR_SHAPE) });
  if (!corners.oriented) {
    const side = reader.whiteSide(output.probs.data);
    return side && { type: 'whiteSide', frameId: frame.frameId, ...side };
  }
  const probs = reader.read(data, width, height, corners.corners, output.probs.data, corners.occluded);
  if (!probs) return null;
  const reading = boardReading(probs, frame.frameId, frame.t);
  // Extra field, only for measuring on the headset.
  reading.ms = { preprocess: prepared - start, inference: performance.now() - prepared };
  return reading;
}

const slot = createFrameSlot({ read, post: (message) => postMessage(message) });

onmessage = ({ data }) => {
  if (data.type === 'frame' && !ready) {
    // Loading: return right away, so the 5 s rule does not recreate the Worker in a loop.
    data.image.close();
    postMessage({ type: 'frameDone', from: 'model', frameId: data.frameId, dropped: true });
  } else if (data.type === 'frame') slot.frame(data);
  else if (data.type === 'position') reader.position(data);
  else if (data.type === 'boardCorners') slot.corners(data);
};
