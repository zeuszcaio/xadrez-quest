// Sessão immersive-ar com dois painéis: câmera à esquerda, xadrez à direita.
// Gatilho ou pinça escolhem o que está sob o raio. A barra de baixo (ou o grip) arrasta o
// painel; o grip apontado para o vazio devolve os dois ao lugar padrão.
import * as THREE from '../../vendor/three.module.js';
import { createPanels } from './panels.js';

export async function startXR({ panels, onFrame, onEnd }) {
  const session = await navigator.xr.requestSession('immersive-ar', {
    optionalFeatures: ['local-floor', 'hand-tracking'],
  });
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.xr.enabled = true;
  const floor = await session.requestReferenceSpace('local-floor').then(() => true, () => false);
  renderer.xr.setReferenceSpaceType(floor ? 'local-floor' : 'local');
  await renderer.xr.setSession(session);

  const scene = new THREE.Scene();
  const view = new THREE.PerspectiveCamera(70, 1, 0.01, 20);
  const board = createPanels({ scene, panels, floor });

  const raycaster = new THREE.Raycaster();
  const rayGeometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
  const controllers = [0, 1].map((i) => {
    const controller = renderer.xr.getController(i);
    controller.add(new THREE.Line(rayGeometry, new THREE.LineBasicMaterial({ color: 0x8ab4f8 })));
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.004), new THREE.MeshBasicMaterial({ color: 0xff3b81 }));
    scene.add(controller, dot);
    controller.userData.dot = dot;
    controller.addEventListener('selectstart', () => {
      const hit = hitOf(controller);
      if (hit?.grab) board.grab(hit.item, controller);
    });
    controller.addEventListener('select', () => {
      const hit = hitOf(controller);
      if (hit && !hit.grab && !controller.userData.grab) board.select(hit);
    });
    controller.addEventListener('selectend', () => board.release(controller));
    controller.addEventListener('squeezestart', () => {
      const hit = hitOf(controller);
      if (hit) board.grab(hit.item, controller);
      else reset = needsPlacement = true;
    });
    controller.addEventListener('squeezeend', () => board.release(controller));
    return controller;
  });

  function hitOf(controller) {
    controller.updateMatrixWorld();
    raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).transformDirection(controller.matrixWorld);
    return board.hit(raycaster);
  }

  let needsPlacement = true;
  let reset = false;
  const started = performance.now();
  let settled = false;
  renderer.setAnimationLoop(() => {
    const head = renderer.xr.getCamera();
    // A primeira pose pode vir zerada; reposiciona depois de um segundo.
    if (!settled && performance.now() - started > 1000) { settled = true; needsPlacement = true; }
    if (needsPlacement && board.place(head, { reset })) needsPlacement = reset = false;
    onFrame(head);
    board.update(head, controllers);
    for (const controller of controllers) {
      const hit = hitOf(controller);
      controller.userData.dot.visible = !!hit;
      if (hit) controller.userData.dot.position.copy(hit.point);
    }
    renderer.render(scene, view);
  });

  session.addEventListener('end', () => {
    for (const controller of controllers) board.release(controller);
    renderer.setAnimationLoop(null);
    board.dispose();
    renderer.dispose();
    onEnd();
  });
  return session;
}
