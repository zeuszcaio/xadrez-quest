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

const BUTTONS = [
  { type: 'turn', turn: 'w', x: SIDE.x, y: 278, w: 160, h: 76 },
  { type: 'turn', turn: 'b', x: SIDE.x + 168, y: 278, w: 160, h: 76 },
  { type: 'flip', x: SIDE.x, y: 366, w: SIDE.w, h: 72 },
  { type: 'clear', x: SIDE.x, y: 448, w: SIDE.w, h: 72 },
];
// 12 peças (4 colunas × 3 linhas) e "vazia"
const PALETTE = [
  ...[5, 4, 3, 2, 1, 0, 11, 10, 9, 8, 7, 6].map((p, n) => (
    { type: 'piece', piece: PIECES[p], x: SIDE.x + (n % 3) * 110, y: 564 + Math.floor(n / 3) * 76, w: 104, h: 72 })),
  { type: 'piece', piece: null, x: SIDE.x, y: 868, w: 160, h: 72 },
  { type: 'unset', x: SIDE.x + 168, y: 868, w: 160, h: 72 },
];

const inside = (b, x, y) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;

/** Canto superior esquerdo de uma casa; `flipped` põe as pretas embaixo. */
export function squareXY(index, flipped) {
  const i = flipped ? 63 - index : index;
  return [LEFT + (i % 8) * SIZE, TOP + Math.floor(i / 8) * SIZE];
}

/**
 * O que há no ponto (x, y) do painel.
 * @returns {{type:'square',square:string}|{type:'piece',piece:string|null}|
 *   {type:'turn',turn:'w'|'b'}|{type:'unset'|'flip'|'clear'}|null}
 */
export function hitTest(x, y, view) {
  const col = Math.floor((x - LEFT) / SIZE);
  const row = Math.floor((y - TOP) / SIZE);
  if (col >= 0 && col < 8 && row >= 0 && row < 8) {
    const i = row * 8 + col;
    return { type: 'square', square: squareName(view.flipped ? 63 - i : i) };
  }
  const button = BUTTONS.find((b) => inside(b, x, y));
  if (button) return button.turn ? { type: 'turn', turn: button.turn } : { type: button.type };
  if (!view.selected) return null;
  const entry = PALETTE.find((b) => inside(b, x, y));
  if (!entry) return null;
  return entry.type === 'piece' ? { type: 'piece', piece: entry.piece } : { type: entry.type };
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {{position: any, hint: import('./types.js').MoveHint|null,
 *          message: string, selected: string|null, flipped: boolean}} view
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
  ctx.fillText(position.turn ? 'Vez de:' : 'De quem é a vez?', SIDE.x, 244);
  const labels = {
    flip: 'Virar diagrama',
    clear: `Limpar correções (${position.corrected.length})`,
  };
  for (const b of BUTTONS) {
    const label = b.turn ? (b.turn === 'w' ? 'Brancas' : 'Pretas') : labels[b.type];
    button(ctx, b, label, b.turn && b.turn === position.turn ? '#2f6feb' : undefined);
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = '24px system-ui, sans-serif';
  ctx.fillStyle = '#e8eaed';
  if (selected) {
    ctx.fillText(`O que há em ${selected}?`, SIDE.x, 532);
    for (const b of PALETTE) {
      const label = b.type === 'unset' ? 'Desfazer' : b.piece === null ? 'Vazia' : '';
      button(ctx, b, label, b.piece ? '#8b929c' : undefined);
      if (b.piece) drawPiece(ctx, b.piece, b.x + 18, b.y + 2, 68);
    }
  } else {
    wrap(ctx, 'Aponte para uma casa para corrigir a peça.', SIDE.x, 540, SIDE.w, 30);
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '24px system-ui, sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText(view.message, LEFT, 930, 8 * SIZE);
}

function drawBoard(ctx, { position, selected, flipped }) {
  for (let i = 0; i < 64; i++) {
    const [x, y] = squareXY(i, flipped);
    const name = squareName(i);
    ctx.fillStyle = (Math.floor(i / 8) + i) % 2 ? '#8a6a4f' : '#e7d3b0';
    ctx.fillRect(x, y, SIZE, SIZE);
    if (position.uncertain.includes(name)) tint(ctx, x, y, 'rgba(255, 190, 0, .55)');
    if (position.board[i]) drawPiece(ctx, position.board[i], x + 6, y + 6, SIZE - 12);
    if (position.corrected.includes(name)) outline(ctx, x, y, '#2f6feb');
    if (selected === name) outline(ctx, x, y, '#ff3b81');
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
