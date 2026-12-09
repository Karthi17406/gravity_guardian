import { useEffect, useState } from 'react';

type PersonalBestCelebrationProps = {
  previousScore: number;
  newScore: number;
  muted: boolean;
  volume: number;
  onToggleSound: () => void;
  onContinue: () => void;
};

type PersonalBestTrackerProps = {
  playerName: string;
  bestScore: number;
  hasPreviousScore: boolean;
  state: 'loading' | 'unavailable' | 'guest' | 'ready';
  compact?: boolean;
};

export const PersonalBestTracker = ({
  playerName,
  bestScore,
  hasPreviousScore,
  state,
  compact = false,
}: PersonalBestTrackerProps) => {
  const title = compact
    ? 'BEST SCORE'
    : state === 'loading'
      ? 'LOADING PERSONAL BEST'
      : state === 'unavailable'
        ? 'PERSONAL BEST UNAVAILABLE'
        : state === 'guest'
          ? 'SIGN IN TO LOAD YOUR RECORD'
          : hasPreviousScore
            ? 'YOUR PERSONAL BEST'
            : 'NO PERSONAL BEST YET';
  const score = compact
    ? state === 'loading'
      ? '…'
      : state === 'ready' && hasPreviousScore
        ? bestScore.toLocaleString()
        : '—'
    : state === 'ready' && hasPreviousScore
      ? `${bestScore.toLocaleString()} POINTS`
      : '';
  const message = compact
    ? ''
    : state === 'loading'
      ? 'Checking your saved score…'
      : state === 'unavailable'
        ? 'Your saved record could not be loaded.'
        : state === 'guest'
          ? 'Sign in to load and save your personal best.'
          : hasPreviousScore
            ? `${playerName || 'You'} · Your highest score so far. Beat your previous record!`
            : 'Complete your first Standard mission to set a record.';

  return (
    <section
      className={`personal-best-tracker${compact ? ' personal-best-compact' : ''}`}
      aria-label="Personal best"
      aria-live="polite"
    >
      <span className="personal-best-label">{title}</span>
      {score && <strong>{score}</strong>}
      {message && <span>{message}</span>}
    </section>
  );
};

export const PersonalBestCelebration = ({
  previousScore,
  newScore,
  muted,
  volume,
  onToggleSound,
  onContinue,
}: PersonalBestCelebrationProps) => {
  const reducedMotion = window.matchMedia(
    '(prefers-reduced-motion: reduce)'
  ).matches;
  const [displayScore, setDisplayScore] = useState(
    reducedMotion ? newScore : previousScore
  );

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    const started = performance.now();
    const animate = (time: number) => {
      const progress = Math.min((time - started) / 1800, 1);
      const eased = 1 - (1 - progress) ** 4;
      setDisplayScore(
        Math.round(previousScore + (newScore - previousScore) * eased)
      );
      if (progress < 1) frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [newScore, previousScore]);

  useEffect(() => {
    if (muted || volume === 0 || typeof AudioContext === 'undefined') return;
    const context = new AudioContext();
    void context
      .resume()
      .then(() => {
        const base = context.currentTime;
        for (const [index, frequency] of [
          392, 493.88, 587.33, 783.99,
        ].entries()) {
          const start = base + index * 0.14;
          const oscillator = context.createOscillator();
          const gain = context.createGain();
          oscillator.type = index === 3 ? 'sine' : 'triangle';
          oscillator.frequency.setValueAtTime(frequency, start);
          gain.gain.setValueAtTime(0.001, start);
          gain.gain.exponentialRampToValueAtTime(
            (index === 3 ? 0.045 : 0.026) * volume,
            start + 0.08
          );
          gain.gain.exponentialRampToValueAtTime(0.001, start + 0.65);
          oscillator.connect(gain).connect(context.destination);
          oscillator.start(start);
          oscillator.stop(start + 0.7);
          oscillator.onended = () => {
            oscillator.disconnect();
            gain.disconnect();
          };
        }
      })
      .catch((error: unknown) => {
        console.warn('Achievement audio could not start.', error);
      });
    return () => {
      void context.close().catch((error: unknown) => {
        console.warn('Achievement audio could not stop cleanly.', error);
      });
    };
  }, [muted, volume]);

  return (
    <div className="achievement-overlay">
      <div className="celebration-fireworks" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <div className="celebration-particles" aria-hidden="true">
        {Array.from({ length: 12 }, (_, index) => (
          <span
            className={index % 4 === 0 ? 'petal-particle' : 'gold-particle'}
            key={index}
          />
        ))}
      </div>
      <section
        className="personal-best-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="personal-best-title"
      >
        <div className="celebration-sunrise" aria-hidden="true" />
        <p className="achievement-eyebrow">GRAVITY GUARDIAN · RECORD BROKEN</p>
        <h1 id="personal-best-title">NEW PERSONAL BEST</h1>
        <p className="celebration-score" aria-live="polite">
          {displayScore.toLocaleString()}
        </p>
        <div className="best-score-comparison">
          <span>
            Previous <strong>{previousScore.toLocaleString()}</strong>
          </span>
          <span aria-hidden="true">→</span>
          <span>
            New <strong>{newScore.toLocaleString()}</strong>
          </span>
        </div>
        <p className="personal-best-improvement">
          +{Math.max(0, newScore - previousScore).toLocaleString()} points above
          your previous record
        </p>
        <div className="celebration-controls">
          <button onClick={onToggleSound} aria-pressed={!muted}>
            {muted ? 'Sound off' : 'Sound on'}
          </button>
          <button className="continue-celebration" onClick={onContinue}>
            Continue to results
          </button>
        </div>
      </section>
    </div>
  );
};
