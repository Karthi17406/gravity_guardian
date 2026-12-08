import * as THREE from 'three';

type Vertex = {
  world: THREE.Vector3;
  position: THREE.Vector3;
  normal: THREE.Vector3;
  uv: THREE.Vector2;
};

type Face = Vertex[];
export const fracturePlanes = (
  bounds: THREE.Box3,
  height: number,
  xGrade: number,
  zGrade: number
): THREE.Plane[] => [
  new THREE.Plane(
    new THREE.Vector3(-xGrade, 1, -zGrade),
    -height +
      (xGrade * (bounds.min.x + bounds.max.x)) / 2 +
      (zGrade * (bounds.min.z + bounds.max.z)) / 2
  ),
  new THREE.Plane(new THREE.Vector3(1, 0, 0), -bounds.min.x),
  new THREE.Plane(new THREE.Vector3(-1, 0, 0), bounds.max.x),
  new THREE.Plane(new THREE.Vector3(0, 0, 1), -bounds.min.z),
  new THREE.Plane(new THREE.Vector3(0, 0, -1), bounds.max.z),
];

const interpolate = (a: Vertex, b: Vertex, amount: number): Vertex => ({
  world: a.world.clone().lerp(b.world, amount),
  position: a.position.clone().lerp(b.position, amount),
  normal: a.normal.clone().lerp(b.normal, amount).normalize(),
  uv: a.uv.clone().lerp(b.uv, amount),
});

const subtractPrism = (face: Face, planes: THREE.Plane[], result: Face[]) => {
  const epsilon = 0.000002;
  // Reject faces outside any plane before subdividing them.
  for (const plane of planes) {
    if (
      face.every((vertex) => plane.distanceToPoint(vertex.world) < -epsilon)
    ) {
      result.push(face);
      return;
    }
  }
  let inner = face;
  for (const plane of planes) {
    const outside: Face = [];
    const inside: Face = [];
    for (let i = 0; i < inner.length; i++) {
      const a = inner[i]!;
      const b = inner[(i + 1) % inner.length]!;
      const from = plane.distanceToPoint(a.world) + epsilon;
      const to = plane.distanceToPoint(b.world) + epsilon;
      (from >= 0 ? inside : outside).push(a);
      if (from < 0 !== to < 0) {
        const edge = interpolate(a, b, from / (from - to));
        inside.push(edge);
        outside.push(edge);
      }
    }
    if (outside.length >= 3) result.push(outside);
    if (inside.length < 3) return;
    inner = inside;
  }
};

type Surface = { positions: number[]; normals: number[]; uvs: number[] };

// Groups keep each original material slot, including mapped signs and glass.
export const createFractureMesh = () => {
  const surfaces = new Map<number, Surface>();

  return {
    add(
      geometry: THREE.BufferGeometry,
      worldMatrix: THREE.Matrix4,
      instanceMatrix: THREE.Matrix4,
      cuts: readonly THREE.Plane[][],
      grouped: boolean
    ) {
      const position = geometry.getAttribute('position');
      const normal = geometry.getAttribute('normal');
      const uv = geometry.getAttribute('uv');
      const world = new THREE.Matrix4().multiplyMatrices(
        worldMatrix,
        instanceMatrix
      );
      const normals = new THREE.Matrix3().getNormalMatrix(instanceMatrix);
      const index = geometry.index;
      const size = index?.count ?? position.count;
      const vertex = (offset: number): Vertex => {
        const i = index?.getX(offset) ?? offset;
        const p = new THREE.Vector3(
          position.getX(i),
          position.getY(i),
          position.getZ(i)
        );
        return {
          world: p.clone().applyMatrix4(world),
          position: p.applyMatrix4(instanceMatrix),
          normal: normal
            ? new THREE.Vector3(
                normal.getX(i),
                normal.getY(i),
                normal.getZ(i)
              ).applyNormalMatrix(normals)
            : new THREE.Vector3(0, 1, 0),
          uv: uv
            ? new THREE.Vector2(uv.getX(i), uv.getY(i))
            : new THREE.Vector2(),
        };
      };
      const groups =
        grouped && geometry.groups.length
          ? geometry.groups
          : [{ start: 0, count: size, materialIndex: 0 }];
      for (const { start, count, materialIndex = 0 } of groups) {
        const surface = surfaces.get(materialIndex) ?? {
          positions: [],
          normals: [],
          uvs: [],
        };
        surfaces.set(materialIndex, surface);
        for (let i = start; i < start + count; i += 3) {
          let faces = [[vertex(i), vertex(i + 1), vertex(i + 2)]];
          for (const planes of cuts) {
            const remaining: Face[] = [];
            for (const face of faces) subtractPrism(face, planes, remaining);
            faces = remaining;
            if (!faces.length) break;
          }
          for (const face of faces) {
            for (let j = 1; j < face.length - 1; j++) {
              for (const { position, normal, uv } of [
                face[0]!,
                face[j]!,
                face[j + 1]!,
              ]) {
                surface.positions.push(position.x, position.y, position.z);
                surface.normals.push(normal.x, normal.y, normal.z);
                surface.uvs.push(uv.x, uv.y);
              }
            }
          }
        }
      }
    },
    finish() {
      const geometry = new THREE.BufferGeometry();
      const positions: number[] = [];
      const normals: number[] = [];
      const uvs: number[] = [];
      for (const [material, surface] of surfaces) {
        if (!surface.positions.length) continue;
        geometry.addGroup(
          positions.length / 3,
          surface.positions.length / 3,
          material
        );
        for (const value of surface.positions) positions.push(value);
        for (const value of surface.normals) normals.push(value);
        for (const value of surface.uvs) uvs.push(value);
      }
      geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(positions, 3)
      );
      geometry.setAttribute(
        'normal',
        new THREE.Float32BufferAttribute(normals, 3)
      );
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      return geometry;
    },
  };
};
