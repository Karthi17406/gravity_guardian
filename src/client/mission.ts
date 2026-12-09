import { SHRINKING_BLACK_HOLE } from '../shared/dailyChallenge.ts';
import type { DefenseProgress } from './cityDefense';
import type { ExtraMode } from './gameModes';

import { CLEANUP_SECONDS, WARNING_SECONDS } from '../shared/standardGame.ts';
export { CLEANUP_SECONDS, WARNING_SECONDS, SHRINKING_BLACK_HOLE };
export const START_RADIUS = 0.52;
const LARGE_LEVEL_MAX = 2.7;
const thresholds = [START_RADIUS, 0.8, 1.12, 1.48, LARGE_LEVEL_MAX];

export type MissionPhase =
  'CLEANING' | 'WARNING' | 'RESCUE' | 'VICTORY' | 'GAME_OVER';

type MissionOptions = { shrinkingBlackHole?: boolean };

export const createMission = (
  rules?: ExtraMode,
  { shrinkingBlackHole = false }: MissionOptions = {}
) => {
  let elapsed = 0;
  let phase: MissionPhase = rules?.meteors ? 'RESCUE' : 'CLEANING';
  let radius = rules?.radius ?? START_RADIUS;
  const startingRadius = radius;
  const minimumRadius = Math.min(
    startingRadius,
    SHRINKING_BLACK_HOLE.minimumRadius
  );
  let targetRadius = radius;
  let items = 0;
  let challengeFailed = false;

  const seconds = () =>
    Math.max(
      0,
      Math.ceil(
        (phase === 'CLEANING'
          ? CLEANUP_SECONDS
          : CLEANUP_SECONDS + WARNING_SECONDS) - elapsed
      )
    );

  return {
    get phase() {
      return phase;
    },
    get radius() {
      return radius;
    },
    get seconds() {
      return seconds();
    },
    get challengeFailed() {
      return challengeFailed;
    },
    advance(seconds: number, animationDelta = seconds) {
      if (phase === 'VICTORY' || phase === 'GAME_OVER') return;
      if (!rules) {
        if (phase !== 'RESCUE') elapsed += seconds;
        if (elapsed >= CLEANUP_SECONDS + WARNING_SECONDS) phase = 'RESCUE';
        else if (elapsed >= CLEANUP_SECONDS) phase = 'WARNING';
      }
      if (shrinkingBlackHole)
        targetRadius = Math.max(
          minimumRadius,
          targetRadius -
            SHRINKING_BLACK_HOLE.shrinkPerSecond * Math.max(0, seconds)
        );
      if (phase === 'CLEANING' || phase === 'RESCUE' || shrinkingBlackHole)
        radius +=
          (targetRadius - radius) * (1 - Math.exp(-12 * animationDelta));
      if (
        shrinkingBlackHole &&
        targetRadius <= minimumRadius &&
        radius <= minimumRadius + 0.002
      ) {
        radius = minimumRadius;
        targetRadius = minimumRadius;
        challengeFailed = true;
        phase = 'GAME_OVER';
      }
    },
    collect(growth: number) {
      if (
        phase !== 'CLEANING' &&
        !(phase === 'RESCUE' && rules?.debris === 'events')
      )
        return false;
      items += 1;
      const restored = growth / (1 + Math.max(0, targetRadius - 1) * 1.8);
      targetRadius = shrinkingBlackHole
        ? Math.min(
            startingRadius,
            targetRadius + restored * SHRINKING_BLACK_HOLE.absorptionRestore
          )
        : targetRadius + restored;
      return true;
    },
    absorb(growth: number) {
      if (phase !== 'RESCUE') return;
      const restored = growth / (1 + Math.max(0, targetRadius - 1.5) * 1.05);
      targetRadius = shrinkingBlackHole
        ? Math.min(
            startingRadius,
            targetRadius + restored * SHRINKING_BLACK_HOLE.absorptionRestore
          )
        : targetRadius + restored;
    },
    finish(outcome: DefenseProgress['outcome']) {
      if (outcome === 'active' || (!rules && phase !== 'RESCUE')) return;
      phase = outcome === 'victory' ? 'VICTORY' : 'GAME_OVER';
    },
    progress() {
      const level = thresholds
        .slice(0, 4)
        .filter((threshold) => radius >= threshold).length;
      const low = thresholds[level - 1] ?? START_RADIUS;
      const high = thresholds[level] ?? LARGE_LEVEL_MAX;
      return {
        phase,
        itemsEaten: items,
        level,
        growthPercent:
          high > low
            ? Math.max(
                0,
                Math.min(100, Math.round((100 * (radius - low)) / (high - low)))
              )
            : 0,
        phaseSeconds: seconds(),
        holeDiameter: radius * 2,
        challenge: shrinkingBlackHole
          ? {
              modifier: SHRINKING_BLACK_HOLE.label,
              currentRadius: radius,
              startingRadius,
              minimumRadius,
              critical:
                radius <=
                minimumRadius +
                  (startingRadius - minimumRadius) *
                    SHRINKING_BLACK_HOLE.criticalFraction,
              failed: challengeFailed,
            }
          : null,
      };
    },
  };
};
