import type { MissionPhase } from './mission';

export type UiCue = 'navigate' | 'select';

type Cue =
  | UiCue
  | 'collect'
  | 'asteroid'
  | 'intercept'
  | 'countdown'
  | 'urgent'
  | 'warning'
  | 'approach'
  | 'impact'
  | 'destroy'
  | 'victory'
  | 'defeat';
type Voice = [OscillatorType, number, number, number, number, number?];

export type AudioSettings = { muted: boolean; effects: number; music: number };
export const DEFAULT_AUDIO: AudioSettings = {
  muted: false,
  effects: 0.75,
  music: 0.45,
};

const cues: Record<Cue, Voice[]> = {
  navigate: [['sine', 392, 523.25, 0.1, 0.035]],
  select: [
    ['triangle', 523.25, 659.25, 0.09, 0.04],
    ['sine', 659.25, 783.99, 0.13, 0.018, 0.035],
  ],
  collect: [
    ['sine', 640, 170, 0.17, 0.16],
    ['triangle', 560, 1100, 0.14, 0.09, 0.075],
  ],
  asteroid: [
    ['triangle', 105, 31, 0.8, 0.28],
    ['sine', 47, 31, 0.95, 0.27],
    ['sine', 190, 740, 0.42, 0.16, 0.18],
    ['triangle', 76, 46, 0.48, 0.24, 0.28],
  ],
  intercept: [
    ['sine', 393, 530, 0.26, 0.13],
    ['triangle', 530, 790, 0.24, 0.08, 0.12],
  ],
  countdown: [['sine', 660, 620, 0.12, 0.12]],
  urgent: [['triangle', 750, 510, 0.16, 0.15]],
  warning: [
    ['triangle', 185, 415, 0.7, 0.19],
    ['triangle', 220, 490, 0.55, 0.19, 0.52],
  ],
  approach: [
    ['sine', 85, 160, 0.54, 0.12],
    ['triangle', 240, 190, 0.32, 0.07, 0.14],
  ],
  impact: [
    ['triangle', 98, 26, 0.55, 0.29],
    ['sine', 52, 25, 0.73, 0.16, 0.018],
  ],
  destroy: [
    ['sawtooth', 53, 24, 0.55, 0.12],
    ['sine', 72, 27, 0.8, 0.33],
  ],
  victory: [
    ['triangle', 330, 335, 0.3, 0.16],
    ['triangle', 440, 444, 0.3, 0.16, 0.16],
    ['triangle', 659, 665, 0.82, 0.19, 0.34],
  ],
  defeat: [
    ['triangle', 220, 210, 0.32, 0.15],
    ['triangle', 147, 140, 0.47, 0.17, 0.2],
    ['sine', 98, 64, 1.1, 0.22, 0.43],
  ],
};

export const createMissionAudio = (pace = 1) => {
  let context: AudioContext | undefined;
  let effects: GainNode | undefined;
  let music: GainNode | undefined;
  let noise: AudioBuffer | undefined;
  let flightGain: GainNode | undefined;
  let flightFilter: BiquadFilterNode | undefined;
  let lastFlightUpdate = -Infinity;
  let lastFlightProximity = 0;
  let settings = DEFAULT_AUDIO;
  let phase: MissionPhase | undefined;
  let bar = 0;
  let nextBeat = 0;
  let lastPickup = -Infinity;
  const activeMusic = new Set<OscillatorNode>();

  const apply = () => {
    if (!context || !effects || !music) return;
    effects.gain.setTargetAtTime(
      settings.muted ? 0 : settings.effects,
      context.currentTime,
      0.04
    );
    music.gain.setTargetAtTime(
      settings.muted ? 0 : settings.music,
      context.currentTime,
      0.04
    );
  };

  const voice = (bus: GainNode, part: Voice, pitch = 1) => {
    if (!context) return;
    const [type, from, to, duration, volume, offset = 0] = part;
    const start = context.currentTime + offset;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from * pitch, start);
    oscillator.frequency.exponentialRampToValueAtTime(
      to * pitch,
      start + duration
    );
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(
      volume,
      start + Math.min(0.1, duration * 0.16)
    );
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    oscillator.connect(gain).connect(bus);
    if (bus === music) activeMusic.add(oscillator);
    oscillator.onended = () => {
      activeMusic.delete(oscillator);
      oscillator.disconnect();
      gain.disconnect();
    };
    oscillator.start(start);
    oscillator.stop(start + duration);
  };

  const texture = (bus: GainNode, pickup: boolean) => {
    if (!context || !noise) return;
    const source = context.createBufferSource();
    source.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = pickup ? 'bandpass' : 'lowpass';
    filter.Q.value = pickup ? 2.4 : 0.8;
    const gain = context.createGain();
    const now = context.currentTime;
    const duration = pickup ? 0.23 : 0.58;
    filter.frequency.setValueAtTime(pickup ? 370 : 880, now);
    filter.frequency.exponentialRampToValueAtTime(
      pickup ? 1470 : 95,
      now + duration
    );
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(pickup ? 0.25 : 0.37, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    source.connect(filter).connect(gain).connect(bus);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    source.start(now);
    source.stop(now + duration);
  };

  const stopMusic = () => {
    for (const oscillator of activeMusic) oscillator.stop();
    activeMusic.clear();
    phase = undefined;
  };

  const meteorFlight = (proximity: number) => {
    if (context?.state !== 'running' || !flightGain || !flightFilter) return;
    const now = context.currentTime;
    if (proximity === 0 && lastFlightProximity === 0) return;
    if (proximity > 0 && now - lastFlightUpdate < 0.06) return;
    lastFlightUpdate = now;
    lastFlightProximity = proximity;
    flightGain.gain.setTargetAtTime(proximity ** 2 * 0.17, now, 0.18);
    flightFilter.frequency.setTargetAtTime(180 + proximity * 570, now, 0.25);
  };

  const unlock = () => {
    if (typeof AudioContext === 'undefined') return;
    try {
      if (!context) {
        context = new AudioContext();
        effects = context.createGain();
        music = context.createGain();
        noise = context.createBuffer(
          1,
          Math.ceil(context.sampleRate * 0.66),
          context.sampleRate
        );
        const samples = noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++)
          samples[i] = Math.random() * 2 - 1;
        const flight = context.createBufferSource();
        flight.buffer = noise;
        flight.loop = true;
        flightFilter = context.createBiquadFilter();
        flightFilter.type = 'lowpass';
        flightFilter.frequency.value = 180;
        flightGain = context.createGain();
        flightGain.gain.value = 0;
        flight.connect(flightFilter).connect(flightGain).connect(effects);
        flight.start();
        const limiter = context.createDynamicsCompressor();
        effects.connect(limiter);
        music.connect(limiter);
        limiter.connect(context.destination);
        apply();
      }
      if (context.state === 'suspended') void context.resume().catch(() => {});
    } catch {
      /* Embedded playback can be unavailable. */
    }
  };

  const playCue = (cue: Cue) => {
    if (context?.state !== 'running' || !effects || settings.muted) return;
    const pickup = cue === 'collect';
    if (pickup && context.currentTime - lastPickup < 0.065) return;
    if (pickup) lastPickup = context.currentTime;
    const variation = pickup ? 0.87 + Math.random() * 0.28 : 1;
    if (pickup || cue === 'asteroid' || cue === 'destroy' || cue === 'impact')
      texture(effects, pickup);
    for (const part of cues[cue]) voice(effects, part, variation);
  };

  const playUiCue = (cue: UiCue) => {
    unlock();
    if (!context || settings.muted) return;
    if (context.state === 'running') {
      playCue(cue);
      return;
    }
    void context
      .resume()
      .then(() => playCue(cue))
      .catch((error: unknown) => {
        console.warn('Interface audio could not start.', error);
      });
  };

  return {
    unlock,
    configure(value: AudioSettings) {
      settings = value;
      apply();
    },
    meteorFlight,
    play: playCue,
    playUiCue,
    update(next: MissionPhase) {
      if (context?.state !== 'running' || !music) return;
      if (phase !== next) {
        stopMusic();
        phase = next;
        nextBeat = 0;
        bar = 0;
      }
      if (
        next === 'VICTORY' ||
        next === 'GAME_OVER' ||
        context.currentTime < nextBeat
      )
        return;
      const calm = next === 'CLEANING';
      const roots = calm
        ? [130.81, 110, 146.83, 98]
        : [73.42, 65.41, 58.27, 69.3];
      const root = roots[bar % roots.length] ?? 110;
      bar += 1;
      const beat = (calm ? 2.5 : next === 'WARNING' ? 1.3 : 1.85) / pace;
      nextBeat = context.currentTime + beat;
      voice(music, ['sine', root / 2, root / 2, beat + 0.3, 0.14]);
      for (const [index, ratio] of [
        1,
        calm ? 1.25 : 1.1892,
        1.5,
        2,
      ].entries()) {
        voice(music, [
          calm ? 'sine' : 'triangle',
          root * ratio,
          root * ratio,
          beat * 0.88,
          0.04,
          (index * beat) / 8,
        ]);
      }
      if (!calm) voice(music, ['sine', 89, 32, 0.44, 0.19, beat / 2]);
    },
    pause() {
      meteorFlight(0);
      stopMusic();
    },
    dispose() {
      stopMusic();
      if (context) void context.close().catch(() => {});
    },
  };
};
