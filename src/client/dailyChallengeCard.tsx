import { useState } from 'react';
import type { DailyChallenge, DailyResult } from '../shared/dailyChallenge';

export const DailyChallengeCard = ({
  challenge,
  result,
  resultsUnavailable,
  selected,
  onPlay,
  onHistory,
}: {
  challenge: DailyChallenge;
  result: DailyResult | null;
  resultsUnavailable: boolean;
  selected: boolean;
  onPlay: () => void;
  onHistory: (() => Promise<DailyResult[]>) | undefined;
}) => {
  const [history, setHistory] = useState<DailyResult[] | 'loading' | 'error'>();
  const older = Array.isArray(history)
    ? history.filter(({ date }) => date < challenge.date)
    : [];
  return (
    <article
      className="daily-challenge-card"
      aria-labelledby="daily-challenge-title"
      data-selected={selected}
    >
      <div className="daily-challenge-copy">
        <h3 id="daily-challenge-title">Daily</h3>
        <strong>
          {challenge.label} · {challenge.seconds}s
        </strong>
        {result && <p>Best {result.bestScore.toLocaleString()}</p>}
        {resultsUnavailable && <p>Scores unavailable</p>}
      </div>
      <button
        type="button"
        className="daily-challenge-play"
        aria-label="Play Daily Challenge"
        onClick={onPlay}
      >
        Play
      </button>
      {onHistory && (
        <details
          className="daily-history"
          onToggle={(event) => {
            if (!event.currentTarget.open || history === 'loading') return;
            setHistory('loading');
            void onHistory()
              .then(setHistory)
              .catch(() => setHistory('error'));
          }}
        >
          <summary>History</summary>
          {history === 'loading' && <p role="status">Loading…</p>}
          {history === 'error' && <p role="status">History unavailable.</p>}
          {Array.isArray(history) &&
            (older.length ? (
              <ul aria-label="Past daily results">
                {older.map(({ date, modifier, bestScore, completed }) => (
                  <li key={date}>
                    <time dateTime={date}>{date}</time> · {modifier} ·{' '}
                    {completed ? 'Completed' : 'Attempted'} · Best{' '}
                    {bestScore.toLocaleString()}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No results yet.</p>
            ))}
        </details>
      )}
    </article>
  );
};
