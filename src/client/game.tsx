import './index.css';

import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DEFAULT_AUDIO, type AudioSettings } from './missionAudio';
import { CLEANUP_SECONDS, START_RADIUS } from './mission';
import type { createNeighborhood, NeighborhoodProgress } from './neighborhood';

const INITIAL_PROGRESS: NeighborhoodProgress = {
  itemsEaten: 0,
  phase: 'CLEANING',
  phaseSeconds: CLEANUP_SECONDS,
  level: 1,
  levelName: 'Tiny',
  growthPercent: 0,
  holeDiameter: START_RADIUS * 2,
  totalBuildings: 0,
  damagedBuildings: 0,
  protection: 100,
  saved: 0,
  score: 0,
  energy: 100,
  seconds: 180,
  disaster: 'Meteor shower',
  cargo: 0,
  mode: 'Ground',
  altitude: 0,
  intercepted: 0,
  destroyed: 0,
  incoming: 0,
  outcome: 'active',
};

export const App = () => {
  const sceneHost = useRef<HTMLDivElement>(null);
  const mapCanvas = useRef<HTMLCanvasElement>(null);
  const controls = useRef<ReturnType<typeof createNeighborhood> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [sceneError, setSceneError] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const [progress, setProgress] = useState(INITIAL_PROGRESS);
  const [toast, setToast] = useState<{
    message: string;
    sizeWarning: boolean;
  } | null>(null);
  const [panel, setPanel] = useState<'pause' | 'settings' | null>(null);
  const [detailed, setDetailed] = useState(true);
  const [touchLook, setTouchLook] = useState(false);
  const [fieldActive, setFieldActive] = useState(false);
  const detailedRef = useRef(true);
  const [sensitivity, setSensitivity] = useState(1);
  const sensitivityRef = useRef(1);
  const [audio, setAudio] = useState(DEFAULT_AUDIO);
  const audioRef = useRef(DEFAULT_AUDIO);
  const applyAudio = (settings: AudioSettings) => {
    audioRef.current = settings;
    controls.current?.setAudio(settings);
    setAudio(settings);
  };
  const toastTimer = useRef<number | null>(null);

  useEffect(() => {
    let disposed = false;
    void import('./neighborhood')
      .then(({ createNeighborhood: startNeighborhood }) => {
        if (disposed || !sceneHost.current || !mapCanvas.current) return;
        controls.current = startNeighborhood(
          sceneHost.current,
          setProgress,
          (message, kind) => {
            setToast({ message, sizeWarning: kind === 'size-warning' });
            if (toastTimer.current !== null)
              window.clearTimeout(toastTimer.current);
            toastTimer.current = window.setTimeout(() => setToast(null), 2800);
          },
          mapCanvas.current
        );
        controls.current.setDetail(detailedRef.current);
        controls.current.setAudio(audioRef.current);
        controls.current.setCameraSensitivity(sensitivityRef.current);
        setSceneReady(true);
      })
      .catch((error: unknown) => {
        if (disposed) return;
        console.error('Unable to load the Harbor District scene.', error);
        setSceneError(true);
      });

    return () => {
      disposed = true;
      controls.current?.dispose();
      controls.current = null;
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    };
  }, [attempt]);

  const closePanel = () => {
    controls.current?.setPaused(false);
    setPanel(null);
  };
  useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      if (
        event.code !== 'Escape' ||
        !controls.current ||
        event.repeat ||
        progress.outcome !== 'active'
      )
        return;
      if (panel) closePanel();
      else {
        setFieldActive(false);
        controls.current.setPaused(true);
        setPanel('pause');
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [panel, progress.outcome]);

  const openPanel = (name: 'pause' | 'settings') => {
    controls.current?.setPaused(true);
    setFieldActive(false);
    setPanel(name);
  };
  const holdField = (enabled: boolean) => {
    controls.current?.setGravity(enabled);
    setFieldActive(enabled);
  };

  const growing = progress.phase === 'CLEANING';
  const warning = progress.phase === 'WARNING';
  const clock = `${Math.floor(progress.seconds / 60)}:${String(progress.seconds % 60).padStart(2, '0')}`;
  const retry = () => {
    setSceneError(false);
    setSceneReady(false);
    setProgress(INITIAL_PROGRESS);
    setPanel(null);
    setToast(null);
    setTouchLook(false);
    setFieldActive(false);
    setAttempt((value) => value + 1);
  };

  return (
    <main className="game-shell">
      <div className="scene-host" ref={sceneHost}>
        {!sceneReady && (
          <div className="scene-loading" role="status">
            {sceneError
              ? 'The city could not load. Please reload.'
              : 'Building the city…'}
          </div>
        )}
      </div>
      <figure className="prediction-map hud-glass" hidden={!sceneReady}>
        <figcaption>Impact map</figcaption>
        <canvas
          ref={mapCanvas}
          width={296}
          height={226}
          role="img"
          aria-label="Top-down city map showing the player and predicted asteroid impacts"
        />
        <ul aria-label="Map legend">
          <li>Player</li>
          <li>Impact</li>
        </ul>
      </figure>
      {sceneReady && (
        <>
          <header className="city-heading">
            <div className="city-mark" aria-hidden="true">
              ◉
            </div>
            <div>
              <p>Gravity Guardian</p>
              <h1>Harbor District</h1>
            </div>
          </header>

          <nav className="hud-actions" aria-label="Game controls">
            <button onClick={() => openPanel('pause')}>Pause</button>
            <button onClick={() => openPanel('settings')}>Settings</button>
          </nav>

          <section
            className="mission-panel hud-glass"
            aria-label="City defense"
          >
            {growing ? (
              <div
                className="cleanup-clock"
                data-urgent={progress.phaseSeconds <= 10}
                data-critical={progress.phaseSeconds <= 5}
              >
                <strong>60 seconds to clean the city!</strong>
                <span aria-label={`${progress.phaseSeconds} seconds remaining`}>
                  {progress.phaseSeconds}
                </span>
                <div className="cleanup-score">
                  Score <strong>{progress.score.toLocaleString()}</strong>
                </div>
                <p>
                  Eat the garbage. Grow stronger. Prepare to protect the Earth!
                </p>
              </div>
            ) : warning ? (
              <div className="mission-title">
                <strong>Cleanup complete</strong>
                <span aria-label="Cleanup time remaining">0s</span>
              </div>
            ) : (
              <>
                <div className="mission-title">
                  <strong>{progress.disaster}</strong>
                  <span aria-label={`${clock} remaining`}>{clock}</span>
                </div>
                <dl className="mission-stats">
                  <div>
                    <dt>City health</dt>
                    <dd>{progress.protection}%</dd>
                  </div>
                  <div>
                    <dt>Saved</dt>
                    <dd>{progress.saved}</dd>
                  </div>
                  <div>
                    <dt>Score</dt>
                    <dd>{progress.score.toLocaleString()}</dd>
                  </div>
                  <div>
                    <dt>Absorbed</dt>
                    <dd>{progress.intercepted}</dd>
                  </div>
                  <div>
                    <dt>Destroyed</dt>
                    <dd>{progress.destroyed}</dd>
                  </div>
                  <div>
                    <dt>Buildings</dt>
                    <dd>{progress.totalBuildings}</dd>
                  </div>
                  <div>
                    <dt>Damaged</dt>
                    <dd>{progress.damagedBuildings}</dd>
                  </div>
                </dl>
              </>
            )}
          </section>

          {warning && (
            <div className="impact-alert" role="alert">
              <div className="impact-card hud-glass">
                <h2>Warning! Asteroids detected!</h2>
                <p>The Earth is in danger!</p>
                <strong>Get ready to defend the city!</strong>
                <span>First asteroid in {progress.phaseSeconds}s</span>
              </div>
            </div>
          )}

          <section className="growth-panel hud-glass" aria-label="Singularity">
            <div className="meter-label">
              <strong>Gravity energy</strong>
              <span>{progress.energy}%</span>
            </div>
            <progress
              className="energy-meter"
              value={progress.energy}
              max={100}
              aria-label="Gravity energy"
            />
            <div className="meter-label">
              <strong>
                Level {progress.level} · {progress.levelName}
              </strong>
              <span>
                {growing
                  ? `${progress.growthPercent}%`
                  : warning
                    ? 'Preparing'
                    : `${progress.growthPercent}%`}
              </span>
            </div>
            <progress
              className="growth-meter"
              value={progress.growthPercent}
              max={100}
              aria-label="Black hole growth"
            />
            <p>
              {progress.holeDiameter.toFixed(1)} m diameter{' '}
              <span aria-hidden="true">·</span> {progress.itemsEaten} collected
              {!growing && ` · ${progress.cargo} salvage`}
            </p>
          </section>

          <div className="flight-status hud-glass">
            {progress.mode} · {progress.altitude} m
          </div>
          <div className="view-controls" aria-label="Camera and gravity">
            <div className="camera-buttons">
              <button
                aria-label="Zoom in"
                onClick={() => controls.current?.zoomCamera(-260)}
              >
                +
              </button>
              <button
                aria-label="Zoom out"
                onClick={() => controls.current?.zoomCamera(260)}
              >
                −
              </button>
              <button onClick={() => controls.current?.overviewCamera()}>
                City view
              </button>
              <button onClick={() => controls.current?.resetCamera()}>
                Center view
              </button>
            </div>
            <button
              className="touch-view"
              aria-pressed={touchLook}
              onClick={() => {
                controls.current?.setTouchLook(!touchLook);
                setTouchLook(!touchLook);
              }}
            >
              {touchLook ? 'Drag to look' : 'Tap to place · drag to orbit'}
            </button>
            <button
              className="gravity-button"
              aria-pressed={fieldActive}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                holdField(true);
              }}
              onPointerUp={() => holdField(false)}
              onPointerCancel={() => holdField(false)}
              onLostPointerCapture={() => holdField(false)}
              onBlur={() => holdField(false)}
              onKeyDown={(event) => {
                if (event.code === 'Space' || event.code === 'Enter')
                  holdField(true);
              }}
              onKeyUp={(event) => {
                if (event.code === 'Space' || event.code === 'Enter')
                  holdField(false);
              }}
            >
              Hold gravity
            </button>
          </div>

          <p className="desktop-hint">
            Click to place <span>·</span> <kbd>Arrow keys</kbd> to move{' '}
            <span>·</span> <kbd>E / Q</kbd> for altitude <span>·</span>{' '}
            Left-drag to orbit <span>·</span> Scroll to zoom
          </p>
          {toast && (
            <div
              className="game-toast hud-glass"
              data-size-warning={toast.sizeWarning}
              role="status"
            >
              {toast.message}
            </div>
          )}

          {progress.outcome !== 'active' && (
            <div className="pause-overlay">
              <section
                className="pause-panel hud-glass"
                role="dialog"
                aria-modal="true"
                aria-labelledby="result-title"
              >
                <h2 id="result-title">
                  {progress.outcome === 'victory'
                    ? 'Victory: City protected'
                    : 'Game over: City lost'}
                </h2>
                <dl className="mission-stats result-stats">
                  <div>
                    <dt>Garbage collected</dt>
                    <dd>{progress.itemsEaten}</dd>
                  </div>
                  <div>
                    <dt>Final black hole size</dt>
                    <dd>{progress.holeDiameter.toFixed(2)} m</dd>
                  </div>
                  <div>
                    <dt>Final city health</dt>
                    <dd>{progress.protection}%</dd>
                  </div>
                  <div>
                    <dt>Buildings damaged</dt>
                    <dd>{progress.damagedBuildings}</dd>
                  </div>
                  <div>
                    <dt>Final score</dt>
                    <dd>{progress.score.toLocaleString()}</dd>
                  </div>
                  <div>
                    <dt>Asteroids absorbed</dt>
                    <dd>{progress.intercepted}</dd>
                  </div>
                  <div>
                    <dt>Buildings saved</dt>
                    <dd>{progress.saved}</dd>
                  </div>
                  <div>
                    <dt>Buildings destroyed</dt>
                    <dd>{progress.destroyed}</dd>
                  </div>
                </dl>
                <button autoFocus onClick={retry}>
                  Retry
                </button>
              </section>
            </div>
          )}
          {panel && progress.outcome === 'active' && (
            <div className="pause-overlay">
              <section
                className="pause-panel hud-glass"
                role="dialog"
                aria-modal="true"
                aria-labelledby="pause-title"
              >
                <h2 id="pause-title">
                  {panel === 'pause' ? 'Game paused' : 'Settings'}
                </h2>
                {panel === 'settings' ? (
                  <>
                    <label className="graphics-option">
                      <span>High visual detail</span>
                      <input
                        type="checkbox"
                        checked={detailed}
                        onChange={(event) => {
                          detailedRef.current = event.target.checked;
                          controls.current?.setDetail(event.target.checked);
                          setDetailed(event.target.checked);
                        }}
                      />
                    </label>
                    <label className="graphics-option">
                      <span>Camera sensitivity</span>
                      <input
                        type="range"
                        min={0.5}
                        max={2}
                        step={0.1}
                        value={sensitivity}
                        onChange={(event) => {
                          const value = event.currentTarget.valueAsNumber;
                          sensitivityRef.current = value;
                          controls.current?.setCameraSensitivity(value);
                          setSensitivity(value);
                        }}
                      />
                    </label>
                    <label className="graphics-option">
                      <span>Mute audio</span>
                      <input
                        type="checkbox"
                        checked={audio.muted}
                        onChange={(event) =>
                          applyAudio({
                            ...audio,
                            muted: event.currentTarget.checked,
                          })
                        }
                      />
                    </label>
                    {(
                      ['music', 'effects'] satisfies (keyof Pick<
                        AudioSettings,
                        'music' | 'effects'
                      >)[]
                    ).map((channel) => (
                      <label className="graphics-option" key={channel}>
                        <span>
                          {channel === 'music' ? 'Music' : 'Sound effects'}
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={audio[channel]}
                          onChange={(event) =>
                            applyAudio({
                              ...audio,
                              [channel]: event.currentTarget.valueAsNumber,
                            })
                          }
                        />
                      </label>
                    ))}
                  </>
                ) : (
                  <p>
                    Use the arrow keys to move. At a wall, Up climbs, Down
                    descends, and Left and Right follow the exterior. Click the
                    ground to place the guardian. Scroll to zoom and hold Shift
                    to extend your gravity field.
                  </p>
                )}
                <button autoFocus onClick={closePanel}>
                  Resume patrol
                </button>
              </section>
            </div>
          )}
        </>
      )}
    </main>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
