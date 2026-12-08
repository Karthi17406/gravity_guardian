import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advanceJourney,
  emptyJourney,
  visibleJourney,
} from '../src/shared/journey.ts';

const day = (offset) => Date.UTC(2026, 0, 1 + offset, 12);

test('one valid completion per UTC day advances and breaks streaks without losing unlocks', () => {
  const first = advanceJourney(emptyJourney(), day(0));
  assert.equal(first.journey.currentStreak, 1);
  assert.equal(first.journey.unlockedCheckpoints, 1);
  assert.deepEqual(first.newlyUnlocked, [1]);

  const repeat = advanceJourney(first.journey, day(0) + 60 * 60 * 1000);
  assert.deepEqual(repeat.journey, first.journey);
  assert.deepEqual(repeat.newlyUnlocked, []);

  const second = advanceJourney(repeat.journey, day(1));
  const third = advanceJourney(second.journey, day(2));
  assert.equal(third.journey.currentStreak, 3);
  assert.equal(third.journey.longestStreak, 3);
  assert.deepEqual(third.newlyUnlocked, [3]);

  const afterMissedDay = advanceJourney(third.journey, day(4));
  assert.equal(afterMissedDay.journey.currentStreak, 1);
  assert.equal(afterMissedDay.journey.unlockedCheckpoints, 3);
  assert.equal(afterMissedDay.journey.longestStreak, 3);
  assert.deepEqual(afterMissedDay.journey.unlockedMilestones, [1, 3]);
  assert.equal(visibleJourney(third.journey, day(3)).currentStreak, 3);
  const returned = visibleJourney(third.journey, day(4));
  assert.equal(returned.currentStreak, 0);
  assert.equal(returned.unlockedCheckpoints, 3);
  assert.deepEqual(returned.unlockedMilestones, [1, 3]);
});

test('the 30-day summit and every milestone unlock on consecutive calendar days', () => {
  let journey = emptyJourney();
  const allMilestones = [];
  for (let offset = 0; offset < 30; offset++) {
    const result = advanceJourney(journey, day(offset));
    journey = result.journey;
    allMilestones.push(...result.newlyUnlocked);
  }
  assert.equal(journey.currentStreak, 30);
  assert.equal(journey.unlockedCheckpoints, 30);
  assert.deepEqual(allMilestones, [1, 3, 5, 7, 15, 20, 30]);
});
