import * as THREE from 'three';
import { addSurfaceDetail } from './surfaceDetail';

type Block = { width: number; depth: number; height: number };
type BoxPart = {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  angle: number;
};

const makeMaterial = (color: number, roughness = 0.85) =>
  new THREE.MeshStandardMaterial({ color, roughness });

const weatherMarks = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 96;
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  const marks: { color: string; path: [number, number][] }[] = [
    {
      color: '#655c68',
      path: [
        [34, 60],
        [52, 23],
        [73, 62],
        [69, 37],
        [96, 48],
        [116, 22],
        [100, 62],
        [118, 58],
        [133, 43],
        [138, 62],
      ],
    },
    {
      color: '#4c6461',
      path: [
        [223, 62],
        [238, 34],
        [258, 56],
        [253, 69],
        [233, 60],
        [271, 62],
        [292, 28],
        [280, 62],
        [304, 59],
        [328, 32],
        [318, 60],
        [339, 53],
      ],
    },
  ];
  context.lineCap = 'round';
  context.lineJoin = 'round';
  for (const { color, path } of marks) {
    context.beginPath();
    path.forEach(([x, y], i) =>
      i === 0 ? context.moveTo(x, y) : context.lineTo(x, y)
    );
    context.strokeStyle = color;
    context.globalAlpha = 0.46;
    context.lineWidth = 4;
    context.stroke();
    context.globalAlpha = 0.13;
    context.lineWidth = 9;
    context.stroke();
  }
  context.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 720; i++) {
    const x = (i * 103.27) % canvas.width;
    const y = (i * 29.53) % canvas.height;
    context.fillStyle = i % 3 ? '#ffffff70' : '#ffffffb8';
    context.fillRect(x, y, 1 + (i % 2), 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
};

export const addCivicSchoolFacade = (
  root: THREE.Group,
  { width, depth, height }: Block,
  cube: THREE.BoxGeometry
) => {
  const brick = addSurfaceDetail(makeMaterial(0xd2ae74), 'brick');
  const utilityBrick = addSurfaceDetail(makeMaterial(0xbda07a), 'brick');
  const plaster = addSurfaceDetail(makeMaterial(0xe0dac9), 'plaster');
  const roof = addSurfaceDetail(makeMaterial(0x686b6a, 0.94), 'roof');
  const coping = makeMaterial(0xc2b79e);
  const frames = makeMaterial(0x614b39);
  const iron = makeMaterial(0x353a3a, 0.67);
  const slats = makeMaterial(0x666a62);
  const casings = makeMaterial(0xb0ab9d);
  const glazing = new THREE.MeshStandardMaterial({
    color: 0x26343c,
    roughness: 0.24,
    metalness: 0.27,
  });

  const batches = new Map<THREE.Material, BoxPart[]>();
  const block = (
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    angle = 0
  ) => {
    const parts = batches.get(material) ?? [];
    parts.push({ x, y, z, w, h, d, angle });
    batches.set(material, parts);
  };

  const stainParts: { x: number; y: number; z: number; yaw: number }[] = [];
  const floors = 3;
  const floorHeight = height / floors;
  const halfWidth = width / 2;
  const halfDepth = depth / 2;
  const front = halfDepth - 0.07;
  const west = -halfWidth + 0.1;
  const panelStart = halfDepth - 3.05;
  const ladderEnd = -halfDepth + 2.94;
  const ledgeSpan = (panelStart - ladderEnd) * 0.68;
  const ledgeStart = panelStart - ledgeSpan;

  const wall = (
    axis: 'x' | 'z',
    side: number,
    face: number,
    from: number,
    to: number,
    material: THREE.Material,
    bays: readonly number[],
    hasUnits = false,
    coveredFrom?: number
  ) => {
    const put = (
      finish: THREE.Material,
      u: number,
      y: number,
      along: number,
      h: number,
      distance: number,
      thickness: number
    ) => {
      const across = face + distance * side;
      if (axis === 'x') block(finish, across, y, u, thickness, h, along);
      else block(finish, u, y, across, along, h, thickness);
    };
    const fill = (left: number, right: number, bottom: number, top: number) => {
      if (right - left < 0.001 || top - bottom < 0.001) return;
      put(
        material,
        (left + right) / 2,
        (bottom + top) / 2,
        right - left,
        top - bottom,
        -0.16,
        0.32
      );
    };
    if (!bays.length) {
      fill(from, to, 0, height);
      return;
    }
    for (let floor = 0; floor < floors; floor++) {
      const base = floor * floorHeight;
      const lower = base + (floor === 0 ? 1.12 : 0.83);
      const upper = lower + (floor === 0 ? 1.08 : 1.24);
      const middle = (lower + upper) / 2;
      const openingHeight = upper - lower;
      fill(from, to, base, lower);
      fill(from, to, upper, base + floorHeight);
      let edge = from;
      bays.forEach((bay, index) => {
        const center = from + (to - from) * bay;
        const openingWidth = index % 3 === 1 ? 0.68 : 0.77;
        const a = center - openingWidth / 2;
        const b = center + openingWidth / 2;
        if (floor === 0 && coveredFrom !== undefined && b > coveredFrom) return;
        fill(edge, a, lower, upper);
        edge = b;
        // Set the glazing and sash behind the masonry face to leave deep reveals.
        put(glazing, center, middle, openingWidth, openingHeight, -0.255, 0.05);
        for (const y of [lower + 0.04, upper - 0.04])
          put(frames, center, y, openingWidth, 0.08, -0.198, 0.07);
        for (const u of [a + 0.035, b - 0.035])
          put(frames, u, middle, 0.07, openingHeight, -0.198, 0.07);
        if ((floor + index) % 3 !== 1)
          put(
            frames,
            center,
            lower + openingHeight * 0.62,
            openingWidth - 0.11,
            0.039,
            -0.192,
            0.055
          );
        put(
          coping,
          center,
          lower - 0.042,
          openingWidth + 0.21,
          0.084,
          -0.038,
          0.29
        );
        const offset = face + 0.004 * side;
        stainParts.push(
          axis === 'x'
            ? {
                x: offset,
                y: lower - 0.3,
                z: center,
                yaw: (side * Math.PI) / 2,
              }
            : {
                x: center,
                y: lower - 0.3,
                z: offset,
                yaw: side > 0 ? 0 : Math.PI,
              }
        );
        if (hasUnits && floor > 0 && (floor * 3 + index) % 5 === 2) {
          const next = bays[index + 1];
          const u =
            next !== undefined && (next - bay) * (to - from) < 1.17
              ? center - 0.58
              : center + 0.57;
          put(casings, u, lower + 0.19, 0.43, 0.32, 0.067, 0.25);
          for (let slat = 0; slat < 3; slat++)
            put(
              slats,
              u,
              lower + 0.125 + slat * 0.06,
              0.32,
              0.018,
              0.198,
              0.015
            );
        }
      });
      fill(edge, to, lower, upper);
    }
  };

  // All projections on the lower building fit under the original cap.
  const inset = west + 0.74;
  wall('x', -1, inset, -halfDepth + 0.13, ladderEnd, brick, [0.48]);
  block(
    brick,
    (west + inset) / 2,
    height / 2,
    ladderEnd,
    inset - west + 0.08,
    height,
    0.2
  );
  wall(
    'x',
    -1,
    west,
    ladderEnd,
    panelStart,
    brick,
    [0.11, 0.25, 0.43, 0.55, 0.76, 0.91],
    true,
    ledgeStart
  );
  wall('x', -1, west - 0.29, panelStart, halfDepth + 0.16, plaster, []);
  wall(
    'x',
    1,
    halfWidth,
    -halfDepth,
    halfDepth,
    brick,
    [0.1, 0.21, 0.39, 0.53, 0.65, 0.85],
    true
  );
  const plasterEnd = -halfWidth + 3.08;
  wall('z', 1, halfDepth + 0.16, west - 0.29, plasterEnd, plaster, []);
  wall('z', 1, front, plasterEnd, halfWidth, brick, [0.16, 0.34, 0.61, 0.83]);
  wall(
    'z',
    -1,
    -halfDepth,
    inset,
    halfWidth,
    brick,
    [0.16, 0.31, 0.55, 0.71, 0.9]
  );
  block(brick, 0, 0.11, 0, width - 0.35, 0.22, depth - 0.35);

  const ledgeCenter = panelStart - ledgeSpan * 0.5;
  block(plaster, west - 0.014, 0.88, ledgeCenter, 0.55, 1.76, ledgeSpan);
  block(
    coping,
    west - 0.023,
    1.812,
    ledgeCenter,
    0.62,
    0.106,
    ledgeSpan + 0.15
  );

  const roofY = height + 0.5;
  block(coping, 0, height + 0.17, 0, width + 0.4, 0.34, depth + 0.4);
  block(roof, 0, height + 0.42, 0, width + 0.5, 0.16, depth + 0.5);
  for (const side of [-1, 1]) {
    block(
      brick,
      side * (halfWidth + 0.055),
      roofY + 0.1,
      0,
      0.25,
      0.32,
      depth + 0.35
    );
    block(
      brick,
      0,
      roofY + 0.1,
      side * (halfDepth + 0.06),
      width + 0.33,
      0.32,
      0.25
    );
    block(
      coping,
      side * (halfWidth + 0.056),
      roofY + 0.287,
      0,
      0.34,
      0.1,
      depth + 0.48
    );
    block(
      coping,
      0,
      roofY + 0.285,
      side * (halfDepth + 0.062),
      width + 0.45,
      0.09,
      0.32
    );
  }
  const roomX = width * 0.225;
  const roomZ = -depth * 0.2;
  const roomW = width * 0.27;
  const roomD = depth * 0.23;
  block(utilityBrick, roomX, roofY + 0.79, roomZ, roomW, 1.58, roomD);
  block(roof, roomX, roofY + 1.64, roomZ, roomW + 0.23, 0.16, roomD + 0.25);
  block(
    frames,
    roomX,
    roofY + 0.64,
    roomZ + roomD / 2 + 0.018,
    0.62,
    1.28,
    0.045
  );
  block(
    coping,
    roomX,
    roofY + 1.34,
    roomZ + roomD / 2 + 0.046,
    0.76,
    0.11,
    0.15
  );
  for (const [x, z, size] of [
    [roomX - 2.32, roomZ - 0.69, 1],
    [roomX - 2.22, roomZ + 0.22, 0.75],
    [halfWidth - 1.45, halfDepth - 2.4, 0.85],
    [-halfWidth + 1.32, -halfDepth + 2.76, 0.75],
  ] as const) {
    block(
      casings,
      x,
      roofY + 0.17 * size,
      z,
      0.85 * size,
      0.34 * size,
      0.57 * size
    );
    block(
      iron,
      x,
      roofY + 0.29 * size,
      z + 0.28 * size,
      0.69 * size,
      0.13 * size,
      0.038
    );
    block(coping, x, roofY + 0.38 * size, z, 0.96 * size, 0.09, 0.65 * size);
  }

  const fireX = inset - 0.43;
  const fireZ = -halfDepth + 1.45;
  for (const level of [floorHeight + 0.22, 2 * floorHeight + 0.22]) {
    block(iron, fireX, level, fireZ, 0.82, 0.095, 2.47);
    block(iron, fireX - 0.39, level + 0.6, fireZ, 0.045, 0.045, 2.5);
    block(iron, fireX - 0.39, level + 0.36, fireZ, 0.032, 0.033, 2.48);
    for (const offset of [-1.21, -0.63, 0, 0.63, 1.21])
      block(
        iron,
        fireX - 0.39,
        level + 0.32,
        fireZ + offset,
        0.035,
        0.65,
        0.033
      );
    for (const offset of [-0.92, 0.92])
      block(
        slats,
        fireX + 0.19,
        level - 0.21,
        fireZ + offset,
        0.55,
        0.065,
        0.052,
        -0.22
      );
  }
  for (const direction of [-1, 1]) {
    const top = direction > 0 ? floorHeight + 0.22 : floorHeight * 2 + 0.22;
    const stairX = fireX + direction * 0.18;
    for (let step = 0; step < 12; step++) {
      const t = (step + 1) / 13;
      block(
        iron,
        stairX,
        top - t * floorHeight,
        fireZ + (t - 0.5) * direction * 2.26,
        0.43,
        0.055,
        0.19
      );
    }
    const angle = Math.atan2(floorHeight, 2.26) * direction;
    block(
      iron,
      stairX - 0.23,
      top - floorHeight / 2 + 0.48,
      fireZ,
      0.043,
      0.048,
      Math.hypot(2.26, floorHeight),
      angle
    );
  }

  const architecture = new THREE.Group();
  architecture.name = 'Civic School architectural details';
  root.add(architecture);
  const transform = new THREE.Object3D();
  for (const [material, parts] of batches) {
    const batch = new THREE.InstancedMesh(cube, material, parts.length);
    for (const [index, part] of parts.entries()) {
      transform.position.set(part.x, part.y, part.z);
      transform.rotation.set(part.angle, 0, 0);
      transform.scale.set(part.w, part.h, part.d);
      transform.updateMatrix();
      batch.setMatrixAt(index, transform.matrix);
    }
    batch.castShadow = material !== glazing && material !== frames;
    batch.receiveShadow = true;
    architecture.add(batch);
  }

  const stains = new THREE.MeshBasicMaterial({
    color: 0x614938,
    opacity: 0.24,
    transparent: true,
    depthWrite: false,
  });
  stains.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec2 stainUv;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nstainUv = uv;'
      );
    shader.fragmentShader =
      'varying vec2 stainUv;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        float drip = .55 + .28*sin(stainUv.x*32.) + .17*cos(stainUv.x*47.);
        diffuseColor.a *= drip * smoothstep(.32,.93,stainUv.y) *
                          (1.-smoothstep(.22,.5,abs(stainUv.x-.5)));
      `
      );
  };
  const stainMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.79, 0.55),
    stains,
    stainParts.length
  );
  stainMesh.name = 'Civic School sill weathering';
  transform.scale.set(1, 1, 1);
  for (const [index, part] of stainParts.entries()) {
    transform.position.set(part.x, part.y, part.z);
    transform.rotation.set(0, part.yaw, 0);
    transform.updateMatrix();
    stainMesh.setMatrixAt(index, transform.matrix);
  }
  architecture.add(stainMesh);

  const marks = weatherMarks();
  if (marks) {
    const decal = new THREE.Mesh(
      new THREE.PlaneGeometry(2.32, 0.58),
      new THREE.MeshBasicMaterial({
        map: marks,
        transparent: true,
        depthWrite: false,
        opacity: 0.68,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
      })
    );
    decal.name = 'Faded pavement graffiti';
    decal.position.set(west - 0.295, 0.68, panelStart + 1.61);
    decal.rotation.y = -Math.PI / 2;
    architecture.add(decal);
  }

  const pipeGeometry = new THREE.CylinderGeometry(0.073, 0.073, 1, 8);
  for (const [x, z, h] of [
    [roomX + 0.43, roomZ - 0.53, 0.72],
    [roomX - 0.65, roomZ + 0.42, 0.59],
    [roomX - 2.02, roomZ + 0.89, 0.34],
    [halfWidth - 1.47, halfDepth - 1.76, 0.56],
  ] as const) {
    const pipe = new THREE.Mesh(pipeGeometry, slats);
    pipe.position.set(x, roofY + h * 0.5 + (h > 0.57 ? 1.72 : 0), z);
    pipe.scale.y = h;
    pipe.castShadow = true;
    architecture.add(pipe);
  }
  const dishProfile = Array.from({ length: 8 }, (_, i) => {
    const r = i / 7;
    return new THREE.Vector2(r * 0.53, r * r * 0.215);
  });
  const reflector = new THREE.LatheGeometry(dishProfile, 16);
  const dishFinish = makeMaterial(0xe1dfd1, 0.61);
  dishFinish.side = THREE.DoubleSide;
  for (const [dx, dz, tilt, scale] of [
    [0.43, -0.53, 0.55, 1],
    [-0.65, 0.42, 0.78, 0.82],
  ] as const) {
    const dish = new THREE.Mesh(reflector, dishFinish);
    dish.name = 'Civic School satellite dish';
    dish.position.set(roomX + dx, roofY + 2.34, roomZ + dz);
    dish.rotation.set(tilt, -0.25, -0.36);
    dish.scale.setScalar(scale);
    dish.castShadow = true;
    dish.receiveShadow = true;
    architecture.add(dish);
  }
};
