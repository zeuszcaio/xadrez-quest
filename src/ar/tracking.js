// Liga a calibração ao vídeo. A imagem manda: o contorno achado nas linhas vale mesmo longe do
// previsto. A previsão pela pose só dá o lado do tabuleiro, ajuda a Visão quando o ajuste é bom
// e cobre falhas na tela. Ajuste que discorda da imagem é descartado sozinho.
// Sem dependência do navegador.
import { STILL_SPEED, boardView, createCalibration, createPoseBuffer } from './calibration.js';

const BLUR_SPEED = 1.0;    // rad/s (≈57°/s): acima disso o quadro sai borrado
const FIT_EVERY = 1500;    // ms entre ajustes
const FIT_SAMPLES = 5;     // amostras novas para valer um ajuste
const AWAY_MS = 3000;      // tempo sem ver o tabuleiro que conta como "saiu e voltou"
const RECENT_MS = 1500;    // contorno recente que ainda indica o lado
const NEAR = 4;            // casas: até aqui a previsão diz qual volta do contorno é a certa
const BAD = 0.5;           // casas de discordância (mediana recente) que derrubam o ajuste
const BAD_UNTRUSTED = 1.5; // o mesmo, para um ajuste que nunca ficou bom
const CHECK = 20;          // detecções recentes usadas para julgar o ajuste
const EVERY = 10000;       // ms entre linhas do histórico do relatório
const KEEP_ERRORS = 500;

const mean = (a, b) => a.reduce((s, p, i) => s + Math.hypot(p[0] - b[i][0], p[1] - b[i][1]), 0) / 4;
const square = (c) => Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) / 8;
const quantile = (list, q) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * q))];

// Das 4 voltas do contorno (a Visão não sabe o lado), a mais próxima de `reference`.
function turnToward(corners, reference) {
  let best = null;
  for (let k = 0; k < 4; k++) {
    const turned = [0, 1, 2, 3].map((i) => corners[(i + k) % 4]);
    const distance = mean(turned, reference);
    if (!best || distance < best.distance) best = { corners: turned, distance };
  }
  return { ...best, squares: best.distance / square(best.corners) };
}

export function createTracking({ onFit } = {}) {
  const poses = createPoseBuffer();
  let calibration = null;
  let touched = null;     // tabuleiro como tocado: é ele que o AR desenha
  let frames, errors, counts, history, recent, last, health, everTrusted, anchor;
  let lastSeen, returning, lastFit, started, logged, resets, place, firstPlace;
  const events = [];  // toques e reinícios do espaço: não zeram ao recalibrar

  function clear() {
    frames = new Map(); // frameId -> { t, width, height, predicted, corners }
    errors = { parado: [], movimento: [], volta: [] };
    counts = { quadros: 0, linhas: 0, semLinhas: 0, semContorno: 0, visao: 0, borrados: 0,
      cobertas: 0, semLado: 0, prior: 0, semPose: 0, semAncora: 0 };
    history = [];
    recent = [];        // discordância (casas) entre imagem e previsão
    last = null;        // { corners, t } do último contorno com lado conhecido
    health = 'incerto';
    everTrusted = false;
    anchor = 'sem informação';
    lastSeen = returning = lastFit = resets = 0;
    started = logged = place = firstPlace = null;
  }
  clear();

  const newCalibration = (board, camera) => createCalibration({ board, camera, width: 1280, height: 960 });

  function predict(t, width, height) {
    const pose = calibration && poses.at(t - calibration.state.camera.latency * 1000);
    return pose ? calibration.corners(pose, undefined, undefined, width, height) : null;
  }

  // Julga o ajuste pela imagem; devolve true se o descartou.
  function judge() {
    if (recent.length < CHECK) return false;
    const off = quantile(recent, 0.5);
    if (calibration.trusted && off <= BAD * 0.7) { everTrusted = true; health = 'bom'; }
    if (off <= (calibration.trusted ? BAD : BAD_UNTRUSTED)) return false;
    // Se já tinha concordado, o tabuleiro ou a âncora podem ter saído do lugar.
    if (everTrusted) health = 'ruim';
    calibration = newCalibration(touched);
    recent = [];
    resets++;
    onFit?.();
    return true;
  }

  function log(t) {
    started ??= t;
    if (logged !== null && t - logged < EVERY) return;
    logged = t;
    const off = recent.length ? quantile(recent, 0.5).toFixed(2) : '-';
    const moved = place && firstPlace ? (Math.hypot(...place.map((v, i) => v - firstPlace[i])) * 100).toFixed(1) : '-';
    const where = place ? place.map((v) => (v * 100).toFixed(1)).join(' / ') : '-';
    history.push(`${Math.round((t - started) / 1000)}s: âncora ${where} cm (andou ${moved}), discordância ${off} casa, erro do ajuste ${calibration.rms?.toFixed(2) ?? '-'}, ${calibration.fitted} amostras, ${health}, linhas ${counts.linhas}/${counts.quadros}`);
    if (history.length > 30) history.shift();
  }

  return {
    poses,
    predict,
    get calibration() { return calibration; },
    get calibrated() { return calibration !== null; },
    /** 'incerto' (ainda ajustando), 'bom' ou 'ruim' (já concordou e deixou de concordar). */
    get health() { return health; },
    /** O tabuleiro tocado, no referencial da âncora. */
    get board() { return touched; },

    /** `board`: tocado, no referencial da âncora; `camera`: ajuste salvo de outra sessão. */
    start(board, camera) {
      clear();
      touched = { ...board };
      calibration = newCalibration(touched, camera);
    },

    stop() {
      calibration = null;
      poses.clear();
    },

    /** Ajuste à mão da altura do desenho, em metros (cantos tocados acima ou abaixo do plano). */
    nudge(dy) {
      if (!calibration) return;
      touched.y += dy;
      calibration.state.board.y += dy;
      this.event(`altura ajustada à mão: ${dy > 0 ? '+' : ''}${Math.round(dy * 1000)} mm`);
      onFit?.();
    },

    setAnchor(status, position) {
      anchor = status;
      place = position ?? place;
      firstPlace ??= place;
    },

    event(text) {
      events.push(text);
      if (events.length > 12) events.shift();
    },

    /** Chamar quando um quadro é enviado; devolve o BoardPrior, se o ajuste for bom. */
    frame(frameId, t, width, height) {
      if (!calibration) return null;
      const predicted = predict(t, width, height);
      const pose = poses.at(t - calibration.state.camera.latency * 1000);
      // Pelo tabuleiro tocado e pela lente ajustada: vale mesmo antes de o ajuste ficar bom.
      const view = pose && boardView(touched, pose, calibration.state.camera, width, height);
      frames.set(frameId, { t, width, height, predicted, view });
      if (frames.size > 30) frames.delete(frames.keys().next().value);
      if (!predicted || !calibration.trusted || health === 'ruim') return null;
      counts.prior++;
      return { type: 'boardPrior', frameId, t, corners: predicted, sigmaPx: Math.max(4, calibration.rms * square(predicted)) };
    },

    /** Recebe o BoardCorners da Visão e devolve o que deve ir ao Modelo e à tela. */
    corners(message) {
      const frame = frames.get(message.frameId);
      if (!calibration || !frame) return { ...message, corners: null, oriented: false, stable: false };
      const { predicted, t, width, height, view = null } = frame;
      const at = t - calibration.state.camera.latency * 1000;
      const speed = poses.speed(at);
      const blurred = speed > BLUR_SPEED;
      const rejected = message.stable === false;
      counts.quadros++;
      if (!predicted) counts.semPose++;
      if (blurred) counts.borrados++;
      else if (rejected) counts.visao++;
      if (message.occluded?.length) counts.cobertas++;
      log(t);

      const found = message.corners && message.source !== 'pose' ? message.corners : null;
      if (!found) {
        counts[message.corners ? 'semLinhas' : 'semContorno']++;
        // Só para a tela: a previsão de um ajuste bom cobre a falha. Nada é lido dela.
        const inside = predicted?.every(([x, y]) => x > 0 && y > 0 && x < width && y < height);
        const show = inside && calibration.trusted && health === 'bom';
        return { ...message, corners: show ? predicted : null, oriented: show, source: 'pose', residualPx: null, stable: false, view };
      }
      counts.linhas++;

      const near = predicted && turnToward(found, predicted);
      const recentTurn = last && t - last.t < RECENT_MS ? turnToward(found, last.corners) : null;
      let best = near && near.squares < NEAR && health !== 'ruim' ? near : null;
      if (!best && recentTurn && recentTurn.squares < NEAR) best = recentTurn;
      if (!best && near && near.squares < NEAR) best = near;
      frame.corners = found;
      if (!best) {
        counts.semLado++;
        // O Modelo descobre o lado pelas cores e devolve em setSide().
        return { ...message, oriented: false, source: 'lines', residualPx: null, stable: !blurred && !rejected, view };
      }
      last = { corners: best.corners, t };

      const usable = !blurred && !rejected;
      if (near && usable) {
        const off = near.squares;
        if (lastSeen && t - lastSeen > AWAY_MS) returning = 10;
        lastSeen = t;
        if (calibration.fitted) {
          const bucket = returning > 0 ? 'volta' : speed < STILL_SPEED ? 'parado' : 'movimento';
          errors[bucket].push({ fraction: off, px: near.distance });
          if (errors[bucket].length > KEEP_ERRORS) errors[bucket].shift();
          returning--;
          recent.push(off);
          if (recent.length > CHECK) recent.shift();
        }
        if (!judge()) {
          // O ajuste só aprende com contorno conferido nas linhas.
          if (message.source === 'lines' && near.squares < (calibration.trusted ? 1 : NEAR)) {
            calibration.add({ t, window: poses.window(t), corners: near.corners, width, height, speed });
          }
          if (calibration.pending >= FIT_SAMPLES && t - lastFit > FIT_EVERY) {
            lastFit = t;
            if (calibration.fit()) onFit?.();
          }
        }
      }
      return {
        ...message, corners: best.corners, oriented: true, source: 'lines',
        residualPx: near ? near.distance : null, stable: usable, view,
      };
    },

    /** Lado das brancas descoberto pelas cores num quadro que saiu sem lado. */
    setSide(frameId, whiteEdge) {
      const frame = frames.get(frameId);
      if (!frame?.corners) return;
      last = { corners: [2, 3, 0, 1].map((i) => frame.corners[(whiteEdge + i) % 4]), t: frame.t };
    },

    /** Erro mediano em casas por situação, para a tela. */
    summary() {
      const out = {};
      for (const [name, list] of Object.entries(errors)) out[name] = list.length ? quantile(list.map((e) => e.fraction), 0.5) : null;
      return out;
    },

    report() {
      if (!calibration) return ['Sem calibração no AR.', ...events].join('\n');
      const { board, camera } = calibration.state;
      const line = (name, list) => (list.length
        ? `${name}: mediana ${quantile(list.map((e) => e.fraction), 0.5).toFixed(3)} casa (${quantile(list.map((e) => e.px), 0.5).toFixed(1)} px), 90% até ${quantile(list.map((e) => e.fraction), 0.9).toFixed(3)} casa, ${list.length} medidas`
        : `${name}: sem medidas`);
      const cm = (v) => (v * 100).toFixed(1);
      return [
        'Alinhamento: cantos previstos pela pose contra os achados pelas linhas',
        line('Cabeça parada', errors.parado),
        line('Cabeça em movimento', errors.movimento),
        line('Depois de desviar e voltar', errors.volta),
        `Quadros: ${counts.quadros}. Contorno: nas linhas ${counts.linhas}, só previsto ${counts.semLinhas}, nenhum ${counts.semContorno}`,
        `Sem leitura: borrados ${counts.borrados}, recusados pela Visão ${counts.visao}, sem lado ${counts.semLado}. Com casas cobertas: ${counts.cobertas}`,
        `Previsão enviada à Visão: ${counts.prior}. Quadros sem pose da cabeça: ${counts.semPose}`,
        `Ajuste: ${health}, ${calibration.fitted} amostras, erro ${calibration.rms?.toFixed(3) ?? '-'} casa, descartado ${resets} vez(es)`,
        `Âncora: ${anchor}`,
        ...events,
        `Lado do tabuleiro: tocado ${cm(touched.size)} cm, ajustado ${cm(board.size)} cm; o ajuste moveu ${cm(Math.hypot(board.x - touched.x, board.y - touched.y, board.z - touched.z))} cm e girou ${((board.angle - touched.angle) * 180 / Math.PI).toFixed(1)}°`,
        `Câmera: foco ${camera.focal.toFixed(3)}, posição ${[camera.tx, camera.ty, camera.tz].map(cm).join(' / ')} cm, inclinação ${(camera.pitch * 180 / Math.PI).toFixed(1)}°, giro ${(camera.yaw * 180 / Math.PI).toFixed(1)}° / ${(camera.roll * 180 / Math.PI).toFixed(1)}°, atraso ${Math.round(camera.latency * 1000)} ms`,
        'Ao longo do tempo:',
        ...history,
      ].join('\n');
    },
  };
}
