// Sessão immersive-ar com um painel flutuante: imagem da câmera, zoom do centro,
// números medidos e botões acionados pelo raio do controle ou pela pinça.
import * as THREE from './vendor/three.module.js';

const W = 1280, H = 960;          // pixels do painel
const PANEL_W = 0.9;              // metros
const PANEL_H = PANEL_W * H / W;

const BUTTONS = [
  { id: 'foto', label: 'Tirar foto' },
  { id: 'zoom', label: 'Zoom' },
  { id: 'camera', label: 'Trocar câmera' },
  { id: 'resolucao', label: 'Resolução' },
  { id: 'modelo', label: 'Testar modelo' },
  { id: 'sair', label: 'Sair do AR' },
].map((b, i) => ({ ...b, x: 16 + i * 210, y: 844, w: 198, h: 100 }));

export async function startAR({ camera, getLines, getMarkers, onButton, onFrame, onEnd }) {
  const session = await navigator.xr.requestSession('immersive-ar', {
    optionalFeatures: ['local-floor', 'hand-tracking'],
  });

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local');
  await renderer.xr.setSession(session);

  const scene = new THREE.Scene();
  const view = new THREE.PerspectiveCamera(70, 1, 0.01, 20);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  const panel = new THREE.Mesh(
    new THREE.PlaneGeometry(PANEL_W, PANEL_H),
    new THREE.MeshBasicMaterial({ map: texture }),
  );
  panel.visible = false;
  scene.add(panel);

  const raycaster = new THREE.Raycaster();
  const rayGeometry = new THREE.BufferGeometry().setFromPoints(
    [new THREE.Vector3(), new THREE.Vector3(0, 0, -1)],
  );
  const hovered = new Map(); // controle -> botão apontado
  let zoom = 3;
  let needsPlacement = true;

  const controllers = [0, 1].map((i) => {
    const controller = renderer.xr.getController(i);
    controller.add(new THREE.Line(rayGeometry, new THREE.LineBasicMaterial({ color: 0x8ab4f8 })));
    controller.addEventListener('select', () => {
      const id = buttonUnder(controller);
      if (!id) return;
      if (id === 'zoom') zoom = zoom === 3 ? 6 : zoom === 6 ? 1.5 : 3;
      else if (id === 'sair') session.end();
      else onButton(id);
    });
    controller.addEventListener('squeeze', () => { needsPlacement = true; });
    scene.add(controller);
    return controller;
  });

  function buttonUnder(controller) {
    controller.updateMatrixWorld();
    raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).transformDirection(controller.matrixWorld);
    const hit = raycaster.intersectObject(panel)[0];
    if (!hit) return null;
    const x = hit.uv.x * W, y = (1 - hit.uv.y) * H;
    return BUTTONS.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)?.id ?? null;
  }

  // Põe o painel 80 cm à frente, voltado para a pessoa, um pouco acima dos olhos,
  // para não tampar o tabuleiro na mesa.
  function placePanel() {
    const head = renderer.xr.getCamera();
    const position = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld);
    const forward = new THREE.Vector3(0, 0, -1).transformDirection(head.matrixWorld);
    forward.y = 0;
    if (forward.lengthSq() < 0.01) return false;
    forward.normalize();
    panel.position.copy(position).addScaledVector(forward, 0.8);
    panel.position.y = position.y + 0.05;
    panel.lookAt(position.x, panel.position.y, position.z);
    panel.visible = true;
    return true;
  }

  function drawPanel() {
    ctx.fillStyle = '#111418';
    ctx.fillRect(0, 0, W, H);
    const source = camera.source;
    if (source) {
      const sw = camera.width, sh = camera.height;
      // imagem inteira à esquerda
      const scale = Math.min(624 / sw, 500 / sh);
      const left = 16 + (624 - sw * scale) / 2, top = 16 + (500 - sh * scale) / 2;
      ctx.drawImage(source, left, top, sw * scale, sh * scale);
      ctx.strokeStyle = '#ff3b81';
      ctx.lineWidth = 4;
      for (const marker of getMarkers()) {
        ctx.beginPath();
        marker.corners.forEach(([u, v]) => ctx.lineTo(left + u * sw * scale, top + v * sh * scale));
        ctx.closePath();
        ctx.stroke();
      }
      // zoom do centro à direita, sem suavização para mostrar os pixels reais
      const cw = sw / zoom, ch = sh / zoom;
      const zscale = Math.min(608 / cw, 500 / ch);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(source, (sw - cw) / 2, (sh - ch) / 2, cw, ch,
        656 + (608 - cw * zscale) / 2, 16 + (500 - ch * zscale) / 2, cw * zscale, ch * zscale);
      ctx.imageSmoothingEnabled = true;
    }
    ctx.fillStyle = '#e8eaed';
    ctx.font = '28px system-ui, sans-serif';
    ctx.textBaseline = 'top';
    [`Zoom do centro: ${zoom}×   (aperte o grip para trazer o painel)`, ...getLines()]
      .forEach((line, i) => ctx.fillText(line, 16, 528 + i * 37));

    const active = new Set(hovered.values());
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const b of BUTTONS) {
      ctx.fillStyle = active.has(b.id) ? '#2f6feb' : '#2b313a';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = '#fff';
      ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2);
    }
    ctx.textAlign = 'left';
    texture.needsUpdate = true;
  }

  let lastDraw = 0;
  renderer.setAnimationLoop((time) => {
    onFrame(renderer.xr.getCamera());
    if (needsPlacement && placePanel()) needsPlacement = false;
    for (const controller of controllers) hovered.set(controller, buttonUnder(controller));
    if (time - lastDraw > 66) { // ~15 redesenhos por segundo bastam
      lastDraw = time;
      drawPanel();
    }
    renderer.render(scene, view);
  });

  session.addEventListener('end', () => {
    renderer.setAnimationLoop(null);
    texture.dispose();
    renderer.dispose();
    onEnd();
  });
  // A primeira posição da cabeça pode vir zerada; reposiciona logo depois.
  setTimeout(() => { needsPlacement = true; }, 1000);
}
