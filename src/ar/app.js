// Trainer page: connects camera, Vision, Model and Chess and passes the messages along.
import { Camera } from '../../camera.js';
import { createChess } from '../chess/index.js';
import { createCameraPanel } from './camera-panel.js';
import { createPipeline } from './pipeline.js';
import { createTiming } from './timing.js';
import { createAngles } from './angles.js';
import { createDiagnostic } from './diagnostic.js';
import { createSound } from './sound.js';
import { createTracking } from './tracking.js';

const $ = (id) => document.getElementById(id);
const camera = new Camera($('video'));
const tracking = createTracking({ onFit: () => session?.board.save() });
const timing = createTiming();
const angles = createAngles();
const diagnostic = createDiagnostic();
const sound = createSound();

let chessVersion = 0;
let cameraVersion = 0;
const chessCanvas = $('xadrez');
let position = null;   // last Position from Chess
let reference = null;  // last confirmed Position, passed on to the Model
let hint = null;       // MoveHint in effect, for the arrow over the board
let hintPositionId = 0; // hints older than the last positionId seen are ignored
let calibrating = true; // until the first reading of a new game
let pipeline = null;
const chess = createChess({
  canvas: chessCanvas,
  onDraw: () => { chessVersion++; },
  onMessage(message) {
    if (message.type === 'moveHint' || message.type === 'clearHint') {
      if (message.positionId < hintPositionId) return;
      hintPositionId = message.positionId;
      if (message.type === 'moveHint') timing.hint(message, performance.now());
      hint = message.type === 'moveHint' ? message : null;
      return;
    }
    if (message.type !== 'position') return;
    position = message;
    if (message.mode !== 'game') return;
    timing.position(message, performance.now());
    const problem = angles.position(message, performance.now());
    if (problem) diagnostic.problem(problem, { fen: message.fen, history: message.history });
    $('baixar').hidden = !diagnostic.ready;
    sound.position(message);
    // Invalid move: the red arrow over the board shows where the piece goes back to.
    if (message.invalid) hint = { from: message.invalid.to, to: message.invalid.from, invalid: true };
    // At the start the game only becomes "confirmed" after being seen, and the Model only reads after
    // calibrating: the known initial position is sent as confirmed (interfaces v4.1, startGame).
    const start = !message.history.length;
    if (!start && message.status !== 'confirmed') return;
    // Repeating the same position would make the Model recalibrate for nothing.
    if (reference && reference.fen === message.fen && reference.history.length === message.history.length) return;
    if (start) calibrating = true;
    reference = { ...message, status: 'confirmed' };
    pipeline?.position(reference);
  },
});

let session = null;
let quad = null;       // current corners, in frame pixels
let oriented = false;
let confirmSide = false; // white's side found by the reading: the user still has to confirm
let lastFrameId = 0;
let seen = null; // last frame where the board appeared: { quad, oriented, frameId }
let paused = false;
let stable = true;
let modelStatus = 'carregando';
let readingMs = null;
let note = '';

const RESUMING = 'Partida retomada: olhe o tabuleiro para conferir.';
const command = (name, data = {}) => ({ type: 'command', t: performance.now(), name, ...data });

function lines() {
  if (note) return [note];
  if (!camera.stream) return ['Abra a câmera para começar.'];
  if (session && (tracking.calibrated || session.board.marking)) return calibratedLines();
  const first = confirmSide ? 'As brancas estão na borda marcada "BRANCAS"? Toque em "Confirmar" ou em "Girar lados".'
    : paused ? 'Leitura pausada: arrume as peças e toque em "Retomar leitura".'
    : !quad ? 'Aponte para o tabuleiro inteiro. Se ele não for achado, toque em "Marcar cantos".'
      : !oriented ? 'Aqui na imagem, toque na borda rosa do tabuleiro onde estão as peças brancas.'
        : !stable ? 'Esperando: tabuleiro em movimento ou coberto.'
          : calibrating ? (position?.history?.length ? RESUMING : 'Calibrando as cores: posição inicial, sem a mão na frente e cabeça parada.')
          : position?.invalid ? invalidLine(position.invalid)
          : position?.options?.length ? 'Não sei qual foi o lance. Escolha no diagrama.'
            : 'Faça um lance e olhe para o tabuleiro.';
  const ms = readingMs ? ` (${Math.round(readingMs.preprocess + readingMs.inference)} ms por leitura)` : '';
  return [
    // Before there is a calibration, the reason the 4 taps were refused appears here.
    session?.board.message() || first,
    `Leitura de cor: ${modelStatus}${ms}.`,
    `Câmera: ${camera.width}×${camera.height}, ${camera.fps.toFixed(0)} FPS`,
  ];
}

const invalidLine = ({ from, to, wrongTurn }) => `${wrongTurn ? 'Peça de quem não é a vez' : 'Lance inválido'}: volte a peça de ${to} para ${from}.`;

// With the board calibrated in AR there is no side to ask for nor still head to request.
function calibratedLines() {
  const marking = session?.board.message();
  if (marking) return [marking];
  const summary = tracking.summary();
  const cases = (v) => (v === null ? '-' : `${v.toFixed(2)} casa`);
  const first = !session.board.tracked ? 'Procurando o lugar do tabuleiro…'
    : tracking.health === 'ruim' ? 'Sem a seta no tabuleiro: o ajuste não bate com a imagem. A leitura continua.'
      : paused ? 'Leitura pausada: arrume as peças e toque em "Retomar leitura".'
        : position?.invalid ? invalidLine(position.invalid)
        : position?.options?.length ? 'Não sei qual foi o lance. Escolha no diagrama.'
          : calibrating ? (position?.history?.length ? RESUMING : 'Calibrando as cores: deixe a posição inicial à vista.')
            : 'Faça um lance.';
  const { calibration } = tracking;
  return [
    first,
    `Alinhamento: parado ${cases(summary.parado)}, em movimento ${cases(summary.movimento)}, ao voltar ${cases(summary.volta)}`,
    'Se o contorno desliza quando você se inclina, use "Descer" ou "Subir".',
    calibration.trusted ? 'Ajuste pronto.' : `Ajustando: olhe o tabuleiro de ângulos diferentes (${calibration.fitted} amostras).`,
  ];
}

function buttons() {
  if (session && (tracking.calibrated || session.board.marking)) {
    return [
      { id: 'board', label: session.board.marking ? 'Cancelar' : 'Recalibrar tabuleiro' },
      { id: 'up', label: 'Subir contorno' },
      { id: 'down', label: 'Descer contorno' },
      { id: 'pause', label: paused ? 'Retomar leitura' : 'Pausar leitura', active: paused },
      { id: 'sound', label: sound.enabled ? 'Som: ligado' : 'Som: desligado' },
      { id: 'report', label: 'Copiar relatório' },
      { id: 'diagnostic', label: 'Salvar diagnóstico' },
      { id: 'resolution', label: $('resolucao').value.replace('x', '×') },
      { id: 'exit', label: 'Sair do AR' },
    ];
  }
  return [
    ...(session ? [{ id: 'board', label: 'Calibrar tabuleiro', active: true }] : []),
    { id: 'mark', label: cameraPanel.marking ? 'Cancelar' : 'Marcar cantos' },
    ...(confirmSide ? [{ id: 'confirm', label: 'Confirmar', active: true }] : []),
    ...(oriented && !position?.history?.length ? [{ id: 'flip', label: 'Girar lados' }] : []),
    { id: 'pause', label: paused ? 'Retomar leitura' : 'Pausar leitura', active: paused },
    { id: 'recalibrate', label: 'Recalibrar' },
    { id: 'sound', label: sound.enabled ? 'Som: ligado' : 'Som: desligado' },
    { id: 'resolution', label: $('resolucao').value.replace('x', '×') },
    ...(session ? [{ id: 'exit', label: 'Sair do AR' }] : []),
  ];
}

function setWhiteSide(frameId, whiteEdge) {
  pipeline.command(command('setWhiteSide', { frameId, whiteEdge }));
  if (reference) pipeline.position(reference);
}

// To choose or confirm the side you do not need to be looking at the board: if it
// left the image, the panel shows the last frame where it appeared.
function panelState() {
  const text = lines();
  if (tracking.calibrated || session?.board.marking) return { quad, oriented, lines: text };
  if (quad) return { quad, oriented, choosing: confirmSide || !oriented, lines: text };
  if (seen && (confirmSide || !seen.oriented)) {
    return { quad: seen.quad, oriented: seen.oriented || confirmSide, choosing: true, frozen: true, lines: text };
  }
  return { quad, oriented, lines: text };
}

function showReport() {
  $('relatorio').hidden = false;
  const { calibration } = tracking;
  const camera = calibration?.trusted ? calibration.state.camera.latency * 1000 : null;
  $('relatorio').value = `${tracking.report()}\n\n${angles.report()}\n\n${timing.report(camera)}`;
}

const cameraPanel = createCameraPanel({
  camera,
  getState: panelState,
  getButtons: buttons,
  onButton,
  onCorners(frameId, corners) {
    quad = corners;
    oriented = true;
    paused = false;
    pipeline.command(command('setCorners', { frameId, corners }));
    if (reference) pipeline.position(reference); // new corners: the reference is aligned again
  },
  onWhiteSide(whiteEdge) {
    confirmSide = false; // tapped by the user
    setWhiteSide(seen?.frameId ?? lastFrameId, whiteEdge);
  },
});

function forgetCorners() {
  quad = null;
  oriented = false;
  confirmSide = false;
  seen = null;
  pipeline?.command(command('recalibrate', { target: 'image' }));
}

async function onButton(id) {
  note = '';
  sound.unlock();
  if (id === 'sound') sound.toggle();
  if (id === 'board') {
    session.board.toggleMarking();
    confirmSide = false;
  }
  if (id === 'up') tracking.nudge(0.004);
  if (id === 'down') tracking.nudge(-0.004);
  if (id === 'report') {
    showReport();
    note = await navigator.clipboard?.writeText($('relatorio').value).then(() => 'Relatório copiado.', () => null)
      ?? 'Não deu para copiar aqui: o relatório está na página, fora do AR.';
    setTimeout(() => { note = ''; }, 4000);
  }
  if (id === 'diagnostic') {
    note = diagnostic.save({ fen: position?.fen ?? null, history: position?.history ?? [] })
      ? 'Diagnóstico guardado. Saia do AR e toque em "Baixar diagnóstico".'
      : 'Ainda não houve leitura do tabuleiro.';
    $('baixar').hidden = !diagnostic.ready;
    setTimeout(() => { note = ''; }, 6000);
  }
  if (id === 'mark') await cameraPanel.startMarking(lastFrameId);
  if (id === 'pause') paused = !paused;
  if (id === 'confirm') confirmSide = false;
  if (id === 'flip') {
    // With the board oriented, side 0 (a8-h8) is the one opposite to white's.
    setWhiteSide(lastFrameId, 0);
    confirmSide = false;
  }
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
    forgetCorners(); // corners are from a frame of another size or camera
    await camera.open({ width, height });
    const passthrough = Camera.pickPassthrough(await Camera.list());
    if (passthrough && camera.track.getSettings().deviceId !== passthrough.deviceId) {
      await camera.open({ deviceId: passthrough.deviceId, width, height });
    }
    if (!passthrough) note = 'Sem câmera traseira: ligue "Câmeras do headset" nas configurações do navegador e recarregue.';
    pipeline ??= createPipeline({
      camera,
      prior: (...frame) => tracking.frame(...frame),
      onCorners(raw) {
        timing.corners(raw, performance.now());
        if (!window.semMao) chess.handle(raw); // only the `hand` field: square priority
        const message = tracking.calibrated ? tracking.corners(raw) : raw;
        // Once calibrated there is no side to confirm (the saved calibration may arrive after the suggestion).
        if (tracking.calibrated) confirmSide = false;
        lastFrameId = message.frameId;
        angles.corners(message);
        diagnostic.corners(message);
        quad = message.corners;
        oriented = message.oriented;
        stable = message.stable;
        if (quad) seen = { quad, oriented, frameId: lastFrameId };
        return message;
      },
      // The Model found the side from the colors. At the start it asks for confirmation; mid-game it applies it.
      onWhiteSide({ frameId, whiteEdge }) {
        if (tracking.calibrated) return tracking.setSide(frameId, whiteEdge);
        if (oriented || session?.board.marking) return;
        confirmSide = !position?.history?.length;
        setWhiteSide(frameId, whiteEdge);
      },
      onReading(message) {
        timing.reading(message, performance.now());
        diagnostic.reading(message, pipeline.takeFrame(message.frameId));
        if (!paused && !confirmSide) {
          angles.reading(message, calibrating, performance.now());
          calibrating = false;
          chess.handle(message);
        }
        readingMs = message.ms;
      },
      onStatus(status) { modelStatus = status.model; },
    });
    if (reference) pipeline.position(reference);
    $('ar').disabled = !(await navigator.xr?.isSessionSupported('immersive-ar').catch(() => false));
  } catch (error) {
    note = `Erro na câmera: ${error.name}. ${error.message}`;
  }
}

function tick() {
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
  sound.unlock();
  try {
    const { startXR } = await import('./xr.js');
    session = await startXR({
      panels: [
        { canvas: () => cameraPanel.canvas, select: (x, y) => { cameraPanel.select(x, y); redraw(); }, version: () => cameraVersion },
        { canvas: () => chessCanvas, select: (x, y) => chess.select(x, y), version: () => chessVersion },
      ],
      tracking,
      getHint: () => hint,
      onFrame() {
        tick();
        redraw(false);
      },
      onEnd() {
        session = null;
        showReport();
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
$('baixar').addEventListener('click', () => {
  showReport();
  const file = new Blob([diagnostic.file({ report: $('relatorio').value })], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = `diagnostico-xadrez-${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
});
$('resolucao').addEventListener('change', () => { if (camera.stream) openCamera(); });
$('camera').addEventListener('click', (e) => { click(cameraPanel, e); redraw(); });
chessCanvas.addEventListener('click', (e) => click(chess, e));
setInterval(() => { if (!session) { tick(); redraw(); } }, 100);
redraw();

navigator.serviceWorker?.register('./sw.js').catch((error) => console.warn('Sem modo offline', error));
navigator.storage?.persist?.();
