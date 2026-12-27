# Cache of the full app (offline mode)

## How it works
- `src/pwa/gerar-precache.mjs` lists the app's files with size and SHA-256 in `src/pwa/precache.js`.
- `src/pwa/sw-core.js` stores each file by its fingerprint. A new version downloads only what changed.
- A file different from expected makes the installation fail; the previous version keeps working.
- An interrupted installation reuses what was already downloaded on the next attempt.
- The new version waits until the user applies it (`aoAtualizacao` in `src/pwa/cliente.js`) or closes the tabs.
- It only deletes caches with the `xq-` prefix, because `zeuszcaio.github.io` is an origin shared with the same user's other sites.

## What is missing to put it in use (after phase 1)
The root `sw.js` and the page belong to the Camera and AR module. The PWA did not edit them.

1. `sw.js` takes the contents of `src/pwa/sw.raiz.js`.
2. The page replaces `register('./sw.js')` with `iniciarOffline(...)`, shows progress and offers
   "Atualizar" (update) only outside AR.
3. A link to `src/pwa/licencas.html` on the page.
4. Generate and commit the list: `node src/pwa/gerar-precache.mjs`.

**Careful:** the project has no build step. After step 4, every change to an app file requires
generating the list again, otherwise the installation is refused and the headset stays on the old
version. `node src/pwa/gerar-precache.mjs --check` reports the omission. The lasting solution is to
publish Pages with GitHub Actions, generating the list at that moment, which changes the Pages
settings.

The cache stores the root, `src/`, `vendor/` and `models/`. **`ml/` is left out:** the ONNX the app uses
must be published in `models/` or `src/model/`.

Test files stay out of the app when they are in `teste/`, `testes/`, `simulados/` or `mocks/` folders
or end in `.test.js`.

## Tests
```
node --test src/pwa/teste/*.test.mjs
node src/pwa/teste/navegador.mjs    # Chromium with Playwright
```

## Not tested
- Nothing was tested on a Quest or on GitHub Pages.
- Downloading 55 MB on a slow network: the browser limits how long installation can take.
- How much storage the headset browser grants and whether it keeps the cache.
- Installing as an app (may need PNG icons in the manifest, which belongs to Camera and AR).

## For the performance phase
GitHub Pages does not send COOP/COEP, so WASM runs with one thread. A service worker can add those
headers; this was not done or tested. Single-thread Stockfish does not need them.
