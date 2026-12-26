// Sessão immersive-ar com dois painéis: câmera à esquerda, xadrez à direita.
// Gatilho ou pinça escolhem o que está sob o raio; o grip traz os painéis para a frente.
import * as THREE from '../../vendor/three.module.js';

const W = 0.56, H = 0.42; // metros, 4:3

export async function startXR({ panels, onFrame, onEnd }) {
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
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  // panels: [{ canvas(), select(x, y), version() }]
  const meshes = panels.map((panel, i) => {
    const texture = new THREE.CanvasTexture(panel.canvas());
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: texture }));
    const side = i === 0 ? -1 : 1;
    mesh.position.set(side * (W / 2 + 0.01), 0, 0.03);
    mesh.rotation.y = -side * 0.3;
    mesh.userData = { panel, texture, version: -1 };
    group.add(mesh);
    return mesh;
  });

  const raycaster = new THREE.Raycaster();
  const rayGeometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
  const controllers = [0, 1].map((i) => {
    const controller = renderer.xr.getController(i);
    controller.add(new THREE.Line(rayGeometry, new THREE.LineBasicMaterial({ color: 0x8ab4f8 })));
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.004), new THREE.MeshBasicMaterial({ color: 0xff3b81 }));
    scene.add(controller, dot);
    controller.userData.dot = dot;
    controller.addEventListener('select', () => {
      const hit = hitOf(controller);
      if (!hit) return;
      const { canvas, select } = hit.object.userData.panel;
      select(hit.uv.x * canvas().width, (1 - hit.uv.y) * canvas().height);
    });
    controller.addEventListener('squeeze', () => { needsPlacement = true; });
    return controller;
  });

  function hitOf(controller) {
    if (!group.visible) return null;
    controller.updateMatrixWorld();
    raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).transformDirection(controller.matrixWorld);
    return raycaster.intersectObjects(meshes)[0] ?? null;
  }

  let needsPlacement = true;
  // Na altura dos olhos, para não tampar o tabuleiro na mesa.
  function place(head) {
    const position = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld);
    const forward = new THREE.Vector3(0, 0, -1).transformDirection(head.matrixWorld);
    forward.y = 0;
    if (forward.lengthSq() < 0.01) return false;
    forward.normalize();
    group.position.copy(position).addScaledVector(forward, 0.85);
    group.position.y = position.y + 0.08;
    group.lookAt(position.x, group.position.y, position.z);
    group.visible = true;
    return true;
  }

  const started = performance.now();
  let settled = false;
  renderer.setAnimationLoop(() => {
    const head = renderer.xr.getCamera();
    // A primeira pose pode vir zerada; reposiciona depois de um segundo.
    if (!settled && performance.now() - started > 1000) { settled = true; needsPlacement = true; }
    if (needsPlacement && place(head)) needsPlacement = false;
    onFrame(head);
    for (const mesh of meshes) {
      const { panel, texture } = mesh.userData;
      if (panel.canvas() !== texture.image) { texture.dispose(); texture.image = panel.canvas(); mesh.userData.version = -1; }
      if (panel.version() !== mesh.userData.version) {
        mesh.userData.version = panel.version();
        texture.needsUpdate = true;
      }
    }
    for (const controller of controllers) {
      const hit = hitOf(controller);
      controller.userData.dot.visible = !!hit;
      if (hit) controller.userData.dot.position.copy(hit.point);
    }
    renderer.render(scene, view);
  });

  session.addEventListener('end', () => {
    renderer.setAnimationLoop(null);
    for (const mesh of meshes) mesh.userData.texture.dispose();
    renderer.dispose();
    onEnd();
  });
  return session;
}
