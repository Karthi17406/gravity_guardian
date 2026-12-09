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
        <h3 id="daily-challenge-title">Today’s Daily Challenge</h3>
        <strong>{challenge.label}</strong>
        <p>
          {challenge.description} Clear all the trash in {challenge.seconds}{' '}
          seconds.
        </p>
        <p className="daily-challenge-date">
          <time dateTime={challenge.date}>{challenge.date} UTC</time>
          {result &&
            ` · ${result.completed ? 'Completed' : 'Attempted'} · Best ${result.bestScore.toLocaleString()}`}
        </p>
        {resultsUnavailable && <p>Daily scores are temporarily unavailable.</p>}
      </div>
      <button type="button" className="daily-challenge-play" onClick={onPlay}>
        Play Daily Challenge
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
          <summary>Previous daily results</summary>
          {history === 'loading' && <p role="status">Loading results…</p>}
          {history === 'error' && (
            <p role="status">Past results are temporarily unavailable.</p>
          )}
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
              <p>No previous daily results yet.</p>
            ))}
        </details>
      )}
    </article>
  );
};
