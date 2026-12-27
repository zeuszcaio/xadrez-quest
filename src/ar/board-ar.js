// Board in AR: the 4 calibration taps, the anchor, the head pose relative to it and the
// outline drawn over the real board (to check the alignment by eye).
import * as THREE from '../../vendor/three.module.js';
import { createBoardAnchor } from './anchor.js';
import { boardCorners3D, boardFromTouches } from './calibration.js';
import { createHintArrow } from './hint-arrow.js';

const STORAGE = 'xq-calibracao';
const STEPS = ['a1 (canto das brancas, à esquerda)', 'h1 (canto das brancas, à direita)', 'h8 (em frente ao h1)', 'a8 (em frente ao a1)'];

function load() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE));
    return data?.handle && data.board?.size > 0 ? data : null;
  } catch {
    return null;
  }
}

export function createBoardAR({ session, scene, tracking, getHint = () => null }) {
  const anchor = createBoardAnchor(session);
  let handle = load()?.handle ?? null;
  let touches = null; // points already tapped, while marking
  let problem = '';
  let tracked = false;

  const dots = [0, 1, 2, 3].map(() => {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.007), new THREE.MeshBasicMaterial({ color: 0xff3b81 }));
    dot.visible = false;
    scene.add(dot);
    return dot;
  });
  // Where the next tap will land, visible while marking: it is the small ball that touches the corner.
  const tips = [0, 1].map(() => {
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.005), new THREE.MeshBasicMaterial({ color: 0xffd23f }));
    tip.visible = false;
    scene.add(tip);
    return tip;
  });
  let listening = null;
  const outline = new THREE.LineLoop(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3)),
    new THREE.LineBasicMaterial({ color: 0x3ddc84 }),
  );
  outline.visible = outline.frustumCulled = false;
  outline.matrixAutoUpdate = false;
  scene.add(outline);
  const arrow = createHintArrow(scene);

  function save() {
    const calibration = tracking.calibration;
    if (!handle || !calibration) return;
    // Stores the tapped board (the fitted one would drift a little each session) and the camera only if good.
    const camera = calibration.trusted ? calibration.state.camera : undefined;
    localStorage.setItem(STORAGE, JSON.stringify({ handle, board: tracking.board, camera }));
  }

  const stored = load();
  if (stored) {
    anchor.restore(stored.handle).then((ok) => {
      if (ok && !touches) tracking.start(stored.board, stored.camera);
      else if (!ok) problem = 'Não achei a calibração salva neste lugar. Calibre de novo.';
    });
  }

  return {
    save,
    get marking() { return touches !== null; },
    get tracked() { return tracked; },

    /** Text for the panel while marking, or the pending notice. */
    message() {
      if (touches) return `Toque o canto ${touches.length + 1} de 4 encostando a bolinha amarela no tabuleiro (controle ou indicador): ${STEPS[touches.length]}`;
      return problem;
    },

    toggleMarking() {
      problem = '';
      touches = touches ? null : [];
      dots.forEach((dot) => { dot.visible = false; });
    },

    /** Points (or null) where each controller or finger would touch now. */
    preview(points) {
      tips.forEach((tip, i) => {
        tip.visible = !!(touches && points[i]);
        if (tip.visible) tip.position.copy(points[i]);
      });
    },

    /** A tap at `point` (reference space). Returns false if it was not marking. */
    touch(point) {
      if (!touches) return false;
      dots[touches.length].position.copy(point);
      dots[touches.length].visible = true;
      touches.push(point.toArray());
      if (touches.length < 4) return true;
      const { board, reason } = boardFromTouches(touches);
      tracking.event(`toques: alturas ${touches.map((p) => (p[1] * 100).toFixed(1)).join(' / ')} cm (ordem a1, h1, h8, a8)${reason ? `, recusados: ${reason}` : ''}`);
      touches = null;
      dots.forEach((dot) => { dot.visible = false; });
      if (!board) {
        problem = reason;
        return true;
      }
      const camera = tracking.calibration?.state.camera ?? load()?.camera;
      const previous = handle;
      handle = null;
      localStorage.removeItem(STORAGE);
      if (previous) session.deletePersistentAnchor?.(previous).catch(() => {});
      anchor.place(board, (created) => { handle = created; save(); });
      tracking.start({ x: 0, y: 0, z: 0, angle: 0, size: board.size }, camera);
      return true;
    },

    update(time, frame, space) {
      if (listening !== space) {
        listening = space;
        space.addEventListener?.('reset', (event) => {
          anchor.recenter(event.transform);
          tracking.poses.clear();
          tracking.event('o óculos reiniciou o espaço de referência');
        });
      }
      tracked = anchor.placed && !!tracking.calibration && anchor.update(frame, space);
      const viewer = tracked && frame.getViewerPose(space);
      if (viewer) {
        const head = new THREE.Matrix4().fromArray(viewer.transform.matrix).premultiply(anchor.matrix.clone().invert());
        const position = new THREE.Vector3(), rotation = new THREE.Quaternion();
        head.decompose(position, rotation, new THREE.Vector3());
        tracking.poses.add(time, position.toArray(), rotation.toArray());
      }
      outline.visible = tracked;
      if (tracked) {
        const { board } = tracking; // the tapped one: the camera fit does not move the drawing
        const attribute = outline.geometry.attributes.position;
        boardCorners3D(board).forEach((c, i) => attribute.setXYZ(i, ...c));
        attribute.needsUpdate = true;
        outline.matrix.copy(anchor.matrix);
      }
      // If the image stopped agreeing, the drawing may be in the wrong place: it disappears.
      const trustworthy = tracked && tracking.health !== 'ruim';
      outline.visible = trustworthy;
      // No arrow while recalibrating.
      arrow.update(trustworthy && !touches ? tracking.board : null, getHint(), anchor.matrix);
      const at = new THREE.Vector3().setFromMatrixPosition(anchor.matrix);
      tracking.setAnchor(`${anchor.status}${tracked ? '' : ', não rastreada agora'}`, tracked ? at.toArray() : null);
    },
  };
}
