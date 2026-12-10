import { useEffect, useId, useState } from 'react';
import type { DailyLeaderboard } from '../shared/dailyChallenge';
import { loadDailyLeaderboard } from './playerData';

export const DailyRankings = ({
  date,
  archived = false,
  showPlacement = false,
}: {
  date: string;
  archived?: boolean;
  showPlacement?: boolean;
}) => {
  const titleId = useId();
  const [board, setBoard] = useState<DailyLeaderboard | 'error'>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void loadDailyLeaderboard(
      AbortSignal.any([controller.signal, AbortSignal.timeout(7000)]),
      archived ? date : undefined
    )
      .then((result) => {
        if (!controller.signal.aborted)
          setBoard(result.date === date ? result : 'error');
      })
      .catch(() => {
        if (!controller.signal.aborted) setBoard('error');
      });
    return () => controller.abort();
  }, [archived, attempt, date]);

  return (
    <section className="daily-leaderboard" aria-labelledby={titleId}>
      <header className="score-art ranking-banner">
        <h4 id={titleId}>Daily Top 10</h4>
        <time dateTime={date}>{date} UTC</time>
      </header>
      {!board ? (
        <p role="status">Loading…</p>
      ) : board === 'error' ? (
        <>
          <p role="status">Rankings unavailable.</p>
          <button
            type="button"
            onClick={() => {
              setBoard(undefined);
              setAttempt((value) => value + 1);
            }}
          >
            Retry
          </button>
        </>
      ) : board.top.length === 0 ? (
        <p role="status">No scores yet.</p>
      ) : (
        <>
          {board.personal && (
            <p className="daily-leaderboard-personal" role="status">
              Your rank <strong>#{board.personal.rank.toLocaleString()}</strong>
              {' · Best '}
              {board.personal.bestScore.toLocaleString()}
              {showPlacement && board.personal.rank <= 10 && ' · Top 10'}
            </p>
          )}
          <table aria-label="Daily Challenge Top 10">
            <thead>
              <tr>
                <th scope="col">Rank</th>
                <th scope="col">Player</th>
                <th scope="col">Score</th>
              </tr>
            </thead>
            <tbody>
              {board.top.map(({ rank, username, bestScore, you }) => (
                <tr key={rank} data-rank={rank} data-you={you}>
                  <td>{rank}</td>
                  <td>
                    {username}
                    {you && <span className="daily-leaderboard-you">You</span>}
                  </td>
                  <td>{bestScore.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
};
