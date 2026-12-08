import { useEffect, useRef, useState } from 'react';
import { JOURNEY_MILESTONES } from '../shared/journey';
import type { JourneyProgress } from '../shared/player';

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
  const title =
    state === 'loading'
      ? 'LOADING PERSONAL BEST'
      : state === 'unavailable'
        ? 'PERSONAL BEST UNAVAILABLE'
        : state === 'guest'
          ? 'SIGN IN TO LOAD YOUR RECORD'
          : hasPreviousScore
            ? 'YOUR PERSONAL BEST'
            : 'NO PERSONAL BEST YET';
  const score =
    state === 'ready' && hasPreviousScore
      ? `${bestScore.toLocaleString()} POINTS`
      : '';
  const message =
    state === 'loading'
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
      <span>{message}</span>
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
  volume: number;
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

const MilestoneArtwork = ({ day }: { day: number }) => (
  <svg
    className="milestone-artwork"
    viewBox="0 0 240 86"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M0 65Q45 44 88 64t80-1q34-18 72 0v23H0z" fill="#496959" />
    <path d="M0 75q49-18 96 0t144-4v15H0z" fill="#284438" />
    {day === 1 && (
      <>
        <path
          d="M69 62V35m102 27V35M58 34h124M68 28h104"
          fill="none"
          stroke="#b65e48"
          strokeWidth="5"
        />
        <path d="M103 62V48h34v14m-41-14h48l-24-14z" fill="#dec58a" />
      </>
    )}
    {day === 3 && (
      <>
        <path
          d="M33 53q87 33 174 0"
          fill="none"
          stroke="#d7bf8e"
          strokeWidth="8"
        />
        <path
          d="M45 37v28m150-28v28M69 43v18m102-18v18"
          stroke="#886b4c"
          strokeWidth="4"
        />
        <path
          d="M18 47q0 18 12 18m180-18q0 18 12 18"
          fill="none"
          stroke="#96c7c1"
          strokeWidth="5"
        />
      </>
    )}
    {day === 5 && (
      <>
        <circle cx="191" cy="24" r="13" fill="#e4bf70" />
        <path
          d="M53 62V30m134 32V30M40 29h160M52 22h136"
          fill="none"
          stroke="#b9624b"
          strokeWidth="6"
        />
        <path d="m87 60 33-24 33 24v13H87z" fill="#e2c995" />
        <path
          d="m79 37 41-28 41 28m-72 0h62M101 52h38v21h-38z"
          fill="#7d5842"
        />
        <path
          d="M57 44q13-19 25 0m80 0q13-19 25 0"
          fill="none"
          stroke="#c98270"
          strokeWidth="5"
        />
      </>
    )}
    {day === 7 && (
      <>
        <circle cx="178" cy="22" r="15" fill="#e8cc8d" />
        <path
          d="m34 68 64-53 53 53m-81-12 28-23 27 23"
          fill="none"
          stroke="#efe7d5"
          strokeWidth="7"
        />
        <path
          d="M91 67q30-12 60 0"
          fill="none"
          stroke="#c4a268"
          strokeWidth="3"
        />
      </>
    )}
    {day === 15 && (
      <>
        <path
          d="M49 58h142m-129-8h116m-103-8h90m-74-8h58"
          stroke="#8eb8b0"
          strokeWidth="5"
        />
        <path
          d="M77 34 120 9l43 25m-64 0h42m-35 0v35m28-35v35"
          fill="none"
          stroke="#d7c58f"
          strokeWidth="5"
        />
        <path
          d="M20 24q13-10 26 0m148 8q16-14 32 0"
          fill="none"
          stroke="#e6eee0"
          strokeWidth="4"
        />
      </>
    )}
    {day === 20 && (
      <>
        <path d="m24 70 72-57 43 41 35-31 50 47" fill="#e8eee8" />
        <path
          d="m80 27 16-14 17 20-12-5-8 9zm69 13 25-17 17 20-14-6-10 9z"
          fill="#8da8a7"
        />
        <path d="M44 69h152" stroke="#d4c5a1" strokeWidth="4" />
      </>
    )}
    {day === 30 && (
      <>
        <circle
          cx="120"
          cy="27"
          r="27"
          fill="none"
          stroke="#d7b56f"
          strokeWidth="2"
        />
        <circle cx="120" cy="27" r="19" fill="#e1c47e" opacity=".8" />
        <path
          d="m26 68 50-38 44 26 42-35 52 47"
          fill="none"
          stroke="#efe6d2"
          strokeWidth="7"
        />
        <path d="M93 60V44h54v24m-64-25h74l-37-22z" fill="#b9624b" />
      </>
    )}
  </svg>
);

export const MountainJourney = ({
  journey,
  playerName,
  bestScore,
  newlyUnlockedMilestones,
  muted,
  volume,
  onToggleSound,
  onClose,
  onShare,
}: MountainJourneyProps) => {
  const currentCheckpoint = Math.min(30, Math.max(1, journey.currentStreak));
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
  const trailPath = checkpointNames
    .map((_, index) => {
      const x = index % 2 === 0 ? 107 : 533;
      const y = 92 + index * 114;
      if (index === 0) return `M${x} ${y}`;
      const previousX = index % 2 === 0 ? 533 : 107;
      const middleY = y - 57;
      return `C${previousX} ${middleY} ${x} ${middleY} ${x} ${y}`;
    })
    .join(' ');

  useEffect(() => {
    if (
      !featuredMilestone ||
      muted ||
      volume === 0 ||
      typeof AudioContext === 'undefined'
    )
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
    void context
      .resume()
      .then(() => {
        notes.forEach((frequency, index) => {
          const start = context.currentTime + index * 0.18;
          const oscillator = context.createOscillator();
          const gain = context.createGain();
          oscillator.type = 'triangle';
          oscillator.frequency.setValueAtTime(frequency, start);
          gain.gain.setValueAtTime(0.001, start);
          gain.gain.exponentialRampToValueAtTime(
            (featuredMilestone.day === 5 || featuredMilestone.day === 30
              ? 0.075
              : 0.05) * volume,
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
      })
      .catch((error: unknown) => {
        console.warn('Milestone audio could not start.', error);
      });
    return () => {
      void context.close().catch((error: unknown) => {
        console.warn('Milestone audio could not stop cleanly.', error);
      });
    };
  }, [featuredMilestone, muted, volume]);

  useEffect(() => {
    if (muted || volume === 0 || typeof AudioContext === 'undefined') return;
    const context = new AudioContext();
    const sampleCount = Math.ceil(context.sampleRate * 7);
    const buffer = context.createBuffer(1, sampleCount, context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let index = 0; index < samples.length; index++)
      samples[index] = Math.random() * 2 - 1;

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const highpass = context.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 120;
    const lowpass = context.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 520;
    lowpass.Q.value = 0.45;
    const level = context.createGain();
    const now = context.currentTime;
    level.gain.setValueAtTime(0.001, now);
    level.gain.exponentialRampToValueAtTime(0.018 * volume, now + 1.8);
    source
      .connect(highpass)
      .connect(lowpass)
      .connect(level)
      .connect(context.destination);
    source.start();
    void context.resume().catch((error: unknown) => {
      console.warn('Mountain ambience could not start.', error);
    });

    return () => {
      source.stop();
      void context.close().catch((error: unknown) => {
        console.warn('Mountain ambience could not stop cleanly.', error);
      });
    };
  }, [muted, volume]);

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
            <p className="journey-kicker">HARBOR FOOTHILLS · 30 WAYPOINTS</p>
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
            <MilestoneArtwork day={featuredMilestone.day} />
            <div className="milestone-copy">
              <p>NEW MILESTONE · DAY {featuredMilestone.day}</p>
              <h3>{featuredMilestone.title}</h3>
              <span className="milestone-reward">
                REWARD · {featuredMilestone.reward}
              </span>
            </div>
          </section>
        )}
        <div className="journey-scroll">
          <div className="journey-landscape">
            <svg
              className="journey-scenery"
              viewBox="0 0 640 3540"
              preserveAspectRatio="none"
              role="img"
              aria-label="An illustrated trail through a mountain village, bamboo and cherry blossom valleys, waterfalls, shrines, clouds, and a snowy summit"
            >
              <defs>
                <linearGradient id="journey-sky" x2="0" y2="1">
                  <stop stopColor="#e9d8b5" />
                  <stop offset=".35" stopColor="#a9c1b2" />
                  <stop offset="1" stopColor="#29473b" />
                </linearGradient>
                <linearGradient id="fuji-snow" x2="0" y2="1">
                  <stop stopColor="#f1ecde" />
                  <stop offset="1" stopColor="#c2d0c5" />
                </linearGradient>
              </defs>
              <rect width="640" height="3540" fill="url(#journey-sky)" />
              <circle cx="488" cy="118" r="52" fill="#e8cd91" opacity=".72" />
              <path
                d="M65 290 295 65l220 225-118-60-102 75-113-65z"
                fill="url(#fuji-snow)"
              />
              <path d="M0 330Q155 230 330 325T640 300v900H0z" fill="#557d70" />
              <path d="M0 470Q185 340 350 470t290-25v755H0z" fill="#315e54" />
              <path
                d="M300 410q42 130 0 280t20 250"
                fill="none"
                stroke="#bceff0"
                strokeWidth="17"
                opacity=".72"
              />
              <path d="M0 825q165-120 320 5t320-18v388H0z" fill="#244943" />
              <path
                d="M90 1050h460v34H90zM125 1010h390v25H125z"
                fill="#875441"
              />
              <path d="m140 1000 185-115 185 115-28 15H168z" fill="#a2503d" />
              <path d="M170 1000h310v52H170z" fill="#763e37" />
              <path
                d="M220 1000v52m200-52v52"
                stroke="#f3c878"
                strokeWidth="8"
              />
              <path
                d="M70 1115v-100m-27 0h54M35 995h70m-60 20v100m40-100v100"
                fill="none"
                stroke="#c85a45"
                strokeWidth="9"
              />
              <path
                d="M47 786v-145m0 27q-32-37-22-75 34 8 34 43m0 52q24-40 54-35-2 42-49 57"
                fill="none"
                stroke="#234a3c"
                strokeWidth="13"
              />
              <path
                d="M552 722V510m0 31q-37-40-26-82 36 10 41 52m-15 76q28-49 62-42-5 49-57 69"
                fill="none"
                stroke="#234a3c"
                strokeWidth="14"
              />
              <path
                d="M82 568h73m-65-18h57m-49-18h41m-33-18h24"
                stroke="#b4d598"
                strokeWidth="8"
              />
              <path
                d="M60 352q90 3 144 32m165-45q85-14 145 22"
                fill="none"
                stroke="#fff4e8"
                strokeWidth="5"
                opacity=".65"
              />
              <g fill="#ffd7dc" opacity=".95">
                <circle cx="72" cy="390" r="8" />
                <circle cx="91" cy="372" r="7" />
                <circle cx="115" cy="394" r="9" />
                <circle cx="523" cy="414" r="8" />
                <circle cx="550" cy="389" r="7" />
                <circle cx="572" cy="420" r="9" />
              </g>
              <path d="M0 1230q152-84 308 4t332-13v440H0z" fill="#416451" />
              <path d="M0 1638q137-106 288 5t352-16v430H0z" fill="#365b49" />
              <path d="M0 2034q132-98 288 11t352-18v420H0z" fill="#315444" />
              <path d="M0 2445q134-84 284 5t356-11v430H0z" fill="#2c4e41" />
              <path d="M0 2845q155-90 301 5t339-12v390H0z" fill="#29483c" />
              <path d="M0 3202q142-93 292 6t348-13v345H0z" fill="#213f34" />
              <path
                d="M278 1292q42 132 2 234t24 214"
                fill="none"
                stroke="#b8d5c7"
                strokeWidth="18"
                opacity=".76"
              />
              <path
                d="M300 1292q35 126 5 233t25 213"
                fill="none"
                stroke="#e1e9d8"
                strokeWidth="4"
                opacity=".7"
              />
              <path
                d="M190 1714h267v19H190zm23-21h221v18H213z"
                fill="#967b5d"
              />
              <path
                d="M202 1692q121 39 243 0"
                fill="none"
                stroke="#dac69d"
                strokeWidth="8"
              />
              <path
                d="M212 1690v39m53-34v34m55-31v31m55-31v31m52-35v35"
                stroke="#564d3b"
                strokeWidth="4"
              />
              <g fill="none" stroke="#ae6049" strokeWidth="10">
                <path d="M62 1920v-113m0 0h70m-64-14h58m396 127v-113m0 0h70m-64-14h58" />
              </g>
              <g fill="#c18d7a" opacity=".72">
                <circle cx="76" cy="1988" r="12" />
                <circle cx="98" cy="1970" r="11" />
                <circle cx="119" cy="1991" r="13" />
                <circle cx="518" cy="2030" r="12" />
                <circle cx="541" cy="2009" r="11" />
                <circle cx="564" cy="2032" r="13" />
              </g>
              <path
                d="m248 2194 76-52 76 52m-136 0h120v81H264z"
                fill="#9e684c"
              />
              <path
                d="M255 2193h138m-107 22h76m-75 21h74m-51-43v58m27-58v58"
                stroke="#ddc99d"
                strokeWidth="5"
              />
              <path d="M278 2250h91v25h-91z" fill="#725541" />
              <path
                d="M0 2441q150-53 295 3t345-7"
                fill="none"
                stroke="#e2e7db"
                strokeWidth="5"
                opacity=".58"
              />
              <path
                d="M271 2443h98m-118 17h139m-159 17h177"
                stroke="#b8b29e"
                strokeWidth="8"
              />
              <g fill="#e5e9e1" opacity=".55">
                <ellipse cx="92" cy="2650" rx="120" ry="33" />
                <ellipse cx="519" cy="2710" rx="150" ry="38" />
                <ellipse cx="313" cy="2814" rx="132" ry="29" />
              </g>
              <path
                d="m289 3008 94-133 104 136-62-29-44 19-38-25z"
                fill="#e6e9e0"
                opacity=".83"
              />
              <path
                d="M0 3110q142-69 282 4t358-10"
                fill="none"
                stroke="#e3e7dd"
                strokeWidth="5"
                opacity=".5"
              />
              <g fill="#e6e9e0" opacity=".72">
                <circle cx="82" cy="2917" r="2" />
                <circle cx="186" cy="3018" r="2" />
                <circle cx="543" cy="2936" r="2" />
                <circle cx="451" cy="3133" r="2" />
                <circle cx="254" cy="3198" r="2" />
                <circle cx="599" cy="3260" r="2" />
              </g>
              <path
                d="M287 3412v-55m66 55v-55m-77-1h88m-80-11h72m-85-11h98"
                fill="none"
                stroke="#b9624b"
                strokeWidth="6"
              />
              <path d="m274 3347 46-32 46 32z" fill="#d2bd8c" />
              <circle cx="320" cy="3280" r="42" fill="#dfc482" opacity=".55" />
            </svg>
            <svg
              className="journey-trail"
              viewBox="0 0 640 3540"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                d={trailPath}
                fill="none"
                stroke="#20372c"
                strokeWidth="52"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity=".36"
              />
              <path
                d={trailPath}
                fill="none"
                stroke="#877a61"
                strokeWidth="42"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={trailPath}
                fill="none"
                stroke="#c5b99d"
                strokeWidth="32"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={trailPath}
                fill="none"
                stroke="#e1d6be"
                strokeWidth="2"
                strokeDasharray="2 12"
                strokeLinecap="round"
                opacity=".72"
              />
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
                      <span
                        className="checkpoint-connector"
                        aria-hidden="true"
                      />
                      <button
                        className="checkpoint-node"
                        disabled={!unlocked && !current}
                        aria-current={current ? 'step' : undefined}
                        aria-label={`Day ${day}: ${title}, ${current ? 'current checkpoint' : unlocked ? 'completed' : 'locked'}`}
                      >
                        <span className="checkpoint-status">
                          {current
                            ? 'YOU ARE HERE'
                            : unlocked
                              ? 'CLEARED'
                              : 'LOCKED'}
                        </span>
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
