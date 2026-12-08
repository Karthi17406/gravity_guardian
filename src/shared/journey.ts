import type { JourneyProgress } from './player';

export const JOURNEY_MILESTONES = [
  { day: 1, title: 'First Steps', reward: 'Wayfarer title' },
  { day: 3, title: 'Waterfall Crossing', reward: 'Waterfall trail' },
  { day: 5, title: 'Sacred Shrine', reward: 'Shrine guardian aura' },
  { day: 7, title: 'First Summit', reward: 'Summit badge' },
  { day: 15, title: 'Sky Temple', reward: 'Sky temple title' },
  { day: 20, title: 'Frozen Peak', reward: 'Frost particle effect' },
  { day: 30, title: 'Grand Summit', reward: 'Grand summit black-hole skin' },
] as const;

export const emptyJourney = (): JourneyProgress => ({
  currentStreak: 0,
  longestStreak: 0,
  lastCompletedDay: null,
  unlockedCheckpoints: 0,
  unlockedMilestones: [],
});

export const visibleJourney = (
  journey: JourneyProgress,
  time: number
): JourneyProgress => {
  if (!journey.lastCompletedDay) return journey;
  const today = new Date(time).toISOString().slice(0, 10);
  const yesterday = new Date(time - 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  return journey.lastCompletedDay === today ||
    journey.lastCompletedDay === yesterday
    ? journey
    : { ...journey, currentStreak: 0 };
};

export const advanceJourney = (
  journey: JourneyProgress,
  time: number
): { journey: JourneyProgress; newlyUnlocked: number[] } => {
  const today = new Date(time).toISOString().slice(0, 10);
  if (journey.lastCompletedDay === today)
    return { journey, newlyUnlocked: [] };

  const yesterday = new Date(time - 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const currentStreak =
    journey.lastCompletedDay === yesterday ? journey.currentStreak + 1 : 1;
  const unlockedCheckpoints = Math.max(
    journey.unlockedCheckpoints,
    Math.min(30, currentStreak)
  );
  const newlyUnlocked = JOURNEY_MILESTONES.filter(
    ({ day }) =>
      day <= currentStreak && !journey.unlockedMilestones.includes(day)
  ).map(({ day }) => day);

  return {
    journey: {
      currentStreak,
      longestStreak: Math.max(journey.longestStreak, currentStreak),
      lastCompletedDay: today,
      unlockedCheckpoints,
      unlockedMilestones: [
        ...journey.unlockedMilestones,
        ...newlyUnlocked,
      ].sort((a, b) => a - b),
    },
    newlyUnlocked,
  };
};
