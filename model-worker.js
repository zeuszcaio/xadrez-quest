// Mede a velocidade de inferência no ONNX Runtime Web. Os modelos YOLOX (COCO) só
// servem para medir tempo: eles não reconhecem peças de xadrez.
import * as ort from './vendor/ort/ort.webgpu.min.mjs';

ort.env.wasm.wasmPaths = new URL('./vendor/ort/', import.meta.url).href;
ort.env.wasm.numThreads = 1; // o GitHub Pages não envia os cabeçalhos para várias threads

const MODELS = ['yolox_nano', 'yolox_tiny'];
const SIZE = 416;

function toTensor(bitmap) {
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, SIZE, SIZE);
  const rgba = ctx.getImageData(0, 0, SIZE, SIZE).data;
  const data = new Float32Array(3 * SIZE * SIZE);
  for (let i = 0; i < SIZE * SIZE; i++) {
    data[i] = rgba[i * 4 + 2];
    data[i + SIZE * SIZE] = rgba[i * 4 + 1];
    data[i + 2 * SIZE * SIZE] = rgba[i * 4];
  }
  return new ort.Tensor('float32', data, [1, 3, SIZE, SIZE]);
}

async function measure(model, backend, input) {
  const loadStart = performance.now();
  const session = await ort.InferenceSession.create(`./models/${model}.onnx`, { executionProviders: [backend] });
  const loadMs = performance.now() - loadStart;
  try {
    const feeds = { [session.inputNames[0]]: input };
    await session.run(feeds); // aquecimento
    const times = [];
    const begin = performance.now();
    while (times.length < 20 && (times.length < 3 || performance.now() - begin < 6000)) {
      const start = performance.now();
      const output = await session.run(feeds);
      await output[session.outputNames[0]].getData?.();
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    return {
      cargaMs: Math.round(loadMs),
      medianaMs: +times[Math.floor(times.length / 2)].toFixed(1),
      piorMs: +times[times.length - 1].toFixed(1),
      execucoes: times.length,
    };
  } finally {
    await session.release();
  }
}

onmessage = async ({ data: bitmap }) => {
  const results = [];
  try {
    const input = toTensor(bitmap);
    bitmap.close();
    const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
    for (const backend of ['webgpu', 'wasm']) {
      for (const model of MODELS) {
        const entry = { modelo: model, entrada: `${SIZE}x${SIZE}`, backend };
        results.push(entry);
        if (backend === 'webgpu' && !adapter) {
          entry.erro = 'WebGPU indisponível';
          continue;
        }
        postMessage({ status: `Testando ${model} em ${backend}…` });
        try {
          Object.assign(entry, await measure(model, backend, input));
        } catch (error) {
          entry.erro = String(error.message ?? error).slice(0, 300);
        }
      }
    }
  } catch (error) {
    results.push({ erro: String(error.message ?? error).slice(0, 300) });
  }
  postMessage({ results });
};
