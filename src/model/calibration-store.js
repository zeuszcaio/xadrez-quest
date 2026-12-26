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

export const loadCalibration = () => run('readonly', (s) => s.get('last')).then((v) => v ?? null, () => null);
export const saveCalibration = (calibration) => run('readwrite', (s) => s.put(calibration, 'last')).catch(() => {});
