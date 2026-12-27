// "Salvar diagnóstico" (save diagnostics): the frame the reading used, only the board (the rest of
// the room is painted black), the outline, the angle and the 64 squares. It stays in headset memory
// until the user downloads the file; nothing is sent.
const KEEP_PROBLEMS = 5;
const PIECE = 2.2;  // height covered above the board, in squares (the king is about 2)
const MARGIN = 0.5; // squares beyond the edges, so that a crooked outline shows

function hull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length > 1 && cross(out.at(-2), out.at(-1), p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** Image region to keep: the board with some margin, plus the height of the pieces. */
export function cropPlan(corners, up, width, height) {
  const center = [0, 1].map((n) => corners.reduce((s, p) => s + p[n], 0) / 4);
  const wide = corners.map((p) => p.map((v, n) => center[n] + (v - center[n]) * (1 + MARGIN / 4)));
  // Without the height direction (not calibrated), go up in the image: that is where pieces appear.
  const side = Math.hypot(corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]) / 8;
  const top = wide.map((p, i) => {
    const [dx, dy] = up?.[i] ?? [0, -side];
    return [p[0] + dx * PIECE, p[1] + dy * PIECE];
  });
  const polygon = hull([...wide, ...top]);
  const clamp = (v, max) => Math.min(max, Math.max(0, v));
  const x = Math.floor(clamp(Math.min(...polygon.map((p) => p[0])), width));
  const y = Math.floor(clamp(Math.min(...polygon.map((p) => p[1])), height));
  const w = Math.ceil(clamp(Math.max(...polygon.map((p) => p[0])), width)) - x;
  const h = Math.ceil(clamp(Math.max(...polygon.map((p) => p[1])), height)) - y;
  return { x, y, w, h, polygon };
}

function renderImage(image, plan) {
  const canvas = document.createElement('canvas');
  canvas.width = plan.w;
  canvas.height = plan.h;
  const g = canvas.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, plan.w, plan.h);
  g.beginPath();
  for (const [x, y] of plan.polygon) g.lineTo(x - plan.x, y - plan.y);
  g.closePath();
  g.clip();
  g.drawImage(image, -plan.x, -plan.y);
  return canvas.toDataURL('image/jpeg', 0.92);
}

export function createDiagnostic({ render = renderImage } = {}) {
  const frames = new Map(); // frameId -> BoardCorners
  let latest = null;        // { corners, reading, image }
  const problems = [];
  let saved = null;         // button photo

  function capture(reason, extra) {
    if (!latest?.image || !latest.corners.corners) return null;
    const { corners: c, reading, image } = latest;
    const plan = cropPlan(c.corners, c.view?.up, image.width, image.height);
    const local = c.corners.map(([x, y]) => [+(x - plan.x).toFixed(1), +(y - plan.y).toFixed(1)]);
    return {
      reason, time: new Date().toISOString(), ...extra,
      image: render(image, plan),
      contour: { corners: local, order: 'a8,h8,h1,a1', source: c.source, stable: c.stable, oriented: c.oriented, residualPx: c.residualPx ?? null, occluded: c.occluded ?? [] },
      view: c.view ?? null,
      crop: { x: plan.x, y: plan.y, w: plan.w, h: plan.h, frameWidth: image.width, frameHeight: image.height },
      squares: reading.squares.map((s) => [s.color, +s.pColor.toFixed(2)]),
    };
  }

  return {
    /** BoardCorners as it went to the Model. */
    corners(message) {
      frames.set(message.frameId, message);
      if (frames.size > 30) frames.delete(frames.keys().next().value);
    },

    /** Reading done and its frame (ImageBitmap, which now belongs to this module). */
    reading(message, image) {
      const corners = frames.get(message.frameId);
      if (!corners || !image) return image?.close();
      latest?.image.close();
      latest = { corners, reading: message, image };
    },

    /** Stores the current reading as a problem moment (lost move, doubt...). */
    problem(reason, extra) {
      const taken = capture(reason, extra);
      if (!taken) return;
      problems.push(taken);
      if (problems.length > KEEP_PROBLEMS) problems.shift();
    },

    /** Button: stores the current reading. False if there is no reading yet. */
    save(extra) {
      saved = capture('botão', extra) ?? saved;
      return saved !== null;
    },

    get ready() { return saved !== null || problems.length > 0; },

    /** The file to download. */
    file(extra) {
      return JSON.stringify({ ...extra, saved, problems });
    },
  };
}
