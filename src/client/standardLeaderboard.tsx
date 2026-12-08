import type { LeaderboardRow, StandardLeaderboard } from '../shared/player';

const RankRows = ({ rows }: { rows: LeaderboardRow[] }) => (
  <ol className="leaderboard ranked-leaderboard">
    {rows.map(({ rank, playerName, score, you }) => (
      <li key={rank} value={rank} className={you ? 'current-score' : undefined}>
        <span className="leaderboard-position">#{rank.toLocaleString()}</span>
        <span>
          {playerName}
          {you && ' (you)'}
        </span>
        <strong>{score.toLocaleString()}</strong>
      </li>
    ))}
  </ol>
);

export const StandardRankings = ({ board }: { board: StandardLeaderboard }) => (
  <>
    <h3>Standard leaderboard</h3>
    {board.rank !== null && <p>Your rank is #{board.rank.toLocaleString()}.</p>}
    {board.top.length ? <RankRows rows={board.top} /> : <p>No scores yet.</p>}
    {board.rank !== null && board.rank > 10 && board.nearby.length > 0 && (
      <>
        <h3>Near your rank</h3>
        <RankRows rows={board.nearby} />
      </>
    )}
  </>
);
