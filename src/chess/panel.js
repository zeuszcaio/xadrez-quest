// Painel 1280×960 (4:3) desenhado num canvas: serve de página 2D e de textura no AR.
// Só desenha e diz o que há sob um ponto; quem decide o que fazer é o index.js.
import { PIECES, isWhite, squareIndex, squareName } from './board.js';
import { drawPiece } from './pieces.js';
import { sanPt, sentencePt } from './rules.js';

export const PANEL_WIDTH = 1280;
export const PANEL_HEIGHT = 960;

const SIZE = 108;                  // lado de uma casa, em pixels
const LEFT = 40;
const TOP = 20;
const SIDE = { x: 928, w: 328 };   // coluna da direita

// 12 peças (4 colunas × 3 linhas)
const PALETTE = [5, 4, 3, 2, 1, 0, 11, 10, 9, 8, 7, 6].map((p, n) => (
  { piece: PIECES[p], x: SIDE.x + (n % 3) * 110, y: 564 + Math.floor(n / 3) * 76, w: 104, h: 72 }));

/** Os botões visíveis: o mesmo conjunto serve para desenhar e para achar o que foi tocado. */
function buttons(view) {
  const { mode, position, selected } = view;
  const list = [];
  const add = (label, action, x, y, w, h, color) => list.push({ label, action, x, y, w, h, color });
  // Na partida a linha escolhe o meu lado; no modo livre, a vez.
  const pick = (color, label, x) => (mode === 'game'
    ? add(label, { type: 'side', side: color }, x, 278, 160, 68, view.mySide === color ? '#2f6feb' : undefined)
    : add(label, { type: 'turn', turn: color }, x, 278, 160, 68, position.turn === color ? '#2f6feb' : undefined));
  pick('w', 'Brancas', SIDE.x);
  pick('b', 'Pretas', SIDE.x + 168);
  if (mode === 'game') {
    add('Desfazer', { type: 'undo' }, SIDE.x, 354, 160, 68, view.canUndo ? undefined : '#1b1f25');
    add('Virar', { type: 'flip' }, SIDE.x + 168, 354, 160, 68);
    add(view.confirmNew ? 'Apagar partida?' : 'Nova partida', { type: 'new' }, SIDE.x, 430, 160, 68,
      view.confirmNew ? '#8a2f2f' : undefined);
    if (position.status === 'uncertain') add('Está certo', { type: 'accept' }, SIDE.x + 168, 430, 160, 68);
    else add('Trocar a vez', { type: 'turn', turn: position.turn === 'w' ? 'b' : 'w' }, SIDE.x + 168, 430, 160, 68);
  } else {
    add('Virar diagrama', { type: 'flip' }, SIDE.x, 354, SIDE.w, 68);
    add(`Limpar correções (${position.corrected.length})`, { type: 'clear' }, SIDE.x, 430, SIDE.w, 68);
  }
  if (selected) {
    for (const b of PALETTE) list.push({ ...b, label: '', action: { type: 'piece', piece: b.piece }, color: '#8b929c' });
    add('Vazia', { type: 'piece', piece: null }, SIDE.x, 868, mode === 'game' ? SIDE.w : 160, 72);
    if (mode !== 'game') add('Desfazer', { type: 'unset' }, SIDE.x + 168, 868, 160, 72);
  } else if (position.lost || position.choices?.length) {
    if (position.lost) add('Continuar daqui', { type: 'continue' }, SIDE.x, 506, SIDE.w, 56, '#2f6feb');
    const choices = position.choices ?? [];
    // Sequências são compridas: uma por linha.
    const wide = choices.some((c) => c.san.includes(' '));
    choices.slice(0, wide ? 5 : 10).forEach((choice, index) => add(choice.san.split(' ').map(sanPt).join(' '),
      { type: 'choice', index }, SIDE.x + (wide ? 0 : (index % 2) * 168),
      604 + Math.floor(index / (wide ? 1 : 2)) * 68, wide ? SIDE.w : 160, 60, '#7a5a00'));
  } else if (view.promotion) {
    [['q', 'Dama'], ['r', 'Torre'], ['b', 'Bispo'], ['n', 'Cavalo']].forEach(([letter, name], i) => add(
      name, { type: 'promotion', uci: view.promotion.slice(0, 4) + letter },
      SIDE.x + (i % 2) * 168, 604 + Math.floor(i / 2) * 72, 160, 64,
      view.promotion[4] === letter ? '#2f6feb' : undefined));
  }
  return list;
}

const inside = (b, x, y) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;

/** Canto superior esquerdo de uma casa; `flipped` põe as pretas embaixo. */
export function squareXY(index, flipped) {
  const i = flipped ? 63 - index : index;
  return [LEFT + (i % 8) * SIZE, TOP + Math.floor(i / 8) * SIZE];
}

/** O que há no ponto (x, y) do painel: uma casa, a ação de um botão, ou null. */
export function hitTest(x, y, view) {
  const col = Math.floor((x - LEFT) / SIZE);
  const row = Math.floor((y - TOP) / SIZE);
  if (col >= 0 && col < 8 && row >= 0 && row < 8) {
    const i = row * 8 + col;
    return { type: 'square', square: squareName(view.flipped ? 63 - i : i) };
  }
  return buttons(view).find((b) => inside(b, x, y))?.action ?? null;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {{mode: "game"|"free", position: any, hint: import('./types.js').MoveHint|null, message: string,
 *          selected: string|null, targets: string[], flipped: boolean, canUndo: boolean,
 *          promotion: string|null, confirmNew?: boolean}} view
 */
export function drawPanel(ctx, view) {
  const { position, hint, selected, flipped } = view;
  ctx.fillStyle = '#111418';
  ctx.fillRect(0, 0, PANEL_WIDTH, PANEL_HEIGHT);
  drawBoard(ctx, view);
  if (hint) drawArrow(ctx, hint, flipped);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#e8eaed';
  if (hint) {
    ctx.font = 'bold 64px system-ui, sans-serif';
    ctx.fillText(sanPt(hint.san), SIDE.x, 20);
    ctx.font = '26px system-ui, sans-serif';
    wrap(ctx, sentencePt(hint), SIDE.x, 100, SIDE.w, 32);
    ctx.fillText(evaluation(hint), SIDE.x, 172);
    if (hint.mate === null) ctx.fillText(`profundidade ${hint.depth}`, SIDE.x, 204);
  }
  ctx.font = '26px system-ui, sans-serif';
  ctx.fillStyle = position.turn ? '#e8eaed' : '#ffd166';
  const turnName = position.turn === 'w' ? 'brancas' : 'pretas';
  ctx.fillText(view.mode === 'game' ? `Vez das ${turnName}. Eu jogo de:`
    : position.turn ? 'Vez de:' : 'De quem é a vez?', SIDE.x, 244, SIDE.w);

  for (const b of buttons(view)) {
    button(ctx, b, b.label, b.color);
    if (b.action.type === 'piece' && b.action.piece) drawPiece(ctx, b.action.piece, b.x + 18, b.y + 2, 68);
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = '24px system-ui, sans-serif';
  ctx.fillStyle = '#e8eaed';
  if (selected) ctx.fillText(`O que há em ${selected}?`, SIDE.x, 532);
  else if (position.choices?.length) ctx.fillText(position.lost ? 'Ou escolha o que houve:' : 'Escolha o lance:', SIDE.x, 572);
  else if (position.lost) wrap(ctx, 'Ou desfaça, ou toque uma casa para corrigir.', SIDE.x, 578, SIDE.w, 30);
  else if (position.invalid) wrap(ctx, 'Volte a peça que está numa casa vermelha. O jogo segue sozinho.', SIDE.x, 528, SIDE.w, 30);
  else if (view.promotion) ctx.fillText('Promoveu para:', SIDE.x, 564);
  else {
    const help = view.mode === 'game'
      ? 'Toque a peça e o destino para informar um lance.' : 'Aponte para uma casa para corrigir a peça.';
    wrap(ctx, help, SIDE.x, 528, SIDE.w, 30);
    if (position.history?.length) drawHistory(ctx, position.history);
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '24px system-ui, sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText(view.message, LEFT, 926, 8 * SIZE);
  ctx.font = '18px monospace';
  ctx.fillStyle = '#8b929c';
  ctx.fillText(`FEN ${position.fen}`, LEFT, 950, PANEL_WIDTH - 2 * LEFT);
}

// Súmula em duas colunas, "11. Cf3 Cc6"; quando não cabe, ficam os lances mais recentes.
function drawHistory(ctx, history) {
  const pairs = [];
  for (let i = 0; i < history.length; i += 2) {
    pairs.push(`${i / 2 + 1}. ${history.slice(i, i + 2).map(sanPt).join(' ')}`);
  }
  const rows = 9;
  const hidden = Math.max(0, pairs.length - 2 * rows);
  const shown = pairs.slice(hidden);
  ctx.font = '21px system-ui, sans-serif';
  ctx.fillText(hidden ? `Lances (do ${hidden + 1}º em diante):` : 'Lances:', SIDE.x, 610);
  const column = Math.max(rows, Math.ceil(shown.length / 2));
  shown.forEach((pair, i) => ctx.fillText(pair, SIDE.x + Math.floor(i / column) * 168,
    644 + (i % column) * 31, 160));
}

function drawBoard(ctx, { position, selected, flipped, targets = [] }) {
  for (let i = 0; i < 64; i++) {
    const [x, y] = squareXY(i, flipped);
    const name = squareName(i);
    ctx.fillStyle = (Math.floor(i / 8) + i) % 2 ? '#8a6a4f' : '#e7d3b0';
    ctx.fillRect(x, y, SIZE, SIZE);
    if (position.invalid?.from === name || position.invalid?.to === name) tint(ctx, x, y, 'rgba(225, 40, 40, .7)');
    else if (position.uncertain.includes(name)) tint(ctx, x, y, 'rgba(255, 190, 0, .55)');
    if (position.board[i]) drawPiece(ctx, position.board[i], x + 6, y + 6, SIZE - 12);
    if (position.corrected.includes(name)) outline(ctx, x, y, '#2f6feb');
    if (selected === name) outline(ctx, x, y, '#ff3b81');
    if (targets.includes(name)) {
      ctx.fillStyle = 'rgba(255, 59, 129, .75)';
      ctx.beginPath();
      ctx.arc(x + SIZE / 2, y + SIZE / 2, 13, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  ctx.fillStyle = '#b7bdc6';
  ctx.font = '22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let n = 0; n < 8; n++) {
    const k = flipped ? 7 - n : n;
    ctx.fillText('abcdefgh'[k], LEFT + (n + 0.5) * SIZE, TOP + 8 * SIZE + 18);
    ctx.fillText(String(8 - k), LEFT / 2, TOP + (n + 0.5) * SIZE);
  }
}

function drawArrow(ctx, hint, flipped) {
  const center = (square) => squareXY(squareIndex(square), flipped).map((v) => v + SIZE / 2);
  const [x1, y1] = center(hint.from);
  const [x2, y2] = center(hint.to);
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const length = Math.hypot(x2 - x1, y2 - y1);
  ctx.save();
  ctx.translate(x1, y1);
  ctx.rotate(angle);
  ctx.fillStyle = 'rgba(20, 170, 90, .82)';
  ctx.beginPath();
  for (const [x, y] of [[0, -11], [length - 46, -11], [length - 46, -32], [length, 0],
    [length - 46, 32], [length - 46, 11], [0, 11]]) ctx.lineTo(x, y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function tint(ctx, x, y, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, SIZE, SIZE);
}

function outline(ctx, x, y, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 8;
  ctx.strokeRect(x + 4, y + 4, SIZE - 8, SIZE - 8);
}

function button(ctx, b, label, color = '#2b313a') {
  ctx.fillStyle = color;
  ctx.fillRect(b.x, b.y, b.w, b.h);
  ctx.fillStyle = '#fff';
  ctx.font = '24px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, b.x + b.w / 2, b.y + b.h / 2, b.w - 8);
}

function wrap(ctx, text, x, y, width, lineHeight) {
  let line = '';
  for (const word of text.split(' ')) {
    if (line && ctx.measureText(`${line} ${word}`).width > width) {
      ctx.fillText(line, x, y);
      y += lineHeight;
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  ctx.fillText(line, x, y);
}

/** Do ponto de vista de quem joga. */
export function evaluation({ scoreCp, mate, fen }) {
  const [me, other] = isWhite(fen.split(' ')[1] === 'w' ? 'K' : 'k') ? ['brancas', 'pretas'] : ['pretas', 'brancas'];
  if (mate !== null) return `Mate em ${Math.abs(mate)} para as ${mate > 0 ? me : other}`;
  if (scoreCp === null) return '';
  if (Math.abs(scoreCp) < 30) return 'Posição equilibrada';
  const pawns = (Math.abs(scoreCp) / 100).toFixed(1).replace('.', ',');
  return `${scoreCp > 0 ? me : other} +${pawns}`.replace(/^./, (c) => c.toUpperCase());
}
