// Melhor lance desenhado sobre o tabuleiro real: casa de origem, casa de destino e uma seta.
// Fica no referencial da âncora, um pouco acima do tabuleiro, e translúcido para as peças
// continuarem visíveis (no AR as peças reais não escondem o que é desenhado).
import * as THREE from '../../vendor/three.module.js';
import { boardCorners3D, squarePoint } from './calibration.js';

const FROM = 0x4a9eff;
const TO = 0x3ddc84;
const WRONG = 0xff3b30; // lance inválido: casas e seta de volta em vermelho
const LIFT = 0.004; // metros acima do tabuleiro, para não brigar com a superfície

function flat(color, opacity, points, order) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points * 3), 3));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color, opacity, transparent: true, side: THREE.DoubleSide, depthWrite: false, depthTest: false,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  return mesh;
}

function fill(mesh, points, index) {
  const attribute = mesh.geometry.attributes.position;
  points.forEach((p, i) => attribute.setXYZ(i, p[0], p[1] + LIFT, p[2]));
  attribute.needsUpdate = true;
  mesh.geometry.setIndex(index);
}

export function createHintArrow(scene) {
  const group = new THREE.Group();
  group.matrixAutoUpdate = false;
  group.visible = false;
  scene.add(group);
  const from = flat(FROM, 0.45, 4, 1);
  const to = flat(TO, 0.55, 4, 1);
  const arrow = flat(TO, 0.85, 7, 2);
  group.add(from, to, arrow);
  let key = '';

  function build(board, hint) {
    const corners = boardCorners3D(board);
    const file = (square) => square.charCodeAt(0) - 97;
    const rank = (square) => Number(square[1]) - 1;
    for (const [mesh, square] of [[from, hint.from], [to, hint.to]]) {
      const f = file(square), r = rank(square);
      fill(mesh, [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => squarePoint(corners, f + x, r + y)), [0, 1, 2, 0, 2, 3]);
    }
    // Seta em unidades de casa, do centro da origem ao centro do destino.
    const a = [file(hint.from) + 0.5, rank(hint.from) + 0.5];
    const b = [file(hint.to) + 0.5, rank(hint.to) + 0.5];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const d = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const at = (along, side) => squarePoint(corners, a[0] + d[0] * along - d[1] * side, a[1] + d[1] * along + d[0] * side);
    const neck = length - 0.45;
    fill(arrow, [
      at(0, -0.08), at(neck, -0.08), at(neck, 0.08), at(0, 0.08),
      at(neck, -0.25), at(length, 0), at(neck, 0.25),
    ], [0, 1, 2, 0, 2, 3, 4, 5, 6]);
  }

  return {
    /** `board` em null ou sem `hint` esconde tudo. */
    update(board, hint, matrix) {
      group.visible = !!(board && hint);
      if (!group.visible) return;
      for (const [mesh, color] of [[from, FROM], [to, TO], [arrow, TO]]) mesh.material.color.setHex(hint.invalid ? WRONG : color);
      const next = `${hint.from}${hint.to}${board.x}${board.y}${board.z}${board.angle}${board.size}`;
      if (next !== key) build(board, hint);
      key = next;
      group.matrix.copy(matrix);
      group.matrixWorldNeedsUpdate = true;
    },
  };
}
