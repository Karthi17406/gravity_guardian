import * as THREE from 'three';
import { createFractureMesh, fracturePlanes } from './buildingFracture.ts';
import { addSurfaceDetail } from './surfaceDetail.ts';
import type { MeteorSize } from './gameModes';
import type { DefenseSite } from './metropolis';

const grid = 5;
const level = { Small: 0, Medium: 1, Large: 2 };
const identity = new THREE.Matrix4();
const hiddenInstance = new THREE.Matrix4()
  .makeScale(0.00001, 0.00001, 0.00001)
  .setPosition(0, -5000, 0);

const randomFor = (x: number, z: number, i: number) => {
  const seed = Math.sin(x * 7.23 + z * 19.48 + i * 61.17) * 14759.273;
  return seed - Math.floor(seed);
};

type Tile = {
  area: THREE.Box3;
  height: number;
  xGrade: number;
  zGrade: number;
  spread: number;
};

const heightAt = (
  { area, height, xGrade, zGrade }: Tile,
  x: number,
  z: number
) =>
  height +
  xGrade * (x - (area.min.x + area.max.x) / 2) +
  zGrade * (z - (area.min.z + area.max.z) / 2);

// Keep collision just above each sloping face and retain the original sides.
export const splitStructureBounds = (
  bounds: THREE.Box3,
  tiles: readonly Tile[]
) =>
  tiles.some(
    (tile) =>
      tile.height - tile.spread < bounds.max.y &&
      tile.area.intersectsBox(bounds)
  )
    ? tiles.map((tile) => {
        const fragment = bounds.clone().intersect(tile.area);
        if (fragment.isEmpty()) return fragment;
        const { min, max } = fragment;
        max.y = Math.min(
          max.y,
          Math.max(
            heightAt(tile, min.x, min.z),
            heightAt(tile, min.x, max.z),
            heightAt(tile, max.x, min.z),
            heightAt(tile, max.x, max.z)
          )
        );
        if (max.y <= min.y || max.x <= min.x || max.z <= min.z)
          fragment.makeEmpty();
        return fragment;
      })
    : undefined;

type IntactMesh = {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  instances?: THREE.Matrix4[];
  cutout?: THREE.Mesh;
};
type Ruin = {
  bounds: THREE.Box3;
  tiles: Tile[];
  revision: number;
  original: IntactMesh[];
  structure?: THREE.Group;
};

const meshState = (mesh: THREE.Mesh): IntactMesh => ({
  mesh,
  geometry: mesh.geometry,
  ...(mesh instanceof THREE.InstancedMesh && {
    instances: Array.from({ length: mesh.count }, (_, index) => {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(index, matrix);
      return matrix;
    }),
  }),
});

const createRuin = (site: DefenseSite): Ruin | undefined => {
  const original: IntactMesh[] = [];
  site.root.updateWorldMatrix(true, true);
  site.root.traverseVisible((part) => {
    if (part instanceof THREE.Mesh) original.push(meshState(part));
  });
  if (!original.length) return;
  const bounds = new THREE.Box3().setFromObject(site.root, true);
  if (bounds.isEmpty()) return;
  const width = site.structure?.width ?? bounds.max.x - bounds.min.x;
  const depth = site.structure?.depth ?? bounds.max.z - bounds.min.z;
  const minX = site.x - width / 2;
  const minZ = site.z - depth / 2;
  const tiles = Array.from({ length: grid * grid }, (_, index) => {
    const x = index % grid;
    const z = Math.floor(index / grid);
    return {
      area: new THREE.Box3(
        new THREE.Vector3(
          x ? minX + (width * x) / grid : bounds.min.x - 0.02,
          bounds.min.y,
          z ? minZ + (depth * z) / grid : bounds.min.z - 0.02
        ),
        new THREE.Vector3(
          x === grid - 1
            ? bounds.max.x + 0.02
            : minX + (width * (x + 1)) / grid,
          bounds.max.y,
          z === grid - 1 ? bounds.max.z + 0.02 : minZ + (depth * (z + 1)) / grid
        )
      ),
      height: Infinity,
      xGrade: 0,
      zGrade: 0,
      spread: 0,
    };
  });
  return { bounds, tiles, revision: 0, original };
};

const restoreMesh = (entry: IntactMesh) => {
  const { mesh, instances } = entry;
  if (mesh.geometry !== entry.geometry) {
    mesh.geometry.dispose();
    mesh.geometry = entry.geometry;
    mesh.visible = true;
  }
  if (entry.cutout) {
    entry.cutout.removeFromParent();
    entry.cutout.geometry.dispose();
    delete entry.cutout;
  }
  if (mesh instanceof THREE.InstancedMesh && instances) {
    for (const [index, matrix] of instances.entries())
      mesh.setMatrixAt(index, matrix);
    mesh.instanceMatrix.needsUpdate = true;
  }
};

const cutMeshes = (ruin: Ruin) => {
  const cuts = ruin.tiles
    .filter(({ height }) => Number.isFinite(height))
    .map(({ area, height, xGrade, zGrade, spread }) => {
      const bounds = area.clone();
      bounds.min.y = height - spread;
      bounds.max.y += 1;
      return { bounds, planes: fracturePlanes(bounds, height, xGrade, zGrade) };
    });
  const probe = new THREE.Box3();
  const transform = new THREE.Matrix4();
  for (const entry of ruin.original) {
    restoreMesh(entry);
    const { mesh, geometry, instances } = entry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const bounds = geometry.boundingBox;
    if (!bounds) continue;
    const fracture = createFractureMesh();
    let changed = false;
    const add = (matrix: THREE.Matrix4) => {
      transform.multiplyMatrices(mesh.matrixWorld, matrix);
      probe.copy(bounds).applyMatrix4(transform);
      const nearby = cuts.filter((cut) => cut.bounds.intersectsBox(probe));
      if (!nearby.length) return false;
      fracture.add(
        geometry,
        mesh.matrixWorld,
        matrix,
        nearby.map(({ planes }) => planes),
        Array.isArray(mesh.material)
      );
      changed = true;
      return true;
    };
    if (mesh instanceof THREE.InstancedMesh && instances) {
      for (const [index, matrix] of instances.entries())
        if (add(matrix)) mesh.setMatrixAt(index, hiddenInstance);
      if (!changed) continue;
      mesh.instanceMatrix.needsUpdate = true;
      const remains = fracture.finish();
      if (!remains.getAttribute('position').count) {
        remains.dispose();
        continue;
      }
      const cutout = new THREE.Mesh(remains, mesh.material);
      cutout.castShadow = mesh.castShadow;
      cutout.receiveShadow = mesh.receiveShadow;
      cutout.matrixAutoUpdate = false;
      cutout.matrix.copy(mesh.matrix);
      mesh.parent?.add(cutout);
      entry.cutout = cutout;
    } else if (add(identity)) {
      mesh.geometry = fracture.finish();
      mesh.visible = mesh.geometry.getAttribute('position').count > 0;
    }
  }
};

type DebrisKind = 'concrete' | 'brick' | 'glass' | 'steel';
type Piece = {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  angles: THREE.Euler;
  size: THREE.Vector3;
  age: number;
  life: number;
  landing: number;
};

const makeMaterial = (color: number, roughness: number, metalness = 0) =>
  new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    flatShading: true,
  });

export const createBuildingDestruction = (scene: THREE.Scene) => {
  const ruins = new Map<THREE.Group, Ruin>();
  const contact = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  const transform = new THREE.Object3D();
  const concrete = new THREE.DodecahedronGeometry(1, 0);
  const cube = new THREE.BoxGeometry();
  const shard = new THREE.TetrahedronGeometry(1, 0);
  const palettes = {
    concrete: makeMaterial(0x989187, 0.95),
    brick: makeMaterial(0x9d6950, 0.9),
    steel: makeMaterial(0x55504b, 0.49, 0.62),
    glass: makeMaterial(0x82aeb9, 0.22, 0.34),
  };
  const finishes = addSurfaceDetail(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.93,
      flatShading: true,
    }),
    'fracture'
  );
  const banks = new Map<
    DebrisKind,
    {
      mesh: THREE.InstancedMesh;
      pieces: Piece[];
      cursor: number;
    }
  >();
  const bankFor = (kind: DebrisKind) => {
    const existing = banks.get(kind);
    if (existing) return existing;
    const geometry =
      kind === 'concrete' ? concrete : kind === 'glass' ? shard : cube;
    const mesh = new THREE.InstancedMesh(geometry, palettes[kind], 48);
    mesh.name = `Impact debris · ${kind}`;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    scene.add(mesh);
    const bank = {
      mesh,
      cursor: 0,
      pieces: Array.from({ length: 48 }, (): Piece => ({
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        angles: new THREE.Euler(),
        size: new THREE.Vector3(),
        age: 0,
        life: 0,
        landing: 0,
      })),
    };
    banks.set(kind, bank);
    return bank;
  };

  const disposeStructure = (ruin: Ruin) => {
    if (!ruin.structure) return;
    ruin.structure.traverse((object) => {
      if (object instanceof THREE.InstancedMesh) object.dispose();
      else if (object instanceof THREE.Mesh) object.geometry.dispose();
    });
    ruin.structure.removeFromParent();
    delete ruin.structure;
  };

  const buildStructure = (site: DefenseSite, ruin: Ruin) => {
    disposeStructure(ruin);
    const group = new THREE.Group();
    group.name = `${site.name} fracture`;
    scene.add(group);
    ruin.structure = group;
    const positions: number[] = [];
    const colors: number[] = [];
    const lightConcrete = new THREE.Color(0x8d8275);
    const shadedConcrete = new THREE.Color(0x6e645b);
    const crackTone = new THREE.Color(0x292521);
    const tip = new THREE.Vector3();
    const origin = new THREE.Vector3();
    const vertical = new THREE.Vector3(0, 1, 0);
    const inset = new THREE.Vector3();
    const beams: THREE.Matrix4[] = [];
    const rubble: THREE.Matrix4[] = [];
    const ledges: THREE.Matrix4[] = [];
    const width =
      site.structure?.width ?? ruin.bounds.max.x - ruin.bounds.min.x;
    const depth =
      site.structure?.depth ?? ruin.bounds.max.z - ruin.bounds.min.z;
    const floorSpacing =
      site.height / Math.max(2, Math.round(site.height / 3.1));
    const tint = new THREE.Color();
    const triangle = (
      a: THREE.Vector3,
      b: THREE.Vector3,
      c: THREE.Vector3,
      tone: THREE.Color,
      value: number
    ) => {
      tint.copy(tone).multiplyScalar(value);
      for (const point of [a, b, c]) {
        positions.push(point.x, point.y, point.z);
        colors.push(tint.r, tint.g, tint.b);
      }
    };
    const beam = (
      from: THREE.Vector3,
      to: THREE.Vector3,
      thickness: number
    ) => {
      transform.position.copy(from).lerp(to, 0.5);
      inset.subVectors(to, from);
      transform.scale.set(thickness, inset.length(), thickness);
      transform.quaternion.setFromUnitVectors(vertical, inset.normalize());
      transform.updateMatrix();
      beams.push(transform.matrix.clone());
    };

    const fissure = (
      a: THREE.Vector3,
      b: THREE.Vector3,
      outward: THREE.Vector3,
      length: number,
      noise: number
    ) => {
      const start = a
        .clone()
        .lerp(b, 0.32 + noise * 0.4)
        .addScaledVector(outward, 0.025);
      const jog = start.clone().lerp(b, 0.24).addScaledVector(outward, 0.012);
      jog.y = start.y - length * 0.37;
      const end = jog.clone().lerp(a, 0.19).addScaledVector(outward, 0.01);
      end.y = start.y - length;
      const lip = start
        .clone()
        .lerp(b, Math.min(0.075, 0.12 / start.distanceTo(b)));
      lip.y -= 0.028;
      const branch = jog.clone().lerp(b, 0.25).addScaledVector(outward, 0.012);
      branch.y -= length * 0.26;
      triangle(start, lip, jog, crackTone, 0.85);
      triangle(lip, jog, end, crackTone, 0.92);
      triangle(lip.clone().lerp(jog, 0.88), jog, branch, crackTone, 1.04);
    };

    for (const [i, tile] of ruin.tiles.entries()) {
      const y = tile.height;
      if (!Number.isFinite(y)) continue;
      const low = tile.area.min;
      const high = tile.area.max;
      const upperTier = site.structure?.upper;
      const upper = upperTier && y > upperTier.base - 0.02;
      const halfWidth = (upper ? upperTier.width : width) / 2;
      const halfDepth = (upper ? upperTier.depth : depth) / 2;
      const x0 = Math.max(low.x, site.x - halfWidth);
      const x1 = Math.min(high.x, site.x + halfWidth);
      const z0 = Math.max(low.z, site.z - halfDepth);
      const z1 = Math.min(high.z, site.z + halfDepth);
      if (x0 >= x1 || z0 >= z1) continue;
      const vertex = (x: number, z: number) =>
        new THREE.Vector3(x, heightAt(tile, x, z), z);
      const center = vertex((x0 + x1) / 2, (z0 + z1) / 2);
      center.y -= 0.2;
      const corners = [
        vertex(x0, z0),
        vertex(x1, z0),
        vertex(x1, z1),
        vertex(x0, z1),
      ];
      const neighbours = [
        ruin.tiles[i - grid],
        i % grid < grid - 1 ? ruin.tiles[i + 1] : undefined,
        ruin.tiles[i + grid],
        i % grid ? ruin.tiles[i - 1] : undefined,
      ];
      for (const [edge, a] of corners.entries()) {
        const b = corners[(edge + 1) % 4]!;
        const variation = randomFor(site.x, site.z, i * 5 + edge);
        const seam = a.clone().lerp(b, 0.35 + variation * 0.25);
        seam.y -= 0.12 + variation * 0.12;
        triangle(a, seam, center, lightConcrete, 0.8 + variation * 0.37);
        triangle(seam, b, center, lightConcrete, 0.86 + variation * 0.18);
        const neighbour = neighbours[edge];
        const clippedEdge =
          !neighbour ||
          (edge === 0 && z0 > low.z + 0.35) ||
          (edge === 1 && x1 < high.x - 0.35) ||
          (edge === 2 && z1 < high.z - 0.35) ||
          (edge === 3 && x0 > low.x + 0.35);
        if (clippedEdge) {
          const outward = new THREE.Vector3(
            b.z - a.z,
            0,
            a.x - b.x
          ).normalize();
          if (variation > 0.32)
            fissure(
              a,
              b,
              outward,
              Math.min(y * 0.63, 0.37 + (site.height - y) * 0.46),
              variation
            );
          continue;
        }
        const roof = Math.min(ruin.bounds.max.y, site.height + 0.38);
        const highA = a
          .clone()
          .setY(Math.min(roof, heightAt(neighbour, a.x, a.z)));
        const highB = b
          .clone()
          .setY(Math.min(roof, heightAt(neighbour, b.x, b.z)));
        const upper = (highA.y + highB.y) / 2;
        if (upper <= y + 0.21) continue;
        const ridge = seam
          .clone()
          .lerp(center, -0.04)
          .setY(y + (upper - y) * 0.56);
        triangle(a, highA, ridge, shadedConcrete, 0.96);
        triangle(highA, highB, ridge, lightConcrete, 0.85);
        triangle(highB, b, ridge, shadedConcrete, 1.17);
        triangle(b, a, ridge, shadedConcrete, 0.8);
        const inward = center.clone().sub(a).setY(0).normalize();
        if (variation > 0.52)
          fissure(
            highA,
            highB,
            inward,
            Math.min(2, (upper - y) * 0.85),
            variation
          );
        if (variation > 0.47 && beams.length < 54) {
          for (
            let floor = Math.ceil((y + 0.12) / floorSpacing) * floorSpacing;
            floor < upper;
            floor += floorSpacing * 1.6
          ) {
            origin
              .copy(a)
              .lerp(b, 0.3 + variation * 0.33)
              .setY(floor);
            tip
              .copy(origin)
              .lerp(center, 0.41 + variation * 0.5)
              .setY(floor - 0.21 - variation * 0.5);
            beam(origin, tip, variation > 0.75 ? 0.14 : 0.06);
            if (variation > 0.68 && ledges.length < 22) {
              const slabTip = tip.clone().lerp(center, 0.36);
              slabTip.y = tip.y - 0.19;
              beam(origin, slabTip, 0.16);
              const axis = slabTip.clone().sub(origin);
              transform.position.copy(origin).lerp(slabTip, 0.36).y += 0.16;
              transform.rotation.set(
                -0.22 - variation * 0.26,
                Math.atan2(axis.x, axis.z),
                0.1
              );
              transform.scale.set(
                0.55 + variation * 0.45,
                0.17,
                0.5 + axis.length() * 0.53
              );
              transform.updateMatrix();
              ledges.push(transform.matrix.clone());
            }
          }
        }
      }

      const deep = site.height - y;
      if (deep > 1.2) {
        const rand = randomFor(site.z, site.x, i);
        origin.copy(corners[i % 4]!).lerp(center, 0.14);
        const size = Math.min(0.9, 0.36 + deep * 0.035 + rand * 0.25);
        for (let chunk = 0; chunk < (deep > 3 ? 3 : 1); chunk++) {
          const t = randomFor(site.x, site.z, i * 3 + chunk);
          const outward = chunk > 0;
          transform.rotation.set(t * 2.4, rand * 8, t * 3);
          transform.scale.set(
            size * (0.75 + t * 0.6),
            size * 0.42,
            size * (0.64 + rand * 0.6)
          );
          transform.position.copy(origin);
          if (outward) {
            const side = (i + chunk) % 4;
            transform.position.x =
              side === 0 || side === 2
                ? site.x + (side === 0 ? -1 : 1) * (width / 2 + 0.7 + t * 2)
                : THREE.MathUtils.lerp(
                    site.x - width / 2,
                    site.x + width / 2,
                    t
                  );
            transform.position.z =
              side === 1 || side === 3
                ? site.z + (side === 1 ? -1 : 1) * (depth / 2 + 0.7 + rand * 2)
                : THREE.MathUtils.lerp(
                    site.z - depth / 2,
                    site.z + depth / 2,
                    rand
                  );
            transform.position.y = size * 0.4 + 0.03;
          }
          transform.updateMatrix();
          rubble.push(transform.matrix.clone());
        }
      }
    }

    const surface = new THREE.BufferGeometry();
    surface.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(positions, 3)
    );
    surface.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    surface.computeVertexNormals();
    const fracture = new THREE.Mesh(surface, finishes);
    fracture.name = 'Exposed concrete and broken floors';
    fracture.castShadow = fracture.receiveShadow = true;
    group.add(fracture);
    const add = (
      name: string,
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
      matrices: THREE.Matrix4[]
    ) => {
      if (!matrices.length) return;
      const batch = new THREE.InstancedMesh(
        geometry,
        material,
        matrices.length
      );
      batch.name = name;
      batch.castShadow = batch.receiveShadow = true;
      matrices.forEach((matrix, index) => batch.setMatrixAt(index, matrix));
      group.add(batch);
    };
    add('Exposed steel', cube, palettes.steel, beams);
    add('Slipped floor slabs', cube, palettes.concrete, ledges);
    add('Settled rubble', concrete, palettes.concrete, rubble);
  };

  const launchDebris = (
    point: THREE.Vector3,
    velocity: THREE.Vector3,
    gravityFloor: number,
    severity: number,
    detail: boolean
  ) => {
    const count = Math.round((12 + severity * 14) * (detail ? 1 : 0.54));
    for (let i = 0; i < count; i++) {
      const inward = i % 5 === 0 && severity > 0;
      const kind = inward
        ? 'concrete'
        : i % 7 === 0
          ? 'steel'
          : i % 3 === 0
            ? 'glass'
            : i % 2 === 0
              ? 'concrete'
              : 'brick';
      const bank = bankFor(kind);
      bank.mesh.castShadow = detail;
      const piece = bank.pieces[bank.cursor]!;
      bank.cursor = (bank.cursor + 1) % bank.pieces.length;
      const angle = i * 2.4 + Math.random() * 0.5;
      const speed = (2.5 + Math.random() * 6.5) * (1 + severity * 0.25);
      const offset = inward
        ? 1.3 + Math.random() * 2
        : Math.random() * (0.7 + severity * 0.6);
      const size = (0.12 + Math.random() * 0.46) * (1 + severity * 0.32);
      piece.position.copy(point);
      piece.position.x += Math.cos(angle) * offset;
      piece.position.y += Math.random() * 0.7;
      piece.position.z += Math.sin(angle) * offset;
      piece.velocity.set(
        Math.cos(angle) * speed,
        2 + Math.random() * (3.5 + severity * 2.2),
        Math.sin(angle) * speed
      );
      if (inward) {
        piece.velocity.set(
          -Math.cos(angle) * 1.1,
          -2.2,
          -Math.sin(angle) * 1.1
        );
      }
      piece.landing = inward ? Math.max(0, gravityFloor - 0.08) : 0;
      piece.velocity.x += velocity.x * 0.13;
      piece.velocity.z += velocity.z * 0.13;
      piece.angles.set(angle, Math.random() * 4, i);
      piece.spin.set(
        2 + Math.random() * 5,
        1.9 + Math.random() * 5,
        2.4 + Math.random() * 6
      );
      piece.size.set(
        size,
        size * (kind === 'glass' ? 0.1 : 0.6),
        size * (kind === 'steel' ? 2 : 0.73)
      );
      if (inward) piece.size.set(size * 1.8, size * 0.35, size * 2.5);
      piece.age = inward ? -0.06 - Math.random() * 0.19 : 0;
      piece.life = 2.1 + Math.random() * 2.1 + severity * 0.5;
    }
  };

  const repair = (root: THREE.Group) => {
    const ruin = ruins.get(root);
    if (!ruin) return;
    for (const entry of ruin.original) restoreMesh(entry);
    disposeStructure(ruin);
    ruins.delete(root);
  };

  return {
    hit(
      site: DefenseSite,
      point: THREE.Vector3,
      velocity: THREE.Vector3,
      size: MeteorSize,
      destroyed: boolean,
      detail: boolean
    ) {
      contact.copy(point);
      const ruin = ruins.get(site.root) ?? createRuin(site);
      if (!ruin)
        return { point: contact, floor: Math.max(0.06, point.y - 0.55) };
      ruins.set(site.root, ruin);
      // Match the visual contact to the facade along the confirmed asteroid path.
      ray.ray.direction.copy(velocity).normalize();
      ray.ray.origin
        .copy(point)
        .addScaledVector(ray.ray.direction, -Math.max(14, site.height * 1.8));
      ray.far = ray.ray.origin.distanceTo(point) + 2;
      site.root.updateWorldMatrix(true, true);
      let surface = ray
        .intersectObject(site.root, true)
        .find(({ object }) => object.visible);
      if (!surface) {
        contact.clamp(ruin.bounds.min, ruin.bounds.max);
        ray.ray.direction.set(0, -1, 0);
        ray.ray.origin.copy(contact).y = ruin.bounds.max.y + 1;
        ray.far = ruin.bounds.max.y - ruin.bounds.min.y + 2;
        surface = ray
          .intersectObject(site.root, true)
          .find(({ object }) => object.visible);
      }
      if (surface) contact.copy(surface.point);
      const severity = level[size];
      const reach = Math.max(severity, destroyed ? 1 : 0);
      const width =
        site.structure?.width ?? ruin.bounds.max.x - ruin.bounds.min.x;
      const depth =
        site.structure?.depth ?? ruin.bounds.max.z - ruin.bounds.min.z;
      const x = THREE.MathUtils.clamp(
        contact.x,
        site.x - width / 2,
        site.x + width / 2
      );
      const z = THREE.MathUtils.clamp(
        contact.z,
        site.z - depth / 2,
        site.z + depth / 2
      );
      const roof = Math.min(ruin.bounds.max.y, site.height + 0.24);
      for (const [i, tile] of ruin.tiles.entries()) {
        const cx = (tile.area.min.x + tile.area.max.x) / 2;
        const cz = (tile.area.min.z + tile.area.max.z) / 2;
        const noise = randomFor(site.x, site.z, i);
        const distance = Math.hypot((cx - x) / width, (cz - z) / depth);
        const span = [0.3, 0.62, 0.83][reach]! * (0.87 + noise * 0.32);
        if (distance > span) continue;
        const taper = 1 - 0.69 * (distance / span) ** 1.3;
        const thickness = [
          Math.max(0.7, site.height * 0.13),
          site.height * 0.54,
          site.height * 0.87,
        ][reach]!;
        const tier = site.structure?.upper;
        const hasUpper =
          tier &&
          Math.abs(cx - site.x) <= tier.width / 2 + width / grid / 2 &&
          Math.abs(cz - site.z) <= tier.depth / 2 + depth / grid / 2;
        const target = roof - thickness * taper * (0.88 + noise * 0.28);
        if (tier && !hasUpper && target >= tier.base - 0.02) continue;
        const previous = tile.height;
        const overlapped = Number.isFinite(previous)
          ? previous - thickness * taper * 0.31
          : target;
        tile.height = Math.max(0.46, Math.min(previous, target, overlapped));
        tile.xGrade = (noise - 0.5) * 0.39;
        tile.zGrade = (randomFor(site.z, site.x, i * 11) - 0.5) * 0.43;
        tile.spread =
          ((tile.area.max.x - tile.area.min.x) * Math.abs(tile.xGrade)) / 2 +
          ((tile.area.max.z - tile.area.min.z) * Math.abs(tile.zGrade)) / 2;
      }
      ruin.revision++;
      cutMeshes(ruin);
      buildStructure(site, ruin);
      const tile = ruin.tiles.find(
        ({ area }) =>
          x >= area.min.x &&
          x <= area.max.x &&
          z >= area.min.z &&
          z <= area.max.z
      );
      const floor = Math.min(contact.y, tile ? heightAt(tile, x, z) : Infinity);
      launchDebris(contact, velocity, floor, severity, detail);
      return { point: contact, floor };
    },
    section(root: THREE.Group) {
      const ruin = ruins.get(root);
      return ruin && { revision: ruin.revision, tiles: ruin.tiles };
    },
    repair,
    update(delta: number) {
      for (const { mesh, pieces } of banks.values()) {
        let count = 0;
        for (const piece of pieces) {
          if (piece.age >= piece.life) continue;
          piece.age += delta;
          if (piece.age <= 0) continue;
          piece.velocity.y -= 15 * delta;
          piece.position.addScaledVector(piece.velocity, delta);
          const floor = piece.landing + piece.size.y * 0.53 + 0.06;
          if (piece.position.y < floor) {
            piece.position.y = floor;
            piece.velocity.y = Math.max(0, -piece.velocity.y * 0.31);
            if (piece.velocity.y < 0.6) piece.velocity.y = 0;
            piece.velocity.x *= 0.64;
            piece.velocity.z *= 0.64;
            piece.spin.multiplyScalar(0.7);
          }
          piece.angles.x += piece.spin.x * delta;
          piece.angles.y += piece.spin.y * delta;
          piece.angles.z += piece.spin.z * delta;
          transform.position.copy(piece.position);
          transform.rotation.copy(piece.angles);
          transform.scale
            .copy(piece.size)
            .multiplyScalar(
              THREE.MathUtils.smoothstep(piece.life - piece.age, 0, 0.55)
            );
          transform.updateMatrix();
          mesh.setMatrixAt(count++, transform.matrix);
        }
        mesh.count = count;
        if (count) mesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      for (const root of ruins.keys()) repair(root);
      for (const { mesh } of banks.values()) {
        mesh.removeFromParent();
        mesh.dispose();
      }
      concrete.dispose();
      cube.dispose();
      shard.dispose();
      finishes.dispose();
      for (const palette of Object.values(palettes)) palette.dispose();
    },
  };
};
