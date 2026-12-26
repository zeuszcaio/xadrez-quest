import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { buildManifest } from '../gerar-precache.mjs';

function project(files) {
  const root = mkdtempSync(join(tmpdir(), 'xq-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

test('entra o app; ficam de fora testes, documentos e o service worker', () => {
  const root = project({
    'index.html': 'a', 'app.js': 'b', 'sw.js': 'c', 'README.md': 'd', LICENSE: 'e',
    'docs/x.md': 'f', 'ml/treino.py': 'g', 'ml/peso.onnx': 'h',
    'models/m.onnx': 'i', 'vendor/y/LICENSE.txt': 'j',
    'src/chess/a.js': 'k', 'src/chess/teste/a.js': 'l', 'src/chess/a.test.js': 'm', 'src/vision/simulados/q.png': 'n',
    'src/pwa/cliente.js': 'o', 'src/pwa/sw-core.js': 'p', 'src/pwa/precache.js': 'q',
  });
  try {
    assert.deepEqual(buildManifest(root).files.map((f) => f.url), [
      'LICENSE', 'app.js', 'index.html', 'models/m.onnx', 'src/chess/a.js', 'src/pwa/cliente.js', 'vendor/y/LICENSE.txt',
    ]);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('a versão muda quando um arquivo muda, e só então', () => {
  const root = project({ 'index.html': 'a' });
  try {
    const first = buildManifest(root);
    assert.equal(buildManifest(root).version, first.version);
    writeFileSync(join(root, 'index.html'), 'b');
    assert.notEqual(buildManifest(root).version, first.version);
  } finally {
    rmSync(root, { recursive: true });
  }
});
