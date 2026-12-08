import { modeOrder, modes, type GameMode } from './gameModes';

export const GameModeMenu = ({
  selected,
  onPlay,
  onClose,
}: {
  selected: GameMode;
  onPlay: (mode: GameMode) => void;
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
      <div className="mode-grid">
        {modeOrder.map((id) => {
          const { title, description, objective, difficulty } = modes[id];
          return (
            <article
              key={id}
              className="mode-card"
              data-selected={id === selected}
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
