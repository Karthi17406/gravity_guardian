import assert from 'node:assert/strict';
import test from 'node:test';
import {
  dailyChallengeAt,
  dailyScore,
  recordDailyResult,
} from '../src/shared/dailyChallenge.ts';
import { roadDebris } from '../src/shared/cityCleaner.ts';

test('the UTC boundary and rotation are deterministic across refreshes and time zones', () => {
  const utc = Date.parse('2026-12-09T23:59:59.999Z');
  const first = dailyChallengeAt(utc);
  assert.equal(first.modifier, 'shrinking');
  assert.equal(first.date, '2026-12-09');
  assert.equal(first.endsAt, utc + 1);
  assert.deepEqual(
    dailyChallengeAt(Date.parse('2026-12-10T05:29:59.999+05:30')),
    first
  );
  assert.deepEqual(
    dailyChallengeAt(Date.parse('2026-12-09T15:59:59.999-08:00')),
    first
  );
  assert.equal(dailyChallengeAt(utc + 1).modifier, 'rush');
  assert.equal(dailyChallengeAt(utc + 1).seconds, 45);
  assert.equal(dailyChallengeAt(utc + 1 + 86_400_000).modifier, 'small');
  assert.equal(
    dailyChallengeAt(utc + 1 + 2 * 86_400_000).modifier,
    'shrinking'
  );
});

test('the score scheme preserves completion and bests after a lower same-day attempt', () => {
  const challenge = dailyChallengeAt(Date.UTC(2026, 11, 9));
  const complete = dailyScore(roadDebris().length, true);
  const original = recordDailyResult(challenge, undefined, complete, true);
  const retry = recordDailyResult(
    challenge,
    original,
    dailyScore(1, false),
    false
  );
  assert.deepEqual(retry, {
    date: challenge.date,
    modifier: challenge.label,
    bestScore: 4400,
    latestScore: 50,
    completed: true,
  });
});
