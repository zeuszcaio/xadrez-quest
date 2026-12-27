// Connects the calibration to the video. The image rules: the outline found on the lines counts even
// far from the prediction. The pose prediction only gives the board's side, helps Vision when the fit
// is good and covers gaps on screen. A fit that disagrees with the image is discarded by itself.
// No browser dependency.
import { STILL_SPEED, boardView, createCalibration, createPoseBuffer } from './calibration.js';

const BLUR_SPEED = 1.0;    // rad/s (≈57°/s): above this the frame comes out blurred
const FIT_EVERY = 1500;    // ms between fits
const FIT_SAMPLES = 5;     // new samples needed to be worth a fit
const AWAY_MS = 3000;      // time without seeing the board that counts as "left and came back"
const RECENT_MS = 1500;    // recent outline that still indicates the side
const NEAR = 4;            // squares: up to here the prediction says which turn of the outline is the right one
const BAD = 0.5;           // squares of disagreement (recent median) that drop the fit
const BAD_UNTRUSTED = 1.5; // the same, for a fit that was never good
const CHECK = 20;          // recent detections used to judge the fit
const EVERY = 10000;       // ms between lines of the report history
const KEEP_ERRORS = 500;

const mean = (a, b) => a.reduce((s, p, i) => s + Math.hypot(p[0] - b[i][0], p[1] - b[i][1]), 0) / 4;
const square = (c) => Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) / 8;
const quantile = (list, q) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * q))];

// Of the 4 turns of the outline (Vision does not know the side), the one closest to `reference`.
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
  let touched = null;     // board as tapped: it is what AR draws
  let frames, errors, counts, history, recent, last, health, everTrusted, anchor;
  let lastSeen, returning, lastFit, started, logged, resets, place, firstPlace;
  const events = [];  // taps and space resets: not zeroed on recalibration

  function clear() {
    frames = new Map(); // frameId -> { t, width, height, predicted, corners }
    errors = { parado: [], movimento: [], volta: [] };
    counts = { quadros: 0, linhas: 0, semLinhas: 0, semContorno: 0, visao: 0, borrados: 0,
      cobertas: 0, semLado: 0, prior: 0, semPose: 0, semAncora: 0 };
    history = [];
    recent = [];        // disagreement (squares) between image and prediction
    last = null;        // { corners, t } of the last outline with a known side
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

  // Judges the fit by the image; returns true if it discarded it.
  function judge() {
    if (recent.length < CHECK) return false;
    const off = quantile(recent, 0.5);
    if (calibration.trusted && off <= BAD * 0.7) { everTrusted = true; health = 'bom'; }
    if (off <= (calibration.trusted ? BAD : BAD_UNTRUSTED)) return false;
    // If it had agreed before, the board or the anchor may have moved.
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
    /** 'incerto' (uncertain, still fitting), 'bom' (good) or 'ruim' (bad: agreed once and stopped agreeing). */
    get health() { return health; },
    /** The tapped board, in the anchor frame. */
    get board() { return touched; },

    /** `board`: tapped, in the anchor frame; `camera`: fit saved from another session. */
    start(board, camera) {
      clear();
      touched = { ...board };
      calibration = newCalibration(touched, camera);
    },

    stop() {
      calibration = null;
      poses.clear();
    },

    /** Manual adjustment of the drawing height, in meters (corners tapped above or below the plane). */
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

    /** Call when a frame is sent; returns the BoardPrior, if the fit is good. */
    frame(frameId, t, width, height) {
      if (!calibration) return null;
      const predicted = predict(t, width, height);
      const pose = poses.at(t - calibration.state.camera.latency * 1000);
      // From the tapped board and the fitted lens: valid even before the fit is good.
      const view = pose && boardView(touched, pose, calibration.state.camera, width, height);
      frames.set(frameId, { t, width, height, predicted, view });
      if (frames.size > 30) frames.delete(frames.keys().next().value);
      if (!predicted || !calibration.trusted || health === 'ruim') return null;
      counts.prior++;
      return { type: 'boardPrior', frameId, t, corners: predicted, sigmaPx: Math.max(4, calibration.rms * square(predicted)) };
    },

    /** Receives BoardCorners from Vision and returns what should go to the Model and the screen. */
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
        // Screen only: the prediction of a good fit covers the gap. Nothing is read from it.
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
        // The Model finds the side from the colors and returns it in setSide().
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
          // The fit only learns from an outline checked on the lines.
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

    /** White's side found by the colors on a frame that came out without a side. */
    setSide(frameId, whiteEdge) {
      const frame = frames.get(frameId);
      if (!frame?.corners) return;
      last = { corners: [2, 3, 0, 1].map((i) => frame.corners[(whiteEdge + i) % 4]), t: frame.t };
    },

    /** Median error in squares by situation, for the screen. */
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
