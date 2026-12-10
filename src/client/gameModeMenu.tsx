import { modeOrder, modes, type GameMode } from './gameModes';
import type { DailyChallenge, DailyResult } from '../shared/dailyChallenge';
import { DailyChallengeCard } from './dailyChallengeCard';
import { DailyRankings } from './dailyLeaderboard';
import { redditGame } from './playerData';

export const GameModeMenu = ({
  selected,
  dailySelected,
  challenge,
  dailyResult,
  dailyResultsUnavailable,
  onDailyHistory,
  onPlay,
  onClose,
}: {
  selected: GameMode;
  dailySelected: boolean;
  challenge: DailyChallenge;
  dailyResult: DailyResult | null;
  dailyResultsUnavailable: boolean;
  onDailyHistory: (() => Promise<DailyResult[]>) | undefined;
  onPlay: (mode: GameMode, dailyChallenge?: boolean) => void;
  onClose: () => void;
}) => (
  <div className="pause-overlay mode-select-overlay">
    <section
      className="pause-panel mode-picker hud-glass"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mode-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <header>
        <h2 id="mode-title">Modes</h2>
        <button autoFocus data-audio-cue="navigate" onClick={onClose}>
          Back
        </button>
      </header>
      <div className="featured-modes">
        <article
          className="featured-standard"
          data-selected={!dailySelected && selected === 'standard'}
        >
          <h3>Standard</h3>
          <button
            type="button"
            aria-label="Play Standard Game"
            onClick={() => onPlay('standard')}
          >
            Play
          </button>
        </article>
        <DailyChallengeCard
          challenge={challenge}
          result={dailyResult}
          resultsUnavailable={dailyResultsUnavailable}
          selected={dailySelected}
          onPlay={() => onPlay('cleaner', true)}
          onHistory={onDailyHistory}
        />
      </div>
      {redditGame && (
        <details className="mode-rankings">
          <summary>Daily leaderboard</summary>
          <DailyRankings key={challenge.date} date={challenge.date} />
        </details>
      )}
      <details className="mode-rankings more-modes">
        <summary>More modes</summary>
        <div className="mode-grid">
          {modeOrder
            .filter((id) => id !== 'standard')
            .map((id) => (
              <button
                key={id}
                type="button"
                data-selected={!dailySelected && id === selected}
                onClick={() => onPlay(id)}
              >
                {modes[id].title}
              </button>
            ))}
        </div>
      </details>
    </section>
  </div>
);
