// Page side: registers the service worker and tracks the download and updates.

/**
 * @param {object} [opcoes]
 * @param {string} [opcoes.swUrl]
 * @param {(p: {feitos:number,total:number,bytesFeitos:number,bytesTotal:number}) => void} [opcoes.aoProgresso]
 * @param {(mensagem: string) => void} [opcoes.aoErro]
 * @param {(aplicar: () => void) => void} [opcoes.aoAtualizacao]  a new version is ready;
 *   call aplicar() outside AR, because the page reloads.
 */
export async function iniciarOffline({ swUrl = './sw.js', aoProgresso, aoErro, aoAtualizacao } = {}) {
  if (!('serviceWorker' in navigator)) throw new Error('Este navegador não guarda a página para uso sem internet.');
  const sw = navigator.serviceWorker;
  sw.addEventListener('message', ({ data }) => {
    if (data?.type === 'xq-progresso') aoProgresso?.(data);
    if (data?.type === 'xq-erro') aoErro?.(data.mensagem);
  });
  sw.startMessages?.();

  // updateViaCache 'none': the file list imported by sw.js never comes from the HTTP cache.
  const registration = await sw.register(swUrl, { updateViaCache: 'none' });

  let offered = null;
  const offer = () => {
    const waiting = registration.waiting;
    if (!waiting || !sw.controller || offered === waiting) return;
    offered = waiting;
    aoAtualizacao?.(() => {
      sw.addEventListener('controllerchange', () => location.reload(), { once: true });
      waiting.postMessage({ type: 'xq-ativar' });
    });
  };
  const watch = (worker) => worker?.addEventListener('statechange', offer);
  watch(registration.installing);
  registration.addEventListener('updatefound', () => watch(registration.installing));
  offer();

  // Asks the browser not to delete the cache when space runs low.
  await navigator.storage?.persist?.();
  return registration;
}

/** How many files of the active version are stored; null if there is no active version yet. */
export async function estadoOffline() {
  const registration = await navigator.serviceWorker?.getRegistration();
  const worker = registration?.active;
  if (!worker) return null;
  const answer = await new Promise((done) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => done(null), 5000);
    channel.port1.onmessage = ({ data }) => { clearTimeout(timer); done(data); };
    worker.postMessage({ type: 'xq-estado' }, [channel.port2]);
  });
  if (!answer) return null;
  const { usage, quota } = (await navigator.storage?.estimate?.()) ?? {};
  return { ...answer, completo: answer.guardados === answer.total, persistente: await navigator.storage?.persisted?.(), usado: usage, cota: quota };
}
