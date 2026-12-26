// Painéis no AR: abrem na altura da mesa, dos lados de onde a pessoa olha, podem ser arrastados
// pela barra de baixo (ou agarrados com o grip) e voltam ao mesmo lugar na próxima vez.
import * as THREE from '../../vendor/three.module.js';

const W = 0.48, H = 0.36; // metros, 4:3
const STORAGE = 'xq-paineis';

// Posições no referencial de quem abre a sessão: x para a direita, z para trás, y = altura.
// Com o chão conhecido, y é medido do chão; sem ele, a partir dos olhos.
// Nunca acima da mesa (0,95 m) nem perto do rosto: quem joga sentado no chão tem os olhos a 1 m.
const floorDefault = (eyes) => [-0.42, 0.42].map((x) => ({ x, y: Math.max(0.3, Math.min(0.95, eyes - 0.4)), z: -0.6 }));
const DEFAULT_EYES = [{ x: -0.42, y: -0.45, z: -0.6 }, { x: 0.42, y: -0.45, z: -0.6 }];

function saved(key) {
  try {
    const list = JSON.parse(localStorage.getItem(key));
    return list?.length === 2 && list.every((p) => [p.x, p.y, p.z].every(Number.isFinite)) ? list : null;
  } catch {
    return null;
  }
}

export function createPanels({ scene, panels, floor }) {
  const key = `${STORAGE}-${floor ? 'chao' : 'olhos'}`;
  let base = null; // { x, y, z, yaw } de onde a sessão começou
  const up = new THREE.Vector3(0, 1, 0);

  // panels: [{ canvas(), select(x, y), version() }]
  const items = panels.map((panel) => {
    const texture = new THREE.CanvasTexture(panel.canvas());
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: texture }));
    const handle = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.5, 0.035), new THREE.MeshBasicMaterial({ color: 0x8b93a0 }));
    handle.position.y = -H / 2 - 0.03;
    mesh.add(handle);
    mesh.visible = false;
    scene.add(mesh);
    const item = { panel, mesh, handle, texture, version: -1 };
    mesh.userData.item = handle.userData.item = item;
    return item;
  });

  function toWorld({ x, y, z }) {
    const p = new THREE.Vector3(x, 0, z).applyAxisAngle(up, base.yaw);
    return new THREE.Vector3(base.x + p.x, floor ? y : base.y + y, base.z + p.z);
  }

  function toLocal(world) {
    const p = new THREE.Vector3(world.x - base.x, 0, world.z - base.z).applyAxisAngle(up, -base.yaw);
    return { x: p.x, y: floor ? world.y : world.y - base.y, z: p.z };
  }

  const face = (mesh, eyes) => mesh.lookAt(eyes);
  const save = () => localStorage.setItem(key, JSON.stringify(items.map((i) => toLocal(i.mesh.position))));

  return {
    items,

    /** Põe os painéis no lugar guardado. Devolve false se a pose ainda não serve. */
    place(head, { reset = false } = {}) {
      const eyes = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld);
      const forward = new THREE.Vector3(0, 0, -1).transformDirection(head.matrixWorld);
      // Olhando quase para baixo, o topo da cabeça diz melhor para onde a pessoa está virada.
      if (Math.hypot(forward.x, forward.z) < 0.35) forward.set(0, 1, 0).transformDirection(head.matrixWorld);
      if (Math.hypot(forward.x, forward.z) < 0.1) return false;
      base = { x: eyes.x, y: eyes.y, z: eyes.z, yaw: Math.atan2(-forward.x, -forward.z) };
      if (reset) localStorage.removeItem(key);
      const layout = saved(key) ?? (floor ? floorDefault(eyes.y) : DEFAULT_EYES);
      items.forEach((item, i) => {
        item.mesh.position.copy(toWorld(layout[i]));
        face(item.mesh, eyes);
        item.mesh.visible = true;
      });
      return true;
    },

    /** O que o raio atinge: { item, uv } no painel ou { item, grab: true } na barra. */
    hit(raycaster) {
      const targets = items.filter((i) => i.mesh.visible).flatMap((i) => [i.mesh, i.handle]);
      const hit = raycaster.intersectObjects(targets, false)[0];
      if (!hit) return null;
      const { item } = hit.object.userData;
      return { item, point: hit.point, uv: hit.uv, grab: hit.object === item.handle };
    },

    select({ item, uv }) {
      const canvas = item.panel.canvas();
      item.panel.select(uv.x * canvas.width, (1 - uv.y) * canvas.height);
    },

    /** Começa a arrastar `item` com o controle ou a mão. */
    grab(item, controller) {
      controller.updateMatrixWorld();
      const offset = controller.worldToLocal(item.mesh.position.clone());
      controller.userData.grab = { item, offset };
    },

    release(controller) {
      if (!controller.userData.grab) return;
      controller.userData.grab = null;
      save();
    },

    update(head, controllers) {
      const eyes = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld);
      for (const controller of controllers) {
        const grab = controller.userData.grab;
        if (!grab) continue;
        controller.updateMatrixWorld();
        grab.item.mesh.position.copy(controller.localToWorld(grab.offset.clone()));
        face(grab.item.mesh, eyes);
      }
      for (const item of items) {
        const { panel, texture } = item;
        if (panel.canvas() !== texture.image) { texture.dispose(); texture.image = panel.canvas(); item.version = -1; }
        if (panel.version() !== item.version) {
          item.version = panel.version();
          texture.needsUpdate = true;
        }
      }
    },

    dispose() {
      for (const item of items) item.texture.dispose();
    },
  };
}
