// Cache do app completo. Script clássico, carregado pelo sw.js da raiz com importScripts.
//
// - Cada arquivo é guardado pela impressão digital (SHA-256) do conteúdo: uma versão
//   nova baixa só o que mudou, e o que já baixou sobrevive a uma instalação que falhou.
// - A versão nova só assume quando todos os arquivos estiverem guardados e conferidos.
// - Ela espera o usuário pedir (ou fechar as abas) para não trocar o app no meio do uso.
(function (global) {
  const CACHE = 'xq-arquivos';
  const PREFIX = 'xq-'; // a origem github.io é dividida com outros sites: só apagamos o que é nosso

  const hex = (buffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
  const sha256 = async (buffer) => hex(await global.crypto.subtle.digest('SHA-256', buffer));

  const urlOf = (file, scope) => new URL(file.url, scope).href;
  const keyOf = (file, scope) => `${urlOf(file, scope)}?xqh=${file.hash}`;

  // Devolve a resposta pronta para guardar, ou null se o conteúdo não for o esperado.
  async function verified(response, file) {
    if (!response || !response.ok) return null;
    const bytes = await response.arrayBuffer();
    if ((await sha256(bytes)) !== file.hash) return null;
    const type = response.headers.get('content-type') || 'application/octet-stream';
    return new Response(bytes, { status: 200, headers: { 'content-type': type, 'content-length': String(bytes.byteLength) } });
  }

  async function download(file, scope) {
    // A cópia deixada pelo service worker da fase 1 evita baixar os arquivos grandes de novo.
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
    // Um por vez: poupa memória com os arquivos de dezenas de MB.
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

  // Devolve o arquivo da lista que corresponde ao pedido, ignorando ?consulta e #âncora.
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
    // O navegador apagou o arquivo: baixa de novo e confere antes de guardar.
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
