// Generates src/pwa/precache.js: the list of the app's files, with size and SHA-256.
// Usage: node src/pwa/gerar-precache.mjs [--check] [root]
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUTPUT = 'src/pwa/precache.js';
const FOLDERS = ['src', 'vendor', 'models'];
const ROOT_FILES = /\.(html|js|mjs|css|webmanifest|svg|png)$|^LICENSE$/;
const APP_FILES = /\.(html|js|mjs|css|json|wasm|onnx|bin|svg|png|jpg|webp|woff2|txt)$|LICENSE$/;
// Tests, simulated data and the service worker files themselves are left out.
const EXCLUDED = [
  /(^|\/)(teste|testes|tests?|mocks?|simulad[oa]s?|node_modules|__[^/]*)(\/|$)/,
  /\.(test|spec)\.[^/]+$/,
  /^sw\.js$/,
  /^src\/pwa\/(precache\.js|sw-core\.js|sw\.raiz\.js|gerar-precache\.mjs)$/,
];

function walk(root, folder) {
  if (!existsSync(join(root, folder))) return [];
  return readdirSync(join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = `${folder}/${entry.name}`;
    if (entry.name.startsWith('.')) return [];
    return entry.isDirectory() ? walk(root, path) : [path];
  });
}

export function buildManifest(root) {
  const rootFiles = readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.startsWith('.') && ROOT_FILES.test(e.name))
    .map((e) => e.name);
  const nested = FOLDERS.flatMap((f) => walk(root, f)).filter((p) => APP_FILES.test(p));
  const files = [...rootFiles, ...nested]
    .filter((p) => !EXCLUDED.some((rule) => rule.test(p)))
    .sort()
    .map((url) => {
      const bytes = readFileSync(join(root, url));
      return { url, size: bytes.length, hash: createHash('sha256').update(bytes).digest('hex') };
    });
  const version = createHash('sha256').update(files.map((f) => `${f.url}:${f.hash}`).join('\n')).digest('hex').slice(0, 12);
  return { version, files };
}

export function render(manifest) {
  return `// Gerado por gerar-precache.mjs. Não edite à mão.\nself.XQ_PRECACHE = ${JSON.stringify(manifest, null, 1)};\n`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const root = resolve(args.find((a) => !a.startsWith('--')) ?? fileURLToPath(new URL('../..', import.meta.url)));
  const manifest = buildManifest(root);
  const text = render(manifest);
  const target = join(root, OUTPUT);
  const mb = manifest.files.reduce((s, f) => s + f.size, 0) / 1e6;
  if (check) {
    if (!existsSync(target) || readFileSync(target, 'utf8') !== text) {
      console.error(`${OUTPUT} está desatualizado. Rode: node src/pwa/gerar-precache.mjs`);
      process.exit(1);
    }
  } else {
    writeFileSync(target, text);
  }
  console.log(`versão ${manifest.version}: ${manifest.files.length} arquivos, ${mb.toFixed(1)} MB`);
}
