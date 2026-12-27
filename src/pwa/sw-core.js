// Cache of the full app. Classic script, loaded by the root sw.js with importScripts.
//
// - Each file is stored by the fingerprint (SHA-256) of its content: a new version
//   downloads only what changed, and what was downloaded survives a failed installation.
// - The new version only takes over when all files are stored and checked.
// - It waits for the user to ask (or close the tabs) so as not to swap the app in the middle of use.
(function (global) {
  const CACHE = 'xq-arquivos';
  const PREFIX = 'xq-'; // the github.io origin is shared with other sites: we only delete what is ours

  const hex = (buffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
  const sha256 = async (buffer) => hex(await global.crypto.subtle.digest('SHA-256', buffer));

  const urlOf = (file, scope) => new URL(file.url, scope).href;
  const keyOf = (file, scope) => `${urlOf(file, scope)}?xqh=${file.hash}`;

  // Returns the response ready to store, or null if the content is not what was expected.
  async function verified(response, file) {
    if (!response || !response.ok) return null;
    const bytes = await response.arrayBuffer();
    if ((await sha256(bytes)) !== file.hash) return null;
    const type = response.headers.get('content-type') || 'application/octet-stream';
    return new Response(bytes, { status: 200, headers: { 'content-type': type, 'content-length': String(bytes.byteLength) } });
  }

  async function download(file, scope) {
    // The copy left by the phase 1 service worker avoids downloading the large files again.
    const old = await global.caches.match(urlOf(file, scope));
    const reused = old && (await verified(old, file));
    if (reused) return reused;
    const response = await global.fetch(keyOf(file, scope), { cache: 'no-store' });
    if (!response.ok) throw new Error(`${file.url}: HTTP ${response.status}`);
    const fresh = await verified(response, file);
    if (!fresh) throw new Error(`${file.url}: conteúdo diferente do esperado (publicação incompleta ou lista desatualizada)`);
    return fresh;
  }

  async function install(manifest, scope, report) {
    const cache = await global.caches.open(CACHE);
    const total = manifest.files.length;
    const bytesTotal = manifest.files.reduce((sum, f) => sum + f.size, 0);
    let done = 0;
    let bytesDone = 0;
    // One at a time: saves memory with files of tens of MB.
    for (const file of manifest.files) {
      const key = keyOf(file, scope);
      if (!(await cache.match(key))) await cache.put(key, await download(file, scope));
      done++;
      bytesDone += file.size;
      await report({ type: 'xq-progresso', feitos: done, total, bytesFeitos: bytesDone, bytesTotal });
    }
  }

  async function prune(manifest, scope) {
    const keep = new Set(manifest.files.map((f) => keyOf(f, scope)));
    const cache = await global.caches.open(CACHE);
    const requests = await cache.keys();
    await Promise.all(requests.filter((r) => !keep.has(r.url)).map((r) => cache.delete(r)));
    const names = await global.caches.keys();
    await Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => global.caches.delete(n)));
  }

  async function status(manifest, scope) {
    const cache = await global.caches.open(CACHE);
    let stored = 0;
    for (const file of manifest.files) if (await cache.match(keyOf(file, scope))) stored++;
    return {
      versao: manifest.version,
      total: manifest.files.length,
      guardados: stored,
      bytes: manifest.files.reduce((sum, f) => sum + f.size, 0),
    };
  }

  // Returns the file in the list that matches the request, ignoring ?query and #anchor.
  function lookup(manifest, scope, requestUrl) {
    const url = new URL(requestUrl);
    url.search = '';
    url.hash = '';
    const wanted = url.href === new URL('./', scope).href ? new URL('index.html', scope).href : url.href;
    return manifest.files.find((f) => urlOf(f, scope) === wanted) || null;
  }

  async function serve(file, scope) {
    const cache = await global.caches.open(CACHE);
    const key = keyOf(file, scope);
    const hit = await cache.match(key);
    if (hit) return hit;
    // The browser deleted the file: download it again and check before storing.
    const response = await global.fetch(key, { cache: 'no-store' });
    const fresh = await verified(response.clone(), file);
    if (!fresh) return response;
    await cache.put(key, fresh.clone());
    return fresh;
  }

  function start(manifest) {
    const scope = global.registration.scope;
    const broadcast = async (message) => {
      const clients = await global.clients.matchAll({ includeUncontrolled: true, type: 'window' });
      for (const client of clients) client.postMessage(message);
    };

    global.addEventListener('install', (event) => {
      event.waitUntil(install(manifest, scope, broadcast).catch(async (error) => {
        await broadcast({ type: 'xq-erro', mensagem: String(error.message || error) });
        throw error;
      }));
    });

    global.addEventListener('activate', (event) => {
      event.waitUntil(prune(manifest, scope).then(() => global.clients.claim()));
    });

    global.addEventListener('message', (event) => {
      if (event.data?.type === 'xq-ativar') global.skipWaiting();
      if (event.data?.type === 'xq-estado') {
        event.waitUntil(status(manifest, scope).then((s) => event.ports[0]?.postMessage(s)));
      }
    });

    global.addEventListener('fetch', (event) => {
      if (event.request.method !== 'GET') return;
      const file = lookup(manifest, scope, event.request.url);
      if (file) event.respondWith(serve(file, scope));
    });
  }

  global.xqPwa = { CACHE, sha256, keyOf, lookup, install, prune, status, serve, start };
})(self);
