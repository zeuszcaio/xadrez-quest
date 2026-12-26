// Página do treinador: liga câmera, Visão, Modelo e Xadrez e repassa as mensagens.
import { Camera } from '../../camera.js';
import { createChess } from '../chess/index.js';
import { Chess } from '../chess/vendor/chess.js/chess.js';
import { createCameraPanel } from './camera-panel.js';
import { createPipeline } from './pipeline.js';

const $ = (id) => document.getElementById(id);
const camera = new Camera($('video'));

let chessVersion = 0;
let cameraVersion = 0;
const chessCanvas = $('xadrez');
let position = null;   // última Position do Xadrez
const chess = createChess({
  canvas: chessCanvas,
  onDraw: () => { chessVersion++; },
  onMessage(message) { if (message.type === 'position') position = message; },
});

let pipeline = null;
let session = null;
let quad = null;       // cantos atuais, em pixels do quadro
let oriented = false;
let cornersSource = null;
let lastFrameId = 0;
let paused = false;
let headPose = null;   // pose da cabeça no último quadro do AR
let markedPose = null; // pose quando os cantos foram marcados à mão
let moved = false;
let modelStatus = 'carregando';
let readingMs = null;
let note = '';

const command = (name, data = {}) => ({ type: 'command', t: performance.now(), name, ...data });

// Sem a Visão, cantos marcados à mão só valem enquanto a cabeça não sai do lugar.
function headMoved() {
  if (!markedPose || !headPose || cornersSource !== 'manual') return false;
  return markedPose.q.angleTo(headPose.q) > 0.07 || markedPose.p.distanceTo(headPose.p) > 0.04;
}

function lines() {
  if (note) return [note];
  if (!camera.stream) return ['Abra a câmera para começar.'];
  const first = paused ? 'Leitura pausada: arrume as peças e toque em "Retomar leitura".'
    : !quad ? 'Toque em "Marcar cantos".'
      : moved ? 'A cabeça saiu do lugar. Volte ou marque os cantos de novo.'
        : !oriented ? 'Toque no lado das brancas.'
          : position?.mode !== 'game' ? 'Arrume a posição inicial e toque em "Iniciar partida".'
            : position.options?.length ? 'Não sei qual foi o lance. Escolha nos botões.'
              : 'Faça um lance e mantenha a cabeça parada.';
  const ms = readingMs ? ` (${Math.round(readingMs.preprocess + readingMs.inference)} ms por leitura)` : '';
  return [
    first,
    `Modelo de teste: ${modelStatus}${ms}. Ele ainda erra muito em peças reais.`,
    `Câmera: ${camera.width}×${camera.height}, ${camera.fps.toFixed(0)} FPS`,
  ];
}

// Lances possíveis quando a leitura não basta para decidir (no máximo os que cabem na coluna).
function options() {
  return position?.mode === 'game' ? (position.options ?? []).slice(0, 4) : [];
}

function buttons() {
  return [
    { id: 'mark', label: cameraPanel.marking ? 'Cancelar' : 'Marcar cantos' },
    { id: 'start', label: 'Iniciar partida' },
    { id: 'undo', label: 'Desfazer lance' },
    ...options().map((san) => ({ id: `move:${san}`, label: `Foi ${san}`, active: true })),
    { id: 'pause', label: paused ? 'Retomar leitura' : 'Pausar leitura', active: paused },
    { id: 'recalibrate', label: 'Recalibrar' },
    { id: 'resolution', label: $('resolucao').value.replace('x', '×') },
    ...(session ? [{ id: 'exit', label: 'Sair do AR' }] : []),
  ];
}

// O comando playMove recebe UCI; as opções chegam em notação de xadrez.
function playSan(san) {
  const move = new Chess(position.fen).move(san);
  chess.handle(command('playMove', { uci: move.from + move.to + (move.promotion ?? '') }));
}

const cameraPanel = createCameraPanel({
  camera,
  getState: () => ({ quad, oriented, lines: lines() }),
  getButtons: buttons,
  onButton,
  onCorners(frameId, corners) {
    quad = corners;
    oriented = true;
    cornersSource = 'manual';
    markedPose = headPose && { q: headPose.q.clone(), p: headPose.p.clone() };
    moved = false;
    paused = false;
    pipeline.command(command('setCorners', { frameId, corners }));
  },
  onWhiteSide(whiteEdge) {
    pipeline.command(command('setWhiteSide', { frameId: lastFrameId, whiteEdge }));
  },
});

function forgetCorners() {
  quad = null;
  oriented = false;
  markedPose = null;
  moved = false;
  pipeline?.command(command('recalibrate', { target: 'image' }));
}

async function onButton(id) {
  note = '';
  if (id === 'mark') await cameraPanel.startMarking(lastFrameId);
  if (id === 'pause') paused = !paused;
  if (id === 'start') { paused = false; chess.handle(command('startGame')); }
  // Depois de desfazer, o tabuleiro ainda mostra o lance: só volta a ler quando o usuário mandar.
  if (id === 'undo' && position?.history?.length) { paused = true; chess.handle(command('undoMove')); }
  if (id.startsWith('move:')) playSan(id.slice(5));
  if (id === 'recalibrate') forgetCorners();
  if (id === 'resolution') {
    const select = $('resolucao');
    select.selectedIndex = (select.selectedIndex + 1) % select.options.length;
    await openCamera();
  }
  if (id === 'exit') session?.end();
  redraw();
}

async function openCamera() {
  const [width, height] = $('resolucao').value.split('x').map(Number);
  try {
    note = '';
    forgetCorners(); // cantos são de um quadro de outro tamanho ou câmera
    await camera.open({ width, height });
    const passthrough = Camera.pickPassthrough(await Camera.list());
    if (passthrough && camera.track.getSettings().deviceId !== passthrough.deviceId) {
      await camera.open({ deviceId: passthrough.deviceId, width, height });
    }
    if (!passthrough) note = 'Sem câmera traseira: ligue "Câmeras do headset" nas configurações do navegador e recarregue.';
    pipeline ??= createPipeline({
      camera,
      onCorners(message, size) {
        lastFrameId = message.frameId;
        cornersSource = message.source;
        // Os cantos manuais já valem na hora do toque; os da Visão chegam por aqui.
        if (message.source !== 'manual' && size) {
          quad = message.corners;
          oriented = message.oriented;
        }
      },
      onReading(message) {
        if (!paused && !moved) chess.handle(message);
        readingMs = message.ms;
      },
      onStatus(status) { modelStatus = status.model; },
    });
    $('ar').disabled = !(await navigator.xr?.isSessionSupported('immersive-ar').catch(() => false));
  } catch (error) {
    note = `Erro na câmera: ${error.name}. ${error.message}`;
  }
}

function tick() {
  moved = headMoved();
  pipeline?.tick();
}

let lastDraw = 0;
function redraw(force = true) {
  if (!force && performance.now() - lastDraw < 100) return;
  lastDraw = performance.now();
  cameraPanel.draw();
  cameraVersion++;
  const host = $('camera');
  host.getContext('2d').drawImage(cameraPanel.canvas, 0, 0);
}

async function enterAR() {
  try {
    const { startXR } = await import('./xr.js');
    session = await startXR({
      panels: [
        { canvas: () => cameraPanel.canvas, select: (x, y) => { cameraPanel.select(x, y); redraw(); }, version: () => cameraVersion },
        { canvas: () => chessCanvas, select: (x, y) => chess.select(x, y), version: () => chessVersion },
      ],
      onFrame(head) {
        headPose ??= { q: head.quaternion.clone(), p: head.position.clone() };
        headPose.q.setFromRotationMatrix(head.matrixWorld);
        headPose.p.setFromMatrixPosition(head.matrixWorld);
        tick();
        redraw(false);
      },
      onEnd() {
        session = null;
        headPose = null;
        markedPose = null;
        moved = false;
        $('video').play().catch(() => {});
      },
    });
  } catch (error) {
    note = `Erro ao entrar em AR: ${error.message}`;
  }
}

function click(target, event) {
  const canvas = event.currentTarget;
  const box = canvas.getBoundingClientRect();
  target.select((event.clientX - box.left) * canvas.width / box.width, (event.clientY - box.top) * canvas.height / box.height);
}

$('abrir').addEventListener('click', openCamera);
$('ar').addEventListener('click', enterAR);
$('resolucao').addEventListener('change', () => { if (camera.stream) openCamera(); });
$('camera').addEventListener('click', (e) => { click(cameraPanel, e); redraw(); });
chessCanvas.addEventListener('click', (e) => click(chess, e));
setInterval(() => { if (!session) { tick(); redraw(); } }, 100);
redraw();

navigator.serviceWorker?.register('./sw.js').catch((error) => console.warn('Sem modo offline', error));
navigator.storage?.persist?.();
