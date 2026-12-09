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
  return values;
};

test('the standalone player, latest score and higher personal best survive reloads', async () => {
  openBrowserStorage();
  let game = await reload();
  const playerId = game.rememberLocalName('Karthi');
  game.saveScore(
    { id: 'first', name: 'Karthi', score: 80, duration: 245 },
    playerId
  );

  game = await reload();
  assert.equal(game.readLocalName(), 'Karthi');
  assert.equal(game.readLocalPersonalBestById(playerId).bestScore, 80);
  assert.equal(game.readLocalScore(' Karthi ').bestScore, 80);
  game.saveScore(
    { id: 'second', name: 'karthi', score: 30, duration: 245 },
    playerId
  );

  game = await reload();
  assert.equal(game.readLocalScore('Karthi').bestScore, 80);
  assert.equal(game.readLocalScore('Karthi').latestScore, 30);
  game.saveScore(
    { id: 'first', name: 'Karthi', score: 80, duration: 245 },
    playerId
  );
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
  const playerId = game.rememberLocalName('Karthi');
  assert.equal(game.markLocalGameplayGuidanceSeen(playerId), false);
  game.saveScore(
    { id: 'new-run', name: 'Karthi', score: 20, duration: 245 },
    playerId
  );
  game = await reload();
  assert.deepEqual(
    game.readScores().map(({ score }) => score),
    [70, 20]
  );
  assert.equal(game.readLocalScore('Karthi').bestScore, 120);
});

test('legacy local saves discard mountain journey data without losing player records', async () => {
  const storage = openBrowserStorage();
  storage.set(
    'gravityGuardianLocal.v1',
    JSON.stringify({
      localPlayerId: 'local-nova',
      currentPlayer: 'Nova',
      scores: [],
      players: [
        {
          playerId: 'local-nova-player',
          name: 'Nova',
          bestScore: 1200,
          latestScore: 1200,
          latestRunId: 'previous-run',
          firstGameplayGuidanceSeen: true,
        },
      ],
      journey: {
        currentStreak: 7,
        longestStreak: 7,
        lastCompletedDay: '2026-12-08',
        unlockedCheckpoints: 7,
        unlockedMilestones: [1, 3, 5, 7],
      },
    })
  );
  const game = await reload();
  assert.equal(game.readLocalName(), 'Nova');
  assert.equal(game.readLocalPersonalBest('Nova').bestScore, 1200);
  assert.equal(
    'journey' in JSON.parse(storage.get('gravityGuardianLocal.v1')),
    false
  );
});

test('standalone personal best handles first, lower, matching and higher scores per player', async () => {
  openBrowserStorage();
  let game = await reload();
  const firstView = game.readLocalPersonalBest('Nova');
  assert.equal(firstView.bestScore, 0);
  assert.equal(firstView.hasPlayed, false);

  const novaId = game.rememberLocalName('Nova');
  assert.equal(game.readLocalPersonalBest('Nova').playerId, novaId);
  game.saveScore(
    { id: 'nova-2500', name: 'Nova', score: 2500, duration: 245 },
    novaId
  );
  assert.equal(game.readLocalPersonalBest('Nova').bestScore, 2500);

  game.saveScore(
    { id: 'nova-2000', name: 'Nova', score: 2000, duration: 245 },
    novaId
  );
  assert.equal(game.readLocalPersonalBest('Nova').bestScore, 2500);
  game.saveScore(
    { id: 'nova-match', name: 'Nova', score: 2500, duration: 245 },
    novaId
  );
  assert.equal(game.readLocalPersonalBest('Nova').bestScore, 2500);
  game.saveScore(
    { id: 'nova-3000', name: 'Nova', score: 3000, duration: 245 },
    novaId
  );
  assert.equal(game.readLocalPersonalBest('Nova').bestScore, 3000);

  const orionId = game.rememberLocalName('Orion');
  const orion = game.readLocalPersonalBest('Orion');
  assert.equal(orion.bestScore, 0);
  assert.notEqual(orionId, novaId);
  game.saveScore(
    { id: 'orion-1200', name: 'Orion', score: 1200, duration: 245 },
    orionId
  );
  assert.equal(game.readLocalPersonalBest('Orion').bestScore, 1200);
  assert.equal(game.readLocalPersonalBest('Nova').bestScore, 3000);
  game.rememberLocalName('Nova');
  assert.equal(game.readLocalPersonalBest('Nova').bestScore, 3000);

  game = await reload();
  assert.equal(game.readLocalPersonalBest('Nova').bestScore, 3000);
  assert.equal(game.readLocalPersonalBest('Nova').playerId, novaId);
  assert.equal(game.readLocalPersonalBest('Orion').bestScore, 1200);
});

test('first-game guidance is persisted once per stable local player ID', async () => {
  openBrowserStorage();
  let game = await reload();
  const novaId = game.rememberLocalName('Nova');

  assert.equal(game.markLocalGameplayGuidanceSeen(novaId), true);

  game = await reload();
  assert.equal(game.markLocalGameplayGuidanceSeen(novaId), false);

  const orionId = game.rememberLocalName('Orion');
  assert.notEqual(orionId, novaId);
  assert.equal(game.markLocalGameplayGuidanceSeen(orionId), true);
});
