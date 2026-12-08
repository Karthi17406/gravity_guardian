import { addSurfaceDetail } from './surfaceDetail';
import { addCivicSchoolFacade } from './harborArchitecture';
import { createCoastalTrees } from './coastalTrees';
import * as THREE from 'three';

export type DefenseSite = {
  name: string;
  x: number;
  z: number;
  height: number;
  spillZ: number;
  root: THREE.Group;
  structure?: {
    width: number;
    depth: number;
    upper?: { width: number; depth: number; base: number };
  };
};

export const createMetropolis = (
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer
) => {
  const metro = new THREE.Group();
  scene.add(metro);
  const trees = createCoastalTrees(metro);
  const cube = new THREE.BoxGeometry();
  const simple = new THREE.MeshStandardMaterial({ roughness: 0.83 });
  const glass = new THREE.MeshStandardMaterial({
    roughness: 0.22,
    metalness: 0.24,
    emissive: 0x29496b,
  });
  // Bake a low-resolution skyline probe once. Direct sunlight still provides the moving specular highlight.
  const probeCanvas = document.createElement('canvas');
  probeCanvas.width = 256;
  probeCanvas.height = 128;
  const probeContext = probeCanvas.getContext('2d');
  let reflection: THREE.WebGLRenderTarget | undefined;
  if (probeContext) {
    const horizon = probeContext.createLinearGradient(0, 0, 0, 128);
    horizon.addColorStop(0, '#5a89cd');
    horizon.addColorStop(0.46, '#e0ebec');
    horizon.addColorStop(0.55, '#728c98');
    horizon.addColorStop(1, '#30434b');
    probeContext.fillStyle = horizon;
    probeContext.fillRect(0, 0, 256, 128);
    for (let left = 0; left < 256; left += 7) {
      const height = 3 + 16 * (0.5 + 0.5 * Math.sin(left * 1.47));
      probeContext.fillStyle = left % 3 ? '#667887' : '#516477';
      probeContext.fillRect(left, 67 - height, 5, height);
    }
    const probe = new THREE.CanvasTexture(probeCanvas);
    probe.colorSpace = THREE.SRGBColorSpace;
    const generator = new THREE.PMREMGenerator(renderer);
    reflection = generator.fromEquirectangular(probe);
    generator.dispose();
    probe.dispose();
    glass.envMap = reflection.texture;
  }
  const lamps = new THREE.MeshStandardMaterial({ emissive: 0xffc27d });
  const ink = new THREE.Color();
  const dummy = new THREE.Object3D();
  type Part = [
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
  ];
  const solid: Part[] = [];
  const buildingShells: Part[] = [];
  const brickShells: Part[] = [];
  const roofDecks: Part[] = [];
  const roofFinish = addSurfaceDetail(
    new THREE.MeshStandardMaterial({ color: 0x888985, roughness: 0.92 }),
    'roof'
  );
  const streets: Part[] = [];
  const lights: Part[] = [];
  const obstacles: THREE.Box3[] = [];
  const surfaceParts = new Map<THREE.Box3, THREE.Box3[]>();
  const movingHulls: { box: THREE.Box3; root: THREE.Group }[] = [];

  const boundsForPart = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number
  ) =>
    new THREE.Box3(
      new THREE.Vector3(x - w / 2, y - h / 2, z - d / 2),
      new THREE.Vector3(x + w / 2, y + h / 2, z + d / 2)
    );

  const collider = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number
  ) => {
    const box = boundsForPart(x, y, z, w, h, d);
    obstacles.push(box);
    return box;
  };
  const facadeTiles = new Map<string, Part[]>();
  const facadeGroups: { mesh: THREE.InstancedMesh; center: THREE.Vector3 }[] =
    [];
  const sites: DefenseSite[] = [];
  const signage: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] =
    [];
  const traffic: {
    root: THREE.Group;
    start: number;
    end: number;
    lane: number;
    north: boolean;
    direction: number;
    speed: number;
    phase: number;
  }[] = [];
  const pedestrians: THREE.Group[] = [];
  const signals: THREE.MeshBasicMaterial[] = [];
  let seed = 433;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const mesh = (
    parent: THREE.Group,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number
  ) => {
    const part = new THREE.Mesh(cube, material);
    part.position.set(x, y, z);
    part.scale.set(w, h, d);
    parent.add(part);
    return part;
  };
  const road = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    width: number
  ) => {
    const horizontal = az === bz;
    const length = Math.hypot(bx - ax, bz - az);
    const x = (ax + bx) / 2;
    const z = (az + bz) / 2;
    streets.push([
      x,
      -0.04,
      z,
      horizontal ? length + width : width,
      0.1,
      horizontal ? width : length + width,
      0x374151,
    ]);
    for (const side of [-1, 1]) {
      solid.push([
        x + (horizontal ? 0 : side * (width / 2 + 0.9)),
        -0.02,
        z + (horizontal ? side * (width / 2 + 0.9) : 0),
        horizontal ? length : 1.8,
        0.1,
        horizontal ? 1.8 : length,
        0x9b9d9e,
      ]);
    }
    for (let offset = -length / 2 + 5; offset < length / 2; offset += 9) {
      solid.push([
        x + (horizontal ? offset : 0),
        0.015,
        z + (horizontal ? 0 : offset),
        horizontal ? 3.5 : 0.16,
        0.02,
        horizontal ? 0.16 : 3.5,
        0xffd394,
      ]);
    }
  };
  // The west and north approaches meet the existing market and park loops.
  road(-42, -48, -80, -48, 9);
  road(-80, -48, -80, -78, 9);
  road(45, -68, 45, -78, 9);
  const columns = [-168, -124, -80, -36, 4, 45, 89, 133, 177];
  const rows = [-78, -119, -160, -201, -242, -283];
  for (const x of columns)
    road(x, -78, x, -283, x === -80 || x === 45 ? 13 : 9);
  for (const z of rows) road(-168, z, 177, z, z === -119 ? 16 : 9);
  const mainland: Part = [4, -0.28, -181, 375, 0.18, 224, 0x64796f];
  const [landX, landY, landZ, landWidth, landHeight, landDepth] = mainland;
  const groundBounds = new THREE.Box3().setFromCenterAndSize(
    new THREE.Vector3(landX, landY, landZ),
    new THREE.Vector3(landWidth, landHeight, landDepth)
  );
  solid.push(mainland);
  solid.push([-68, -0.27, -63, 40, 0.17, 34, 0x64796f]);

  const pool = new THREE.MeshStandardMaterial({
    color: 0x547e92,
    roughness: 0.28,
    metalness: 0.28,
  });
  const siteNames = [
    'West Clinic',
    'Market Center',
    'Civic School',
    'North Apartments',
    'Meridian Offices',
    'Park Conservatory',
  ];
  const billboard = (
    parent: THREE.Group,
    label: string,
    x: number,
    y: number,
    z: number,
    width: number
  ) => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const context = canvas.getContext('2d');
    if (!context) return;
    const gradient = context.createLinearGradient(0, 0, 512, 128);
    gradient.addColorStop(0, '#165585');
    gradient.addColorStop(1, '#733d97');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 512, 128);
    context.fillStyle = '#72f3f1';
    context.fillRect(0, 113, 512, 8);
    context.textAlign = 'center';
    context.font = 'bold 41px sans-serif';
    context.fillStyle = '#ffffff';
    context.fillText(label.toUpperCase(), 256, 78, 470);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(width, width / 4),
      new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide })
    );
    board.position.set(x, y, z);
    parent.add(board);
    signage.push(board);
  };

  for (let row = 0; row < rows.length - 1; row += 1) {
    for (let column = 0; column < columns.length - 1; column += 1) {
      const x = (columns[column]! + columns[column + 1]!) / 2;
      const z = (rows[row]! + rows[row + 1]!) / 2;
      solid.push([x, -0.06, z, 30, 0.13, 28, 0xa5ada4]);
      if ((row + column * 2) % 7 === 0) {
        solid.push([x, 0.07, z, 28, 0.14, 25, 0x567f61]);
        mesh(metro, pool, x, 0.17, z, 10, 0.1, 5);
        for (let index = 0; index < 8; index += 1) {
          const treeX = x + ((index % 4) - 1.5) * 7;
          const treeZ = z + (index < 4 ? -8 : 8);
          trees.plant(
            treeX + Math.sin(treeX * 2) * 0.75,
            treeZ + Math.sin(treeX + treeZ) * 1.05,
            0.8 + Math.sin(treeZ * treeX) * 0.14,
            0.14
          );
        }
        continue;
      }

      if ((column + row * 3) % 13 === 10) {
        solid.push([x, 0.04, z, 27, 0.13, 25, 0xad967b]);
        for (let level = 1; level <= 4; level += 1) {
          solid.push([x, level * 3, z, 15, 0.3, 11, 0xb9a695]);
          collider(x, level * 3, z, 15, 0.3, 11);
        }
        for (const dx of [-7, 7])
          for (const dz of [-5, 5]) {
            solid.push([x + dx, 6, z + dz, 0.55, 12, 0.55, 0xcd914d]);
            collider(x + dx, 6, z + dz, 0.55, 12, 0.55);
          }
        solid.push(
          [x - 10, 11, z, 0.5, 22, 0.5, 0xeaa429],
          [x - 3, 22, z, 17, 0.5, 0.5, 0xeaa429]
        );
        collider(x - 10, 11, z, 0.5, 22, 0.5);
        collider(x - 3, 22, z, 17, 0.5, 0.5);
        continue;
      }

      for (const offset of [-7, 7]) {
        const center = column >= 2 && column <= 5;
        const tower = (row + column) % 3 !== 0 && center;
        const h = tower ? 16 + random() * 38 : 5 + random() * 13;
        const w = 8 + random() * 3;
        const d = 12 + random() * 5;
        const bx = x + offset;
        const shell = collider(
          bx,
          (h + 0.52) / 2,
          z,
          w + 0.55,
          h + 0.52,
          d + 0.55
        );
        const color = tower
          ? [0x3d596d, 0x426f86, 0x365668][column % 3]!
          : [0xbc9784, 0xa6adba, 0xd0ba9f][(column + row) % 3]!;
        const site = row === 0 && column >= 1 && column <= 6 && offset === -7;
        if (site) {
          const root = new THREE.Group();
          const name = siteNames[column - 1]!;
          root.name = name;
          root.position.set(bx, 0, z);
          metro.add(root);
          movingHulls.push({ box: shell, root });

          if (name === 'Civic School') {
            addCivicSchoolFacade(root, { width: w, depth: d, height: h }, cube);
            surfaceParts.set(shell, [
              boundsForPart(bx, h / 2, z, w, h, d),
              boundsForPart(bx, h + 0.25, z, w + 0.5, 0.5, d + 0.5),
            ]);
          } else {
            const wall = new THREE.Mesh(
              new THREE.BoxGeometry(w, h, d),
              addSurfaceDetail(
                new THREE.MeshStandardMaterial({ color, roughness: 0.76 }),
                tower ? 'facade' : 'brick'
              )
            );
            wall.position.y = h / 2;
            wall.castShadow = wall.receiveShadow = true;
            const cap = new THREE.Mesh(
              new THREE.BoxGeometry(w + 0.5, 0.5, d + 0.5),
              roofFinish
            );
            cap.position.y = h + 0.25;
            cap.receiveShadow = true;
            root.add(wall, cap);
            for (let y = 3; y < h - 0.5; y += 3)
              mesh(root, glass, 0, y, 0, w + 0.08, 1.2, d + 0.08);
          }
          billboard(root, name, 0, 2.65, d / 2 + 0.15, w);
          sites.push({
            root,
            x: bx,
            z,
            height: h,
            name,
            spillZ: rows[0]!,
            structure: { width: w, depth: d },
          });
          continue;
        }

        const masonry: Part[] = [
          [bx, h / 2, z, w, h, d, color],
          [bx, h + 0.26, z, w + 0.55, 0.52, d + 0.55, 0xa3b1b7],
        ];
        (tower ? buildingShells : brickShells).push(masonry[0]!);
        roofDecks.push(masonry[1]!);
        const firstTrim = solid.length;
        const firstLight = lights.length;
        if (tower && row < 3 && (row + column) % 3 === 1) {
          solid.push([bx, h + 2.9, z, w * 0.68, 5.2, d * 0.63, color]);
          solid.push([bx, h + 5.6, z, w * 0.7, 0.35, d * 0.66, 0x9baeb9]);
          collider(bx, h + 2.9, z, w * 0.7, 5.8, d * 0.66);
        }
        collider(bx + 1, h + 0.95, z - 2.5, w * 0.48, 0.9, d * 0.31);
        solid.push([
          bx + 1,
          h + 0.95,
          z - 2.5,
          w * 0.48,
          0.9,
          d * 0.31,
          0x72808b,
        ]);
        if ((row + column) % 2 === 0) {
          solid.push([bx, h + 0.6, z + 3, w * 0.8, 0.3, 4.1, 0x47785c]);
          for (const dx of [-2.6, 0, 2.6])
            solid.push([bx + dx, h + 1.15, z + 3, 0.75, 1.05, 0.8, 0x6aa772]);
        } else if (tower) {
          solid.push([bx, h + 2, z - 2, 0.16, 3.6, 0.16, 0xaab1ab]);
          lights.push([bx, h + 3.8, z - 2, 0.3, 0.3, 0.3, 0xc44f78]);
        }
        const entryZ = z + d / 2;
        solid.push(
          [bx, 1, entryZ + 0.1, 2.8, 2, 0.4, 0x293944],
          [bx, 2.47, entryZ + 0.64, 3.5, 0.18, 1.36, 0x899ba0],
          [bx, 0.12, entryZ + 0.58, 3.25, 0.24, 1, 0xb1b5ad],
          [bx, 1.11, entryZ + 0.32, 0.062, 2.03, 0.07, 0x9dacab]
        );
        lights.push([bx, 2.25, z + d / 2 + 0.35, 3.4, 0.15, 0.45, 0xffc884]);
        const tileKey = `${Math.floor(column / 2)}:${row}`;
        const windows = facadeTiles.get(tileKey) ?? [];
        facadeTiles.set(tileKey, windows);
        const firstWindow = windows.length;
        if (tower && row < 3) {
          for (const offset of [-0.33, -0.16, 0, 0.16, 0.33]) {
            solid.push(
              [
                bx + w * offset,
                h / 2,
                z + d / 2 + 0.032,
                0.064,
                h - 1.2,
                0.072,
                0x9fb9c6,
              ],
              [
                bx + w * offset,
                h / 2,
                z - d / 2 - 0.032,
                0.064,
                h - 1.2,
                0.072,
                0x829daa,
              ]
            );
          }
        }
        for (let y = 3.2; y < h - 0.55; y += row >= 3 ? 4.8 : 2.8) {
          // Individual panes expose the structural piers between windows.
          for (const side of [-1, 1]) {
            const columns = tower ? 5 : 4;
            for (let index = 0; index < columns; index++) {
              const drift = ((index + 0.5) / columns - 0.5) * w;
              const shade =
                (index + row + column) % 4 === 0
                  ? 0x597c90
                  : tower
                    ? 0x78a6c0
                    : 0x537689;
              windows.push([
                bx + drift,
                y,
                z + side * (d / 2 + 0.025),
                w / columns - 0.14,
                1.52,
                0.065,
                shade,
              ]);
            }
            const sideColumns = tower ? 5 : 3;
            for (let index = 0; index < sideColumns; index++) {
              const drift = ((index + 0.5) / sideColumns - 0.5) * d;
              windows.push([
                bx + side * (w / 2 + 0.025),
                y,
                z + drift,
                0.065,
                1.52,
                d / sideColumns - 0.2,
                0x64889d,
              ]);
            }
          }
          if (row < 3)
            for (const dx of [-2.8, 0, 2.8]) {
              if (random() > 0.69)
                lights.push([
                  bx + dx,
                  y,
                  z + d / 2 + 0.04,
                  1.1,
                  1.05,
                  0.04,
                  0xe2a970,
                ]);
            }
          if (!tower && row < 3)
            solid.push([
              bx,
              y - 0.8,
              z + d / 2 + 0.25,
              w * 0.72,
              0.2,
              0.75,
              0xccbab0,
            ]);
        }
        surfaceParts.set(
          shell,
          [
            ...masonry,
            ...solid.slice(firstTrim),
            ...windows.slice(firstWindow),
            ...lights.slice(firstLight),
          ].map(([x, y, z, w, h, d]) => boundsForPart(x, y, z, w, h, d))
        );
      }
    }
  }

  obstacles.push(
    new THREE.Box3(
      new THREE.Vector3(-171, 4.8, -129),
      new THREE.Vector3(179, 6.4, -122)
    )
  );

  // Elevated bypass with supports and a moving traffic lane.
  solid.push([4, 5.2, -125.5, 348, 0.65, 7, 0x535d68]);
  for (const z of [-129, -122])
    solid.push([4, 5.9, z, 348, 0.62, 0.28, 0xabaaa4]);
  for (const x of columns)
    solid.push([x + 6, 2.5, -125.5, 1.1, 5, 1.1, 0x82888b]);

  for (const x of columns)
    for (const z of rows) {
      solid.push([x + 7, 2.05, z + 7, 0.15, 4.1, 0.15, 0x444d58]);
      solid.push([x + 6.4, 3.9, z + 7, 1.35, 0.15, 0.16, 0x444d58]);
      lights.push([x + 5.85, 3.82, z + 7, 0.45, 0.16, 0.4, 0xf4d391]);
      if (z < -162) continue;
      const signal = new THREE.MeshBasicMaterial({ color: 0x67e3a7 });
      mesh(metro, signal, x - 7, 2.6, z + 7, 0.32, 0.45, 0.32);
      signals.push(signal);
      solid.push([x - 7, 1.3, z + 7, 0.13, 2.6, 0.13, 0x353e47]);
    }
  billboard(metro, 'Harbor Ferry', -70, 3.7, -86.5, 9);
  billboard(metro, 'Night Market', 22, 3.7, -86.5, 9);
  for (const x of [-70, 22])
    solid.push([x, 1.8, -86.55, 0.3, 3.6, 0.3, 0x415462]);
  for (const x of [-99, -55, 24, 65]) {
    solid.push(
      [x, 1.3, -84, 4.5, 0.12, 1.6, 0x5a8195],
      [x, 0.6, -84.6, 4.5, 1.2, 0.16, 0x658a9d]
    );
    for (const dx of [-1.9, 1.9])
      solid.push([x + dx, 0.65, -84, 0.12, 1.3, 0.12, 0x444d58]);
    for (let mark = 0; mark < 5; mark += 1)
      solid.push([x + mark - 2, 0.023, -86, 0.08, 0.022, 3, 0xe3dbd0]);
  }

  // Parking lay-bys use the city batch for paint, wheel stops, and parked cars.
  for (const x of [-145, -61, 107]) {
    solid.push([x, 0.025, -87.8, 16, 0.09, 5.2, 0x434b52]);
    for (let stall = 0; stall < 6; stall += 1) {
      const left = x - 7 + stall * 2.7;
      solid.push([left, 0.082, -87.8, 0.09, 0.015, 4.6, 0xe8e3d3]);
      if (stall % 2 === 0) {
        const color =
          stall === 0 ? 0x2d627c : stall === 2 ? 0x9b5645 : 0xc1c7c7;
        solid.push(
          [left + 1.3, 0.4, -87.6, 1.52, 0.55, 3.6, color],
          [left + 1.3, 0.81, -87.75, 1.36, 0.48, 1.95, 0x344758]
        );
        for (const side of [-1, 1]) {
          solid.push([
            left + 1.3 + side * 0.54,
            0.47,
            -85.81,
            0.22,
            0.14,
            0.06,
            0xf7e2b3,
          ]);
        }
      }
    }
  }

  const batch = (parts: Part[], material: THREE.Material, shadows: boolean) => {
    const instances = new THREE.InstancedMesh(cube, material, parts.length);
    parts.forEach(([x, y, z, w, h, d, color], index) => {
      dummy.position.set(x, y, z);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      instances.setMatrixAt(index, dummy.matrix);
      instances.setColorAt(index, ink.setHex(color));
    });
    instances.receiveShadow = shadows;
    metro.add(instances);
    return instances;
  };
  batch(solid, simple, true);
  batch(
    streets,
    addSurfaceDetail(
      new THREE.MeshStandardMaterial({ roughness: 0.92 }),
      'asphalt'
    ),
    true
  );
  batch(
    buildingShells,
    addSurfaceDetail(
      new THREE.MeshStandardMaterial({ roughness: 0.83 }),
      'facade'
    ),
    true
  ).castShadow = true;
  batch(
    brickShells,
    addSurfaceDetail(
      new THREE.MeshStandardMaterial({ roughness: 0.86 }),
      'brick'
    ),
    true
  ).castShadow = true;
  batch(roofDecks, roofFinish, true).castShadow = true;
  for (const parts of facadeTiles.values()) {
    if (!parts.length) continue;
    const instances = batch(parts, glass, false);
    instances.computeBoundingSphere();
    if (instances.boundingSphere)
      facadeGroups.push({
        mesh: instances,
        center: instances.boundingSphere.center,
      });
  }
  batch(lights, lamps, false);

  const windscreen = new THREE.MeshStandardMaterial({
    color: 0x31495d,
    roughness: 0.28,
  });
  const carMaterials = [0xd45a62, 0xd7e3e4, 0x5894b9, 0xe5a955].map(
    (color) => new THREE.MeshStandardMaterial({ color })
  );
  for (let index = 0; index < 26; index += 1) {
    const root = new THREE.Group();
    root.name = 'Metropolis traffic';
    const elevated = index < 4;
    const north = !elevated && index % 3 === 0;
    metro.add(root);
    mesh(
      root,
      carMaterials[index % carMaterials.length]!,
      0,
      0.43,
      0,
      1.45,
      0.55,
      3.1
    );
    mesh(root, windscreen, 0, 0.84, 0.1, 1.26, 0.4, 1.45);
    const direction = index % 2 ? -1 : 1;
    root.rotation.y = Math.atan2(north ? 0 : direction, north ? direction : 0);
    for (const side of [-1, 1])
      mesh(root, lamps, side * 0.48, 0.46, 1.56, 0.23, 0.12, 0.06);
    root.position.y = elevated ? 5.55 : 0;
    traffic.push({
      root,
      north,
      direction,
      start: north ? -278 : -164,
      end: north ? -80 : 171,
      lane: elevated
        ? -125.5 + 1.5 * direction
        : north
          ? columns[index % columns.length]! - 2 * direction
          : rows[index % rows.length]! + 2 * direction,
      speed: 7 + random() * 7,
      phase: random(),
    });
  }
  const skin = new THREE.MeshStandardMaterial({ color: 0xbc8f71 });
  for (let index = 0; index < 18; index += 1) {
    const root = new THREE.Group();
    mesh(root, carMaterials[index % 4]!, 0, 0.83, 0, 0.34, 0.55, 0.22);
    mesh(root, skin, 0, 1.19, 0, 0.21, 0.23, 0.2);
    for (const side of [-1, 1])
      mesh(root, windscreen, side * 0.09, 0.32, 0, 0.1, 0.52, 0.12);
    pedestrians.push(root);
    metro.add(root);
  }

  const swayTrees = trees.finish();
  return {
    sites,
    obstacles,
    surfaceParts,
    movingHulls,
    groundBounds,
    dispose() {
      reflection?.dispose();
    },
    update(
      time: number,
      night: number,
      detail: boolean,
      cameraPosition: THREE.Vector3,
      hole?: THREE.Vector3
    ) {
      const facadeDistance = detail ? 270 : 150;
      for (const facade of facadeGroups) {
        facade.mesh.visible =
          facade.center.distanceToSquared(cameraPosition) < facadeDistance ** 2;
      }
      glass.envMapIntensity = 0.23 + (1 - night) * 0.68;
      glass.emissiveIntensity = 0.25 + night * 0.8;
      lamps.emissiveIntensity =
        0.08 + night * (0.75 + Math.sin(time * 8) * 0.035);
      signage.forEach((board, index) =>
        board.material.color.setHSL(
          0.57 + 0.08 * Math.sin(time * 0.62 + index),
          0.43,
          0.72
        )
      );
      signals.forEach((signal, index) => {
        const phase = (time + index * 2.3) % 18;
        signal.color.setHex(
          phase < 8 ? 0x62ef9d : phase < 10 ? 0xffc455 : 0xff5663
        );
      });
      traffic.forEach(
        ({ root, start, end, lane, north, speed, phase, direction }) => {
          const distance =
            (time * speed + phase * (end - start)) % (end - start);
          const position = direction > 0 ? start + distance : end - distance;
          root.position.x = north ? lane : position;
          root.position.z = north ? position : lane;
        }
      );
      pedestrians.forEach((person, index) => {
        person.visible = detail;
        if (!detail) return;
        const distance = (time * 1.23 + index * 13) % 340;
        person.position.set(
          index % 2 ? -166 + distance : 174 - distance,
          Math.abs(Math.sin(time * 8 + index)) * 0.06,
          -84.1 - (index % 3) * 41
        );
        person.rotation.y = index % 2 ? Math.PI / 2 : -Math.PI / 2;
        const gait = Math.sin(time * 8 + index) * 0.52;
        person.children[2]!.rotation.x = gait;
        person.children[3]!.rotation.x = -gait;
      });
      swayTrees(time, hole);
    },
  };
};
