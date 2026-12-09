import './index.css';

import {
  StrictMode,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react';
import { createRoot } from 'react-dom/client';
import { DEFAULT_AUDIO, type AudioSettings } from './missionAudio';
import { CLEANUP_SECONDS, START_RADIUS } from './mission';
import type {
  createNeighborhood,
  GameplayGuidanceAction,
  GameplayGuidanceTarget,
  NeighborhoodProgress,
} from './neighborhood';
import {
  dailyChallengeAt,
  type DailyChallenge,
  type DailyEvidence,
} from '../shared/dailyChallenge';
import {
  readLocalDailyHistory,
  saveLocalDaily,
  useDailySchedule,
} from './dailyChallengeData';
import { GameModeMenu } from './gameModeMenu';
import { GravityMark } from './brandMark';
import { extraMode, type GameMode } from './gameModes';
import {
  PersonalBestTracker,
  PersonalBestCelebration,
} from './personalBest';
import { standardScore } from '../shared/standardGame';
import type { RunEvidence, StandardLeaderboard } from '../shared/player';
import { StandardRankings } from './standardLeaderboard';
import {
  loadLeaderboard,
  loadDaily,
  loadDailyHistory,
  startDaily,
  saveDaily,
  beginFirstGameplayGuidance,
  PlayerRequestError,
  profileRequest,
  redditGame,
  registerPlayer,
  saveStandard,
  signInToReddit,
  startStandard,
  usePlayerData,
} from './playerData';
import {
  readLocalName,
  readLocalPersonalBest,
  readLocalPersonalBestById,
  markLocalGameplayGuidanceSeen,
  readScores,
  rememberLocalName,
  saveScore,
} from './leaderboard';

const SURFACE_LABELS = {
  Ground: 'Street level',
  Wall: 'Wall',
  Roof: 'Rooftop',
  Flight: 'Airborne',
};

const AnimatedScore = ({ score }: { score: number }) => {
  const [shown, setShown] = useState(() =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ? score : 0
  );

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let frame = 0;
    const start = performance.now();
    const animate = (now: number) => {
      const progress = Math.min((now - start) / 1100, 1);
      const eased = 1 - (1 - progress) ** 4;
      setShown(Math.round(score * eased));
      if (progress < 1) frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [score]);

  return <>{shown.toLocaleString()}</>;
};

const INITIAL_PROGRESS: NeighborhoodProgress = {
  itemsEaten: 0,
  phase: 'CLEANING',
  phaseSeconds: CLEANUP_SECONDS,
  level: 1,
  growthPercent: 0,
  holeDiameter: START_RADIUS * 2,
  totalBuildings: 0,
  damagedBuildings: 0,
  protection: 100,
  saved: 0,
  score: 0,
  energy: 100,
  seconds: 180,
  disaster: 'City Defense',
  cargo: 0,
  mode: 'Ground',
  altitude: 0,
  duration: 0,
  boosts: [],
  impactSeconds: null,
  intercepted: 0,
  destroyed: 0,
  incoming: 0,
  outcome: 'active',
  challenge: null,
};

const formatTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

const defaultHighGraphics = !(
  window.matchMedia('(pointer: coarse)').matches &&
  navigator.hardwareConcurrency > 0 &&
  navigator.hardwareConcurrency <= 4
);

type PersonalBestResult =
  | { kind: 'new'; previousBest: number; score: number }
  | { kind: 'matched'; previousBest: number; score: number }
  | { kind: 'lower'; previousBest: number; score: number };

type GameplayGuidanceStep = 'move' | 'collect' | 'waiting' | 'protect' | null;
type GameplayGuidanceTrigger = GameplayGuidanceAction | 'asteroid-phase';

export const App = () => {
  const sceneHost = useRef<HTMLDivElement>(null);
  const mapCanvas = useRef<HTMLCanvasElement>(null);
  const wallHintMarker = useRef<HTMLDivElement>(null);
  const controls = useRef<ReturnType<typeof createNeighborhood> | null>(null);
  const [selectedMode, setSelectedMode] = useState<GameMode>('standard');
  const [dailySelected, setDailySelected] = useState(false);
  const [activeDailyChallenge, setActiveDailyChallenge] =
    useState<DailyChallenge | null>(null);
  const { view: dailyView, updateResult: updateDailyResult } = useDailySchedule();
  const [showModes, setShowModes] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [localName, setLocalName] = useState(() =>
    redditGame ? '' : readLocalName()
  );
  const [name, setName] = useState(localName);
  const [nameError, setNameError] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [gameplayGuidanceStep, setGameplayGuidanceStepState] =
    useState<GameplayGuidanceStep>(null);
  const gameplayGuidanceStepRef = useRef<GameplayGuidanceStep>(null);
  const guidanceAsteroidPhaseSeen = useRef(false);
  const guidanceHasWaste = useRef(false);
  const guidanceHasAsteroids = useRef(false);
  const setGameplayGuidanceStep = useCallback(
    (step: GameplayGuidanceStep) => {
      gameplayGuidanceStepRef.current = step;
      setGameplayGuidanceStepState(step);
    },
    []
  );
  const handleGameplayGuidance = useCallback(
    (trigger: GameplayGuidanceTrigger) => {
      const current = gameplayGuidanceStepRef.current;
      if (trigger === 'asteroid-phase') {
        guidanceAsteroidPhaseSeen.current = true;
        if (current === 'waiting' && guidanceHasAsteroids.current)
          setGameplayGuidanceStep('protect');
        return;
      }
      if (trigger === 'defend' && current === 'protect') {
        setGameplayGuidanceStep(null);
        return;
      }
      if (trigger === 'move' && current !== 'move') return;
      if (trigger === 'trash' && current !== 'collect') return;
      if (trigger !== 'move' && trigger !== 'trash') return;
      if (trigger === 'move' && guidanceHasWaste.current) {
        setGameplayGuidanceStep('collect');
        return;
      }
      if (!guidanceHasAsteroids.current) {
        setGameplayGuidanceStep(null);
        return;
      }
      setGameplayGuidanceStep(
        guidanceAsteroidPhaseSeen.current ? 'protect' : 'waiting'
      );
    },
    [setGameplayGuidanceStep]
  );
  const [scores, setScores] = useState(() => (redditGame ? [] : readScores()));
  const { player, setPlayer } = usePlayerData();
  const registered = player.kind === 'registered' ? player.profile : undefined;
  const askName =
    player.kind === 'new' || (player.kind === 'standalone' && !localName);
  const [starting, setStarting] = useState(false);
  const startPending = useRef(false);
  const [startError, setStartError] = useState('');
  const [board, setBoard] = useState<StandardLeaderboard>();
  const [saveFeedback, setSaveFeedback] = useState('');
  const [canRetrySave, setCanRetrySave] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rankedSession, setRankedSession] = useState<string | null>(null);
  const evidence = useRef<{ sessionId: string; result: RunEvidence } | null>(
    null
  );
  const dailyEvidence = useRef<DailyEvidence | null>(null);
  const resultGeneration = useRef(0);
  const localPlayerId = useRef<string | null>(null);

  const [shareStatus, setShareStatus] = useState('');
  const [copyText, setCopyText] = useState('');
  const [personalBest, setPersonalBest] = useState<{
    previousScore: number;
    newScore: number;
  } | null>(null);
  const [personalBestResult, setPersonalBestResult] =
    useState<PersonalBestResult | null>(null);
  const resultSaved = useRef<string | null>(null);
  const [sceneError, setSceneError] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const [showZoomTip, setShowZoomTip] = useState(true);
  const [progress, setProgress] = useState(INITIAL_PROGRESS);
  const localPersonalBest = !redditGame
    ? readLocalPersonalBest(name || localName)
    : undefined;
  const personalBestScore =
    registered?.bestScore ?? localPersonalBest?.bestScore ?? 0;
  const personalBestName =
    registered?.playerName ??
    localPersonalBest?.playerName ??
    name ??
    localName;
  const hasPreviousPersonalBest = registered
    ? registered.totalGamesPlayed > 0
    : (localPersonalBest?.hasPlayed ?? false);
  const personalBestState =
    player.kind === 'loading'
      ? 'loading'
      : player.kind === 'offline'
        ? 'unavailable'
        : player.kind === 'guest'
          ? 'guest'
          : 'ready';
  const [toast, setToast] = useState<{
    message: string;
    sizeWarning: boolean;
  } | null>(null);
  const [panel, setPanel] = useState<'pause' | 'settings' | null>(null);
  const [detailed, setDetailed] = useState(defaultHighGraphics);
  const [touchLook, setTouchLook] = useState(false);
  const detailedRef = useRef(defaultHighGraphics);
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
  const rules = extraMode(selectedMode);
  const cleaning = rules?.debris === 'city';

  const saveRankedResult = async (request: {
    sessionId: string;
    result: RunEvidence;
  }) => {
    const generation = resultGeneration.current;
    setSaving(true);
    setCanRetrySave(false);
    setSaveFeedback('Saving your score…');
    let saved = false;
    try {
      const savedResult = await saveStandard(request.sessionId, request.result);
      setPlayer({ kind: 'registered', profile: savedResult.profile });
      setPersonalBestResult({
        kind: savedResult.personalBest
          ? 'new'
          : savedResult.score.finalScore === savedResult.previousBest
            ? 'matched'
            : 'lower',
        previousBest: savedResult.previousBest,
        score: savedResult.score.finalScore,
      });
      if (savedResult.personalBest)
        setPersonalBest({
          previousScore: savedResult.previousBest,
          newScore: savedResult.score.finalScore,
        });
      saved = true;
    } catch (error) {
      if (error instanceof PlayerRequestError && error.code === 'duplicate') {
        saved = true;
        void profileRequest()
          .then((identity) => {
            if (identity.kind === 'registered') setPlayer(identity);
          })
          .catch(() => {});
      } else if (resultGeneration.current === generation) {
        setSaveFeedback(
          error instanceof PlayerRequestError
            ? error.message
            : 'Could not save your score.'
        );
        setCanRetrySave(
          !(error instanceof PlayerRequestError) ||
            ['busy', 'unavailable'].includes(error.code)
        );
      }
    } finally {
      if (resultGeneration.current === generation) setSaving(false);
    }
    if (!saved || resultGeneration.current !== generation) return;
    setSaveFeedback('Score saved.');
    try {
      const leaderboard = await loadLeaderboard();
      if (resultGeneration.current === generation) setBoard(leaderboard);
    } catch {
      if (resultGeneration.current === generation)
        setSaveFeedback('Score saved. Rankings are temporarily unavailable.');
    }
  };

  const saveDailyResult = async (sessionId: string, result: DailyEvidence) => {
    const generation = resultGeneration.current;
    setSaving(true);
    setCanRetrySave(false);
    setSaveFeedback('Saving daily result…');
    try {
      const saved = await saveDaily(sessionId, result);
      updateDailyResult(saved);
      if (resultGeneration.current === generation)
        setSaveFeedback('Daily result saved.');
    } catch (error) {
      if (resultGeneration.current !== generation) return;
      setSaveFeedback(
        error instanceof PlayerRequestError
          ? error.message
          : 'Could not save the daily result.'
      );
      setCanRetrySave(
        !(error instanceof PlayerRequestError) ||
          ['busy', 'unavailable'].includes(error.code)
      );
    } finally {
      if (resultGeneration.current === generation) setSaving(false);
    }
  };

  const syncProgress = useEffectEvent((progress: NeighborhoodProgress) => {
    setProgress(progress);
    if (progress.phase === 'RESCUE')
      handleGameplayGuidance('asteroid-phase');
    if (
      progress.outcome !== 'active' &&
      gameplayGuidanceStepRef.current !== null
    )
      setGameplayGuidanceStep(null);
    if (
      !runId ||
      (!activeDailyChallenge && selectedMode !== 'standard') ||
      progress.outcome === 'active' ||
      resultSaved.current === runId
    )
      return;
    resultSaved.current = runId;
    if (activeDailyChallenge) {
      if (!redditGame && localPlayerId.current) {
        const result = saveLocalDaily(
          localPlayerId.current,
          activeDailyChallenge,
          progress.score,
          progress.outcome === 'victory'
        );
        updateDailyResult(result);
      } else if (rankedSession) {
        const result = controls.current?.dailyResult();
        if (result) {
          dailyEvidence.current = result;
          void saveDailyResult(rankedSession, result);
        }
      }
      return;
    }
    if (!redditGame) {
      const profileId = localPlayerId.current;
      if (!profileId) throw new Error('Local player identity is unavailable.');
      const localProfile = readLocalPersonalBestById(profileId);
      if (!localProfile)
        throw new Error('Local player profile is unavailable.');
      const previousBest = localProfile.bestScore;
      setPersonalBestResult({
        kind:
          progress.score > previousBest
            ? 'new'
            : progress.score === previousBest
              ? 'matched'
              : 'lower',
        previousBest,
        score: progress.score,
      });
      setScores(
        saveScore(
          {
            id: runId,
            name,
            score: progress.score,
            duration: progress.duration,
          },
          profileId
        )
      );
      if (progress.score > previousBest)
        setPersonalBest({
          previousScore: previousBest,
          newScore: progress.score,
        });
      return;
    }
    const sessionId = rankedSession;
    const result = controls.current?.standardResult();
    if (sessionId && result) {
      const payload = { sessionId, result };
      evidence.current = payload;
      void saveRankedResult(payload);
    }
  });

  useEffect(() => {
    if (!runId || !sceneReady || !showZoomTip || panel) return;
    const timer = window.setTimeout(() => setShowZoomTip(false), 10000);
    return () => window.clearTimeout(timer);
  }, [panel, runId, sceneReady, showZoomTip]);

  useEffect(() => {
    let disposed = false;
    void import('./neighborhood')
      .then(({ createNeighborhood: startNeighborhood }) => {
        if (
          disposed ||
          !sceneHost.current ||
          !mapCanvas.current ||
          !wallHintMarker.current
        )
          return;
        controls.current = startNeighborhood(
          sceneHost.current,
          (snapshot) => syncProgress(snapshot),
          (message, kind) => {
            setToast({ message, sizeWarning: kind === 'size-warning' });
            if (toastTimer.current !== null)
              window.clearTimeout(toastTimer.current);
            toastTimer.current = window.setTimeout(() => setToast(null), 2800);
          },
          mapCanvas.current,
          wallHintMarker.current,
          {
            initiallyPaused: true,
            gameMode: selectedMode,
            ...(activeDailyChallenge && { dailyChallenge: activeDailyChallenge }),
            onGuidanceAction: handleGameplayGuidance,
          }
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
  }, [activeDailyChallenge, attempt, handleGameplayGuidance, selectedMode]);

  useEffect(() => {
    if (!controls.current) return;
    const target: GameplayGuidanceTarget =
      gameplayGuidanceStep === 'collect'
        ? 'waste'
        : gameplayGuidanceStep === 'protect'
          ? 'asteroid'
          : null;
    controls.current.setGuidanceTarget(target);
  }, [gameplayGuidanceStep, runId, sceneReady]);

  useEffect(() => {
    if (
      !runId ||
      !sceneReady ||
      panel ||
      progress.outcome !== 'active'
    )
      return;
    const fallback =
      gameplayGuidanceStep === 'move'
        ? { trigger: 'move' as const, milliseconds: 12000 }
        : gameplayGuidanceStep === 'collect'
          ? { trigger: 'trash' as const, milliseconds: 20000 }
          : gameplayGuidanceStep === 'protect'
            ? { trigger: 'defend' as const, milliseconds: 18000 }
            : undefined;
    if (!fallback) return;
    const timer = window.setTimeout(
      () => handleGameplayGuidance(fallback.trigger),
      fallback.milliseconds
    );
    return () => window.clearTimeout(timer);
  }, [
    gameplayGuidanceStep,
    handleGameplayGuidance,
    panel,
    progress.outcome,
    runId,
    sceneReady,
  ]);

  useEffect(() => {
    if (runId && sceneReady) controls.current?.setPaused(false);
  }, [runId, sceneReady]);

  const closePanel = () => {
    controls.current?.setPaused(false);
    setPanel(null);
  };
  useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      if (
        event.code !== 'Escape' ||
        !runId ||
        !controls.current ||
        event.repeat ||
        progress.outcome !== 'active'
      )
        return;
      if (panel) closePanel();
      else {
        controls.current.setPaused(true);
        setPanel('pause');
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [panel, progress.outcome, runId]);

  const openPanel = (name: 'pause' | 'settings') => {
    controls.current?.setPaused(true);
    setPanel(name);
  };
  const reportGuidanceSaveFailure = (error?: unknown) => {
    if (error) console.warn('Could not save first-game guidance state.', error);
    if (gameplayGuidanceStepRef.current === null) return;
    setToast({
      message: 'First-time guidance could not be saved; it may appear again.',
      sizeWarning: false,
    });
    if (toastTimer.current !== null)
      window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4200);
  };

  const shareScore = async () => {
    const text = `${name.trim()} scored ${progress.score.toLocaleString()} in Gravity Guardian: Harbor District. ${progress.saved} buildings secured, ${progress.intercepted} asteroids intercepted.`;
    setCopyText('');
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Gravity Guardian', text });
        setShareStatus('Score shared.');
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError')
          return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setShareStatus('Score copied.');
    } catch {
      setCopyText(text);
      setShareStatus('Select and copy your score.');
    }
  };

  const startMission = async (
    mode = selectedMode,
    withoutSaving = false,
    dailyChallenge = dailySelected
  ) => {
    if (startPending.current || player.kind === 'loading') return;
    const playDaily = dailyChallenge && mode === 'cleaner';
    let playerName = registered?.playerName ?? (localName || name.trim());
    if (!playerName && askName && !withoutSaving) {
      setNameError(true);
      return;
    }
    startPending.current = true;
    setStarting(true);
    setNameError(false);
    setStartError('');
    let sessionId = null;
    let profileForGuidance = registered;
    let showFirstRunGuidance = false;
    let saveGuidanceState = false;
    try {
      if (player.kind === 'new' && !withoutSaving) {
        const profile = await registerPlayer(playerName);
        playerName = profile.playerName;
        profileForGuidance = profile;
        setPlayer({ kind: 'registered', profile });
      }
      const canSave =
        (player.kind === 'registered' || player.kind === 'new') &&
        !withoutSaving;
      let challenge: DailyChallenge | null = null;
      if (playDaily) {
        if (canSave) {
          const daily = await startDaily();
          sessionId = daily.sessionId;
          challenge = daily.challenge;
        } else if (player.kind === 'guest' && !withoutSaving) {
          challenge = await loadDaily()
            .then((today) => today.challenge)
            .catch(() => dailyView.challenge);
        } else {
          challenge = redditGame
            ? dailyView.challenge
            : dailyChallengeAt(Date.now());
        }
      } else if (mode === 'standard' && canSave) {
        sessionId = (await startStandard()).sessionId;
      }
      if (challenge?.date !== activeDailyChallenge?.date) {
        setSceneReady(false);
        setActiveDailyChallenge(challenge);
      }
      setRankedSession(sessionId);
      if (!redditGame) {
        const localPlayerName = playerName || 'Guest';
        localPlayerId.current = rememberLocalName(localPlayerName);
        showFirstRunGuidance = markLocalGameplayGuidanceSeen(
          localPlayerId.current
        );
        if (playerName) setLocalName(playerName);
      } else if (
        profileForGuidance &&
        !profileForGuidance.firstGameplayGuidanceSeen
      ) {
        showFirstRunGuidance = true;
        saveGuidanceState = !withoutSaving;
      }
      const modeRules = extraMode(mode);
      guidanceHasWaste.current = !modeRules || modeRules.debris !== 'none';
      guidanceHasAsteroids.current =
        !modeRules || modeRules.meteors !== null;
      guidanceAsteroidPhaseSeen.current = false;
      setGameplayGuidanceStep(showFirstRunGuidance ? 'move' : null);
      setName(playerName || 'Guest');
      setPersonalBest(null);
      setPersonalBestResult(null);
      setRunId(
        globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
      );
      if (saveGuidanceState) {
        void beginFirstGameplayGuidance()
          .then(({ profile, showGuidance }) => {
            setPlayer({ kind: 'registered', profile });
            if (!showGuidance) setGameplayGuidanceStep(null);
          })
          .catch(reportGuidanceSaveFailure);
      } else if (showFirstRunGuidance && withoutSaving) {
        reportGuidanceSaveFailure();
      }
    } catch (error) {
      if (error instanceof PlayerRequestError && error.code === 'name')
        setNameError(true);
      else
        setStartError(
          error instanceof PlayerRequestError
            ? error.message
            : 'Saving is unavailable.'
        );
    } finally {
      startPending.current = false;
      setStarting(false);
    }
  };
  const breakdown = standardScore(progress.itemsEaten, progress.intercepted);
  const growing = !rules && progress.phase === 'CLEANING';
  const warning = !rules && progress.phase === 'WARNING';
  const timeLeft =
    growing || warning ? progress.phaseSeconds : progress.seconds;
  const timerUrgent = !!(rules || growing || warning);
  const phaseLabel = rules
    ? null
    : growing
      ? 'Phase 1 · Debris sweep'
      : warning
        ? 'Incoming threat'
        : progress.disaster;
  const missionDetails =
    (progress.impactSeconds !== null && !growing && !warning) ||
    !!progress.cleanup ||
    !!progress.chaosEvent ||
    !!progress.buildings ||
    (!cleaning && !growing && !warning);
  const standing = progress.totalBuildings - progress.destroyed;
  const resetRun = () => {
    resultGeneration.current++;
    evidence.current = null;
    dailyEvidence.current = null;
    setBoard(undefined);
    setSaveFeedback('');
    setCanRetrySave(false);
    setSaving(false);
    setPersonalBest(null);
    setPersonalBestResult(null);
    setSceneError(false);
    setSceneReady(false);
    setShowZoomTip(true);
    setProgress(INITIAL_PROGRESS);
    setPanel(null);
    setToast(null);
    setTouchLook(false);
    setShareStatus('');
    setCopyText('');
    setAttempt((value) => value + 1);
  };
  const retry = () => {
    setRunId(null);
    resetRun();
    void startMission();
  };
  const returnToMenu = (chooseMode: boolean) => {
    setRunId(null);
    setShowModes(chooseMode);
    setSelectedMode('standard');
    setActiveDailyChallenge(null);
    setDailySelected(false);
    resetRun();
  };
  const playMode = (mode: GameMode, dailyChallenge = false) => {
    const challengeEnabled = dailyChallenge && mode === 'cleaner';
    setDailySelected(challengeEnabled);
    if (mode !== selectedMode || challengeEnabled !== dailySelected) {
      setSelectedMode(mode);
      resetRun();
    }
    setShowModes(false);
    if (!askName || name.trim())
      void startMission(mode, false, challengeEnabled);
  };

  return (
    <main
      className="game-shell"
      data-embedded={window.parent !== window}
      onClickCapture={(event) => {
        const button =
          event.target instanceof Element
            ? event.target.closest('button')
            : null;
        if (!button) return;
        controls.current?.playUiCue(
          button.dataset.audioCue === 'navigate' ? 'navigate' : 'select'
        );
      }}
    >
      {!runId && !showModes && (
        <div className="pause-overlay mission-start-overlay">
          <form
            className="pause-panel hud-glass mission-start"
            onSubmit={(event) => {
              event.preventDefault();
              void startMission();
            }}
          >
            <div className="game-emblem">
              <GravityMark />
            </div>
            <h1>Gravity Guardian</h1>
            {rules ? (
              <p>
                <strong>{rules.title}</strong>. {rules.objective}
              </p>
            ) : (
              <p>Absorb debris. Stop asteroids.</p>
            )}
            {dailySelected && (
              <p className="daily-challenge-choice">
                DAILY CHALLENGE · {dailyView.challenge.label}
              </p>
            )}
            {selectedMode === 'standard' && (
              <PersonalBestTracker
                playerName={personalBestName}
                bestScore={personalBestScore}
                hasPreviousScore={hasPreviousPersonalBest}
                state={personalBestState}
                compact
              />
            )}
            {askName && (
              <>
                <label htmlFor="player-name">Player name</label>
                <input
                  id="player-name"
                  autoFocus
                  maxLength={24}
                  value={name}
                  aria-invalid={nameError}
                  aria-describedby={nameError ? 'name-error' : undefined}
                  onChange={(event) => setName(event.target.value)}
                />
                {nameError && (
                  <p id="name-error" role="alert">
                    Enter a player name to start.
                  </p>
                )}
              </>
            )}
            {player.kind === 'loading' && <p role="status">Loading…</p>}
            {player.kind === 'guest' && <p>Sign in to save scores.</p>}
            {player.kind === 'offline' && <p>Offline. Scores will not save.</p>}
            {startError && <p role="alert">{startError}</p>}
            <div className="result-actions">
              <button
                type="submit"
                disabled={starting || player.kind === 'loading'}
              >
                {starting ? 'Starting…' : 'Play'}
              </button>
              <button
                type="button"
                disabled={starting || player.kind === 'loading'}
                className="mode-open"
                data-audio-cue="navigate"
                onClick={() => setShowModes(true)}
              >
                Modes
              </button>
              {!redditGame && localName && (
                <button
                  type="button"
                  disabled={starting}
                  className="change-player"
                  onClick={() => {
                    setLocalName('');
                    setName('');
                    setNameError(false);
                  }}
                >
                  Change name
                </button>
              )}
              {player.kind === 'guest' && (
                <button type="button" onClick={signInToReddit}>
                  Sign in
                </button>
              )}
              {startError && (
                <button
                  type="button"
                  onClick={() => void startMission(selectedMode, true)}
                >
                  Play offline
                </button>
              )}
            </div>
          </form>
        </div>
      )}
      {showModes && (
        <GameModeMenu
          selected={selectedMode}
          dailySelected={dailySelected}
          challenge={dailyView.challenge}
          dailyResultsUnavailable={!!registered && !dailyView.resultsAvailable}
          dailyResult={redditGame
            ? dailyView.result
            : localPersonalBest && localName
              ? readLocalDailyHistory(localPersonalBest.playerId).find(({ date }) => date === dailyView.challenge.date) ?? null
              : null}
          onDailyHistory={redditGame
            ? registered ? loadDailyHistory : undefined
            : localPersonalBest && localName
              ? async () => readLocalDailyHistory(localPersonalBest.playerId)
              : undefined}
          onPlay={playMode}
          onClose={() => setShowModes(false)}
        />
      )}
      <div className="scene-host" ref={sceneHost} inert={!runId}>
        <div className="wall-hint" ref={wallHintMarker} data-visible="false">
          <span className="wall-hint-arrow" aria-hidden="true" />
          <span className="wall-hint-key" role="status" />
          <button
            type="button"
            tabIndex={-1}
            aria-label="Move to the clear spot"
            onClick={() => controls.current?.followWallHint()}
          >
            Tap here
          </button>
        </div>
        {runId && !sceneReady && (
          <div className="scene-loading" role="status">
            {sceneError
              ? 'Harbor District could not load. Reload to try again.'
              : 'Loading Harbor District…'}
          </div>
        )}
        {runId && sceneReady && gameplayGuidanceStep &&
          gameplayGuidanceStep !== 'waiting' && (
            <aside
              className="gameplay-guidance"
              data-step={gameplayGuidanceStep}
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              <span className="guidance-mark" aria-hidden="true">
                {gameplayGuidanceStep === 'move' ? (
                  <span className="guidance-key-arrows">
                    <span>↑</span>
                    <span>←</span>
                    <span>↓</span>
                    <span>→</span>
                  </span>
                ) : (
                  <span className="guidance-target-arrow">↗</span>
                )}
              </span>
              <span className="guidance-copy">
                <strong>
                  {gameplayGuidanceStep === 'move'
                    ? 'Move your Black Hole!'
                    : gameplayGuidanceStep === 'collect'
                      ? 'Eat trash to grow bigger!'
                      : 'Asteroids incoming! Protect your city!'}
                </strong>
                <span className="guidance-input guidance-keyboard">
                  {gameplayGuidanceStep === 'move'
                    ? 'Arrow keys move · E/Q change height'
                    : gameplayGuidanceStep === 'collect'
                      ? 'Move through waste to grow.'
                      : 'Hold Space or Shift to defend.'}
                </span>
                <span className="guidance-input guidance-touch">
                  {gameplayGuidanceStep === 'move'
                    ? 'Tap streets or rooftops to move.'
                    : gameplayGuidanceStep === 'collect'
                      ? 'Guide the hole over nearby waste.'
                      : 'Hold the black hole to activate its gravity field.'}
                </span>
              </span>
              <button
                type="button"
                className="guidance-dismiss"
                aria-label="Dismiss gameplay guidance"
                onClick={() => setGameplayGuidanceStep(null)}
              >
                ×
              </button>
            </aside>
          )}
      </div>
      <figure
        className="prediction-map hud-glass"
        hidden={!runId || !sceneReady}
      >
        <figcaption>{cleaning ? 'Cleanup map' : 'Impact map'}</figcaption>
        <canvas
          ref={mapCanvas}
          width={296}
          height={226}
          role="img"
          aria-label={
            cleaning
              ? 'Map of your position and remaining debris'
              : 'Map of your position, heading, and predicted asteroid impacts'
          }
        />
        <ul aria-label="Map legend">
          <li>You</li>
          <li data-debris={cleaning}>{cleaning ? 'Debris' : 'Impact'}</li>
        </ul>
      </figure>
      {runId && sceneReady && (
        <>
          <header className="hud-topbar">
            <div className="hud-corner-group">
              <button
                className="hud-corner-button"
                data-audio-cue="navigate"
                aria-label="Pause"
                onClick={() => openPanel('pause')}
              >
                <span className="pause-glyph" aria-hidden="true" />
                <span className="hud-button-label">Pause</span>
              </button>
              <div className="hud-audio-settings">
                <button
                  className="hud-corner-button"
                  aria-label="Mute"
                  aria-pressed={audio.muted}
                  title={audio.muted ? 'Unmute' : 'Mute'}
                  onClick={() => applyAudio({ ...audio, muted: !audio.muted })}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
                    {audio.muted ? (
                      <path d="M16 9.5l5 5M21 9.5l-5 5" />
                    ) : (
                      <path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.5a7.8 7.8 0 0 1 0 11" />
                    )}
                  </svg>
                </button>
                <button
                  className="hud-corner-button hud-settings-button"
                  aria-label="Settings"
                  data-audio-cue="navigate"
                  onClick={() => openPanel('settings')}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
                  </svg>
                  <span className="hud-button-label">Settings</span>
                </button>
              </div>
            </div>

            <section className="hud-scoreboard" aria-label="Mission status">
              <div className="hud-level">
                <p>{name ? `${name} · Harbor District` : 'Harbor District'}</p>
                <h1>{rules?.title ?? 'Standard Game'}</h1>
              </div>
              <div className="hud-readouts">
                <div
                  className="hud-pill hud-timer"
                  data-urgent={timerUrgent && timeLeft <= 10}
                  data-critical={timerUrgent && timeLeft <= 5}
                  aria-label={`${timeLeft} seconds left`}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="13" r="8" />
                    <path d="M12 9v4l2.5 2.5M9.5 2.5h5" />
                  </svg>
                  <strong>{formatTime(timeLeft)}</strong>
                </div>
                <div className="hud-pill hud-score" aria-label="Score">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" />
                  </svg>
                  <span>Score</span>
                  <strong key={progress.score}>
                    {progress.score.toLocaleString()}
                  </strong>
                </div>
              </div>
              {phaseLabel && <p className="hud-phase">{phaseLabel}</p>}
            </section>

            {selectedMode === 'standard' && (
              <PersonalBestTracker
                playerName={personalBestName}
                bestScore={personalBestScore}
                hasPreviousScore={hasPreviousPersonalBest}
                state={personalBestState}
                compact
              />
            )}
          </header>

          {missionDetails && (
            <section
              className="mission-panel hud-glass"
              aria-label="Mission details"
              data-mode={selectedMode}
            >
              {progress.impactSeconds !== null && !growing && !warning && (
                <div
                  className="impact-eta"
                  data-imminent={progress.impactSeconds <= 5}
                >
                  <span>
                    {progress.impactSeconds <= 5
                      ? 'Impact imminent'
                      : 'Next impact'}
                  </span>
                  <strong>{progress.impactSeconds}s</strong>
                </div>
              )}
              {progress.cleanup && (
                <div className="mode-meter">
                  <div className="meter-label">
                    <strong>Cleanup</strong>
                    <span>{progress.cleanup.percent}%</span>
                  </div>
                  <progress
                    aria-label="Cleanup"
                    value={progress.cleanup.percent}
                    max={100}
                  />
                  <small>
                    {progress.itemsEaten} / {progress.cleanup.total}{' '}
                    collected
                  </small>
                </div>
              )}
              {progress.chaosEvent && (
                <p className="chaos-event">{progress.chaosEvent}</p>
              )}
              {progress.buildings && (
                <ul
                  className="protected-sites"
                  aria-label="Protected building health"
                >
                  {progress.buildings.map(({ name: site, health }) => (
                    <li key={site} data-damaged={health < 100}>
                      <div>
                        <span>{site}</span>
                        <strong>
                          {health ? `${health}%` : 'Destroyed'}
                        </strong>
                      </div>
                      <progress
                        aria-label={`${site} health`}
                        value={health}
                        max={100}
                      />
                    </li>
                  ))}
                </ul>
              )}
              {!cleaning && !growing && !warning && (
                <dl className="mission-stats">
                  <div>
                    <dt>City status</dt>
                    <dd>{progress.protection}%</dd>
                  </div>
                  <div>
                    <dt
                      aria-label={
                        rules
                          ? 'Buildings still standing'
                          : 'Buildings secured'
                      }
                    >
                      {rules ? 'Standing' : 'Secured'}
                    </dt>
                    <dd>{rules ? standing : progress.saved}</dd>
                  </div>
                  <div>
                    <dt aria-label="Asteroids absorbed">Absorbed</dt>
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
              )}
            </section>
          )}

          {warning && (
            <div className="impact-alert" role="alert">
              <div className="impact-card hud-glass">
                <h2>Incoming Threat</h2>
                <p>Intercept asteroids before they strike.</p>
                <strong>First arrival in {progress.phaseSeconds}s</strong>
              </div>
            </div>
          )}

          <section
            className="growth-panel hud-glass"
            aria-label="Black hole status"
          >
            <div className="player-location">
              <strong>{SURFACE_LABELS[progress.mode]}</strong>
              <span>{progress.altitude} m</span>
            </div>
            {progress.challenge && (
              <div
                className="daily-challenge-status"
                data-critical={progress.challenge.critical}
              >
                <div className="daily-challenge-status-heading">
                  <strong>{progress.challenge.modifier}</strong>
                  <span>
                    {(progress.challenge.currentRadius * 2).toFixed(2)} m
                  </span>
                </div>
                <progress
                  className="challenge-size-meter"
                  value={Math.max(
                    0,
                    progress.challenge.currentRadius -
                      progress.challenge.minimumRadius
                  )}
                  max={
                    progress.challenge.startingRadius -
                    progress.challenge.minimumRadius
                  }
                  aria-label="Black hole size remaining"
                />
                {progress.challenge.critical && (
                  <span className="challenge-size-warning">Size critical</span>
                )}
              </div>
            )}
            {progress.boosts.length > 0 && (
              <ul className="active-boosts" aria-label="Active boosts">
                {progress.boosts.map(({ label, seconds }) => (
                  <li key={label}>
                    <span>{label}</span>
                    <strong>{seconds}s</strong>
                  </li>
                ))}
              </ul>
            )}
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
              <strong>Mass tier {progress.level}</strong>
              <span>{progress.growthPercent}%</span>
            </div>
            <progress
              className="growth-meter"
              value={progress.growthPercent}
              max={100}
              aria-label="Mass tier progress"
            />
            <p>
              <span>{progress.holeDiameter.toFixed(1)} m diameter</span>
              {rules?.debris !== 'none' && (
                <span>Debris {progress.itemsEaten}</span>
              )}
              {(rules ? rules.salvage : !growing) && (
                <span>Salvage {progress.cargo}</span>
              )}
            </p>
          </section>

          <div className="view-controls" aria-label="Camera controls">
            <div
              className="camera-buttons hud-glass"
              role="group"
              aria-label="Camera"
            >
              <button
                aria-label="Zoom in"
                data-zoom-tip={showZoomTip && !panel}
                onClick={() => {
                  controls.current?.zoomCamera(-260);
                  setShowZoomTip(false);
                }}
              >
                +
                {showZoomTip && !panel && (
                  <span className="zoom-tip" aria-hidden="true">
                    Zoom in <span>↓</span>
                  </span>
                )}
              </button>
              <button
                aria-label="Zoom out"
                onClick={() => controls.current?.zoomCamera(260)}
              >
                −
              </button>
              <button
                className="camera-shortcut"
                aria-label="City view"
                onClick={() => controls.current?.overviewCamera()}
              >
                City
              </button>
              <button
                className="camera-shortcut"
                aria-label="Reset view"
                onClick={() => controls.current?.resetCamera()}
              >
                Reset
              </button>
            </div>
            <button
              className="touch-view"
              aria-label="Toggle touch orbit mode"
              aria-pressed={touchLook}
              onClick={() => {
                controls.current?.setTouchLook(!touchLook);
                setTouchLook(!touchLook);
              }}
            >
              {touchLook ? 'Orbit mode' : 'Place mode'}
            </button>
          </div>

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
            <div className="pause-overlay result-overlay">
              <section
                className="pause-panel hud-glass result-panel"
                role="dialog"
                aria-modal={!personalBest}
                aria-labelledby="result-title"
              >
                <header className="result-heading">
                  <div>
                    <p className="result-kicker">
                      {activeDailyChallenge
                        ? `DAILY CHALLENGE · ${activeDailyChallenge.label} · ${activeDailyChallenge.date} UTC`
                        : (rules?.title ?? 'STANDARD MISSION')}{' '}
                      · HARBOR DISTRICT
                    </p>
                    <h2 id="result-title">
                      {progress.challenge?.failed
                        ? 'Black hole reached minimum size'
                        : cleaning
                          ? progress.outcome === 'victory'
                            ? 'City cleaned'
                            : 'Cleanup incomplete'
                          : progress.outcome === 'victory'
                            ? 'City secured'
                            : 'City Defense failed'}
                    </h2>
                  </div>
                  <span className="result-player">{name}</span>
                </header>
                <section
                  className="result-hero"
                  data-record={personalBestResult?.kind}
                >
                  <svg
                    className="result-scenery"
                    viewBox="0 0 640 160"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M0 104 48 78l42 19 36-49 31 25 36-18 50 42 39-30 47 29 41-56 34 31 38-15 51 39 48-18 39 29v64H0z"
                      fill="#476a59"
                      opacity=".54"
                    />
                    <path
                      d="M0 128 65 95l44 30 55-42 45 38 57-26 48 28 56-46 43 40 56-29 47 39 52-28 72 39v32H0z"
                      fill="#243f34"
                      opacity=".86"
                    />
                    <path
                      d="M78 127V92h19v35m17 0V79h26v48m15 0V99h24v28m255 0V83h21v44m17 0V69h28v58m17 0V96h22v31"
                      fill="none"
                      stroke="#d4c6a4"
                      strokeWidth="2"
                      opacity=".62"
                    />
                  </svg>
                  <div className="result-score-block">
                    <span className="result-score-label">FINAL SCORE</span>
                    <div className="result-score-line">
                      <strong
                        aria-label={`Final score ${progress.score.toLocaleString()}`}
                      >
                        <AnimatedScore score={progress.score} />
                      </strong>
                      <span>POINTS</span>
                    </div>
                  </div>
                  {!rules && personalBestResult && (
                    <section
                      className="personal-best-result"
                      data-result={personalBestResult.kind}
                      aria-live="polite"
                    >
                      <h3>
                        {personalBestResult.kind === 'new'
                          ? 'NEW PERSONAL BEST'
                          : personalBestResult.kind === 'matched'
                            ? 'PERSONAL BEST MATCHED'
                            : `${(
                                personalBestResult.previousBest -
                                personalBestResult.score
                              ).toLocaleString()} POINTS TO YOUR RECORD`}
                      </h3>
                      {personalBestResult.kind === 'new' && (
                        <p>
                          {personalBestResult.previousBest.toLocaleString()}
                          {' → '}
                          {personalBestResult.score.toLocaleString()}
                          {' · +'}
                          {(
                            personalBestResult.score -
                            personalBestResult.previousBest
                          ).toLocaleString()}
                          {' improvement'}
                        </p>
                      )}
                    </section>
                  )}
                </section>
                {rules ? (
                  <dl className="mission-stats result-stats">
                    <div>
                      <dt>Mission time</dt>
                      <dd>{formatTime(progress.duration)}</dd>
                    </div>
                    {progress.cleanup && (
                      <div>
                        <dt>City cleanup</dt>
                        <dd>{progress.cleanup.percent}%</dd>
                      </div>
                    )}
                    {rules.debris !== 'none' && (
                      <div>
                        <dt>Debris collected</dt>
                        <dd>{progress.itemsEaten}</dd>
                      </div>
                    )}
                    {rules.meteors && (
                      <>
                        <div>
                          <dt>Asteroids absorbed</dt>
                          <dd>{progress.intercepted}</dd>
                        </div>
                        <div>
                          <dt>Buildings still standing</dt>
                          <dd>
                            {standing} / {progress.totalBuildings}
                          </dd>
                        </div>
                      </>
                    )}
                  </dl>
                ) : (
                  <>
                    <dl className="mission-stats result-stats">
                      <div>
                        <dt>Debris absorbed</dt>
                        <dd>{progress.itemsEaten}</dd>
                      </div>
                      <div>
                        <dt>Final diameter</dt>
                        <dd>{progress.holeDiameter.toFixed(2)} m</dd>
                      </div>
                      <div>
                        <dt>City status</dt>
                        <dd>{progress.protection}%</dd>
                      </div>
                      <div>
                        <dt>Buildings damaged</dt>
                        <dd>{progress.damagedBuildings}</dd>
                      </div>
                      <div>
                        <dt>Asteroids absorbed</dt>
                        <dd>{progress.intercepted}</dd>
                      </div>
                      <div>
                        <dt>Buildings secured</dt>
                        <dd>{progress.saved}</dd>
                      </div>
                      <div>
                        <dt>Garbage points</dt>
                        <dd>{breakdown.garbageScore.toLocaleString()}</dd>
                      </div>
                      <div>
                        <dt>Asteroid points</dt>
                        <dd>{breakdown.asteroidScore.toLocaleString()}</dd>
                      </div>
                      {(!redditGame || registered) && (
                        <div>
                          <dt>Player best</dt>
                          <dd>
                            {Math.max(
                              personalBestScore,
                              progress.score
                            ).toLocaleString()}
                          </dd>
                        </div>
                      )}
                      <div>
                        <dt>Mission time</dt>
                        <dd>
                          {Math.floor(progress.duration / 60)}:
                          {String(progress.duration % 60).padStart(2, '0')}
                        </dd>
                      </div>
                      <div>
                        <dt>Buildings destroyed</dt>
                        <dd>{progress.destroyed}</dd>
                      </div>
                    </dl>
                    {redditGame ? (
                      <>
                        {saveFeedback && <p role="status">{saveFeedback}</p>}
                        {canRetrySave && (
                          <button
                            onClick={() => {
                              if (evidence.current)
                                void saveRankedResult(evidence.current);
                            }}
                          >
                            Retry saving
                          </button>
                        )}
                        {board && <StandardRankings board={board} />}
                        {player.kind === 'guest' && (
                          <button onClick={signInToReddit}>
                            Sign in to save future scores
                          </button>
                        )}
                        {!rankedSession && player.kind !== 'guest' && (
                          <p>This run was played without saving.</p>
                        )}
                      </>
                    ) : (
                      <>
                        <h3>Local leaderboard</h3>
                        {scores.some(({ id }) => id === runId) && (
                          <p className="leaderboard-self">
                            YOUR PLACE · #
                            {scores.findIndex(({ id }) => id === runId) + 1}
                          </p>
                        )}
                        <ol className="leaderboard">
                          {scores.map((entry) => (
                            <li
                              className={
                                entry.id === runId ? 'current-score' : undefined
                              }
                              key={entry.id}
                            >
                              <span>
                                {entry.name}
                                {entry.id === runId && ' (this run)'}
                              </span>
                              <strong>{entry.score.toLocaleString()}</strong>
                            </li>
                          ))}
                        </ol>
                      </>
                    )}
                  </>
                )}
                {activeDailyChallenge && redditGame && (
                  <>
                    {saveFeedback && <p role="status">{saveFeedback}</p>}
                    {canRetrySave && (
                      <button onClick={() => {
                        if (rankedSession && dailyEvidence.current)
                          void saveDailyResult(rankedSession, dailyEvidence.current);
                      }}>Retry saving</button>
                    )}
                    {!rankedSession && <p>Sign in to save future daily results.</p>}
                  </>
                )}
                <div className="result-actions">
                  <button autoFocus onClick={retry} disabled={saving}>
                    Play Again
                  </button>
                  {!rules && (
                    <button onClick={() => void shareScore()}>
                      Share score
                    </button>
                  )}
                  <button onClick={() => returnToMenu(true)} disabled={saving}>
                    Choose Another Mode
                  </button>
                  <button onClick={() => returnToMenu(false)} disabled={saving}>
                    Return to Main Menu
                  </button>
                </div>
                {shareStatus && <p role="status">{shareStatus}</p>}
                {copyText && (
                  <textarea
                    aria-label="Score message"
                    readOnly
                    value={copyText}
                  />
                )}
              </section>
            </div>
          )}
          {progress.outcome !== 'active' && personalBest && (
            <PersonalBestCelebration
              previousScore={personalBest.previousScore}
              newScore={personalBest.newScore}
              muted={audio.muted}
              volume={audio.effects}
              onToggleSound={() =>
                applyAudio({ ...audio, muted: !audio.muted })
              }
              onContinue={() => {
                setPersonalBest(null);
              }}
            />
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
                  {panel === 'pause' ? 'Mission paused' : 'Settings'}
                </h2>
                {panel === 'settings' ? (
                  <>
                    <label className="graphics-option">
                      <span>High graphics detail</span>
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
                          {channel === 'music'
                            ? 'Music volume'
                            : 'Effects volume'}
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
                    <p className="keyboard-instructions">
                      <strong>Keyboard</strong>
                      <br />
                      Arrows to move or climb, E and Q for altitude, and Shift
                      for the gravity field. Click a road or rooftop to move
                      there. Drag to orbit or scroll to zoom.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="keyboard-instructions">
                      Move with the arrows or click the street. On walls, Up
                      climbs, Down descends, and Left and Right round corners.
                      In flight, E rises and Q descends.
                    </p>
                    <p className="keyboard-instructions">
                      Drag to orbit and scroll to zoom. Hold Shift to extend
                      your gravity field.
                    </p>
                    <p className="touch-instructions">
                      In Place mode, tap a road or rooftop to move there. Drag
                      to orbit in either mode. Hold the black hole to activate
                      its gravity field.
                    </p>
                    {rules ? (
                      <p>{rules.objective}</p>
                    ) : (
                      <>
                        <p>
                          Absorb debris to build mass before the first asteroid
                          arrives.
                        </p>
                        <p>
                          Pull asteroids off course with the gravity field. Hold
                          it near damaged buildings to repair them with salvage.
                        </p>
                      </>
                    )}
                  </>
                )}
                <button autoFocus onClick={closePanel}>
                  Resume mission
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
