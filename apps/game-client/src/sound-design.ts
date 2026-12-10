import type { CombatTheme } from '../../../packages/shared/src/index';

export type SoundPhase =
  'charge' | 'release' | 'hit' | 'dash' | 'heal' | 'shield' | 'awaken' | 'status' | 'wall' | 'victory';

type Voice = {
  note: number;
  partials: [number, number, number];
  noise: number;
  resonance: number;
  bass: number;
  vibrato: number;
  chord: [number, number, number];
};
const voices: Record<CombatTheme, Voice> = {
  rubber: {
    note: 185,
    partials: [0.9, 0.11, 0.26],
    noise: 0.18,
    resonance: 0.21,
    bass: 0.27,
    vibrato: 0.1,
    chord: [1, 1.25, 1.5],
  },
  ki: {
    note: 280,
    partials: [0.78, 0.34, 0.2],
    noise: 0.25,
    resonance: 0.4,
    bass: 0.22,
    vibrato: 0.035,
    chord: [1, 1.5, 2],
  },
  flame: {
    note: 132,
    partials: [0.62, 0.35, 0.29],
    noise: 0.67,
    resonance: 0.36,
    bass: 0.37,
    vibrato: 0.06,
    chord: [1, 1.33, 1.59],
  },
  tide: {
    note: 205,
    partials: [0.96, 0.16, 0.1],
    noise: 0.46,
    resonance: 0.085,
    bass: 0.28,
    vibrato: 0.11,
    chord: [1, 1.26, 1.58],
  },
  shadow: {
    note: 156,
    partials: [0.92, 0.09, 0.23],
    noise: 0.25,
    resonance: 0.14,
    bass: 0.41,
    vibrato: 0.04,
    chord: [1, 1.19, 1.49],
  },
  storm: {
    note: 312,
    partials: [0.58, 0.43, 0.3],
    noise: 0.7,
    resonance: 0.58,
    bass: 0.21,
    vibrato: 0.065,
    chord: [1, 1.41, 1.68],
  },
};

const gestures: Record<
  SoundPhase,
  { length: number; from: number; to: number; hit: number; air: number }
> = {
  charge: { length: 0.52, from: 0.62, to: 2.48, hit: 0.06, air: 0.66 },
  release: { length: 0.24, from: 1.62, to: 0.53, hit: 0.44, air: 0.87 },
  hit: { length: 0.23, from: 0.88, to: 0.31, hit: 1.0, air: 0.78 },
  dash: { length: 0.26, from: 0.57, to: 2.04, hit: 0.23, air: 1.1 },
  heal: { length: 0.55, from: 1.02, to: 1.71, hit: 0.03, air: 0.24 },
  shield: { length: 0.42, from: 1.35, to: 0.77, hit: 0.36, air: 0.48 },
  awaken: { length: 1.02, from: 0.74, to: 1.98, hit: 0.27, air: 0.43 },
  status: { length: 0.16, from: 0.71, to: 1.48, hit: 0.12, air: 0.37 },
  wall: { length: 0.21, from: 1.86, to: 0.82, hit: 0.3, air: 0.95 },
  victory: { length: 1.18, from: 1.12, to: 1.45, hit: 0.18, air: 0.22 },
};

function hash(text: string) {
  let value = 2166136261;
  for (const character of text) value = Math.imul(value ^ character.charCodeAt(0), 16777619);
  return value >>> 0;
}
const tau = Math.PI * 2;

export function renderCue(
  theme: CombatTheme,
  gesture: SoundPhase,
  abilityId: string,
  major: boolean,
  sampleRate: number,
  windup?: number,
) {
  const voice = voices[theme];
  const profile = gestures[gesture];
  const duration =
    gesture === 'charge' && windup
      ? Math.min(1.65, Math.max(0.15, windup * 0.92))
      : profile.length * (major && (gesture === 'hit' || gesture === 'release') ? 1.55 : 1);
  const output = new Float32Array(Math.ceil(sampleRate * duration));
  let state = hash(`${theme}/${gesture}/${abilityId}`) || 1;
  const note = voice.note * (0.84 + (hash(abilityId) % 19) * 0.019);
  const melodic = gesture === 'heal' || gesture === 'awaken' || gesture === 'victory';
  const rising = gesture === 'charge' || gesture === 'dash';
  let phase = 0;
  let bassPhase = 0;
  let noise = 0;
  for (let sample = 0; sample < output.length; sample++) {
    const t = sample / sampleRate;
    const progress = sample / output.length;
    const bend = profile.from + (profile.to - profile.from) * Math.pow(progress, rising ? 0.76 : 0.48);
    const harmony = melodic ? voice.chord[Math.min(2, Math.floor(3 * progress))] : 1;
    phase += (tau * note * bend * harmony * (1 + voice.vibrato * Math.sin(t * 51))) / sampleRate;
    bassPhase += (tau * (42 + 60 * Math.exp(-t * 29))) / sampleRate;
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    noise += voice.resonance * ((state >>> 0) / 0x80000000 - 1 - noise);

    const onset = Math.min(1, t / (rising || melodic ? 0.022 : 0.006));
    const tail = Math.max(0, Math.min(1, (1 - progress) * (melodic ? 4.2 : 6)));
    const envelope = onset * tail * (rising ? 0.22 + 0.78 * progress : Math.exp(-progress * 2.35));
    const body =
      voice.partials[0] * Math.sin(phase) +
      voice.partials[1] * Math.sin(2 * phase) +
      voice.partials[2] * Math.sin(3 * phase + 0.29 * Math.sin(phase * 0.41));
    const shimmer = melodic ? 0.17 * Math.sin(phase * 1.497) : 0;
    const sputter = theme === 'flame' || theme === 'storm' ? 0.65 + 0.35 * Math.sin(t * 203) : 1;
    const air = noise * voice.noise * profile.air * sputter;
    const hit =
      voice.bass *
      profile.hit *
      Math.exp(-t * (major ? 13 : 24)) *
      (Math.sin(bassPhase) + 0.24 * Math.sin(2 * bassPhase));
    output[sample] = Math.tanh(envelope * (0.55 * body + shimmer + air) + onset * tail * hit) * 0.83;
  }
  return output;
}
