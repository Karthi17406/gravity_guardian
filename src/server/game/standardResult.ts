import {
  CLEANUP_SECONDS,
  RESCUE_SECONDS,
  WARNING_SECONDS,
  STANDARD_START,
  standardAsteroidInterval,
  standardAsteroidSize,
  standardDebris,
  standardScore,
} from '../../shared/standardGame';
import type { ScoreEvent, ScoreBreakdown } from '../../shared/player';

const second = 1000;
const cleanup = CLEANUP_SECONDS * second;
const opening = (CLEANUP_SECONDS + WARNING_SECONDS) * second;
const rescueLimit = RESCUE_SECONDS * second;
const debrisById = new Map(standardDebris.map((item) => [item.id, item]));
const firstPossibleSpawns: number[] = [];
for (
  let elapsed = 0;
  elapsed < RESCUE_SECONDS - 12;
  elapsed += standardAsteroidInterval(elapsed)
)
  firstPossibleSpawns.push(elapsed * second);

const integerIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= min &&
  value <= max;

const coordinate = (
  value: unknown,
  min: number,
  max: number
): value is number =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value >= min &&
  value <= max;

const readEvent = (
  value: unknown,
  duration: number
): ScoreEvent | undefined => {
  if (
    !value ||
    typeof value !== 'object' ||
    !('kind' in value) ||
    !('id' in value) ||
    !('at' in value) ||
    !integerIn(value.at, 0, duration)
  )
    return;
  const { id, at } = value;
  if (
    value.kind === 'garbage' &&
    integerIn(id, 0, standardDebris.length) &&
    at >= 750 &&
    at < cleanup &&
    'x' in value &&
    'y' in value &&
    'z' in value &&
    coordinate(value.x, -220, 220) &&
    coordinate(value.y, 0, 16) &&
    coordinate(value.z, -310, 45)
  ) {
    const item = debrisById.get(id);
    if (
      item &&
      Math.hypot(item.x - value.x, item.z - value.z, value.y - 0.55) <= 12
    ) {
      return { kind: 'garbage', id, at, x: value.x, y: value.y, z: value.z };
    }
  }
  if (
    value.kind === 'asteroid' &&
    integerIn(id, 1, firstPossibleSpawns.length) &&
    'spawn' in value &&
    'rescue' in value &&
    integerIn(
      value.spawn,
      firstPossibleSpawns[id - 1]! - 1,
      rescueLimit - 12000
    ) &&
    integerIn(value.rescue, value.spawn + 750, rescueLimit) &&
    value.rescue - value.spawn <= 31500 &&
    at >= opening + value.rescue - 85
  ) {
    return {
      kind: 'asteroid',
      id,
      at,
      spawn: value.spawn,
      rescue: value.rescue,
    };
  }
};

export const checkStandardResult = (
  value: unknown,
  serverElapsed: number
): ScoreBreakdown | undefined => {
  if (
    !value ||
    typeof value !== 'object' ||
    !('outcome' in value) ||
    !('duration' in value) ||
    !('rescue' in value) ||
    !('events' in value) ||
    !integerIn(value.duration, opening, serverElapsed + 1000) ||
    !integerIn(value.rescue, 0, rescueLimit) ||
    value.duration < opening + value.rescue - 85 ||
    (value.outcome !== 'victory' && value.outcome !== 'defeat') ||
    (value.outcome === 'victory' && value.rescue !== rescueLimit) ||
    !Array.isArray(value.events) ||
    value.events.length > standardDebris.length + firstPossibleSpawns.length
  )
    return;

  const garbage = new Set<number>();
  const captures = new Map<number, number>();
  let previous = { ...STANDARD_START, at: 0 };
  let previousAt = 0;
  for (const raw of value.events) {
    const event = readEvent(raw, value.duration);
    if (!event || event.at < previousAt) return;
    previousAt = event.at;
    if (event.kind === 'garbage') {
      if (
        garbage.has(event.id) ||
        Math.hypot(event.x - previous.x, event.z - previous.z) >
          31 * ((event.at - previous.at) / second + 0.9)
      )
        return;
      garbage.add(event.id);
      previous = event;
    } else {
      if (captures.has(event.id) || event.rescue > value.rescue) return;
      captures.set(event.id, event.spawn);
    }
  }
  let previousWave: { id: number; spawn: number } | undefined;
  for (const [id, spawn] of [...captures].sort(([a], [b]) => a - b)) {
    if (
      previousWave &&
      spawn - previousWave.spawn <
        (standardAsteroidInterval(previousWave.spawn / second) +
          (id - previousWave.id - 1) * 8) *
          second -
          5
    )
      return;
    previousWave = { id, spawn };
  }
  if (value.outcome === 'defeat') {
    const { rescue } = value;
    // Even under ideal attack timing, eight protected sites need sixteen damage points.
    const possibleDamage = firstPossibleSpawns.reduce(
      (sum, at, index) =>
        at >= rescue || captures.has(index + 1)
          ? sum
          : sum + (standardAsteroidSize(index + 1) === 'Large' ? 2 : 1),
      0
    );
    if (possibleDamage < 16) return;
  }
  return standardScore(garbage.size, captures.size);
};
