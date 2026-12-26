// Ponta a ponta no Chromium: Worker + ONNX Runtime Web (WASM, uma thread).
// Uso: node src/model/test/browser.mjs quadro.jpg quadro.json [pasta_vendor]
// O JSON tem { corners, labels, fen }; gere com `python ml/tests/make_frame.py`.
// Precisa do pacote `playwright` e do vendor/ da fase 1.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, extname } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const [image, meta, vendor = 'vendor'] = process.argv.slice(2);
const root = resolve(import.meta.dirname, '../../..');
const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.html': 'text/html' };

const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  let file = resolve(root, `.${path}`);
  if (path.startsWith('/vendor/')) file = resolve(vendor, path.slice('/vendor/'.length));
  if (path === '/frame') file = resolve(image);
  try {
    const body = path === '/' ? '<!doctype html>' : await readFile(file);
    res.writeHead(200, { 'content-type': path === '/' ? 'text/html' : types[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(0, ok));
const { corners, labels, fen } = JSON.parse(readFileSync(meta));
const browser = await chromium.launch();
const page = await browser.newPage();
page.on('console', (m) => console.log('página:', m.text()));
await page.goto(`http://localhost:${server.address().port}/`);
const { runs: result, side } = await page.evaluate(async ({ corners, fen }) => {
  const worker = new Worker('/src/model/worker.js', { type: 'module' });
  const messages = [];
  let notify = () => {};
  worker.onmessage = ({ data }) => { messages.push(data); notify(); };
  worker.onerror = (e) => { messages.push({ type: 'modelError', message: e.message || 'worker não carregou' }); notify(); };
  const wait = async (type) => {
    for (;;) {
      const error = messages.find((m) => m.type === 'modelError');
      if (error) throw new Error(error.message);
      const i = messages.findIndex((m) => m.type === type);
      if (i >= 0) return messages.splice(i, 1)[0];
      await new Promise((ok) => { notify = ok; });
    }
  };
  await wait('modelReady');
  worker.postMessage({ type: 'position', mode: 'game', status: 'confirmed', history: [], fen });
  const blob = await (await fetch('/frame')).blob();
  const runs = [];
  // Sem orientação: cantos a partir de h8, então as brancas ficam no lado 1.
  const unoriented = await createImageBitmap(blob);
  worker.postMessage({ type: 'frame', frameId: 0, t: 0, width: unoriented.width, height: unoriented.height, image: unoriented }, [unoriented]);
  worker.postMessage({ type: 'boardCorners', frameId: 0, t: 0, corners: [...corners.slice(1), corners[0]], oriented: false, stable: true, confidence: 1, source: 'lines' });
  await wait('frameDone');
  const side = await wait('whiteSide');
  for (let frameId = 1; frameId <= 8; frameId++) {
    const bitmap = await createImageBitmap(blob);
    worker.postMessage({ type: 'frame', frameId, t: performance.now(), width: bitmap.width, height: bitmap.height, image: bitmap }, [bitmap]);
    worker.postMessage({ type: 'boardCorners', frameId, t: performance.now(), corners, oriented: true, stable: true, confidence: 1, source: 'manual' });
    const done = await wait('frameDone');
    // Os primeiros quadros só calibram: FrameDone sem BoardReading.
    if (!done.dropped) runs.push({ reading: await wait('boardReading'), done });
  }
  return { runs, side };
}, { corners, fen });
const classes = [null, ...'PNBRQKpnbrqk'];
const { reading, done } = result.at(-1);
const color = (c) => (c === null ? null : c === c.toUpperCase() ? 'w' : 'b');
const wrong = reading.squares.filter((s, i) => s.color !== color(classes[labels[i]])).length;
const median = (key) => result.map((r) => r.reading.ms[key]).sort((a, b) => a - b)[Math.floor(result.length / 2)];
console.log(JSON.stringify({ ladoDasBrancas: side.whiteEdge, leituras: result.length, casasErradas: wrong, frameDone: done, preprocessoMs: Math.round(median('preprocess')), inferenciaMs: Math.round(median('inference')) }));
await browser.close();
server.close();
