// Painel da câmera (1280×960): imagem ao vivo, cantos do tabuleiro e botões.
// O mesmo canvas serve a página 2D e a textura no AR.

export const WIDTH = 1280;
export const HEIGHT = 960;
const VIEW = { x: 12, y: 12, w: 1000, h: 750 };
const BUTTON = { x: 1028, w: 240, h: 84, gap: 8 };

const CORNER_STEPS = [
  'a1: canto das brancas, à esquerda de quem joga de brancas',
  'h1: canto das brancas, à direita de quem joga de brancas',
  'h8: canto das pretas, em frente ao h1',
  'a8: canto das pretas, em frente ao a1',
];

export function createCameraPanel({ camera, getState, getButtons, onButton, onCorners, onWhiteSide }) {
  const canvas = Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT });
  const ctx = canvas.getContext('2d');
  let marking = null; // { image, frameId, points }
  let shown = { left: 0, top: 0, scale: 1 };
  // Último quadro com o tabuleiro, para escolher o lado sem estar olhando para ele. Uma cópia
  // só passa a valer 1 s depois, se o tabuleiro ainda estiver lá: os cantos chegam atrasados.
  let kept = document.createElement('canvas');
  let next = document.createElement('canvas');
  let copiedAt = 0;

  const buttonRects = () => getButtons().map((b, i) => (
    { ...b, x: BUTTON.x, y: 12 + i * (BUTTON.h + BUTTON.gap), w: BUTTON.w, h: BUTTON.h }));

  function edge([x1, y1], [x2, y2], color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function draw() {
    const { quad, oriented, choosing, frozen, lines } = getState();
    ctx.fillStyle = '#111418';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    if (!choosing) copiedAt = 0;
    else if (!frozen && quad && camera.source && performance.now() - copiedAt > 1000) {
      if (copiedAt) [kept, next] = [next, kept];
      for (const copy of copiedAt ? [next] : [kept, next]) {
        Object.assign(copy, { width: camera.width, height: camera.height });
        copy.getContext('2d').drawImage(camera.source, 0, 0, copy.width, copy.height);
      }
      copiedAt = performance.now();
    }
    const still = marking?.image ?? (frozen ? kept : null);
    const source = still ?? camera.source;
    if (source) {
      const sw = still?.width ?? camera.width;
      const sh = still?.height ?? camera.height;
      const scale = Math.min(VIEW.w / sw, VIEW.h / sh);
      shown = { left: VIEW.x + (VIEW.w - sw * scale) / 2, top: VIEW.y + (VIEW.h - sh * scale) / 2, scale, sw, sh };
      ctx.drawImage(source, shown.left, shown.top, sw * scale, sh * scale);
      const points = marking ? marking.points : quad;
      if (points?.length) {
        const at = points.map(([x, y]) => [shown.left + x * scale, shown.top + y * scale]);
        ctx.strokeStyle = '#ff3b81';
        ctx.lineWidth = 4;
        ctx.beginPath();
        at.forEach(([x, y]) => ctx.lineTo(x, y));
        if (at.length === 4) ctx.closePath();
        ctx.stroke();
        ctx.font = 'bold 24px system-ui, sans-serif';
        const names = marking ? ['a1', 'h1', 'h8', 'a8'] : oriented ? ['a8', 'h8', 'h1', 'a1'] : [];
        if (!marking && at.length === 4) {
          if (oriented) {
            // O lado das brancas vai de h1 (cantos[2]) a a1 (cantos[3]).
            edge(at[2], at[3], '#ffffff', 12);
            const [x, y] = [(at[2][0] + at[3][0]) / 2, (at[2][1] + at[3][1]) / 2];
            ctx.font = 'bold 30px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const w = ctx.measureText('BRANCAS').width + 20;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(x - w / 2, y - 20, w, 40);
            ctx.fillStyle = '#111418';
            ctx.fillText('BRANCAS', x, y);
            ctx.textAlign = 'start';
            ctx.textBaseline = 'alphabetic';
            ctx.font = 'bold 24px system-ui, sans-serif';
          } else {
            // Sem saber o lado, as quatro bordas ficam em destaque: é nelas que se toca.
            at.forEach((point, i) => edge(point, at[(i + 1) % 4], '#ff3b81', 16));
          }
        }
        at.forEach(([x, y], i) => {
          ctx.fillStyle = '#ff3b81';
          ctx.fillRect(x - 5, y - 5, 10, 10);
          if (names[i]) ctx.fillText(names[i], x + 8, y - 8);
        });
      }
    }

    for (const b of buttonRects()) {
      ctx.fillStyle = b.active ? '#2f6feb' : '#2b313a';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = '#fff';
      ctx.font = '26px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2, b.w - 10);
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '26px system-ui, sans-serif';
    ctx.fillStyle = '#ffd166';
    let text = lines;
    if (marking) text = [`Aponte o canto ${marking.points.length + 1} de 4`, CORNER_STEPS[marking.points.length], 'Use os cantos das casas, sem a borda do tabuleiro.'];
    text.forEach((line, i) => {
      ctx.fillStyle = i === 0 ? '#ffd166' : '#e8eaed';
      ctx.fillText(line, 16, 776 + i * 36, 996);
    });
  }

  return {
    canvas,
    draw,
    get marking() { return marking !== null; },

    /** Congela o quadro atual para marcar os 4 cantos. */
    async startMarking(frameId) {
      if (marking) { marking = null; return; }
      if (!camera.source) return;
      marking = { image: await createImageBitmap(camera.source), frameId, points: [] };
    },

    select(x, y) {
      const button = buttonRects().find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
      if (button) {
        onButton(button.id);
        return true;
      }
      const px = (x - shown.left) / shown.scale;
      const py = (y - shown.top) / shown.scale;
      if (!shown.sw || px < 0 || py < 0 || px > shown.sw || py > shown.sh) return false;
      if (marking) {
        marking.points.push([px, py]);
        if (marking.points.length === 4) {
          const [a1, h1, h8, a8] = marking.points;
          onCorners(marking.frameId, [a8, h8, h1, a1], [shown.sw, shown.sh]);
          marking = null;
        }
        return true;
      }
      const { quad, oriented } = getState();
      if (!quad || oriented) return false;
      // Lado k vai de quad[k] a quad[k+1]: escolhe o de ponto médio mais próximo.
      const distance = (k) => Math.hypot(px - (quad[k][0] + quad[(k + 1) % 4][0]) / 2, py - (quad[k][1] + quad[(k + 1) % 4][1]) / 2);
      onWhiteSide([0, 1, 2, 3].reduce((best, k) => (distance(k) < distance(best) ? k : best), 0));
      return true;
    },
  };
}
