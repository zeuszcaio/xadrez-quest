// Worker do Modelo (módulo ES). Recebe `frame`, `boardCorners` e `position`, devolve
// `boardReading` e `frameDone`. Avisa `modelReady` ao carregar, ou `modelError` se falhar.
//
//   new Worker('./src/model/worker.js', { type: 'module' })
//
// Modo partida: lê só vazia, branca ou preta (color/pColor); piece vem null. Só há leitura
// depois de calibrar com a `position` confirmada (alguns quadros estáveis).
// Com `oriented: false`, compara as 4 rotações com a última posição e devolve
// `{type:'whiteSide', frameId, whiteEdge, confidence}` quando uma se destaca.
// Usa WASM em uma thread. O WebGPU só entra depois de medido no óculos.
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
// Guarda a calibração de cor no IndexedDB (o Worker não tem localStorage). Se o navegador
// não deixar, a leitura segue sem guardar.
const DB = 'xq-model';
const STORE = 'color';
const VERSION = 1; // mude se o formato da calibração mudar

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

// A calibração de cor fica guardada no óculos: retomar a partida não pede outra.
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
  // Campo extra, só para medir no óculos.
  reading.ms = { preprocess: prepared - start, inference: performance.now() - prepared };
  return reading;
}

const slot = createFrameSlot({ read, post: (message) => postMessage(message) });

onmessage = ({ data }) => {
  if (data.type === 'frame' && !ready) {
    // Carregando: devolve na hora, para a regra dos 5 s não recriar o Worker em laço.
    data.image.close();
    postMessage({ type: 'frameDone', from: 'model', frameId: data.frameId, dropped: true });
  } else if (data.type === 'frame') slot.frame(data);
  else if (data.type === 'position') reader.position(data);
  else if (data.type === 'boardCorners') slot.corners(data);
};
