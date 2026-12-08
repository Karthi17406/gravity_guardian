import { useEffect, useRef, useState } from 'react';
import {
  JOURNEY_MILESTONES,
} from '../shared/journey';
import type { JourneyProgress } from '../shared/player';

type PersonalBestCelebrationProps = {
  previousScore: number;
  newScore: number;
  muted: boolean;
  onToggleSound: () => void;
  onContinue: () => void;
};

export const PersonalBestCelebration = ({
  previousScore,
  newScore,
  muted,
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
    if (muted || typeof AudioContext === 'undefined') return;
    const context = new AudioContext();
    let note = 0;
    const melody = [523.25, 659.25, 783.99, 1046.5, 783.99, 987.77];
    const play = () => {
      if (context.state !== 'running') return;
      const start = context.currentTime;
      const frequency = melody[note++ % melody.length] ?? 523.25;
      const voices: [number, number][] = [
        [frequency, 0.045],
        [frequency / 2, 0.02],
      ];
      for (const [pitch, volume] of voices) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(pitch, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(volume, start + 0.07);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.48);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(start);
        oscillator.stop(start + 0.5);
        oscillator.onended = () => {
          oscillator.disconnect();
          gain.disconnect();
        };
      }
    };
    void context.resume().then(play).catch((error: unknown) => {
      console.warn('Achievement audio could not start.', error);
    });
    const timer = window.setInterval(play, 520);
    return () => {
      window.clearInterval(timer);
      void context.close().catch((error: unknown) => {
        console.warn('Achievement audio could not stop cleanly.', error);
      });
    };
  }, [muted]);

  return (
    <div className="achievement-overlay">
      <div className="celebration-fireworks" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <div className="celebration-particles" aria-hidden="true">
        {Array.from({ length: 28 }, (_, index) => (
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
        <div className="celebration-controls">
          <button onClick={onToggleSound} aria-pressed={!muted}>
            {muted ? 'Sound off' : 'Sound on'}
          </button>
          <button className="continue-celebration" onClick={onContinue}>
            Continue to your mountain journey
          </button>
        </div>
      </section>
    </div>
  );
};

type MountainJourneyProps = {
  journey: JourneyProgress;
  playerName: string;
  bestScore: number;
  newlyUnlockedMilestones: number[];
  muted: boolean;
  onToggleSound: () => void;
  onClose: () => void;
  onShare: () => void;
};

const checkpointNames = [
  'Sakura Gate',
  'Bamboo Path',
  'Waterfall Crossing',
  'Misty Cedar Trail',
  'Sacred Shrine',
  'Lantern Pass',
  'First Summit',
  'Cloud Bridge',
  'Foxfire Grove',
  'Moonlit Torii',
  'River Stone Steps',
  'Pine Ridge',
  'Crane Lookout',
  'Wind Temple',
  'Sky Temple',
  'Snowfall Pass',
  'Crystal Cascade',
  'Frozen Shrine',
  'Glacier Path',
  'Frozen Peak',
  'Starfall Ridge',
  'Cloud Sea',
  'Red Maple Pass',
  'Highland Torii',
  'Golden Pagoda',
  'Eagle Crest',
  'Sunrise Stair',
  'Spirit Grove',
  'Heavenly Gate',
  'Grand Summit',
];

export const MountainJourney = ({
  journey,
  playerName,
  bestScore,
  newlyUnlockedMilestones,
  muted,
  onToggleSound,
  onClose,
  onShare,
}: MountainJourneyProps) => {
  const currentCheckpoint = Math.min(
    30,
    Math.max(1, journey.currentStreak)
  );
  const currentRef = useRef<HTMLLIElement>(null);
  const nextMilestone = JOURNEY_MILESTONES.find(
    ({ day }) => day > journey.unlockedCheckpoints
  );
  const lastUnlocked = JOURNEY_MILESTONES.filter(({ day }) =>
    journey.unlockedMilestones.includes(day)
  ).at(-1);
  const featuredMilestone = JOURNEY_MILESTONES.find(({ day }) =>
    newlyUnlockedMilestones.includes(day)
  );

  useEffect(() => {
    if (!featuredMilestone || muted || typeof AudioContext === 'undefined')
      return;
    const context = new AudioContext();
    const root =
      featuredMilestone.day === 30
        ? 880
        : featuredMilestone.day === 20
          ? 440
          : featuredMilestone.day === 15
            ? 659.25
            : featuredMilestone.day === 7
              ? 698.46
              : featuredMilestone.day === 5
                ? 783.99
                : featuredMilestone.day === 3
                  ? 392
                  : 587.33;
    const notes =
      featuredMilestone.day === 5 || featuredMilestone.day === 30
        ? [root, root * 1.25, root * 1.5, root * 2]
        : [root, root * 1.25, root * 1.5];
    void context.resume().then(() => {
      notes.forEach((frequency, index) => {
        const start = context.currentTime + index * 0.18;
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = 'triangle';
        oscillator.frequency.setValueAtTime(frequency, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(
          featuredMilestone.day === 5 || featuredMilestone.day === 30
            ? 0.1
            : 0.065,
          start + 0.05
        );
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.6);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(start);
        oscillator.stop(start + 0.62);
        oscillator.onended = () => {
          oscillator.disconnect();
          gain.disconnect();
        };
      });
    }).catch((error: unknown) => {
      console.warn('Milestone audio could not start.', error);
    });
    return () => {
      void context.close().catch((error: unknown) => {
        console.warn('Milestone audio could not stop cleanly.', error);
      });
    };
  }, [featuredMilestone, muted]);

  useEffect(() => {
    const reduceMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    currentRef.current?.scrollIntoView({
      block: 'center',
      behavior: reduceMotion ? 'auto' : 'smooth',
    });
  }, []);

  return (
    <div className="journey-overlay">
      <section
        className="journey-screen"
        data-has-milestone={Boolean(featuredMilestone)}
        role="dialog"
        aria-modal="true"
        aria-labelledby="journey-title"
      >
        <header className="journey-header">
          <div>
            <p className="journey-kicker">A DAILY CLIMB · 30 CHECKPOINTS</p>
            <h2 id="journey-title">The Sakura Mountain Path</h2>
          </div>
          <button
            autoFocus
            onClick={onClose}
            aria-label="Close mountain journey"
          >
            Close
          </button>
          <button onClick={onToggleSound} aria-pressed={!muted}>
            {muted ? 'Sound off' : 'Sound on'}
          </button>
        </header>
        <div className="journey-summary">
          <span>
            Current streak <strong>{journey.currentStreak} days</strong>
          </span>
          <span>
            Checkpoints unlocked{' '}
            <strong>{journey.unlockedCheckpoints} / 30</strong>
          </span>
          <span>
            Longest streak <strong>{journey.longestStreak} days</strong>
          </span>
        </div>
        {featuredMilestone && (
          <section
            className="milestone-ceremony"
            data-milestone-day={featuredMilestone.day}
            aria-live="polite"
          >
            <p>NEW MILESTONE · DAY {featuredMilestone.day}</p>
            <h3>{featuredMilestone.title}</h3>
            <span>Reward unlocked: {featuredMilestone.reward}</span>
          </section>
        )}
        <div className="journey-scroll">
          <div className="journey-landscape">
            <svg
              className="journey-scenery"
              viewBox="0 0 640 1200"
              preserveAspectRatio="xMidYMid slice"
              role="img"
              aria-label="Mount Fuji at sunrise, a waterfall, cherry blossoms, bamboo, and a shrine"
            >
              <defs>
                <linearGradient id="journey-sky" x2="0" y2="1">
                  <stop stopColor="#f8bb79" />
                  <stop offset=".35" stopColor="#a8d7cb" />
                  <stop offset="1" stopColor="#264d4a" />
                </linearGradient>
                <linearGradient id="fuji-snow" x2="0" y2="1">
                  <stop stopColor="#fff5e0" />
                  <stop offset="1" stopColor="#c8d8dd" />
                </linearGradient>
              </defs>
              <rect width="640" height="1200" fill="url(#journey-sky)" />
              <circle cx="488" cy="118" r="52" fill="#ffe5a0" opacity=".8" />
              <path
                d="M65 290 295 65l220 225-118-60-102 75-113-65z"
                fill="url(#fuji-snow)"
              />
              <path d="M0 330Q155 230 330 325T640 300v900H0z" fill="#557d70" />
              <path d="M0 470Q185 340 350 470t290-25v755H0z" fill="#315e54" />
              <path d="M300 410q42 130 0 280t20 250" fill="none" stroke="#bceff0" strokeWidth="17" opacity=".72" />
              <path d="M0 825q165-120 320 5t320-18v388H0z" fill="#244943" />
              <path d="M90 1050h460v34H90zM125 1010h390v25H125z" fill="#875441" />
              <path d="m140 1000 185-115 185 115-28 15H168z" fill="#a2503d" />
              <path d="M170 1000h310v52H170z" fill="#763e37" />
              <path d="M220 1000v52m200-52v52" stroke="#f3c878" strokeWidth="8" />
              <path d="M70 1115v-100m-27 0h54M35 995h70m-60 20v100m40-100v100" fill="none" stroke="#c85a45" strokeWidth="9" />
              <path d="M47 786v-145m0 27q-32-37-22-75 34 8 34 43m0 52q24-40 54-35-2 42-49 57" fill="none" stroke="#234a3c" strokeWidth="13" />
              <path d="M552 722V510m0 31q-37-40-26-82 36 10 41 52m-15 76q28-49 62-42-5 49-57 69" fill="none" stroke="#234a3c" strokeWidth="14" />
              <path d="M82 568h73m-65-18h57m-49-18h41m-33-18h24" stroke="#b4d598" strokeWidth="8" />
              <path d="M60 352q90 3 144 32m165-45q85-14 145 22" fill="none" stroke="#fff4e8" strokeWidth="5" opacity=".65" />
              <g fill="#ffd7dc" opacity=".95">
                <circle cx="72" cy="390" r="8" /><circle cx="91" cy="372" r="7" />
                <circle cx="115" cy="394" r="9" /><circle cx="523" cy="414" r="8" />
                <circle cx="550" cy="389" r="7" /><circle cx="572" cy="420" r="9" />
              </g>
            </svg>
            <div className="journey-route">
              <ol className="checkpoint-list">
                {checkpointNames.map((title, index) => {
                  const day = index + 1;
                  const current = day === currentCheckpoint;
                  const unlocked = day <= journey.unlockedCheckpoints;
                  const milestone = JOURNEY_MILESTONES.find(
                    (entry) => entry.day === day
                  );
                  return (
                    <li
                      className="checkpoint-row"
                      data-side={index % 2 === 0 ? 'left' : 'right'}
                      data-status={
                        current ? 'current' : unlocked ? 'complete' : 'locked'
                      }
                      key={day}
                      ref={current ? currentRef : undefined}
                    >
                      <span className="checkpoint-connector" aria-hidden="true" />
                      <button
                        className="checkpoint-node"
                        disabled={!unlocked && !current}
                        aria-current={current ? 'step' : undefined}
                        aria-label={`Day ${day}: ${title}, ${current ? 'current checkpoint' : unlocked ? 'completed' : 'locked'}`}
                      >
                        <span className="checkpoint-day">DAY {day}</span>
                        <strong>{milestone?.title ?? title}</strong>
                        {milestone && (
                          <span className="checkpoint-reward">
                            {milestone.reward}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
        </div>
        <footer className="journey-footer">
          <div className="achievement-share-card">
            <span className="share-card-brand">GRAVITY GUARDIAN</span>
            <strong>{playerName || 'Mountain traveler'}</strong>
            <span>
              Mountain level {journey.unlockedCheckpoints} ·{' '}
              {journey.currentStreak}-day streak
            </span>
            <span>Best score {bestScore.toLocaleString()}</span>
            <span>
              Latest milestone: {lastUnlocked?.title ?? 'First Steps ahead'}
            </span>
          </div>
          <div className="journey-next">
            <span>
              Next milestone{' '}
              <strong>
                {nextMilestone
                  ? `Day ${nextMilestone.day} · ${nextMilestone.title}`
                  : 'Grand Summit complete'}
              </strong>
            </span>
            {journey.unlockedMilestones.length > 0 && (
              <span>
                Rewards unlocked{' '}
                <strong>
                  {journey.unlockedMilestones
                    .map(
                      (day) =>
                        JOURNEY_MILESTONES.find(
                          (milestone) => milestone.day === day
                        )?.reward
                    )
                    .filter(Boolean)
                    .join(' · ')}
                </strong>
              </span>
            )}
          </div>
          <button className="journey-share-button" onClick={onShare}>
            Share achievement card
          </button>
        </footer>
      </section>
    </div>
  );
};
