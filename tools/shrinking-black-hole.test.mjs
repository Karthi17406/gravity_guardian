import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createMission,
  SHRINKING_BLACK_HOLE,
  START_RADIUS,
} from '../src/client/mission.ts';
import { extraMode } from '../src/client/gameModes.ts';

test('the modifier shrinks Standard and City Cleaner without changing normal runs', () => {
  const normalStandard = createMission();
  normalStandard.advance(5, 5);
  assert.equal(normalStandard.radius, START_RADIUS);
  assert.equal(normalStandard.progress().challenge, null);

  const cleanerRules = extraMode('cleaner');
  assert.ok(cleanerRules);
  const normalCleaner = createMission(cleanerRules);
  normalCleaner.advance(5, 5);
  assert.equal(normalCleaner.radius, cleanerRules.radius);
  assert.equal(normalCleaner.progress().challenge, null);

  for (const rules of [undefined, cleanerRules]) {
    const challenge = createMission(rules, { shrinkingBlackHole: true });
    challenge.advance(2, 2);
    assert.ok(challenge.radius < START_RADIUS);
    assert.equal(
      challenge.progress().challenge?.modifier,
      SHRINKING_BLACK_HOLE.label
    );
  }

  const cleanerChallenge = createMission(cleanerRules, {
    shrinkingBlackHole: true,
  });
  cleanerChallenge.advance(2, 2);
  const cleanerShrunkRadius = cleanerChallenge.radius;
  assert.equal(cleanerChallenge.collect(0.1), true);
  cleanerChallenge.advance(0, 0.2);
  assert.ok(cleanerChallenge.radius > cleanerShrunkRadius);
});

test('shrinking below the starting size keeps mass-tier progress finite', () => {
  const mission = createMission(undefined, { shrinkingBlackHole: true });
  mission.advance(20, 20);

  const progress = mission.progress();
  assert.equal(progress.level, 0);
  assert.equal(progress.growthPercent, 0);
  assert.ok(Number.isFinite(progress.growthPercent));
});

test('absorbing trash restores part of the challenge size', () => {
  const challenge = createMission(undefined, { shrinkingBlackHole: true });
  challenge.advance(2, 2);
  const shrunkRadius = challenge.radius;

  assert.equal(challenge.collect(0.1), true);
  challenge.advance(0, 0.2);

  assert.ok(challenge.radius > shrunkRadius);
  assert.ok(challenge.radius <= START_RADIUS);
});

test('absorbing an asteroid in rescue restores part of the challenge size', () => {
  const challenge = createMission(undefined, { shrinkingBlackHole: true });
  for (let elapsed = 0; elapsed < 60; elapsed += 5) {
    challenge.advance(5, 5);
    if (challenge.phase === 'CLEANING') challenge.collect(0.2);
  }
  challenge.advance(30, 30);
  assert.equal(challenge.phase, 'RESCUE');
  const shrunkRadius = challenge.radius;

  challenge.absorb(0.1);
  challenge.advance(0, 0.2);

  assert.ok(challenge.radius > shrunkRadius);
});

test('reaching the minimum size ends the challenge and clamps the radius', () => {
  const challenge = createMission(undefined, { shrinkingBlackHole: true });
  challenge.advance(100, 100);

  assert.equal(challenge.challengeFailed, true);
  assert.equal(challenge.phase, 'GAME_OVER');
  assert.equal(challenge.radius, SHRINKING_BLACK_HOLE.minimumRadius);
  assert.equal(challenge.collect(0.1), false);
});
