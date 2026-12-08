import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { addSurfaceDetail } from './surfaceDetail';

export type CoastalTree = {
  x: number;
  z: number;
  scale: number;
  height: number;
  width: number;
  color: THREE.Color;
};

export const createCoastalTrees = (scene: THREE.Group) => {
  const trees: CoastalTree[] = [];
  const limbs: {
    start: THREE.Vector3;
    end: THREE.Vector3;
    radius: number;
    color: THREE.Color;
    phase: number;
    flex: number;
  }[] = [];
  const crowns: {
    position: THREE.Vector3;
    size: THREE.Vector3;
    angle: number;
    color: THREE.Color;
    phase: number;
  }[] = [];
  const bark = [0x5e4634, 0x6d5240, 0x55443a];
  const greens = [0x4b6e38, 0x5b7f3d, 0x6f8f45, 0x3f6743, 0x62884a, 0x789a4e];
  const up = new THREE.Vector3(0, 1, 0);
  const direction = new THREE.Vector3();
  const tip = new THREE.Vector3();
  const dummy = new THREE.Object3D();

  const plant = (x: number, z: number, scale = 1, groundY = -0.14) => {
    const seed = trees.length + 1;
    const noise = (n: number) => {
      const hash = Math.sin(seed * 73.43 + n * 37.17) * 43758.5453;
      return hash - Math.floor(hash);
    };
    const spread = noise(2) > 0.48;
    const height = (3.3 + noise(3) * 1.6) * scale;
    const width = (spread ? 1.65 : 1.18) * scale;
    const color = new THREE.Color(greens[seed % greens.length] ?? 0x527a50);
    const woody = new THREE.Color(bark[seed % bark.length] ?? 0x72533c);
    const phase = noise(4) * 7;
    trees.push({
      x,
      z,
      scale,
      height: height + scale,
      width: width * 1.42,
      color,
    });
    const root = new THREE.Vector3(x, groundY, z);
    const fork = new THREE.Vector3(
      x + (noise(5) - 0.5) * scale,
      height * 0.58,
      z + (noise(6) - 0.5) * scale
    );
    limbs.push({
      start: root,
      end: fork,
      radius: 0.24 * scale,
      color: woody,
      phase,
      flex: 0,
    });
    for (let branch = 0; branch < 4; branch++) {
      const angle = phase + branch * 2.4;
      const reach = width * (0.45 + noise(branch + 7) * 0.63);
      const end = new THREE.Vector3(
        fork.x + Math.cos(angle) * reach,
        height * (0.8 + noise(branch + 14) * 0.29),
        fork.z + Math.sin(angle) * reach
      );
      const branchPhase = phase + branch * 0.48;
      limbs.push({
        start: fork,
        end,
        radius: (branch === 0 ? 0.15 : 0.105) * scale,
        color: woody,
        phase: branchPhase,
        flex: 0.07 * scale,
      });
      const shade = color
        .clone()
        .lerp(
          new THREE.Color(greens[(seed + branch + 1) % greens.length]),
          0.38
        );
      crowns.push({
        position: end,
        size: new THREE.Vector3(
          width * (0.61 + noise(branch + 22) * 0.28),
          scale * (spread ? 0.69 : 1.04),
          width * 0.63
        ),
        angle,
        color: shade,
        phase: branchPhase,
      });
    }
    // Lower, darker clumps fill the gap between trunk and canopy.
    for (let fill = 0; fill < 2; fill++) {
      const angle = phase + 1.2 + fill * Math.PI;
      crowns.push({
        position: new THREE.Vector3(
          fork.x + Math.cos(angle) * width * 0.42,
          height * (0.74 + noise(fill + 30) * 0.08),
          fork.z + Math.sin(angle) * width * 0.42
        ),
        size: new THREE.Vector3(
          width * 0.62,
          scale * (spread ? 0.55 : 0.72),
          width * 0.58
        ),
        angle,
        color: color.clone().multiplyScalar(0.82),
        phase: phase + fill,
      });
    }
    crowns.push({
      position: new THREE.Vector3(fork.x + 0.27 * scale, height * 1.07, fork.z),
      size: new THREE.Vector3(
        width * 0.91,
        scale * (spread ? 0.83 : 1.25),
        width * 0.76
      ),
      angle: phase,
      color: color.clone().multiplyScalar(1.12),
      phase,
    });
  };

  const finish = () => {
    const barkGeometry = new THREE.CylinderGeometry(0.36, 1, 1, 8, 2);
    // Weld the sphere so the lumpy leaf clusters shade smoothly instead of
    // as flat crystal facets.
    const sphere = new THREE.IcosahedronGeometry(1, 2);
    sphere.deleteAttribute('normal');
    sphere.deleteAttribute('uv');
    const leafGeometry = mergeVertices(sphere);
    sphere.dispose();
    const position = leafGeometry.getAttribute('position');
    const shades: number[] = [];
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i);
      // Overlapping bumps read as separate leaf clusters within a clump.
      const shape =
        1 +
        0.14 * Math.sin(5.3 * x + 7.1 * y + 2.9 * z) +
        0.08 * Math.sin(11.7 * x - 9.3 * z + 4.1 * y) +
        0.05 * Math.sin(19 * y + 17 * x - 13 * z);
      position.setXYZ(i, x * shape, y * shape * 0.92, z * shape);
      // Baked occlusion: dark, cool interior underneath, sunlit top.
      const light =
        0.5 + 0.55 * THREE.MathUtils.smoothstep(y, -1, 0.9) + (shape - 1) * 0.9;
      shades.push(light * 0.97, light, light * 0.9);
    }
    leafGeometry.setAttribute(
      'color',
      new THREE.Float32BufferAttribute(shades, 3)
    );
    leafGeometry.computeVertexNormals();
    const wood = new THREE.InstancedMesh(
      barkGeometry,
      addSurfaceDetail(
        new THREE.MeshStandardMaterial({ roughness: 0.97 }),
        'bark'
      ),
      limbs.length
    );
    const leaves = new THREE.InstancedMesh(
      leafGeometry,
      addSurfaceDetail(
        new THREE.MeshStandardMaterial({ roughness: 0.88, vertexColors: true }),
        'foliage'
      ),
      crowns.length
    );
    wood.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    leaves.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    wood.castShadow = leaves.castShadow = true;
    wood.receiveShadow = leaves.receiveShadow = true;
    limbs.forEach(({ color }, index) => wood.setColorAt(index, color));
    crowns.forEach(({ color }, index) => leaves.setColorAt(index, color));
    scene.add(wood, leaves);
    let last = -Infinity;
    const pull = new THREE.Vector3();
    const bend = (point: THREE.Vector3, hole?: THREE.Vector3) => {
      pull.set(0, 0, 0);
      if (!hole) return pull;
      pull.subVectors(hole, point);
      const strength = Math.max(0, 1 - pull.length() / 15);
      pull.y = 0;
      return pull
        .normalize()
        .multiplyScalar(strength * strength * Math.min(0.52, point.y * 0.075));
    };
    const update = (time: number, hole?: THREE.Vector3) => {
      if (time - last < 1 / 24) return;
      last = time;
      limbs.forEach(({ start, end, radius, phase, flex }, index) => {
        tip.copy(end).add(bend(end, hole));
        dummy.position.copy(start).add(bend(start, hole));
        tip.x += Math.sin(time * 1.3 + phase) * flex;
        tip.z += Math.sin(time * 1.06 + phase) * flex;
        direction.subVectors(tip, dummy.position);
        const length = direction.length();
        dummy.position.lerp(tip, 0.5);
        dummy.quaternion.setFromUnitVectors(up, direction.normalize());
        dummy.scale.set(radius, length, radius);
        dummy.updateMatrix();
        wood.setMatrixAt(index, dummy.matrix);
      });
      crowns.forEach(({ position, size, angle, phase }, index) => {
        dummy.position.copy(position).add(bend(position, hole));
        dummy.position.x += Math.sin(time * 1.3 + phase) * 0.07;
        dummy.position.z += Math.sin(time * 1.06 + phase) * 0.07;
        dummy.rotation.set(
          Math.sin(time * 1.1 + phase) * 0.055,
          angle,
          Math.sin(time * 1.3 + phase) * 0.072
        );
        dummy.scale.copy(size);
        dummy.updateMatrix();
        leaves.setMatrixAt(index, dummy.matrix);
      });
      wood.instanceMatrix.needsUpdate =
        leaves.instanceMatrix.needsUpdate = true;
    };
    update(0);
    wood.computeBoundingSphere();
    leaves.computeBoundingSphere();
    if (wood.boundingSphere) wood.boundingSphere.radius += 0.8;
    if (leaves.boundingSphere) leaves.boundingSphere.radius += 0.8;
    return update;
  };

  return { plant, finish, trees };
};
