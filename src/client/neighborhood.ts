import { cleanersRoute, roadDebris, SCORE_BOOST } from '../shared/cityCleaner';
import type { DailyChallenge, DailyEvidence } from '../shared/dailyChallenge';
import { standardDebris, STANDARD_START } from '../shared/standardGame';
import type { ScoreEvent } from '../shared/player';
import { splitStructureBounds } from './buildingDestruction';
import { addSurfaceDetail } from './surfaceDetail';
import * as THREE from 'three';
import { createCoastalTrees } from './coastalTrees';
import { addHarborIslands } from './harborIslands';
import { createWaterfront } from './waterfront';
import { createCityAtmosphere } from './cityAtmosphere';
import { createCoastalLandscape } from './coastalLandscape';
import { createCityCamera } from './cityCamera';
import { addCityContactShadows } from './contactShadows';
import { createGuardianVisual, positionGuardianVisual } from './guardianVisual';
import { createGuardianMotion, type MovementMode } from './guardianMotion';
import {
  createCityDefense,
  type DefenseMessage,
  type DefenseProgress,
} from './cityDefense';
import { createWallHint } from './wallHint';
import { createCityEffects, type ImpactForecast } from './cityEffects';
import { createPredictionMap } from './predictionMap';
import { createMetropolis } from './metropolis';
import { CLEANUP_SECONDS, createMission } from './mission';
import {
  createMissionAudio,
  type AudioSettings,
  type UiCue,
} from './missionAudio';
import {
  chaosTimeline,
  cleanupPercent,
  extraMode,
  type GameMode,
  type ChaosEvent,
} from './gameModes';

type Point = { x: number; z: number };
type CollectibleKind =
  | 'paper'
  | 'bottle'
  | 'can'
  | 'box'
  | 'metal'
  | 'bag'
  | 'carton'
  | 'toxic'
  | 'rubble'
  | 'smog';
type Collectible = {
  id: number | undefined;
  pickup: { x: number; y: number; z: number } | undefined;
  root: THREE.Group;
  position: Point;
  home: Point;
  radius: number;
  growth: number;
  absorbing: boolean;
  elapsed: number;
  startPosition: THREE.Vector3;
};
export type NeighborhoodProgress = DefenseProgress &
  ReturnType<ReturnType<typeof createMission>['progress']> & {
    mode: MovementMode;
    altitude: number;
    duration: number;
    impactSeconds: number | null;
    cleanup?: { percent: number; total: number };
    buildings?: { name: string; health: number }[];
    chaosEvent?: string | null;
    boosts: { label: string; seconds: number }[];
  };

export type GameplayGuidanceAction = 'move' | 'trash' | 'defend';
export type GameplayGuidanceTarget = 'waste' | 'asteroid' | null;

const facadeParts = new WeakMap<THREE.Object3D, THREE.Object3D[]>();

const ROAD_WIDTH = 8;

const makeMaterial = (color: number, roughness = 0.85) =>
  new THREE.MeshStandardMaterial({ color, roughness });

const box = (
  parent: THREE.Group,
  position: [number, number, number],
  size: [number, number, number],
  material: THREE.Material
) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.position.set(...position);
  if (size[0] >= 3 && size[1] >= 2 && size[2] >= 3)
    mesh.name = 'Building collision hull';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
};

const groundPlane = (
  parent: THREE.Group,
  position: [number, number, number],
  size: [number, number],
  material: THREE.Material
) => {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(...size), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(...position);
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
};

const addRoadLine = (
  group: THREE.Group,
  x: number,
  z: number,
  width: number,
  depth: number,
  material: THREE.Material
) => groundPlane(group, [x, 0.105, z], [width, depth], material);

const addBuilding = (
  group: THREE.Group,
  {
    x,
    z,
    width,
    depth,
    height,
    color,
    floors,
    hospital = false,
  }: {
    x: number;
    z: number;
    width: number;
    depth: number;
    height: number;
    color: number;
    floors: number;
    hospital?: boolean;
  }
) => {
  const firstPart = group.children.length;
  const wall = addSurfaceDetail(
    makeMaterial(color),
    hospital ? 'plaster' : 'brick'
  );
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x3e525c,
    roughness: 0.23,
    metalness: 0.18,
    clearcoat: 0.7,
    clearcoatRoughness: 0.21,
  });
  const sash = makeMaterial(0xe6d6bd);
  // Use one exterior hull so wall climbing and roof placement both clear the cap.
  const shell = new THREE.Group();
  shell.name = 'Building collision hull';
  group.add(shell);
  box(shell, [x, height / 2, z], [width, height, depth], wall).name = '';
  box(
    shell,
    [x, height + 0.18, z],
    [width + 0.5, 0.38, depth + 0.5],
    addSurfaceDetail(makeMaterial(0x797772), 'roof')
  );
  box(
    group,
    [x, 0.4, z - depth / 2 - 0.08],
    [width + 0.12, 0.24, 0.22],
    makeMaterial(0x5d5147)
  );

  type WindowPart = [number, number, number, number, number, number];
  const frames: WindowPart[] = [];
  const panes: WindowPart[] = [];
  const sills: WindowPart[] = [];
  const geometry = new THREE.BoxGeometry();
  const transform = new THREE.Object3D();
  for (const side of [-1, 1]) {
    for (const lengthwise of [false, true]) {
      const span = lengthwise ? depth : width;
      const count = Math.max(2, Math.floor(span / 2.4));
      for (let floor = 0; floor < floors; floor++) {
        const y = 1.7 + floor * ((height - 2.45) / Math.max(1, floors - 1));
        for (let column = 0; column < count; column++) {
          const rhythm = Math.sin(
            (column + 1) * (x + side * 0.7) + z + floor * 0.44
          );
          const axis =
            ((column + 0.5) * span) / count -
            span / 2 +
            (hospital ? 0 : rhythm * 0.18);
          const face = (lengthwise ? width : depth) / 2;
          const add = (
            set: WindowPart[],
            offset: number,
            vertical: number,
            w: number,
            h: number,
            thickness: number
          ) => {
            set.push(
              lengthwise
                ? [
                    x + side * (face + offset),
                    y + vertical,
                    z + axis,
                    thickness,
                    h,
                    w,
                  ]
                : [
                    x + axis,
                    y + vertical,
                    z + side * (face + offset),
                    w,
                    h,
                    thickness,
                  ]
            );
          };
          add(frames, 0.04, 0, 1.26, 1.42, 0.1);
          add(panes, 0.095, 0, 1.08, 1.22, 0.035);
          add(frames, 0.122, 0, 0.055, 1.22, 0.025);
          add(sills, 0.12, -0.72, 1.38, 0.12, 0.27);
        }
      }
    }
  }
  for (const [parts, material] of [
    [frames, makeMaterial(hospital ? 0x2e4147 : 0x594d40)],
    [panes, glass],
    [sills, sash],
  ] satisfies [WindowPart[], THREE.Material][]) {
    const details = new THREE.InstancedMesh(geometry, material, parts.length);
    parts.forEach(([px, py, pz, w, h, d], index) => {
      transform.position.set(px, py, pz);
      transform.scale.set(w, h, d);
      transform.updateMatrix();
      details.setMatrixAt(index, transform.matrix);
    });
    details.receiveShadow = true;
    group.add(details);
  }

  if (!hospital) {
    const roofColor = makeMaterial(0x685c50);
    for (const side of [-1, 1]) {
      box(
        group,
        [x, height + 0.44, z + side * (depth / 2 - 0.05)],
        [width, 0.14, 0.13],
        roofColor
      );
      box(
        group,
        [x + side * (width / 2 - 0.05), height + 0.44, z],
        [0.13, 0.14, depth],
        roofColor
      );
    }
    const caseMaterial = addSurfaceDetail(makeMaterial(0x7e8b8c), 'facade');
    const unitX = x + width * 0.2;
    const unitZ = z - depth * 0.21;
    box(
      group,
      [unitX, height + 0.66, unitZ],
      [1.32, 0.56, 0.83],
      caseMaterial
    ).name = 'Building collision hull';
    const grille = makeMaterial(0x414d50);
    for (let slat = -2; slat <= 2; slat++) {
      box(
        group,
        [unitX + slat * 0.19, height + 0.954, unitZ],
        [0.052, 0.02, 0.58],
        grille
      ).castShadow = false;
    }
  }

  if (!hospital) {
    for (let floor = 0; floor < floors; floor += 1) {
      const brickY = 0.6 + floor * (height / floors);
      box(group, [x, brickY, z - depth / 2 - 0.04], [width, 0.045, 0.07], sash);
    }
  }
  facadeParts.set(
    shell,
    group.children
      .slice(firstPart)
      .flatMap((part) => (part === shell ? shell.children : [part]))
  );
  if (!hospital) {
    const vents = new THREE.Group();
    group.add(vents);
    const ventCount = 1 + (Math.abs(x + z) % 2);
    const casing = makeMaterial(0x9a9c94);
    for (let i = 0; i < ventCount; i++) {
      box(
        vents,
        [x - width * 0.21 + i * 0.89, height + 0.54, z + depth * 0.26],
        [0.57, 0.32, 0.42],
        casing
      );
    }
  }
  return shell;
};

const addHospital = (group: THREE.Group) => {
  const white = makeMaterial(0xf0eee4);
  const red = makeMaterial(0xc95045);
  const glass = makeMaterial(0xa6c9d0, 0.28);
  const shell = addBuilding(group, {
    x: -10,
    z: -13,
    width: 8,
    depth: 10,
    height: 7,
    color: 0xe9e6da,
    floors: 2,
    hospital: true,
  });
  const firstDetail = group.children.length;
  box(group, [-10, 8.05, -13], [7, 2.2, 6], white);
  box(group, [-10, 8.1, -9.93], [2.4, 0.45, 0.18], red);
  box(group, [-10, 8.1, -9.91], [0.45, 1.9, 0.18], red);
  box(group, [-10, 2.25, -18.14], [4.1, 3.2, 0.2], glass);
  box(group, [-10, 0.55, -18.3], [4.5, 0.25, 0.55], makeMaterial(0xaaa79c));
  box(group, [-10, 4.1, -18.3], [4.5, 0.18, 0.55], makeMaterial(0xaaa79c));

  const sign = makeMaterial(0xf9f6ec);
  box(group, [-10, 4.65, -18.34], [4.8, 0.85, 0.2], sign);
  box(group, [-10, 4.65, -18.48], [0.28, 0.55, 0.1], red);
  box(group, [-10, 4.65, -18.48], [0.68, 0.2, 0.1], red);
  facadeParts.get(shell)?.push(...group.children.slice(firstDetail));
};

const addCafe = (group: THREE.Group) => {
  const shell = addBuilding(group, {
    x: 7,
    z: -13,
    width: 10,
    depth: 8,
    height: 5.4,
    color: 0xd9a77d,
    floors: 1,
  });
  const firstDetail = group.children.length;
  const cream = makeMaterial(0xffedcf);
  const red = makeMaterial(0xb54e3e);
  box(group, [7, 2.45, -17.14], [4.2, 2.8, 0.18], makeMaterial(0x87a9ac, 0.35));
  const canopy = box(group, [7, 4.15, -17.6], [6.4, 0.16, 1.15], cream);
  canopy.rotation.x = -0.1;
  canopy.name = 'Building collision hull';
  for (let stripe = 0; stripe < 8; stripe += 1) {
    const stripeX = 3.9 + stripe * 0.88;
    box(group, [stripeX, 4.25, -17.65], [0.45, 0.16, 1.13], red).rotation.x =
      -0.1;
    box(
      group,
      [stripeX, 3.89, -18.15],
      [0.45, 0.65, 0.14],
      stripe % 2 === 0 ? red : cream
    );
  }
  box(group, [7, 5.15, -17.2], [6.8, 0.55, 0.22], makeMaterial(0xf3ddbd));
  facadeParts.get(shell)?.push(...group.children.slice(firstDetail));
};

const addCar = (group: THREE.Group, x: number, z: number) => {
  const vehicle = new THREE.Group();
  vehicle.position.set(x, 0.68, z);
  box(vehicle, [0, 0, 0], [3.7, 1.05, 1.7], makeMaterial(0xf2eee3));
  box(vehicle, [0.2, 0.75, 0], [1.9, 0.7, 1.5], makeMaterial(0xdce9e9, 0.35));
  box(vehicle, [0, 0.2, -0.88], [3.1, 0.25, 0.08], makeMaterial(0xc94b40));
  box(vehicle, [0, 0.2, 0.88], [3.1, 0.25, 0.08], makeMaterial(0xc94b40));
  const wheel = makeMaterial(0x282729);
  for (const wheelX of [-1.2, 1.2]) {
    for (const wheelZ of [-0.88, 0.88]) {
      const tire = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.42, 0.22, 12),
        wheel
      );
      tire.rotation.x = Math.PI / 2;
      tire.position.set(wheelX, -0.42, wheelZ);
      vehicle.add(tire);
    }
  }
  group.add(vehicle);
};

const addDeliveryVan = (
  group: THREE.Group,
  x: number,
  z: number,
  color: number
) => {
  const van = new THREE.Group();
  van.position.set(x, 0.72, z);
  box(van, [0, 0, 0], [3.7, 1.35, 1.7], makeMaterial(color));
  box(van, [1.05, 0.9, 0], [1.3, 0.9, 1.55], makeMaterial(0xb9cdd0, 0.35));
  box(van, [-0.75, 0.1, -0.87], [1.2, 0.65, 0.08], makeMaterial(0xf1dfbc));
  const tire = makeMaterial(0x282729);
  for (const wheelX of [-1.15, 1.15]) {
    for (const wheelZ of [-0.88, 0.88]) {
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.4, 0.4, 0.22, 12),
        tire
      );
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(wheelX, -0.46, wheelZ);
      van.add(wheel);
    }
  }
  group.add(van);
};

const addMarketShop = (
  group: THREE.Group,
  x: number,
  z: number,
  color: number,
  awningColor: number
) => {
  const shell = addBuilding(group, {
    x,
    z,
    width: 7,
    depth: 6,
    height: 5.5,
    color,
    floors: 1,
  });
  const firstDetail = group.children.length;
  const awning = makeMaterial(0xffe6c6);
  const stripe = makeMaterial(awningColor);
  box(group, [x, 3.8, z - 3.45], [5.4, 0.16, 1.05], awning).rotation.x = -0.1;
  for (let index = 0; index < 6; index += 1) {
    const stripeX = x - 2.25 + index * 0.9;
    box(group, [stripeX, 3.9, z - 3.5], [0.42, 0.16, 1.03], stripe).rotation.x =
      -0.1;
    box(
      group,
      [stripeX, 3.57, z - 3.96],
      [0.42, 0.5, 0.12],
      index % 2 === 0 ? stripe : awning
    );
  }
  box(
    group,
    [x, 2.3, z - 3.12],
    [3.2, 2.4, 0.14],
    makeMaterial(0x8db0ad, 0.32)
  );
  facadeParts.get(shell)?.push(...group.children.slice(firstDetail));
};

const addDirectionSign = (
  group: THREE.Group,
  x: number,
  z: number,
  label: string
) => {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create a direction sign texture.');
  context.fillStyle = '#29443e';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = '#f1d8a6';
  context.lineWidth = 8;
  context.strokeRect(5, 5, canvas.width - 10, canvas.height - 10);
  context.fillStyle = '#fff4da';
  context.font = 'bold 46px system-ui, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(
    label,
    canvas.width / 2,
    canvas.height / 2,
    canvas.width - 34
  );
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 1.08),
    new THREE.MeshBasicMaterial({ map: texture })
  );
  board.position.set(x, 3.1, z);
  group.add(board);
  box(group, [x, 1.55, z], [0.16, 3.1, 0.16], makeMaterial(0x594b3d));
};

const addLighthouse = (group: THREE.Group, x: number, z: number) => {
  const white = makeMaterial(0xf3ead5);
  const red = makeMaterial(0xc95a4b);
  const tower = new THREE.Mesh(
    new THREE.CylinderGeometry(1.25, 2.15, 23, 16),
    white
  );
  tower.position.set(x, 11.7, z);
  tower.name = 'Building collision hull';
  tower.castShadow = true;
  tower.receiveShadow = true;
  group.add(tower);
  for (const y of [6.8, 15.2]) {
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(1.65, 1.85, 1.25, 16),
      red
    );
    band.position.set(x, y, z);
    band.castShadow = true;
    group.add(band);
  }
  box(group, [x, 23.8, z], [4.5, 0.5, 4.5], makeMaterial(0x564f45));
  const lantern = new THREE.Mesh(
    new THREE.CylinderGeometry(1.65, 1.65, 2.7, 12),
    new THREE.MeshStandardMaterial({
      color: 0xffe9ad,
      emissive: 0xffb932,
      emissiveIntensity: 1.7,
      transparent: true,
      opacity: 0.84,
    })
  );
  lantern.position.set(x, 25.25, z);
  group.add(lantern);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(2.1, 1.7, 12), red);
  cap.position.set(x, 27.45, z);
  cap.castShadow = true;
  group.add(cap);
  const beacon = new THREE.PointLight(0xffd77b, 18, 38, 2);
  beacon.position.set(x, 25.4, z);
  group.add(beacon);
  box(group, [x, 0.35, z], [7, 0.7, 7], makeMaterial(0x867b65));
};

const addFishingBoat = (
  group: THREE.Group,
  x: number,
  z: number,
  color: number,
  scale = 1
) => {
  const boat = new THREE.Group();
  boat.position.set(x, -0.02, z);
  const hull = new THREE.Mesh(
    new THREE.ConeGeometry(1.2 * scale, 4.8 * scale, 5),
    makeMaterial(color)
  );
  hull.rotation.z = Math.PI / 2;
  hull.position.y = 0.45 * scale;
  hull.castShadow = true;
  boat.add(hull);
  box(
    boat,
    [0, 1.05 * scale, 0],
    [1.5 * scale, 1.15 * scale, 1.7 * scale],
    makeMaterial(0xf2e5c7)
  );
  box(
    boat,
    [0.05, 2.5 * scale, 0],
    [0.13, 3.2 * scale, 0.13],
    makeMaterial(0x5c4937)
  );
  const sail = new THREE.Mesh(
    new THREE.ConeGeometry(1.25 * scale, 2.2 * scale, 3),
    makeMaterial(0xf2e1b5)
  );
  sail.rotation.z = Math.PI / 2;
  sail.position.set(0.1, 2.65 * scale, -0.5 * scale);
  boat.add(sail);
  group.add(boat);
};

const addSeawall = (group: THREE.Group) => {
  const stone = addSurfaceDetail(makeMaterial(0xbab5a8), 'facade');
  const capstone = makeMaterial(0xd6d0c0);
  box(group, [3, 0.6, 6.4], [58, 1.2, 0.65], stone);
  box(group, [3, 1.27, 6.4], [58.5, 0.18, 0.95], capstone);
  for (let x = -25; x <= 31; x += 3.5) {
    box(group, [x, 1.85, 6.4], [0.45, 1.1, 0.8], stone);
  }
  box(group, [3, 2.35, 6.4], [58, 0.2, 0.9], capstone);
};

const addStreet = (
  group: THREE.Group,
  x: number,
  z: number,
  width: number,
  depth: number,
  color: THREE.Material
) => {
  groundPlane(group, [x, 0.035, z], [width, depth], color).name =
    'Playable road';
};

const addCurvedRoad = (
  group: THREE.Group,
  points: Point[],
  width: number,
  material: THREE.Material,
  closed = false
) => {
  const curve = new THREE.CatmullRomCurve3(
    points.map(({ x, z }) => new THREE.Vector3(x, 0.04, z)),
    closed,
    'centripetal'
  );
  const samples = curve.getPoints(Math.max(48, points.length * 18));
  const vertices: number[] = [];
  const indices: number[] = [];

  samples.forEach((point, index) => {
    const previous = samples[Math.max(0, index - 1)];
    const next = samples[Math.min(samples.length - 1, index + 1)];
    if (!previous || !next) return;
    const tangentX = next.x - previous.x;
    const tangentZ = next.z - previous.z;
    const length = Math.hypot(tangentX, tangentZ) || 1;
    const offsetX = (-tangentZ / length) * (width / 2);
    const offsetZ = (tangentX / length) * (width / 2);
    vertices.push(
      point.x + offsetX,
      0.04,
      point.z + offsetZ,
      point.x - offsetX,
      0.04,
      point.z - offsetZ
    );
    if (index > 0) {
      const current = index * 2;
      const previousPair = current - 2;
      indices.push(
        previousPair,
        current,
        previousPair + 1,
        previousPair + 1,
        current,
        current + 1
      );
    }
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(vertices, 3)
  );
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const road = new THREE.Mesh(geometry, material);
  road.receiveShadow = true;
  road.name = 'Playable road';
  group.add(road);
};

const addCrosswalk = (
  group: THREE.Group,
  axis: 'x' | 'z',
  centerX: number,
  centerZ: number,
  material: THREE.Material
) => {
  for (let stripe = 0; stripe < 7; stripe += 1) {
    const offset = (stripe - 3) * 0.78;
    if (axis === 'x') {
      addRoadLine(group, centerX + offset, centerZ, 0.42, 5.8, material);
    } else {
      addRoadLine(group, centerX, centerZ + offset, 5.8, 0.42, material);
    }
  }
};

const addCity = (
  scene: THREE.Scene,
  atmosphere: ReturnType<typeof createCityAtmosphere>
) => {
  const city = new THREE.Group();
  scene.add(city);
  const trees = createCoastalTrees(city);

  const grass = addSurfaceDetail(makeMaterial(0x6f8c4b, 0.95), 'terrain');
  const asphalt = addSurfaceDetail(
    new THREE.MeshPhysicalMaterial({
      color: 0x414447,
      roughness: 0.79,
      metalness: 0.02,
      clearcoat: 0.08,
      clearcoatRoughness: 0.67,
    }),
    'asphalt'
  );
  const sidewalk = addSurfaceDetail(makeMaterial(0xc7c0ad), 'concrete');
  const lanePaint = makeMaterial(0xd7c9a7);
  const crosswalkPaint = makeMaterial(0xe8e3d5);
  const curb = makeMaterial(0x9b978c);
  const harborLand = groundPlane(city, [10, -0.16, -30], [190, 150], grass);

  for (const [x, z, width, depth] of [
    [-4, 0, 65, 8],
    [20, -11, 8, 30],
    [1, -22, 46, 8],
    [-18, -11, 8, 30],
  ] as const) {
    addStreet(city, x, z, width, depth, asphalt);
  }

  for (const [x, z, width, depth] of [
    [-4, 5.25, 65, 2.5],
    [-4, -5.25, 65, 2.5],
    [25.25, -11, 2.5, 30],
    [14.75, -11, 2.5, 30],
    [1, -27.25, 46, 2.5],
    [1, -16.75, 46, 2.5],
    [-23.25, -11, 2.5, 30],
    [-12.75, -11, 2.5, 30],
  ] as const) {
    groundPlane(city, [x, 0.015, z], [width, depth], sidewalk).name =
      'Playable road';
  }

  for (let x = -30; x <= 21; x += 7) {
    for (const z of [-1.9, 1.9]) {
      addRoadLine(city, x, z, 3.4, 0.12, lanePaint);
    }
  }
  for (let z = -3; z >= -24; z -= 6) {
    for (const x of [18.1, 21.9, -19.9, -16.1]) {
      addRoadLine(city, x, z, 0.12, 3.2, lanePaint);
    }
  }
  for (let x = -18; x <= 18; x += 7) {
    for (const z of [-20.1, -23.9]) {
      addRoadLine(city, x, z, 3.4, 0.12, lanePaint);
    }
  }

  addCrosswalk(city, 'x', -18, 0, crosswalkPaint);
  addCrosswalk(city, 'x', -18, -22, crosswalkPaint);
  addCrosswalk(city, 'z', 20, -1, crosswalkPaint);
  addCrosswalk(city, 'z', -18, -7, crosswalkPaint);
  for (let x = -30; x <= 25; x += 7) {
    box(city, [x, 0.11, 4.2], [5.4, 0.2, 0.24], curb);
    box(city, [x, 0.11, -4.2], [5.4, 0.2, 0.24], curb);
  }

  addSeawall(city);
  const coastRoad = [
    { x: 23, z: 0 },
    { x: 35, z: 0 },
    { x: 44, z: -4 },
    { x: 51, z: -12 },
    { x: 56, z: -20 },
    { x: 69, z: -21 },
  ];
  addCurvedRoad(city, coastRoad, ROAD_WIDTH, asphalt);

  const marketSquare = makeMaterial(0xb9a98c);
  groundPlane(city, [-18, 0.008, -48], [30, 24], marketSquare);
  addCurvedRoad(
    city,
    [
      { x: -18, z: -24 },
      { x: -18, z: -48 },
    ],
    ROAD_WIDTH,
    asphalt
  );
  addCurvedRoad(
    city,
    [
      { x: -8, z: -48 },
      { x: 4, z: -48 },
      { x: 17, z: -48 },
      { x: 30, z: -48 },
    ],
    ROAD_WIDTH,
    asphalt
  );
  addCurvedRoad(
    city,
    [
      { x: -31, z: -48 },
      { x: -42, z: -48 },
      { x: -42, z: -29 },
      { x: -42, z: -21 },
      { x: -35, z: -15 },
      { x: -18, z: -15 },
    ],
    ROAD_WIDTH,
    asphalt
  );

  const parkLoop = [
    { x: 28, z: -48 },
    { x: 29, z: -37 },
    { x: 35, z: -31 },
    { x: 45, z: -29 },
    { x: 55, z: -34 },
    { x: 61, z: -43 },
    { x: 61, z: -54 },
    { x: 55, z: -63 },
    { x: 45, z: -68 },
    { x: 35, z: -64 },
    { x: 29, z: -56 },
  ];
  addCurvedRoad(city, parkLoop, ROAD_WIDTH, asphalt, true);
  addCurvedRoad(
    city,
    [
      { x: 55, z: -63 },
      { x: 66, z: -62 },
      { x: 74, z: -53 },
      { x: 77, z: -41 },
      { x: 76, z: -30 },
      { x: 69, z: -21 },
    ],
    ROAD_WIDTH,
    asphalt
  );

  const bridgeDeck = makeMaterial(0x777a76);
  box(city, [12, -0.15, -48], [39, 0.32, 8.5], bridgeDeck).name =
    'Playable road';
  const bridgeRail = makeMaterial(0xb8b3a5);
  for (const z of [-52.6, -43.4]) {
    box(city, [12, 0.75, z], [38, 1.1, 0.28], bridgeRail);
    for (let x = -5; x <= 30; x += 5) {
      box(city, [x, 0.55, z], [0.35, 1.45, 0.4], bridgeRail);
    }
  }

  const pond = new THREE.MeshPhysicalMaterial({
    color: 0x51899a,
    roughness: 0.2,
    metalness: 0.1,
    clearcoat: 0.6,
  });
  atmosphere.addWaterMotion(pond);
  const pondShore = new THREE.Mesh(
    new THREE.TorusGeometry(8, 0.75, 6, 48),
    makeMaterial(0xc0ad83)
  );
  pondShore.rotation.x = Math.PI / 2;
  pondShore.position.set(45, 0.02, -48);
  city.add(pondShore);
  const parkPond = new THREE.Mesh(new THREE.CircleGeometry(7.5, 48), pond);
  parkPond.rotation.x = -Math.PI / 2;
  parkPond.position.set(45, -0.06, -48);
  city.add(parkPond);

  const dockMaterial = makeMaterial(0x806344);
  for (let z = -16; z <= 7; z += 1.35) {
    box(city, [78, 0.15, z], [7, 0.25, 1.2], dockMaterial);
  }
  for (const x of [74.3, 81.7]) {
    for (let z = -14; z <= 5; z += 4) {
      box(city, [x, 0.75, z], [0.25, 1.2, 0.25], makeMaterial(0x69543e));
    }
  }

  const hospital = new THREE.Group();
  const cafe = new THREE.Group();
  city.add(hospital, cafe);
  addHospital(hospital);
  addCafe(cafe);
  addBuilding(city, {
    x: -4,
    z: -34,
    width: 9,
    depth: 8,
    height: 11,
    color: 0xa65543,
    floors: 4,
  });
  addBuilding(city, {
    x: 19,
    z: -34,
    width: 9,
    depth: 8,
    height: 12,
    color: 0xb45e49,
    floors: 4,
  });
  addBuilding(city, {
    x: -52,
    z: -34,
    width: 10,
    depth: 8,
    height: 8,
    color: 0xd2b18c,
    floors: 2,
  });
  addBuilding(city, {
    x: -52,
    z: -64,
    width: 10,
    depth: 8,
    height: 9,
    color: 0xc98e72,
    floors: 3,
  });
  addBuilding(city, {
    x: 32,
    z: -12,
    width: 9,
    depth: 9,
    height: 8,
    color: 0xe1c6a2,
    floors: 2,
  });
  addMarketShop(city, -30, -31, 0xd69555, 0x3c9a83);
  addMarketShop(city, -22, -31, 0xc46b55, 0xe7bd4d);
  addMarketShop(city, -14, -31, 0x6a8b7c, 0xbd5c53);
  addMarketShop(city, -6, -31, 0xdbad68, 0x497eaa);
  addDeliveryVan(city, -28, -55.5, 0xe6e1d3);
  addDeliveryVan(city, -8, -55.5, 0x4a8790);

  trees.plant(34, -42, 0.9);
  trees.plant(36, -55, 1.05);
  trees.plant(43, -37, 0.85);
  trees.plant(53, -40, 0.95);
  trees.plant(53, -56, 1.05);
  trees.plant(43, -59, 0.9);
  addFishingBoat(city, 61, 4, 0xb85d45, 1);
  addFishingBoat(city, 87, -7, 0x527f89, 0.9);
  addFishingBoat(city, 69, 13, 0x587a56, 0.8);
  addLighthouse(city, 78, 3);

  addDirectionSign(city, -14, -5.8, 'MARKET / HARBOR');
  addDirectionSign(city, -33.2, -44, 'HOSPITAL');
  addDirectionSign(city, -6.2, -44, 'PARK BRIDGE');
  addDirectionSign(city, 30.5, -40, 'PARK LOOP');
  addDirectionSign(city, 45, -5.5, 'HARBOR');
  addDirectionSign(city, 63, -24.8, 'PARK / RESIDENCES');

  for (const [x, z, scale] of [
    [-35, -7, 1.05],
    [-34, 3, 0.95],
    [-23, -8, 0.9],
    [-3, -7, 1.05],
    [12, -7, 0.95],
    [28, -5, 1.05],
    [3, -30, 1.05],
    [16, -30, 0.9],
    [27, -29, 0.95],
    [-25, -28, 1],
    [-28, -2, 0.85],
  ] as const) {
    trees.plant(x, z, scale);
  }
  const harborTraffic = new THREE.Group();
  harborTraffic.name = 'Harbor traffic';
  city.add(harborTraffic);
  const harborCar = new THREE.Group();
  harborCar.rotation.y = -Math.PI / 2;
  addCar(harborCar, 0, 0);
  harborTraffic.add(harborCar);
  const coastalRoute = new THREE.CatmullRomCurve3(
    [
      ...coastRoad.map(({ x, z }) => new THREE.Vector3(x, 0, z + 1.8)),
      ...coastRoad
        .slice()
        .reverse()
        .map(({ x, z }) => new THREE.Vector3(x, 0, z - 1.8)),
    ],
    true,
    'centripetal'
  );
  const vehiclePosition = new THREE.Vector3();
  const vehicleHeading = new THREE.Vector3();

  const lamp = makeMaterial(0x4d4a42);
  const lantern = makeMaterial(0xffe6aa, 0.3);
  const lamps: THREE.Group[] = [];
  for (const [x, z] of [
    [-8, 5.6],
    [8, 5.6],
    [20, -7],
    [20, -19],
    [-18, -17],
  ] as const) {
    const post = new THREE.Group();
    post.position.set(x, 0, z);
    city.add(post);
    lamps.push(post);
    box(post, [0, 3, 0], [0.16, 6, 0.16], lamp);
    box(post, [0.45, 5.85, 0], [1.1, 0.18, 0.18], lamp);
    box(post, [0.9, 5.65, 0], [0.5, 0.3, 0.35], lantern);
  }

  const harborWall = makeMaterial(0xbab5a8);
  box(city, [56, 0.75, -15.5], [22, 1.4, 0.65], harborWall);
  box(city, [56, 1.52, -15.5], [22.5, 0.16, 0.9], makeMaterial(0xd6d0c0));
  for (let x = 46; x <= 66; x += 3.5) {
    box(city, [x, 2.05, -15.5], [0.4, 1.05, 0.75], harborWall);
  }

  for (const [x, z, scale] of [
    [-76, 4, 0.88],
    [-68, 2.7, 1.05],
    [-61, 4.9, 0.75],
    [-51, 3.6, 0.93],
    [35.5, 4.2, 0.71],
    [46.5, -4.3, 0.82],
    [66, -18.2, 0.82],
  ]) {
    if (x !== undefined && z !== undefined) trees.plant(x, z, scale);
  }
  addHarborIslands(city, trees);
  const swayTrees = trees.finish();
  const sea = createWaterfront(city, trees.trees, atmosphere.sunDirection);
  const bay = groundPlane(city, [0, -0.39, -48], [1500, 1500], sea.material);
  bay.name = 'Harbor ocean';
  bay.receiveShadow = false;
  const waterSurfaces = [
    groundPlane(city, [8, -0.12, 34], [190, 58], sea.material),
    groundPlane(city, [76, -0.13, 0], [60, 45], sea.material),
    groundPlane(city, [12, -0.14, -48], [17, 58], sea.material),
  ];

  return {
    dispose: sea.dispose,
    harborLand,
    waterSurfaces,
    update(
      time: number,
      night: number,
      hole: THREE.Vector3,
      delta: number,
      detail: boolean
    ) {
      swayTrees(time, hole);
      for (const post of lamps) {
        const pull = Math.max(0, 1 - post.position.distanceTo(hole) / 13) ** 2;
        const ease = 1 - Math.exp(-delta * 7);
        post.rotation.x = THREE.MathUtils.lerp(
          post.rotation.x,
          (hole.z - post.position.z) * pull * 0.013,
          ease
        );
        post.rotation.z = THREE.MathUtils.lerp(
          post.rotation.z,
          (post.position.x - hole.x) * pull * 0.013,
          ease
        );
      }
      sea.update(time, night, detail);
      const progress = (time * 0.045 + 0.09) % 1;
      coastalRoute.getPointAt(progress, vehiclePosition);
      coastalRoute.getTangentAt(progress, vehicleHeading);
      harborTraffic.position.copy(vehiclePosition);
      harborTraffic.rotation.y = Math.atan2(vehicleHeading.x, vehicleHeading.z);
    },
    sites: [
      {
        name: 'Harbor Hospital',
        x: -10,
        z: -13,
        height: 9,
        spillZ: 0,
        root: hospital,
        structure: {
          width: 8,
          depth: 10,
          upper: { width: 7, depth: 6, base: 7.37 },
        },
      },
      {
        name: 'Harbor Café',
        x: 7,
        z: -13,
        height: 5.8,
        spillZ: 0,
        root: cafe,
        structure: { width: 10, depth: 8 },
      },
    ],
  };
};

const createGarbageModel = (kind: CollectibleKind) => {
  const model = new THREE.Group();
  const part = (
    geometry: THREE.BufferGeometry,
    color: number,
    x = 0,
    y = 0,
    z = 0,
    metalness = 0
  ) => {
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.58,
        metalness,
        emissive: color,
        emissiveIntensity: 0.13,
      })
    );
    mesh.position.set(x, y, z);
    model.add(mesh);
    return mesh;
  };
  let growth = 0.05;
  switch (kind) {
    case 'bottle': {
      const profile = [
        [0, -0.37],
        [0.19, -0.37],
        [0.22, -0.28],
        [0.19, 0.16],
        [0.1, 0.29],
        [0.095, 0.39],
        [0, 0.39],
      ];
      part(
        new THREE.LatheGeometry(
          profile.map(([x = 0, y = 0]) => new THREE.Vector2(x, y)),
          12
        ),
        0x46bda8
      );
      part(
        new THREE.CylinderGeometry(0.106, 0.106, 0.085, 12),
        0xdceef1,
        0,
        0.39
      );
      part(
        new THREE.CylinderGeometry(0.214, 0.22, 0.21, 12, 1, true),
        0x1c7390,
        0,
        -0.08
      );
      growth = 0.075;
      break;
    }
    case 'can': {
      const shell = new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.21, -0.28),
          new THREE.Vector2(0.22, -0.17),
          new THREE.Vector2(0.105, -0.015),
          new THREE.Vector2(0.2, 0.15),
          new THREE.Vector2(0.19, 0.24),
        ],
        10
      );
      part(shell, 0xd94b49, 0, 0, 0, 0.36).scale.z = 0.67;
      for (const y of [-0.28, 0.24])
        part(
          new THREE.CylinderGeometry(0.2, 0.21, 0.036, 10),
          0xc5d0da,
          0,
          y,
          0,
          0.62
        ).scale.z = 0.67;
      part(
        new THREE.TorusGeometry(0.058, 0.012, 5, 9),
        0xd1e0e8,
        0,
        0.268
      ).rotation.x = -Math.PI / 2;
      growth = 0.07;
      break;
    }
    case 'box':
      part(new THREE.BoxGeometry(0.67, 0.39, 0.54), 0xb67c48, 0, -0.12);
      for (const side of [-1, 1]) {
        part(
          new THREE.BoxGeometry(0.35, 0.045, 0.52),
          0xd7a86c,
          side * 0.25,
          0.125
        ).rotation.z = side * 0.34;
        part(
          new THREE.BoxGeometry(0.24, 0.037, 0.28),
          0xa46e45,
          0,
          0.135,
          side * 0.23
        ).rotation.x = side * 0.33;
      }
      growth = 0.105;
      break;
    case 'metal':
      part(
        new THREE.TorusGeometry(0.23, 0.075, 5, 8, Math.PI * 1.45),
        0x8ca8be,
        0,
        0,
        0,
        0.75
      );
      part(
        new THREE.CylinderGeometry(0.18, 0.18, 0.105, 6),
        0x5d6a77,
        0.16,
        -0.06,
        0.08,
        0.7
      ).rotation.z = -0.35;
      growth = 0.09;
      break;
    case 'bag': {
      const bag = part(new THREE.IcosahedronGeometry(0.35, 1), 0xa593ce);
      bag.scale.set(1, 0.85, 0.75);
      part(
        new THREE.ConeGeometry(0.14, 0.25, 5),
        0xc1afd8,
        0.02,
        0.28,
        0
      ).rotation.z = -0.22;
      growth = 0.065;
      break;
    }
    case 'carton':
      part(new THREE.BoxGeometry(0.63, 0.19, 0.42), 0xf3cb68);
      part(new THREE.BoxGeometry(0.59, 0.055, 0.43), 0xd76b49, 0, 0.095);
      part(new THREE.BoxGeometry(0.23, 0.016, 0.18), 0xfce8bf, 0.05, 0.131);
      growth = 0.08;
      break;
    case 'toxic': {
      part(
        new THREE.CylinderGeometry(0.25, 0.25, 0.57, 9),
        0x71874f,
        0,
        0,
        0,
        0.31
      );
      for (const y of [-0.2, 0.2])
        part(
          new THREE.CylinderGeometry(0.271, 0.271, 0.055, 9),
          0x424d35,
          0,
          y
        );
      const seal = part(
        new THREE.OctahedronGeometry(0.1),
        0xcced4e,
        0,
        0.025,
        0.25
      );
      seal.scale.set(1, 1, 0.22);
      growth = 0.11;
      break;
    }
    case 'smog': {
      for (let plume = 0; plume < 3; plume++) {
        const cloud = part(
          new THREE.IcosahedronGeometry(0.22 + plume * 0.035, 0),
          plume % 2 === 0 ? 0x9fb246 : 0x829438,
          (plume - 1) * 0.24,
          plume * 0.1
        );
        cloud.scale.set(1.38, 0.79, 1);
        cloud.material.transparent = true;
        cloud.material.opacity = 0.65;
        cloud.material.depthWrite = false;
      }
      growth = 0.085;
      break;
    }
    case 'rubble':
      part(new THREE.DodecahedronGeometry(0.27, 0), 0x748894).scale.set(
        1.3,
        0.72,
        0.86
      );
      part(
        new THREE.DodecahedronGeometry(0.13, 0),
        0xb0997c,
        0.19,
        -0.02,
        0.09
      );
      growth = 0.06;
      break;
    case 'paper': {
      const sheet = new THREE.PlaneGeometry(0.54, 0.46, 2, 2);
      const points = sheet.getAttribute('position');
      for (let i = 0; i < points.count; i++)
        points.setZ(i, Math.sin(i * 2.3) * 0.085);
      sheet.computeVertexNormals();
      const paper = part(sheet, 0xffefd5);
      paper.material.side = THREE.DoubleSide;
      paper.rotation.x = -1.05;
      for (const x of [-0.12, 0, 0.12])
        part(new THREE.BoxGeometry(0.076, 0.012, 0.21), 0xbeada4, x, 0.018);
      break;
    }
  }
  model.position.y = 0.4;
  model.rotation.set(0.55, 0.3, -0.35);
  return { model, growth };
};

const disposeSceneObject = (root: THREE.Object3D) => {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const maps = new Set<THREE.Texture>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    if (object instanceof THREE.InstancedMesh) object.dispose();
    geometries.add(object.geometry);
    for (const material of Array.isArray(object.material)
      ? object.material
      : [object.material]) {
      materials.add(material);
      if (material instanceof THREE.MeshBasicMaterial && material.map)
        maps.add(material.map);
    }
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
  maps.forEach((map) => map.dispose());
};

export const createNeighborhood = (
  container: HTMLDivElement,
  onProgress: (progress: NeighborhoodProgress) => void,
  onMessage: DefenseMessage,
  mapCanvas: HTMLCanvasElement,
  wallHintMarker: HTMLDivElement,
  {
    initiallyPaused = false,
    gameMode = 'standard',
    dailyChallenge,
    onGuidanceAction,
  }: {
    initiallyPaused?: boolean;
    gameMode?: GameMode;
    dailyChallenge?: DailyChallenge;
    onGuidanceAction?: (action: GameplayGuidanceAction) => void;
  } = {}
) => {
  const modeRules = extraMode(gameMode);
  const daily = gameMode === 'cleaner' ? dailyChallenge : undefined;
  const rules =
    modeRules && daily
      ? { ...modeRules, seconds: daily.seconds, radius: daily.radius }
      : modeRules;
  const shrinkingBlackHole = daily?.modifier === 'shrinking';
  const scene = new THREE.Scene();
  const fog = new THREE.Fog(0xa0b9d0, 90, 450);
  scene.fog = fog;

  const camera = new THREE.PerspectiveCamera(49, 1, 0.25, 1500);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
  const lowPowerTouchDevice =
    coarsePointer &&
    navigator.hardwareConcurrency > 0 &&
    navigator.hardwareConcurrency <= 4;
  const maxPixelRatio = lowPowerTouchDevice ? 1.2 : coarsePointer ? 1.35 : 1.5;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxPixelRatio));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.14;
  renderer.transmissionResolutionScale = 0.5;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.className = 'neighborhood-canvas';
  renderer.domElement.setAttribute(
    'aria-label',
    'Harbor District. Click or tap a road or rooftop to move there. Use the arrow keys to move and climb. Drag to orbit. Scroll to zoom.'
  );
  renderer.domElement.tabIndex = 0;
  container.appendChild(renderer.domElement);

  const atmosphere = createCityAtmosphere(scene, fog, rules?.lighting);
  const coast = createCoastalLandscape(
    scene,
    atmosphere.sunDirection,
    fog.color
  );
  const city = addCity(scene, atmosphere);
  const metro = createMetropolis(scene, renderer);

  const hole = new THREE.Group();
  const appearance = new THREE.Group();
  hole.add(appearance);
  const visual = createGuardianVisual(appearance);
  const lens = new THREE.Mesh(
    new THREE.TorusGeometry(1.02, 0.11, 8, 48),
    new THREE.MeshPhysicalMaterial({
      color: 0xc7a3f9,
      transmission: 0.93,
      thickness: 0.6,
      ior: 1.7,
      roughness: 0.11,
    })
  );
  lens.rotation.x = Math.PI / 2;
  lens.position.y = 0.09;
  lens.visible = false;
  appearance.add(lens);
  hole.position.set(STANDARD_START.x, 0.15, STANDARD_START.z);
  scene.add(hole);

  const mission = createMission(rules, { shrinkingBlackHole });
  const scoreEvents: ScoreEvent[] = [];
  const dailyPickups: DailyEvidence['pickups'] = [];
  let dailyScoreBoost: DailyEvidence['scoreBoost'];
  visual.update(0, 0, mission.radius, 0, false, true);
  const audio = createMissionAudio(rules?.musicPace);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let shakeStarted = -Infinity;
  let shakeStrength = 0;
  const sites = [...city.sites, ...metro.sites];
  const protectedSites =
    rules?.meteors === null
      ? []
      : sites.filter(
          (site) => !rules?.sites || rules.sites.includes(site.name)
        );
  const defense = createCityDefense(
    scene,
    protectedSites,
    (destroyed, point, magnitude) => {
      audio.play(destroyed ? 'destroy' : 'impact');
      shakeStarted = cityTime;
      shakeStrength =
        Math.max(0, 1 - camera.position.distanceTo(point) / 100) *
        (0.23 + magnitude * 0.17);
    },
    0,
    (growth, source, capture) => {
      mission.absorb(growth);
      if (source === 'asteroid') onGuidanceAction?.('defend');
      if (!rules && capture)
        scoreEvents.push({
          kind: 'asteroid',
          id: capture.id,
          at: Math.round(duration * 1000),
          spawn: capture.spawn,
          rescue: capture.rescue,
        });
      visual.burst(source === 'asteroid' ? 1 : 0.48);
      audio.play(source === 'asteroid' ? 'asteroid' : 'collect');
    },
    () => audio.play('approach'),
    () => {
      audio.play('intercept');
      onGuidanceAction?.('defend');
    },
    6,
    rules ? { rules } : { standardScoring: true }
  );
  let phase = mission.phase;
  let countdown = rules?.seconds ?? CLEANUP_SECONDS;
  const events = rules?.randomEvents ? chaosTimeline() : [];
  let chaosEvent: ChaosEvent | undefined;
  let nextEvent = 0;
  let eventEnds = 0;
  const kinds: CollectibleKind[] = [
    'paper',
    'bottle',
    'can',
    'box',
    'metal',
    'bag',
    'carton',
    'toxic',
    'rubble',
    'smog',
  ];
  const garbageModels =
    rules?.debris === 'none' ? [] : kinds.map(createGarbageModel);
  const collectibles: Collectible[] = [];
  const guidanceArrow = new THREE.ArrowHelper(
    new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(),
    2.7,
    0xffd77d,
    0.7,
    0.45
  );
  guidanceArrow.visible = false;
  scene.add(guidanceArrow);
  let guidanceTarget: GameplayGuidanceTarget = null;
  const placeDebris = (x: number, z: number, kind: number, id?: number) => {
    const template = garbageModels[kind % garbageModels.length];
    if (!template) return;
    const root = new THREE.Group();
    const position = { x, z };
    root.position.set(x, 0, z);
    root.add(template.model.clone());
    scene.add(root);
    collectibles.push({
      id,
      pickup: undefined,
      root,
      position,
      home: { ...position },
      radius: 0.42,
      growth: template.growth,
      absorbing: false,
      elapsed: 0,
      startPosition: new THREE.Vector3(),
    });
  };
  if (!rules)
    for (const { x, z, kind, id } of standardDebris)
      placeDebris(x, z, kind, id);
  const clearGarbage = () => {
    for (const item of collectibles) scene.remove(item.root);
    for (const { model } of garbageModels) disposeSceneObject(model);
    collectibles.length = 0;
    garbageModels.length = 0;
  };
  const obstacles = [...metro.obstacles];
  const movingHulls = [...metro.movingHulls];
  const roadSurfaces: THREE.Mesh[] = [];
  const surfaceParts = metro.surfaceParts;
  const instanceTransform = new THREE.Matrix4();
  const collectSurfaceParts = (parts: readonly THREE.Object3D[]) =>
    parts.flatMap((part) => {
      if (!(part instanceof THREE.InstancedMesh))
        return [new THREE.Box3().setFromObject(part)];
      part.geometry.computeBoundingBox();
      const bounds = part.geometry.boundingBox;
      if (!bounds) return [];
      return Array.from({ length: part.count }, (_, index) => {
        part.getMatrixAt(index, instanceTransform);
        instanceTransform.premultiply(part.matrixWorld);
        return bounds.clone().applyMatrix4(instanceTransform);
      });
    });
  scene.updateMatrixWorld(true);
  scene.traverse((object) => {
    if (object.name === 'Playable road' && object instanceof THREE.Mesh)
      roadSurfaces.push(object);
    if (object.name === 'Building collision hull') {
      const box = new THREE.Box3().setFromObject(object);
      obstacles.push(box);
      const parts = facadeParts.get(object);
      if (parts) surfaceParts.set(box, collectSurfaceParts(parts));
      if (
        object.parent instanceof THREE.Group &&
        city.sites.some((site) => site.root === object.parent)
      ) {
        movingHulls.push({ box, root: object.parent });
      }
    }
  });
  addCityContactShadows(scene, obstacles);
  for (const { box, root } of metro.movingHulls) {
    if (surfaceParts.has(box)) continue;
    const facade = root.children.filter(
      (part) =>
        part instanceof THREE.Mesh && part.geometry instanceof THREE.BoxGeometry
    );
    surfaceParts.set(box, collectSurfaceParts(facade));
  }
  const protectedRoots = new Set(protectedSites.map(({ root }) => root));
  const destructibleHulls = movingHulls
    .filter(({ root }) => protectedRoots.has(root))
    .map(({ box, root }) => ({
      root,
      box,
      intact: box.clone(),
      facade: surfaceParts.get(box) ?? [],
      fragments: new Array<THREE.Box3>(),
      revision: 0,
    }));
  const harborBounds = new THREE.Box3().setFromObject(city.harborLand);
  const waterBounds = city.waterSurfaces.map((surface) =>
    new THREE.Box3().setFromObject(surface)
  );
  const drawMap = createPredictionMap(
    mapCanvas,
    harborBounds,
    metro.groundBounds,
    waterBounds,
    obstacles
  );
  const roads = roadSurfaces.map((mesh) => ({
    mesh,
    bounds: new THREE.Box3().setFromObject(mesh),
  }));
  const within = (bounds: THREE.Box3, x: number, z: number) =>
    x >= bounds.min.x - 0.001 &&
    x <= bounds.max.x + 0.001 &&
    z >= bounds.min.z - 0.001 &&
    z <= bounds.max.z + 0.001;
  const groundRay = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const groundPoint = new THREE.Vector3();
  const roadHits: THREE.Intersection[] = [];
  const supportsGround = (x: number, z: number) => {
    if (within(metro.groundBounds, x, z)) return true;
    if (
      within(harborBounds, x, z) &&
      !waterBounds.some((bounds) => within(bounds, x, z))
    )
      return true;
    for (const { mesh, bounds } of roads) {
      if (!within(bounds, x, z)) continue;
      groundRay.set(groundPoint.set(x, 1, z), down);
      mesh.raycast(groundRay, roadHits);
      if (roadHits.length) {
        roadHits.length = 0;
        return true;
      }
    }
    return false;
  };
  const placeRoadDebris = (
    route: readonly [number, number][],
    variety: number
  ) => {
    const point = new THREE.Vector3();
    for (const { x, z, kind, id } of roadDebris(route, variety)) {
      point.set(x, 0.42, z);
      if (
        supportsGround(x, z) &&
        !obstacles.some((hull) => hull.distanceToPoint(point) < 0.56)
      )
        placeDebris(x, z, kind, daily ? id : undefined);
    }
  };
  if (rules?.debris === 'city') placeRoadDebris(cleanersRoute, 0);
  if (rules?.debris === 'events') placeRoadDebris(cleanersRoute.slice(0, 3), 3);
  const cleanup =
    rules?.debris === 'city'
      ? {
          total: collectibles.length,
          points: collectibles.map((item) => item.home),
        }
      : undefined;
  const updateGuidanceArrow = (time: number) => {
    if (!guidanceTarget) {
      guidanceArrow.visible = false;
      return;
    }
    let target: THREE.Vector3 | undefined;
    if (guidanceTarget === 'waste') {
      let nearestDistance = Infinity;
      for (const item of collectibles) {
        if (item.absorbing) continue;
        const distance = hole.position.distanceToSquared(item.root.position);
        if (distance >= nearestDistance) continue;
        target = item.root.position;
        nearestDistance = distance;
      }
    } else target = defense.guidanceMeteorPosition(hole.position);
    if (!target) {
      guidanceArrow.visible = false;
      return;
    }
    const bob = reducedMotion.matches ? 0 : Math.sin(time * 4) * 0.18;
    guidanceArrow.position.set(
      target.x,
      target.y + 2.7 + bob,
      target.z
    );
    guidanceArrow.visible = true;
  };
  const motion = createGuardianMotion(
    hole.position,
    supportsGround,
    [
      new THREE.Vector3(2, 0.15, -48),
      new THREE.Vector3(22, 0.15, -48),
      new THREE.Vector3(2, 0.15, -18),
      new THREE.Vector3(22, 0.15, -18),
      new THREE.Vector3(2, 0.15, -78),
      new THREE.Vector3(22, 0.15, -78),
      new THREE.Vector3(44, 0.15, -23),
      new THREE.Vector3(66, 0.15, -23),
      new THREE.Vector3(74, 0.15, -26),
    ],
    obstacles
  );
  const pickupSites = [
    new THREE.Vector3(-22, 0.9, -9),
    new THREE.Vector3(4, 0.9, 2),
    new THREE.Vector3(21, 0.9, -24),
    new THREE.Vector3(SCORE_BOOST.x, 0.9, SCORE_BOOST.z),
  ];
  const clearPickupSite = (point: THREE.Vector3) =>
    supportsGround(point.x, point.z) &&
    !obstacles.some((hull) => hull.distanceToPoint(point) < 1.2);
  for (const point of pickupSites) {
    if (clearPickupSite(point)) continue;
    const x = point.x;
    const z = point.z;
    for (let attempt = 0; attempt < 60; attempt++) {
      const radius = 2 + Math.floor(attempt / 8) * 2;
      point.set(
        x + Math.cos((attempt * Math.PI) / 4) * radius,
        0.9,
        z + Math.sin((attempt * Math.PI) / 4) * radius
      );
      if (clearPickupSite(point)) break;
    }
  }
  const effects = createCityEffects(
    scene,
    pickupSites,
    rules?.meteors?.capacity ?? (rules ? 0 : 3),
    !rules
  );
  let cityTime = 0;
  let duration = 0;
  let currentRadius = mission.radius;
  let massBonus = 0;
  let predictedImpacts: ImpactForecast[] = [];
  const looseDebris = new THREE.Vector3();
  const navigationHeading = new THREE.Vector3(0, 0, -1);
  const visualNormal = new THREE.Vector3();
  const visualContact = new THREE.Vector3();
  const visualPose = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const wallHint = createWallHint(
    wallHintMarker,
    motion,
    hole.position,
    appearance.position,
    camera
  );
  let lastMode: MovementMode = motion.mode;

  const publishProgress = () => {
    onProgress({
      ...defense.progress(),
      mode: motion.mode,
      altitude: Math.round(hole.position.y),
      ...mission.progress(),
      holeDiameter: currentRadius * 2,
      duration: Math.floor(duration),
      impactSeconds: predictedImpacts.length
        ? Math.ceil(Math.min(...predictedImpacts.map((point) => point.seconds)))
        : null,
      boosts: effects.active(cityTime),
      ...(cleanup && {
        cleanup: {
          total: cleanup.total,
          percent: cleanupPercent(collectibles.length, cleanup.total),
        },
      }),
      ...(rules?.buildingHealth && { buildings: defense.buildingHealth() }),
      ...(rules?.randomEvents && { chaosEvent: chaosEvent?.title ?? null }),
    });
  };
  publishProgress();

  const keys = new Set<string>();
  const gameKeys = new Set([
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'KeyE',
    'KeyQ',
    'ShiftLeft',
    'ShiftRight',
    'Space',
  ]);
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const aim = new THREE.Vector3();
  const input = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const touchTarget = new THREE.Vector3();
  const touchIntent = new THREE.Vector3();
  let touchHeld = false;
  let touchRetryUntil = 0;
  const touchPoints = new Map<number, { x: number; y: number }>();
  let pinching = false;
  let pinchDistance = 0;
  let trackpadScale: number | undefined;
  const dragThreshold = 5;
  let ended = false;
  let pointerId: number | null = null;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let pointerMode: 'pending' | 'orbit' | 'pan' | 'gravity' | null = null;
  let touchLook = false;
  let paused = initiallyPaused;
  let viewDirty = true;
  let detail = true;
  let frame = 0;
  let previousTime: number | undefined;
  let nextHud = 0;
  let nextPrediction = 0;
  const orbit = createCityCamera(camera, hole.position);

  const resize = () => {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width === 0 || height === 0) return;
    camera.aspect = width / height;
    camera.fov = width < height ? 56 : 49;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    viewDirty = true;
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  resize();

  const handleKeyDown = (event: KeyboardEvent) => {
    const code = event.key.startsWith('Arrow') ? event.key : event.code;
    if (
      paused ||
      ended ||
      (event.target instanceof HTMLElement &&
        event.target.closest('input, select, textarea'))
    )
      return;
    if (
      event.code === 'Space' &&
      event.target instanceof HTMLElement &&
      event.target.closest('button')
    )
      return;
    if (!gameKeys.has(code)) return;
    event.preventDefault();
    if (keys.has(code)) return;
    keys.add(code);
    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyE', 'KeyQ'].includes(
        code
      )
    )
      onGuidanceAction?.('move');
    audio.unlock();
  };
  const handleKeyUp = (event: KeyboardEvent) => {
    keys.delete(event.key.startsWith('Arrow') ? event.key : event.code);
  };
  const handleBlur = () => {
    keys.clear();
    pointerId = null;
    pointerMode = null;
    touchHeld = false;
    touchRetryUntil = 0;
    touchPoints.clear();
    pinching = false;
    pinchDistance = 0;
    trackpadScale = undefined;
    wallHint.hide();
    motion.stop();
  };

  const canvas = renderer.domElement;
  const projectedGuardian = new THREE.Vector3();
  const touchesGuardian = (x: number, y: number) => {
    const rect = canvas.getBoundingClientRect();
    appearance.getWorldPosition(projectedGuardian).project(camera);
    if (projectedGuardian.z < -1 || projectedGuardian.z > 1) return false;
    const screenX = rect.left + ((projectedGuardian.x + 1) * rect.width) / 2;
    const screenY = rect.top + ((1 - projectedGuardian.y) * rect.height) / 2;
    return Math.hypot(x - screenX, y - screenY) <= 22;
  };
  const walkTargetAt = (x: number, y: number) => {
    const rect = canvas.getBoundingClientRect();
    if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom)
      return;
    pointer.set(
      (2 * (x - rect.left)) / rect.width - 1,
      1 - (2 * (y - rect.top)) / rect.height
    );
    raycaster.setFromCamera(pointer, camera);
    if (raycaster.ray.direction.y >= 0) return;
    const roadHit = raycaster.intersectObjects(roadSurfaces, false)[0];
    return roadHit?.point ?? motion.pick(raycaster.ray, aim);
  };
  const rememberTouchTarget = (target: THREE.Vector3 | undefined) => {
    if (motion.pickHintWall(raycaster.ray, touchTarget)) return true;
    if (!target) return false;
    touchTarget.copy(target);
    return true;
  };
  const getPinchDistance = () => {
    const points = touchPoints.values();
    const one = points.next().value;
    const two = points.next().value;
    return one && two
      ? Math.max(1, Math.hypot(one.x - two.x, one.y - two.y))
      : 0;
  };
  const zoomByScale = (scale: number) => {
    if (Number.isFinite(scale) && scale > 0)
      orbit.zoom(-1000 * Math.log(scale));
  };
  const handlePointerDown = (event: PointerEvent) => {
    if (paused || ended || event.button < 0 || event.button > 2) return;
    if (event.pointerType === 'touch') {
      if (pointerId !== null && !touchPoints.size) return;
      touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touchPoints.size >= 2 || pinching) {
        event.preventDefault();
        pinching = true;
        pinchDistance = getPinchDistance();
        pointerId = null;
        pointerMode = null;
        touchHeld = false;
        touchRetryUntil = 0;
        canvas.setPointerCapture(event.pointerId);
        return;
      }
    }
    if (pointerId !== null || pinching) return;
    event.preventDefault();
    canvas.focus({ preventScroll: true });
    audio.unlock();
    pointerId = event.pointerId;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    if (
      event.pointerType === 'touch' &&
      touchesGuardian(event.clientX, event.clientY)
    ) {
      pointerMode = 'gravity';
      touchRetryUntil = 0;
      onGuidanceAction?.('defend');
    } else if (event.button === 1) pointerMode = 'pan';
    else if (event.button === 2 || (event.pointerType === 'touch' && touchLook))
      pointerMode = 'orbit';
    else pointerMode = 'pending';
    touchHeld = false;
    if (event.pointerType === 'touch' && pointerMode === 'pending') {
      const target = walkTargetAt(event.clientX, event.clientY);
      touchHeld = rememberTouchTarget(target);
    }
    canvas.setPointerCapture(event.pointerId);
  };
  const handlePointerMove = (event: PointerEvent) => {
    const point = touchPoints.get(event.pointerId);
    if (point) {
      point.x = event.clientX;
      point.y = event.clientY;
      if (pinching) {
        const distance = getPinchDistance();
        if (distance && pinchDistance) zoomByScale(distance / pinchDistance);
        pinchDistance = distance;
        return;
      }
    }
    if (event.pointerId !== pointerId) return;
    const dx = event.clientX - lastPointerX;
    const dy = event.clientY - lastPointerY;
    if (pointerMode === 'pending') {
      if (Math.hypot(dx, dy) <= dragThreshold) return;
      pointerMode = 'orbit';
      touchHeld = false;
      touchRetryUntil = 0;
    }
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    if (pointerMode === 'pan') orbit.pan(dx, dy);
    else if (pointerMode === 'orbit') orbit.rotate(dx, dy);
  };
  const endPointer = (event: PointerEvent) => {
    if (touchPoints.delete(event.pointerId) && pinching) {
      pinchDistance = getPinchDistance();
      pinching = touchPoints.size > 0;
      return;
    }
    if (event.pointerId !== pointerId) return;
    if (
      event.type === 'pointerup' &&
      event.button === 0 &&
      pointerMode === 'pending' &&
      Math.hypot(event.clientX - lastPointerX, event.clientY - lastPointerY) <=
        dragThreshold
    ) {
      const target = walkTargetAt(event.clientX, event.clientY);
      if (event.pointerType === 'touch' && rememberTouchTarget(target))
        touchRetryUntil = performance.now() / 1000 + 0.32;
      const distance = target
        ? raycaster.ray.origin.distanceTo(target)
        : camera.far;
      if (!motion.goToSurface(raycaster.ray, distance, surfaceParts) && target)
        motion.go(target);
      if (target) onGuidanceAction?.('move');
    }
    pointerId = null;
    pointerMode = null;
    touchHeld = false;
  };

  const preventZoom = (event: Event) => event.preventDefault();
  const handleTrackpadPinch = (event: Event) => {
    if (event.type === 'gestureend') trackpadScale = undefined;
    if (paused || ended) return;
    event.preventDefault();
    if (pinching || event.type === 'gestureend') return;
    if (event.type === 'gesturestart') {
      trackpadScale = 1;
    } else if (
      'scale' in event &&
      typeof event.scale === 'number' &&
      Number.isFinite(event.scale) &&
      event.scale > 0
    ) {
      zoomByScale(event.scale / (trackpadScale ?? 1));
      trackpadScale = event.scale;
    }
  };
  const handleWheel = (event: WheelEvent) => {
    if (paused || ended) return;
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 120 : 1;
    const delta = event.deltaY * units;
    if (!delta) return;
    event.preventDefault();
    if (pinching || trackpadScale !== undefined) return;
    orbit.zoom(THREE.MathUtils.clamp(delta, -400, 400));
  };
  const wheelArea = container.closest<HTMLElement>('.game-shell') ?? container;
  const handleContextMenu = (event: MouseEvent) => event.preventDefault();

  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('keyup', handleKeyUp);
  window.addEventListener('blur', handleBlur);
  document.addEventListener('visibilitychange', handleBlur);
  canvas.addEventListener('pointerdown', handlePointerDown);
  canvas.addEventListener('pointermove', handlePointerMove);
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('lostpointercapture', endPointer);
  container.addEventListener('dblclick', preventZoom);
  const pinchEvents = ['gesturestart', 'gesturechange', 'gestureend'];
  for (const event of pinchEvents)
    wheelArea.addEventListener(event, handleTrackpadPinch, { passive: false });
  wheelArea.addEventListener('wheel', handleWheel, { passive: false });
  canvas.addEventListener('contextmenu', handleContextMenu);

  const updateCityEnvironment = (delta: number) => {
    const overviewFogOffset = Math.max(0, camera.position.y - 48);
    fog.near = 90 + overviewFogOffset;
    fog.far = 450 + overviewFogOffset;
    const night = atmosphere.update(
      cityTime,
      camera,
      hole.position,
      detail,
      phase
    );
    metro.update(cityTime, night, detail, camera.position, hole.position);
    city.update(cityTime, night, hole.position, delta, detail);
    coast.update(cityTime, night, detail, renderer.domElement.height, camera);
  };

  const renderView = () => {
    const shakeAge = cityTime - shakeStarted;
    if (detail && !reducedMotion.matches && shakeAge < 0.52) {
      const amplitude = shakeStrength * (1 - shakeAge / 0.52) ** 2;
      camera.translateX(Math.sin(shakeAge * 67) * amplitude);
      camera.translateY(Math.sin(shakeAge * 81) * amplitude * 0.65);
    }
    renderer.render(scene, camera);
  };

  const animate = (timestamp: number) => {
    if (ended && !defense.impactSettling(cityTime)) return;
    frame = window.requestAnimationFrame(animate);
    const elapsed =
      previousTime === undefined ? 0 : (timestamp - previousTime) / 1000;
    const delta = Math.min(elapsed, rules ? 0.1 : 0.05);
    previousTime = timestamp;
    if (paused) {
      if (viewDirty) {
        updateCityEnvironment(0);
        renderer.render(scene, camera);
        viewDirty = false;
      }
      return;
    }
    if (ended) {
      cityTime += delta;
      defense.updateVisuals(delta, cityTime, detail);
      orbit.update(delta);
      defense.meteorPresence(camera.position, cityTime, detail);
      renderView();
      return;
    }
    const clockDelta = rules
      ? Math.min(elapsed, Math.max(0, rules.seconds - duration))
      : elapsed;
    duration += clockDelta;
    if (rules?.randomEvents) {
      const next = events[nextEvent];
      if (next && duration >= next.at) {
        chaosEvent = next.event;
        nextEvent += 1;
        eventEnds = next.at + 6.4;
        defense.setChaosEvent(chaosEvent);
        if (chaosEvent.debris) {
          const closest = [...cleanersRoute].sort(
            (a, b) =>
              Math.hypot(a[0] - hole.position.x, a[1] - hole.position.z) -
              Math.hypot(b[0] - hole.position.x, b[1] - hole.position.z)
          );
          const index = Math.floor(Math.random() * 5);
          placeRoadDebris(
            closest.slice(index, index + 3),
            Math.floor(Math.random() * kinds.length)
          );
        }
        onMessage(chaosEvent.title);
        audio.play('warning');
        visual.burst(0.72);
      } else if (chaosEvent && duration >= eventEnds) {
        chaosEvent = undefined;
        defense.setChaosEvent(undefined);
      }
    }
    mission.advance(elapsed, delta);
    if (mission.challengeFailed && defense.outcome === 'active')
      defense.finish('defeat');
    if (mission.phase !== phase) {
      phase = mission.phase;
      clearGarbage();
      if (phase === 'WARNING') audio.play('warning');
      publishProgress();
    }
    const remaining = rules
      ? Math.ceil(rules.seconds - duration)
      : mission.seconds;
    if (
      remaining !== countdown &&
      remaining > 0 &&
      (rules
        ? remaining <= 5
        : phase === 'WARNING' || (phase === 'CLEANING' && remaining <= 10))
    )
      audio.play(phase === 'CLEANING' ? 'urgent' : 'countdown');
    countdown = remaining;
    cityTime += delta;
    effects.collect(hole.position, cityTime, (label) => {
      if (label === 'Energy boost') defense.restoreEnergy(38);
      if (daily && label === 'Score ×2') {
        const { x, y, z } = hole.position;
        dailyScoreBoost = { time: cityTime, x, y, z };
      }
      onMessage(
        label === 'Energy boost'
          ? 'Gravity energy restored.'
          : `${label} active.`
      );
      visual.burst(0.8);
      audio.play('collect');
    });
    massBonus = Math.min(
      massBonus + delta * 1.05,
      Math.min(1, effects.remaining('Mass boost', cityTime) * 3) * 0.34
    );
    const magnet = effects.remaining('Magnet boost', cityTime) ? 1.35 : 1;
    const playerRadius = (currentRadius = mission.radius + massBonus);
    defense.setBoosts(magnet, effects.remaining('Score ×2', cityTime) ? 2 : 1);
    const time = cityTime * 1000;

    const along = Number(keys.has('ArrowUp')) - Number(keys.has('ArrowDown'));
    const across =
      Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft'));
    orbit.getForward(forward);
    right.crossVectors(forward, up);
    input.copy(forward).multiplyScalar(along).addScaledVector(right, across);
    input.y = Number(keys.has('KeyE')) - Number(keys.has('KeyQ'));

    const movementDelta = Math.min(elapsed, 0.2);
    motion.update(movementDelta, input, along, across, playerRadius, right);
    if (
      motion.mode !== lastMode ||
      (detail &&
        motion.velocity.lengthSq() > 18 &&
        Math.floor(cityTime * 25) !== Math.floor((cityTime - delta) * 25))
    ) {
      defense.movementEffect(
        hole.position,
        motion.mode !== 'Flight',
        motion.mode !== lastMode
      );
      if (motion.mode === 'Wall' && lastMode !== 'Wall') visual.burst(0.43);
      lastMode = motion.mode;
    }
    let attracting = false;

    for (let index = collectibles.length - 1; index >= 0; index -= 1) {
      const item = collectibles[index];
      if (!item) continue;
      if (item.absorbing) {
        item.elapsed += delta;
        const progress = THREE.MathUtils.clamp(item.elapsed / 0.78, 0, 1);
        attracting = true;
        const pull = progress * progress * (1.4 - 0.4 * progress);
        const angle =
          Math.atan2(item.startPosition.z, item.startPosition.x) +
          pull * Math.PI * 3.5;
        const distance =
          Math.hypot(item.startPosition.x, item.startPosition.z) * (1 - pull);
        item.root.position.set(
          hole.position.x + Math.cos(angle) * distance,
          hole.position.y +
            item.startPosition.y * (1 - pull) +
            Math.sin(Math.PI * progress) * 0.42,
          hole.position.z + Math.sin(angle) * distance
        );
        item.root.scale.setScalar(1 - pull);
        item.root.rotation.y += delta * (2 + progress * 13);
        item.root.rotation.z += delta * progress * 4;
        if (progress === 1) {
          if (mission.collect(item.growth)) {
            onGuidanceAction?.('trash');
            if (item.id !== undefined && item.pickup) {
              const collected = {
                id: item.id,
                at: Math.round(duration * 1000),
                ...item.pickup,
              };
              if (daily)
                dailyPickups.push({ ...collected, effectsTime: cityTime });
              else scoreEvents.push({ kind: 'garbage', ...collected });
            }
            effects.score(
              hole.position,
              defense.collect(hole.position),
              cityTime
            );
            visual.burst(0.48);
            audio.play('collect');
          }
          scene.remove(item.root);
          collectibles.splice(index, 1);
          cleanup?.points.splice(index, 1);
          publishProgress();
        }
        continue;
      }

      const dx = hole.position.x - item.home.x;
      const dz = hole.position.z - item.home.z;
      const pull =
        Math.max(0, 1 - Math.hypot(dx, hole.position.y, dz) / 9) * 0.19;
      if (
        pull ||
        item.position.x !== item.home.x ||
        item.position.z !== item.home.z
      ) {
        const ease = 1 - Math.exp(-delta * 7);
        looseDebris.set(
          THREE.MathUtils.lerp(item.position.x, item.home.x + dx * pull, ease),
          0.3,
          THREE.MathUtils.lerp(item.position.z, item.home.z + dz * pull, ease)
        );
        if (
          supportsGround(looseDebris.x, looseDebris.z) &&
          !obstacles.some((hull) => hull.distanceToPoint(looseDebris) < 0.32)
        ) {
          item.position.x = looseDebris.x;
          item.position.z = looseDebris.z;
          item.root.position.x = looseDebris.x;
          item.root.position.z = looseDebris.z;
          if (
            !pull &&
            Math.hypot(
              item.position.x - item.home.x,
              item.position.z - item.home.z
            ) < 0.005
          ) {
            item.root.position.x = item.position.x = item.home.x;
            item.root.position.z = item.position.z = item.home.z;
          }
        }
      }
      item.root.rotation.y += delta * 1.4;
      item.root.position.y = Math.sin(time * 0.002 + item.position.x) * 0.08;
      const distance = Math.hypot(
        item.position.x - hole.position.x,
        0.55 - hole.position.y,
        item.position.z - hole.position.z
      );
      if (distance <= (playerRadius * 1.42 + item.radius + 0.83) * magnet) {
        item.absorbing = true;
        if (item.id !== undefined)
          item.pickup = {
            x: hole.position.x,
            y: hole.position.y,
            z: hole.position.z,
          };
        item.elapsed = 0;
        item.startPosition.copy(item.root.position).sub(hole.position);
      }
    }

    const gravity =
      pointerMode === 'gravity' ||
      keys.has('ShiftLeft') ||
      keys.has('ShiftRight') ||
      keys.has('Space');
    if (gravity && phase === 'RESCUE') onGuidanceAction?.('defend');
    const strength = defense.update(
      delta,
      cityTime,
      hole.position,
      playerRadius,
      gravity,
      detail,
      onMessage,
      phase === 'RESCUE',
      clockDelta,
      !!cleanup && collectibles.length === 0
    );
    let changedHull = false;
    for (const hull of destructibleHulls) {
      const damage = defense.structureDamage(hull.root);
      const revision = damage?.revision ?? 0;
      if (hull.revision === revision) continue;
      hull.revision = revision;
      hull.box.copy(hull.intact);
      hull.fragments.forEach((fragment) => fragment.makeEmpty());
      if (damage) {
        const pieces = splitStructureBounds(hull.intact, damage.tiles);
        if (pieces) {
          hull.box.makeEmpty();
          for (const [index, piece] of pieces.entries()) {
            const fragment = hull.fragments[index];
            if (fragment) fragment.copy(piece);
            else if (!piece.isEmpty()) {
              hull.fragments[index] = piece;
              obstacles.push(piece);
            }
          }
        } else {
          surfaceParts.set(
            hull.box,
            hull.facade.flatMap(
              (part) =>
                splitStructureBounds(part, damage.tiles)?.filter(
                  (piece) => !piece.isEmpty()
                ) ?? [part]
            )
          );
        }
      } else {
        surfaceParts.set(hull.box, hull.facade);
      }
      changedHull = true;
    }
    if (changedHull) motion.reconcileBounds(playerRadius);
    const surface = motion.surface;
    visualNormal.copy(motion.normal);
    if (motion.mode === 'Flight') {
      visualNormal.subVectors(camera.position, hole.position).normalize();
      if (visualNormal.y < 0) visualNormal.negate();
    }
    visualPose.setFromUnitVectors(up, visualNormal);
    if (surface) {
      positionGuardianVisual(
        visualContact,
        hole.position,
        visualNormal,
        playerRadius,
        surface,
        obstacles,
        surfaceParts
      );
      appearance.position.subVectors(visualContact, hole.position);
      appearance.quaternion.copy(visualPose);
    } else {
      appearance.position.set(0, 0, 0);
      appearance.quaternion.slerp(visualPose, 1 - Math.exp(-delta * 15));
    }
    lens.position.y = surface ? 0.11 : 0.09;
    if (cityTime >= nextPrediction || defense.outcome !== 'active') {
      nextPrediction = cityTime + 0.1;
      predictedImpacts = defense.predictedImpacts(
        hole.position,
        playerRadius,
        gravity,
        delta
      );
    }
    // Point the map arrow where the camera faces: the direction "forward"
    // (the Up key) moves you, so it turns as the view is rotated.
    orbit.getForward(navigationHeading);
    drawMap(
      hole.position,
      predictedImpacts,
      navigationHeading,
      cleanup?.points
    );
    effects.update(cityTime, predictedImpacts);
    updateGuidanceArrow(cityTime);
    mission.finish(defense.outcome);
    audio.update(mission.phase);
    if (defense.outcome !== 'active') audio.play(defense.outcome);
    visual.update(
      delta,
      cityTime,
      playerRadius,
      Math.max(strength, attracting ? 0.44 : 0),
      motion.mode === 'Flight',
      detail,
      motion.mode === 'Wall',
      motion.velocity.length(),
      !!surface
    );
    lens.visible = detail && strength > 0.65;
    ended = defense.outcome !== 'active';
    if (ended || cityTime >= nextHud) {
      nextHud = cityTime + 0.2;
      publishProgress();
    }
    orbit.update(movementDelta);
    // Keep the depth buffer precise enough for close facade layers in the overhead view.
    const nearPlane = Math.max(0.25, (camera.position.y - 65) * 0.018);
    if (Math.abs(camera.near - nearPlane) > 0.05) {
      camera.near = nearPlane;
      camera.updateProjectionMatrix();
    }
    if (ended) wallHint.hide();
    else {
      const now = timestamp / 1000;
      const usingTouch =
        !along && !across && !input.y && (touchHeld || now < touchRetryUntil);
      const intent = usingTouch
        ? touchIntent.subVectors(touchTarget, hole.position).setY(0)
        : along || across
          ? input
          : undefined;
      orbit.getForward(forward);
      right.crossVectors(forward, up);
      wallHint.update(
        now,
        movementDelta,
        intent,
        along,
        usingTouch,
        forward,
        right
      );
    }
    updateCityEnvironment(delta);
    const flight = defense.meteorPresence(camera.position, cityTime, detail);
    audio.meteorFlight(ended ? 0 : flight);
    renderView();
    viewDirty = false;
  };
  frame = window.requestAnimationFrame(animate);

  return {
    dailyResult: (): DailyEvidence => ({
      duration: Math.round(duration * 1000),
      outcome: defense.outcome,
      scoreBoost: dailyScoreBoost,
      pickups: dailyPickups,
    }),
    standardResult: () => ({
      duration: Math.round(duration * 1000),
      rescue: defense.rescueTime(),
      outcome: defense.outcome,
      events: scoreEvents,
    }),
    followWallHint: wallHint.follow,
    resetCamera: orbit.reset,
    overviewCamera: orbit.overview,
    zoomCamera: orbit.zoom,
    setTouchLook(enabled: boolean) {
      touchLook = enabled;
    },
    setGuidanceTarget(target: GameplayGuidanceTarget) {
      guidanceTarget = target;
      if (!target) guidanceArrow.visible = false;
    },
    setAudio(settings: AudioSettings) {
      audio.configure(settings);
    },
    playUiCue(cue: UiCue) {
      audio.playUiCue(cue);
    },
    setPaused(active: boolean) {
      if (paused && !active) previousTime = undefined;
      paused = active;
      if (active) audio.pause();
      handleBlur();
    },
    setCameraSensitivity: orbit.setSensitivity,
    setDetail(enabled: boolean) {
      detail = enabled;
      renderer.setPixelRatio(
        Math.min(window.devicePixelRatio, enabled ? maxPixelRatio : 1)
      );
      renderer.shadowMap.enabled = enabled;
      renderer.transmissionResolutionScale = enabled ? 0.5 : 1;
      resize();
    },
    dispose() {
      window.cancelAnimationFrame(frame);
      wallHint.hide();
      resizeObserver.disconnect();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('visibilitychange', handleBlur);
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerup', endPointer);
      canvas.removeEventListener('pointercancel', endPointer);
      canvas.removeEventListener('lostpointercapture', endPointer);
      container.removeEventListener('dblclick', preventZoom);
      for (const event of pinchEvents)
        wheelArea.removeEventListener(event, handleTrackpadPinch);
      wheelArea.removeEventListener('wheel', handleWheel);
      canvas.removeEventListener('contextmenu', handleContextMenu);
      clearGarbage();
      defense.disposeDestruction();
      effects.dispose();
      disposeSceneObject(scene);
      coast.dispose();
      city.dispose();
      atmosphere.dispose();
      metro.dispose();
      audio.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
};
