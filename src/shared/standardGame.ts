export const STANDARD_POINTS = { garbage: 10, asteroid: 50 };
export const STANDARD_START = { x: -18, z: 0 };
export const CLEANUP_SECONDS = 60;
export const WARNING_SECONDS = 5;
export const RESCUE_SECONDS = 180;

export const standardAsteroidInterval = (elapsed: number) =>
  elapsed < 54 ? 21 : elapsed < 118 ? 12 : 8;

export const standardAsteroidSize = (index: number) =>
  index % 4 === 0 ? 'Large' : index % 2 === 0 ? 'Medium' : 'Small';

export const standardScore = (
  garbageCollected: number,
  asteroidsCaptured: number
) => {
  const garbageScore = garbageCollected * STANDARD_POINTS.garbage;
  const asteroidScore = asteroidsCaptured * STANDARD_POINTS.asteroid;
  return {
    garbageCollected,
    asteroidsCaptured,
    garbageScore,
    asteroidScore,
    finalScore: garbageScore + asteroidScore,
  };
};

const clusters = [
  [-18, 0],
  [-18, -9],
  [-18, -21],
  [-18, -35],
  [3, 0],
  [21, -23],
  [37, 0],
  [-25, 5.5],
  [-8, -5.5],
  [26, -26.5],
  [-27, -48],
  [-42, -28],
  [42, -42],
  [56, -50],
  [32, -55],
  [48, -60],
  [-80, -78],
  [-36, -78],
  [4, -78],
  [45, -78],
  [89, -78],
  [-145, -88],
  [-61, -88],
  [107, -88],
  [-124, -119],
  [-36, -119],
  [45, -119],
  [133, -119],
  [-80, -160],
  [4, -160],
  [89, -201],
  [-124, -242],
  [45, -242],
];
const offsets = [
  [-2.1, -2],
  [-0.4, -2.9],
  [1.1, -2.4],
  [2.7, -0.7],
  [0.4, 2.2],
];

export const standardDebris = clusters.flatMap(([x = 0, z = 0], cluster) =>
  offsets
    .map(([dx = 0, dz = 0], index) => ({
      id: cluster * offsets.length + index,
      x: x + dx,
      z: z + dz,
      kind: cluster + index,
    }))
    .filter(({ id }) => id !== 4)
);
