export const CLEANER_SECONDS = 60;
export const CLEANER_RADIUS = 0.52;
export const CLEANER_POINTS = 50;
export const CLEANER_COMPLETION_BONUS = 500;
export const SCORE_BOOST = { x: -28, z: -48, seconds: 16 };

export const cleanersRoute: readonly [number, number][] = [
  [-18, -4],
  [-18, -18],
  [-35, -16],
  [-42, -29],
  [-42, -48],
  [-62, -48],
  [-80, -51],
  [-80, -78],
  [-124, -78],
  [-124, -119],
  [-124, -160],
  [-80, -160],
  [-36, -160],
  [4, -160],
  [4, -201],
  [4, -242],
  [45, -242],
  [89, -242],
  [89, -201],
  [133, -201],
  [133, -160],
  [133, -119],
  [89, -119],
  [45, -119],
  [45, -79],
  [45, -68],
];

const roadOffsets: readonly [number, number][] = [
  [-0.9, 0],
  [0.9, 0.7],
  [0, -1.25],
];

export const roadDebris = (
  route: readonly [number, number][] = cleanersRoute,
  variety = 0
) =>
  route.flatMap(([x, z], index) =>
    roadOffsets.map(([dx, dz], offset) => ({
      id: index * roadOffsets.length + offset,
      x: x + dx,
      z: z + dz,
      kind: variety + index + offset,
    }))
  );
