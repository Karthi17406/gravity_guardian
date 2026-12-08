export type GameMode =
  'standard' | 'cleaner' | 'buildings' | 'chaos' | 'meteor';
export type MeteorSize = 'Small' | 'Medium' | 'Large';

export type MeteorRules = {
  first: number;
  interval: [opening: number, finale: number];
  travel: [minimum: number, maximum: number];
  capacity: number;
  rank: readonly MeteorSize[];
};

export type Lighting = { solarOffset: number; tint: number; amount: number };

type ScoreRules = {
  standing: number;
  destroyed: number;
  allStanding: number;
  survival: number;
  undamaged: number;
  perSecond: number;
  cleanup: number;
};

type ModeCard = {
  title: string;
  description: string;
  objective: string;
  difficulty: string;
};

export type ExtraMode = ModeCard & {
  seconds: number;
  radius: number;
  debris: 'city' | 'events' | 'none';
  meteors: MeteorRules | null;
  sites?: readonly string[];
  buildingHealth: boolean;
  salvage: boolean;
  randomEvents?: boolean;
  score: Partial<ScoreRules>;
  lighting: Lighting;
  musicPace: number;
};

export const modes = {
  standard: {
    title: 'Standard Game',
    description: 'Swallow trash to grow your black hole.',
    objective: 'Then stop asteroids before they hit the city.',
    difficulty: 'Normal',
  },
  cleaner: {
    title: 'City Cleaner',
    description: 'Find trash on roads across the city.',
    objective: 'Collect all the trash in 60 seconds.',
    difficulty: 'Moderate',
    seconds: 60,
    radius: 0.52,
    debris: 'city',
    meteors: null,
    buildingHealth: false,
    salvage: false,
    score: { cleanup: 500 },
    lighting: { solarOffset: 13, tint: 0xffefd2, amount: 0.13 },
    musicPace: 0.82,
  },
  buildings: {
    title: 'Save the Buildings',
    description: 'Asteroids are headed for five buildings.',
    objective: 'Keep as many buildings standing as you can for 60 seconds.',
    difficulty: 'Hard',
    seconds: 60,
    radius: 1.02,
    debris: 'none',
    meteors: {
      first: 0,
      interval: [8.8, 5.7],
      travel: [8, 12],
      capacity: 3,
      rank: ['Small', 'Medium', 'Small', 'Large', 'Medium'],
    },
    sites: [
      'Harbor Hospital',
      'West Clinic',
      'Civic School',
      'Meridian Offices',
      'Park Conservatory',
    ],
    buildingHealth: true,
    salvage: false,
    score: { standing: 120, destroyed: 85, allStanding: 500 },
    lighting: { solarOffset: 55, tint: 0xaad7ff, amount: 0.32 },
    musicPace: 1.08,
  },
  chaos: {
    title: 'Chaos Mode',
    description: 'Watch for asteroid showers and sudden changes in gravity.',
    objective: 'Protect the city and survive for 60 seconds.',
    difficulty: 'Very hard',
    seconds: 60,
    radius: 0.94,
    debris: 'events',
    meteors: {
      first: 1,
      interval: [7.8, 5.6],
      travel: [7, 10],
      capacity: 4,
      rank: ['Small', 'Small', 'Medium', 'Large'],
    },
    buildingHealth: false,
    salvage: true,
    randomEvents: true,
    score: { standing: 100, survival: 250, perSecond: 5 },
    lighting: { solarOffset: 80, tint: 0xbe8eff, amount: 0.42 },
    musicPace: 1.24,
  },
  meteor: {
    title: 'Meteor Madness',
    description: 'Fast asteroids come from all sides.',
    objective:
      'Defend the city for 20 seconds. Earn a bonus if no building is hit.',
    difficulty: 'Extreme',
    seconds: 20,
    radius: 1.42,
    debris: 'none',
    meteors: {
      first: 0,
      interval: [3.3, 1.25],
      travel: [3.1, 5],
      capacity: 5,
      rank: ['Small', 'Medium', 'Large', 'Medium'],
    },
    buildingHealth: false,
    salvage: false,
    score: { standing: 125, survival: 500, undamaged: 350 },
    lighting: { solarOffset: 67, tint: 0xff8c68, amount: 0.45 },
    musicPace: 1.52,
  },
} satisfies Record<GameMode, ModeCard | ExtraMode>;

export const modeOrder: readonly GameMode[] = [
  'standard',
  'cleaner',
  'buildings',
  'chaos',
  'meteor',
];
export const extraMode = (mode: GameMode): ExtraMode | undefined =>
  mode === 'standard' ? undefined : modes[mode];

export const cleanupPercent = (remaining: number, total: number) =>
  total ? Math.floor((100 * (total - remaining)) / total) : 0;

export const scoreBonus = (
  rules: Partial<ScoreRules>,
  outcome: 'victory' | 'defeat',
  seconds: number,
  sites: number,
  destroyed: number,
  damageTaken: boolean
) => {
  const standing = sites - destroyed;
  const success = outcome === 'victory';
  return (
    standing * (rules.standing ?? 0) -
    destroyed * (rules.destroyed ?? 0) +
    Math.floor(seconds) * (rules.perSecond ?? 0) +
    (success
      ? (rules.survival ?? 0) +
        (rules.cleanup ?? 0) +
        (standing === sites ? (rules.allStanding ?? 0) : 0) +
        (!damageTaken ? (rules.undamaged ?? 0) : 0)
      : 0)
  );
};

export type ChaosEvent = {
  title: string;
  interval?: number;
  speed?: number;
  size?: MeteorSize;
  burst?: number;
  gravity?: number;
  debris?: boolean;
};

const chaosEvents: readonly ChaosEvent[] = [
  { title: 'Asteroid shower', interval: 0.57, burst: 2 },
  { title: 'High-speed meteors', interval: 0.78, speed: 1.55 },
  { title: 'Giant asteroid inbound', size: 'Large', interval: 0.64 },
  { title: 'Small asteroid swarm', size: 'Small', interval: 0.48, burst: 2 },
  { title: 'Gravity field surge', gravity: 1.55 },
  { title: 'Debris scattered across the city', debris: true },
];

export const chaosTimeline = (random = Math.random) => {
  const pool = [...chaosEvents];
  return Array.from({ length: pool.length }, (_, index) => ({
    at: 4 + index * 8.4 + random() * 1.7,
    event: pool.splice(Math.floor(random() * pool.length), 1)[0]!,
  }));
};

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
