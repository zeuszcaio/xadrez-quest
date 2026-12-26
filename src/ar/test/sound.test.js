import test from 'node:test';
import assert from 'node:assert/strict';
import { createSound } from '../sound.js';

test('toca no lance novo e na sequência perdida, não ao retomar', () => {
  const sound = createSound(null);
  const at = (plies, lost = false) => sound.position({ history: Array(plies).fill('x'), lost });
  assert.equal(at(3), null);        // partida retomada
  assert.equal(at(4), 'move');
  assert.equal(at(4), null);
  assert.equal(at(4, true), 'lost');
  assert.equal(at(4, true), null);
  assert.equal(at(6), 'move');      // sequência escolhida
  assert.equal(at(5), null);        // desfazer
});
