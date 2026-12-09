import { modeOrder, modes, type GameMode } from './gameModes';
import type { DailyChallenge, DailyResult } from '../shared/dailyChallenge';
import { DailyChallengeCard } from './dailyChallengeCard';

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
        <h2 id="mode-title">Choose your game mode</h2>
        <button autoFocus data-audio-cue="navigate" onClick={onClose}>
          Back
        </button>
      </header>
      <DailyChallengeCard
        challenge={challenge}
        result={dailyResult}
        resultsUnavailable={dailyResultsUnavailable}
        selected={dailySelected}
        onPlay={() => onPlay('cleaner', true)}
        onHistory={onDailyHistory}
      />
      <div className="mode-grid">
        {modeOrder.map((id) => {
          const { title, description, objective, difficulty } = modes[id];
          return (
            <article
              key={id}
              className="mode-card"
              data-selected={!dailySelected && id === selected}
            >
              <img
                src={`./mode-previews/${id}.webp`}
                alt=""
                width={400}
                height={180}
              />
              <div className="mode-copy">
                <h3>{title}</h3>
                <p>{description}</p>
                <p className="mode-objective">{objective}</p>
                <div className="mode-action">
                  <span>{difficulty}</span>
                  <button
                    type="button"
                    aria-label={`Play ${title}`}
                    onClick={() => onPlay(id)}
                  >
                    Play
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  </div>
);
