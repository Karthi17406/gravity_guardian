import * as THREE from 'three';
import type { createCoastalTrees } from './coastalTrees';

export const harborIslands = [
  { x: 117, z: 27, width: 14, depth: 8, phase: 1.7 },
  { x: 153, z: -17, width: 18, depth: 10, phase: 3.4 },
];

export const addHarborIslands = (
  city: THREE.Group,
  trees: ReturnType<typeof createCoastalTrees>
) => {
  const positions: number[] = [];
  const colors: number[] = [];
  const tint = new THREE.Color();
  const bands = [
    { radius: 1.06, height: -0.6, color: 0x5f7081 },
    { radius: 1, height: 0.14, color: 0x657687 },
    { radius: 0.91, height: 0.49, color: 0x8e6e50 },
    { radius: 0.83, height: 0.58, color: 0x778d5b },
    { radius: 0.49, height: 0.91, color: 0x7c925c },
    { radius: 0, height: 1.05, color: 0x798f57 },
  ];
  const count = 22;
  for (const { x, z, width, depth, phase } of harborIslands) {
    const rings = bands.map(({ radius, height }) =>
      Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2;
        const extent =
          1 + 0.13 * Math.cos(angle * 3 + phase) + 0.065 * Math.sin(angle * 5);
        return new THREE.Vector3(
          x + Math.cos(angle) * width * extent * radius,
          height + 0.075 * Math.sin(angle * 4 + phase) * radius,
          z + Math.sin(angle) * depth * extent * radius
        );
      })
    );
    for (let band = 0; band < rings.length - 1; band++) {
      const outer = rings[band];
      const inner = rings[band + 1];
      if (!outer || !inner) continue;
      for (let i = 0; i < count; i++) {
        const j = (i + 1) % count;
        tint
          .setHex(bands[band]?.color ?? 0x798f57)
          .multiplyScalar(0.93 + 0.11 * (0.5 + 0.5 * Math.sin(i * 4 + phase)));
        for (const point of [
          outer[i],
          inner[i],
          outer[j],
          inner[i],
          inner[j],
          outer[j],
        ]) {
          if (!point) continue;
          positions.push(point.x, point.y, point.z);
          colors.push(tint.r, tint.g, tint.b);
        }
      }
    }
    trees.plant(x - width * 0.25, z + depth * 0.15, 0.94, 0.88);
    trees.plant(x + width * 0.22, z - depth * 0.22, 1.04, 0.88);
    trees.plant(x + width * 0.48, z + depth * 0.04, 0.72, 0.83);
    trees.plant(x - width * 0.08, z - depth * 0.48, 0.77, 0.87);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const land = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.95,
      side: THREE.DoubleSide,
    })
  );
  land.castShadow = land.receiveShadow = true;
  city.add(land);
};
