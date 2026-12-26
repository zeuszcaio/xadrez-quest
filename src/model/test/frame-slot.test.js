import test from 'node:test';
import assert from 'node:assert/strict';
import { createFrameSlot } from '../frame-slot.js';

function setup(read = async (frame) => ({ type: 'boardReading', frameId: frame.frameId })) {
  const posted = [];
  const closed = [];
  let timer = null;
  const slot = createFrameSlot({
    read,
    post: (m) => posted.push(m),
    setTimer: (fn) => (timer = fn),
    clearTimer: () => (timer = null),
  });
  const frame = (frameId) => ({ type: 'frame', frameId, image: { close: () => closed.push(frameId) } });
  const corners = (frameId, extra) => ({ type: 'boardCorners', frameId, corners: [[0, 0]], oriented: true, ...extra });
  const summary = () => posted.map((m) => (m.type === 'frameDone' ? `done ${m.frameId} ${m.dropped}` : `${m.type} ${m.frameId}`));
  return { slot, frame, corners, closed, summary, expire: () => timer?.() };
}

test('mesmo frameId com cantos orientados: lê, fecha e avisa', async () => {
  const s = setup();
  await s.slot.frame(s.frame(1));
  await s.slot.corners(s.corners(1));
  assert.deepEqual(s.summary(), ['boardReading 1', 'done 1 false']);
  assert.deepEqual(s.closed, [1]);
});

test('sem cantos ou sem orientação: descarta sem ler', async () => {
  for (const extra of [{ corners: null }, { oriented: false }, { stable: false }]) {
    const s = setup(async () => assert.fail('não deveria ler'));
    await s.slot.frame(s.frame(1));
    await s.slot.corners(s.corners(1, extra));
    assert.deepEqual(s.summary(), ['done 1 true']);
  }
});

test('cantos de quadro maior descartam o guardado; de menor são ignorados', async () => {
  const s = setup();
  await s.slot.frame(s.frame(5));
  await s.slot.corners(s.corners(4));
  assert.deepEqual(s.summary(), []);
  await s.slot.corners(s.corners(6));
  assert.deepEqual(s.summary(), ['done 5 true']);
});

test('cantos que chegam antes do quadro são usados quando ele chega', async () => {
  const s = setup();
  await s.slot.corners(s.corners(2));
  await s.slot.frame(s.frame(2));
  assert.deepEqual(s.summary(), ['boardReading 2', 'done 2 false']);
});

test('nada no prazo: descarta', async () => {
  const s = setup();
  await s.slot.frame(s.frame(3));
  s.expire();
  assert.deepEqual(s.summary(), ['done 3 true']);
  assert.deepEqual(s.closed, [3]);
});

test('erro na leitura ainda fecha o bitmap e envia FrameDone', async () => {
  const s = setup(async () => { throw new Error('falhou'); });
  await s.slot.frame(s.frame(7));
  await s.slot.corners(s.corners(7));
  assert.deepEqual(s.summary(), ['modelError 7', 'done 7 true']);
  assert.deepEqual(s.closed, [7]);
});

test('leitura null (calibrando): não envia BoardReading e avisa dropped', async () => {
  const s = setup(async () => null);
  await s.slot.frame(s.frame(8));
  await s.slot.corners(s.corners(8));
  assert.deepEqual(s.summary(), ['done 8 true']);
});
