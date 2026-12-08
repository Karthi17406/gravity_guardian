import assert from 'node:assert/strict';
import test from 'node:test';

const reload = () =>
  import(`../src/client/leaderboard.ts?page=${crypto.randomUUID()}`);
const openBrowserStorage = () => {
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
};

test('the standalone player, latest score and higher personal best survive reloads', async () => {
  openBrowserStorage();
  let game = await reload();
  game.rememberLocalName('Karthi');
  game.saveScore({ id: 'first', name: 'Karthi', score: 80, duration: 245 });

  game = await reload();
  assert.equal(game.readLocalName(), 'Karthi');
  assert.equal(game.readLocalScore(' Karthi ').bestScore, 80);
  game.saveScore({ id: 'second', name: 'karthi', score: 30, duration: 245 });

  game = await reload();
  assert.equal(game.readLocalScore('Karthi').bestScore, 80);
  assert.equal(game.readLocalScore('Karthi').latestScore, 30);
  game.saveScore({ id: 'first', name: 'Karthi', score: 80, duration: 245 });
  assert.equal(game.readLocalScore('Karthi').latestScore, 30);
  assert.equal(game.readLocalScore('Nova'), undefined);
});

test('existing scores in the current scoring format survive the storage change', async () => {
  openBrowserStorage();
  localStorage.setItem(
    'gravityGuardianScores.v2',
    JSON.stringify([
      { id: 'old-run', name: 'Karthi', score: 70, duration: 245 },
    ])
  );
  localStorage.setItem(
    'gravityGuardianBest.v2',
    JSON.stringify([['Karthi', 120]])
  );
  let game = await reload();
  assert.equal(game.readLocalName(), 'Karthi');
  assert.equal(game.readLocalScore('Karthi').bestScore, 120);
  assert.equal(game.readLocalScore('Karthi').latestScore, null);
  game.rememberLocalName('Karthi');
  game.saveScore({ id: 'new-run', name: 'Karthi', score: 20, duration: 245 });
  game = await reload();
  assert.deepEqual(
    game.readScores().map(({ score }) => score),
    [70, 20]
  );
  assert.equal(game.readLocalScore('Karthi').bestScore, 120);
});

test('standalone journey uses a stable local id and persists one increment per day', async () => {
  openBrowserStorage();
  let game = await reload();
  const first = game.completeLocalMission(Date.UTC(2026, 0, 1, 12));
  const repeated = game.completeLocalMission(Date.UTC(2026, 0, 1, 18));
  assert.equal(first.playerId, repeated.playerId);
  assert.equal(first.journey.currentStreak, 1);
  assert.equal(repeated.journey.currentStreak, 1);

  game.rememberLocalName('A different display name');
  game = await reload();
  const nextDay = game.completeLocalMission(Date.UTC(2026, 0, 2, 12));
  assert.equal(nextDay.playerId, first.playerId);
  assert.equal(nextDay.journey.currentStreak, 2);
  assert.equal(game.readLocalJourney().unlockedCheckpoints, 2);

  game = await reload();
  assert.equal(
    game.readLocalJourney(Date.UTC(2026, 0, 4, 12)).currentStreak,
    0
  );
  assert.equal(
    game.readLocalJourney(Date.UTC(2026, 0, 4, 12)).unlockedCheckpoints,
    2
  );
});
