import { Camera } from './camera.js';

const $ = (id) => document.getElementById(id);
const camera = new Camera($('video'));
const markerWorker = new Worker('./markers-worker.js');
let markers = [];          // last detection result
let markerMs = 0;
let markersBusy = false;
let modelStatus = '';
let modelRunning = false;

const report = {
  quando: new Date().toISOString(),
  navegador: navigator.userAgent,
  suportaAR: null,
  camerasEncontradas: [],
  testes: [],     // one per camera opening
  sessoesAR: [],
  abriuSemInternet: !navigator.onLine,
  cacheOffline: 'preparando',
  marcadoresNaPagina: { deteccoes: 0, comOs4: 0 },
  modelo: [],
  fotos: [],
  erros: [],
};
let current = null;   // test of the open camera
let arStats = null;   // measurements of the current AR session
let photoCount = 0;
let busy = false;

function warn(text) {
  $('aviso').textContent = text;
  $('aviso').hidden = !text;
}

function fail(where, error) {
  report.erros.push(`${where}: ${error.name}: ${error.message}`);
  warn(`Erro ao ${where}: ${error.name}. ${error.message}`);
  refreshReport();
}

function resolution() {
  const [width, height] = $('resolucao').value.split('x').map(Number);
  return { width, height };
}

async function openCamera(deviceId) {
  if (busy) return;
  busy = true;
  try {
    warn('');
    const size = resolution();
    await camera.open({ deviceId, ...size });
    let devices = await Camera.list();
    // Names only show up after permission: switch to passthrough if needed.
    const passthrough = Camera.pickPassthrough(devices);
    if (!deviceId && passthrough && camera.track.getSettings().deviceId !== passthrough.deviceId) {
      await camera.open({ deviceId: passthrough.deviceId, ...size });
      devices = await Camera.list();
    }
    report.camerasEncontradas = devices.map((d) => d.label || '(sem nome)');
    $('cameras').replaceChildren(...devices.map((d, i) => new Option(d.label || `Câmera ${i + 1}`, d.deviceId)));
    $('cameras').value = camera.track.getSettings().deviceId ?? '';
    $('cameras').disabled = false;
    $('foto').disabled = false;
    $('modelo').disabled = modelRunning;
    $('ar').disabled = !report.suportaAR;
    if (!passthrough) {
      warn('Nenhuma câmera traseira apareceu. No Quest, vá em Configurações › Privacidade e segurança › Navegador, ligue "Câmeras do headset" e recarregue a página.');
    }
    current = {
      camera: camera.track.label,
      pedido: `${size.width}x${size.height}`,
      recebido: null,
      fpsPagina: null,
      settings: camera.track.getSettings(),
      capabilities: camera.track.getCapabilities?.() ?? null,
    };
    delete current.settings.deviceId;
    delete current.settings.groupId;
    delete current.capabilities?.deviceId;
    delete current.capabilities?.groupId;
    report.testes.push(current);
  } catch (error) {
    fail('abrir a câmera', error);
  } finally {
    busy = false;
  }
}

function takePhoto(tag = '') {
  const source = camera.source;
  if (!source) return;
  const canvas = document.createElement('canvas');
  canvas.width = camera.width;
  canvas.height = camera.height;
  canvas.getContext('2d').drawImage(source, 0, 0);
  const number = ++photoCount;
  const inAR = arStats !== null;
  canvas.toBlob((blob) => {
    const name = `foto-${String(number).padStart(2, '0')}-${canvas.width}x${canvas.height}${inAR ? '-ar' : ''}${tag}.jpg`;
    const url = URL.createObjectURL(blob);
    const link = Object.assign(document.createElement('a'), { href: url, download: name });
    const img = Object.assign(new Image(), { src: url, alt: name });
    link.append(img, name);
    $('fotos').append(link);
    report.fotos.push(name);
    refreshReport();
  }, 'image/jpeg', 0.95);
}

function cycle(select) {
  select.selectedIndex = (select.selectedIndex + 1) % select.options.length;
  openCamera($('cameras').value);
}

// Looks for markers one frame at a time; the next one only goes out when the previous returns.
async function detectMarkers() {
  if (markersBusy || busy || !camera.source) return;
  markersBusy = true;
  try {
    markerWorker.postMessage(await createImageBitmap(camera.source));
  } catch {
    markersBusy = false; // frame closed in the middle of the copy; try on the next one
  }
}

markerWorker.onmessage = ({ data }) => {
  markersBusy = false;
  markers = data.found;
  markerMs = data.ms;
  const all = new Set(markers.map((m) => m.id)).size === 4;
  const target = arStats ? arStats[arStats.motion] : report.marcadoresNaPagina;
  if (target) {
    target.deteccoes++;
    if (all) target.comOs4++;
  }
};
markerWorker.onerror = (e) => report.erros.push(`marcadores: ${e.message}`);

async function benchmark() {
  if (modelRunning || !camera.source) return;
  modelRunning = true;
  $('modelo').disabled = true;
  modelStatus = 'Carregando o modelo de teste…';
  const worker = new Worker('./model-worker.js', { type: 'module' });
  const done = () => {
    worker.terminate();
    modelRunning = false;
    $('modelo').disabled = false;
    refreshReport();
  };
  worker.onmessage = ({ data }) => {
    if (data.status) { modelStatus = data.status; return; }
    report.modelo.push({ emAR: arStats !== null, resultados: data.results });
    modelStatus = data.results
      .map((r) => `${r.modelo?.replace('yolox_', '') ?? '?'}/${r.backend ?? '?'}: ${r.erro ? 'falhou' : `${r.medianaMs} ms`}`)
      .join('   ');
    done();
  };
  worker.onerror = (e) => {
    report.erros.push(`modelo: ${e.message}`);
    modelStatus = 'O teste do modelo falhou.';
    done();
  };
  try {
    const bitmap = await createImageBitmap(camera.source);
    worker.postMessage(bitmap, [bitmap]);
  } catch (error) {
    worker.onerror(error);
  }
}

function statusLines() {
  const age = camera.lastFrameAt ? (performance.now() - camera.lastFrameAt) / 1000 : null;
  return [
    `Câmera: ${camera.track?.label ?? '—'}`,
    `Imagem: ${camera.width}×${camera.height} (pedido ${$('resolucao').value})`,
    `Câmera: ${camera.fps.toFixed(1)} FPS   AR: ${arStats ? arStats.fps.toFixed(0) : '—'} FPS`,
    age !== null && age > 1 ? `ATENÇÃO: imagem parada há ${age.toFixed(0)} s` : `Fotos tiradas: ${photoCount}`,
    `Marcadores: ${markers.length}/4 (${markerMs.toFixed(0)} ms)   Cabeça: ${arStats ? arStats.headSpeed.toFixed(0) : 0}°/s`,
    modelStatus || 'Modelo ainda não testado',
    navigator.onLine ? 'Internet: ligada' : 'Internet: desligada (modo offline)',
  ];
}

// Accumulates how many frames the camera delivered, with a still and a moving head separately.
function trackMotion(stats, head, now) {
  const q = head.quaternion.clone().setFromRotationMatrix(head.matrixWorld);
  const dt = (now - stats.lastPose) / 1000;
  // In the first second the pose jumps from zero to the real one; that is not movement.
  if (stats.q && dt > 0 && now - stats.inicio > 1000) {
    const speed = stats.q.angleTo(q) * 180 / Math.PI / dt;
    stats.headSpeed += (speed - stats.headSpeed) * Math.min(1, dt * 8); // smooths
    stats.motion = stats.headSpeed > 30 ? 'emMovimento' : stats.headSpeed < 10 ? 'parada' : 'intermediaria';
    stats[stats.motion].segundos += dt;
    if (!busy) stats[stats.motion].quadrosCamera += camera.frames - stats.lastFrames;
  }
  stats.q = q;
  stats.lastPose = now;
  stats.lastFrames = camera.frames;
  // A few automatic photos with a moving head, to see the blur.
  if (stats.headSpeed > 45 && stats.fotosMovimento < 4 && now - stats.lastAuto > 1500) {
    stats.lastAuto = now;
    stats.fotosMovimento++;
    takePhoto(`-movimento-${Math.round(stats.headSpeed)}graus`);
  }
}

async function enterAR() {
  try {
    const { startAR } = await import('./ar.js');
    const bucket = () => ({ segundos: 0, quadrosCamera: 0, deteccoes: 0, comOs4: 0 });
    const stats = {
      inicio: performance.now(), quadrosXR: 0, fps: 0, janela: [], amostras: [], maiorPausaS: 0,
      lastSample: performance.now(), lastPose: performance.now(), lastFrames: camera.frames,
      q: null, headSpeed: 0, motion: 'parada', lastAuto: 0, fotosMovimento: 0,
      parada: bucket(), intermediaria: bucket(), emMovimento: bucket(),
    };
    await startAR({
      camera,
      getLines: statusLines,
      getMarkers: () => markers,
      onButton: (id) => {
        if (id === 'foto') takePhoto();
        if (id === 'camera') cycle($('cameras'));
        if (id === 'resolucao') cycle($('resolucao'));
        if (id === 'modelo') benchmark();
      },
      onFrame: (head) => {
        const now = performance.now();
        stats.quadrosXR++;
        stats.janela.push(now);
        while (now - stats.janela[0] > 1000) stats.janela.shift();
        stats.fps = stats.janela.length;
        trackMotion(stats, head, now);
        detectMarkers();
        if (busy || !camera.lastFrameAt) return;
        stats.maiorPausaS = Math.max(stats.maiorPausaS, (now - camera.lastFrameAt) / 1000);
        if (now - stats.lastSample > 2000 && camera.times.length > 1) {
          stats.lastSample = now;
          stats.amostras.push({ resolucao: `${camera.width}x${camera.height}`, camera: camera.track?.label, fpsCamera: +camera.fps.toFixed(1), fpsAR: stats.fps });
        }
      },
      onEnd: () => {
        const seconds = (performance.now() - stats.inicio) / 1000;
        const summary = (b) => ({
          segundos: +b.segundos.toFixed(1),
          fpsCamera: b.segundos ? +(b.quadrosCamera / b.segundos).toFixed(1) : null,
          deteccoes: b.deteccoes,
          comOs4Marcadores: b.comOs4,
        });
        report.sessoesAR.push({
          duracaoS: +seconds.toFixed(1),
          fpsARMedio: +(stats.quadrosXR / seconds).toFixed(1),
          maiorPausaDaCameraS: +stats.maiorPausaS.toFixed(2),
          contagemDeQuadros: camera.method,
          semInternet: !navigator.onLine,
          cabecaParada: summary(stats.parada),
          cabecaIntermediaria: summary(stats.intermediaria),
          cabecaEmMovimento: summary(stats.emMovimento),
          amostras: stats.amostras,
        });
        arStats = null;
        $('video').play().catch(() => {});
        refreshReport();
      },
    });
    arStats = stats;
  } catch (error) {
    fail('entrar em AR', error);
  }
}

function refreshReport() {
  $('relatorio').value = JSON.stringify(report, null, 1);
}

setInterval(() => {
  $('estado').textContent = camera.stream && !arStats ? `Marcadores: ${markers.length}/4. ${modelStatus}` : modelStatus;
  if (current && !arStats && camera.width) {
    current.recebido = `${camera.width}x${camera.height}`;
    current.fpsPagina = +camera.fps.toFixed(1);
    current.contagemDeQuadros = camera.method;
    refreshReport();
  }
}, 2000);

$('abrir').addEventListener('click', () => openCamera($('cameras').value || undefined));
$('cameras').addEventListener('change', () => openCamera($('cameras').value));
$('resolucao').addEventListener('change', () => { if (camera.stream) openCamera($('cameras').value); });
$('foto').addEventListener('click', () => takePhoto());
$('modelo').addEventListener('click', benchmark);
setInterval(() => { if (!arStats) detectMarkers(); }, 200);
$('ar').addEventListener('click', enterAR);
$('copiar').addEventListener('click', () => navigator.clipboard.writeText($('relatorio').value));
$('baixar').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([$('relatorio').value], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: 'relatorio-fase-1.json' }).click();
  URL.revokeObjectURL(url);
});

if (!navigator.mediaDevices?.getUserMedia) {
  $('abrir').disabled = true;
  warn('Este navegador não permite usar a câmera. A página precisa ser aberta por HTTPS.');
}
report.suportaAR = (await navigator.xr?.isSessionSupported('immersive-ar').catch(() => false)) ?? false;
if (camera.stream) $('ar').disabled = !report.suportaAR;
refreshReport();

// Cache for airplane mode.
async function prepareOffline() {
  const status = (text, ok) => {
    report.cacheOffline = text;
    $('offline').textContent = text;
    $('offline').style.background = ok ? '#14402a' : '';
    refreshReport();
  };
  if (!('serviceWorker' in navigator)) return status('Este navegador não guarda a página para uso sem internet.', false);
  try {
    const registration = await navigator.serviceWorker.register('./sw.js');
    const installing = registration.installing;
    installing?.addEventListener('statechange', () => {
      if (installing.state === 'redundant') status('Falhou ao guardar os arquivos. Recarregue a página com internet.', false);
    });
    await navigator.serviceWorker.ready;
    const persistent = await navigator.storage?.persist?.();
    status(`Pronto para usar sem internet${persistent ? ' (armazenamento persistente)' : ''}.`, true);
  } catch (error) {
    status(`Sem modo offline: ${error.message}`, false);
  }
}
prepareOffline();
