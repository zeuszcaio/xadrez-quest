// Tests the cache in Chromium, with the site under a subpath as on GitHub Pages.
// Usage: node src/pwa/teste/navegador.mjs   (needs Playwright installed)
// Serves a COPY of the app with the integration sw.js; the repository files do not change.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest, render } from '../gerar-precache.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const source = fileURLToPath(new URL('../../..', import.meta.url));
const site = mkdtempSync(join(tmpdir(), 'xq-site-'));
cpSync(source, site, { recursive: true, filter: (p) => !/[\\/](\.git|node_modules)([\\/]|$)/.test(p) });
cpSync(join(site, 'src/pwa/sw.raiz.js'), join(site, 'sw.js'));
let manifest;
const publish = () => {
  manifest = buildManifest(site);
  writeFileSync(join(site, 'src/pwa/precache.js'), render(manifest));
};
publish();

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
let requests = [];
let online = true;
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  if (!online) return req.socket.destroy();
  if (!path.startsWith('/xadrez-quest/')) return res.writeHead(404).end();
  const rel = normalize(path.slice('/xadrez-quest/'.length) || 'index.html');
  const file = join(site, rel);
  if (rel.startsWith('..') || !existsSync(file)) return res.writeHead(404).end();
  requests.push(rel);
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' });
  res.end(readFileSync(file));
});
await new Promise((done) => server.listen(0, done));
const base = `http://localhost:${server.address().port}/xadrez-quest/`;

const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const context = await browser.newContext();
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

// Uses the module's client inside the page, as the app will do on integration.
const start = () => page.evaluate(async () => {
  const { iniciarOffline } = await import('./src/pwa/cliente.js');
  window.xq = { progresso: [], erros: [], aplicar: null };
  await iniciarOffline({
    aoProgresso: (p) => window.xq.progresso.push(p),
    aoErro: (m) => window.xq.erros.push(m),
    aoAtualizacao: (f) => { window.xq.aplicar = f; },
  });
});
const state = () => page.evaluate(async () => (await import('./src/pwa/cliente.js')).estadoOffline());
const update = () => page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update().catch(() => {}));
const step = (text) => console.log(`ok - ${text}`);

try {
  await page.goto(base);
  await start();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  let s = await state();
  assert.equal(s.completo, true);
  assert.equal(s.versao, manifest.version);
  step(`primeira instalação guardou ${s.guardados} arquivos (${(s.bytes / 1e6).toFixed(1)} MB)`);

  online = false;
  await context.setOffline(true);
  await page.reload();
  for (const url of ['', 'marcadores.html', 'src/pwa/licencas.html?x=1', ...manifest.files.map((f) => f.url)]) {
    const ok = await page.evaluate(async (u) => (await fetch(u || './')).ok, url);
    assert.ok(ok, `sem internet, faltou ${url}`);
  }
  step('sem internet, a página e todos os arquivos abrem');

  // The phase 1 model test uses a Worker, WASM and the two models: all must come from the cache.
  await page.click('#abrir');
  await page.waitForSelector('#modelo:not([disabled])');
  await page.click('#modelo');
  await page.waitForFunction(() => JSON.parse(document.querySelector('#relatorio').value || '{}').modelo?.length, null, { timeout: 120000 });
  const report = JSON.parse(await page.inputValue('#relatorio'));
  const wasm = report.modelo[0].resultados.filter((r) => r.backend === 'wasm');
  assert.equal(wasm.length, 2);
  assert.ok(wasm.every((r) => r.medianaMs > 0), JSON.stringify(wasm));
  step('sem internet, o ONNX Runtime rodou os dois modelos em WASM');

  await context.setOffline(false);
  online = true;

  // Half publication: the new list mentions content the server does not deliver.
  appendFileSync(join(site, 'app.js'), '\n// v2\n');
  publish();
  const good = readFileSync(join(site, 'app.js'));
  writeFileSync(join(site, 'app.js'), 'quebrado');
  await page.reload();
  await start();
  await update();
  await page.waitForFunction(() => window.xq.erros.length);
  s = await state();
  assert.notEqual(s.versao, manifest.version);
  assert.equal(s.completo, true);
  step('publicação incompleta é recusada e a versão antiga continua inteira');

  writeFileSync(join(site, 'app.js'), good);
  requests = [];
  await update();
  await page.waitForFunction(() => window.xq.aplicar);
  const downloaded = requests.filter((r) => manifest.files.some((f) => f.url === r));
  assert.deepEqual(downloaded, ['app.js']);
  assert.notEqual((await state()).versao, manifest.version);
  step('versão nova baixa só o arquivo que mudou e espera o usuário');

  await Promise.all([page.waitForEvent('load'), page.evaluate(() => window.xq.aplicar())]);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  s = await state();
  assert.equal(s.versao, manifest.version);
  assert.equal(s.completo, true);
  const cached = await page.evaluate(async () => (await (await caches.open('xq-arquivos')).keys()).length);
  assert.equal(cached, manifest.files.length);
  assert.ok((await page.evaluate(async () => (await fetch('app.js')).text())).endsWith('// v2\n'));
  step('ao aplicar, a versão nova assume e as sobras são apagadas');

  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
  rmSync(site, { recursive: true, force: true });
}
