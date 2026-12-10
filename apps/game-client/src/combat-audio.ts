import impactSound from '../../../assets/audio/impact.wav';
import awakenSound from '../../../assets/audio/awaken.wav';
import { arenaSize, type Effect } from '../../../packages/shared/src/index';
import { renderCue, type SoundPhase } from './sound-design';

const clips: Record<string, string> = { impact: impactSound, awaken: awakenSound };

function soundPhase(effect: Effect): SoundPhase | undefined {
  switch (effect.type) {
    case 'cast':
      return effect.major || (effect.duration ?? 0) >= 0.38 ? 'charge' : undefined;
    case 'strike':
      return effect.sound || ['stretch', 'slam', 'projectile', 'beam'].includes(effect.kind ?? '')
        ? 'release'
        : undefined;
    case 'impact':
      return effect.status === 'burn' ? 'status' : 'hit';
    case 'dash':
      return 'dash';
    case 'heal':
      return 'heal';
    case 'shield':
      return 'shield';
    case 'transform':
      return 'awaken';
    case 'status':
      return 'status';
    case 'ricochet':
      return 'wall';
    case 'victory':
      return 'victory';
  }
}

class CombatAudio {
  private context?: AudioContext;
  private output?: GainNode;
  private level = 0;
  private active = 0;
  private cues = new Map<string, AudioBuffer>();
  private overrides = new Map<string, Promise<AudioBuffer>>();

  async unlock() {
    if (!this.context) {
      if (typeof AudioContext === 'undefined') return;
      this.context = new AudioContext();
      const limiter = this.context.createDynamicsCompressor();
      limiter.threshold.value = -16;
      limiter.ratio.value = 5;
      limiter.attack.value = 0.005;
      limiter.release.value = 0.16;
      this.output = this.context.createGain();
      this.output.gain.value = this.level;
      limiter.connect(this.output).connect(this.context.destination);
      this.limiter = limiter;
    }
    if (this.context.state !== 'running') await this.context.resume();
  }

  private limiter?: DynamicsCompressorNode;

  setLevel(level: number) {
    this.level = Math.max(0, Math.min(1, level));
    if (this.output && this.context)
      this.output.gain.setTargetAtTime(this.level, this.context.currentTime, 0.022);
  }

  play(effect: Effect) {
    const context = this.context;
    if (!context || context.state !== 'running' || !this.level || this.active >= 14) return;
    if (effect.type === 'heal' && !effect.damage) return;
    const phase = soundPhase(effect);
    if (!phase) return;
    const pan = 0.58 * ((2 * Math.max(0, Math.min(arenaSize.width, effect.to.x))) / arenaSize.width - 1);
    const manualClip =
      effect.sound && Object.hasOwn(clips, effect.sound) ? clips[effect.sound] : undefined;
    if (manualClip) {
      let decoded = this.overrides.get(manualClip);
      if (!decoded) {
        decoded = fetch(manualClip)
          .then((response) => {
            if (!response.ok) throw new Error(`Audio clip returned HTTP ${response.status}`);
            return response.arrayBuffer();
          })
          .then((data) => context.decodeAudioData(data));
        this.overrides.set(manualClip, decoded);
      }
      void decoded
        .then((buffer) => this.playBuffer(buffer, pan, 0.62))
        .catch(() => {
          this.overrides.delete(manualClip);
          this.playPreset(effect, phase, pan);
        });
      return;
    }
    this.playPreset(effect, phase, pan);
  }

  private playPreset(effect: Effect, phase: SoundPhase, pan: number) {
    const context = this.context;
    if (!context || context.state !== 'running' || !this.level || this.active >= 14) return;
    const theme = effect.theme ?? 'ki';
    const ability = effect.abilityId ?? effect.kind ?? phase;
    const major = Boolean(effect.major);
    const windup = phase === 'charge' ? Math.round((effect.duration ?? 0.52) * 20) / 20 : undefined;
    const key = `${theme}/${phase}/${ability}/${major}/${windup ?? ''}`;
    let buffer = this.cues.get(key);
    if (!buffer) {
      const samples = renderCue(theme, phase, ability, major, context.sampleRate, windup);
      buffer = context.createBuffer(1, samples.length, context.sampleRate);
      buffer.getChannelData(0).set(samples);
      if (this.cues.size >= 96) this.cues.delete(this.cues.keys().next().value!);
      this.cues.set(key, buffer);
    }
    this.playBuffer(buffer, pan, major ? 0.86 : phase === 'status' ? 0.38 : 0.61);
  }

  private playBuffer(buffer: AudioBuffer, pan: number, volume: number) {
    const context = this.context;
    if (!context || !this.level || this.active >= 14 || !this.limiter) return;
    const source = context.createBufferSource();
    const location = context.createStereoPanner();
    const gain = context.createGain();
    source.buffer = buffer;
    location.pan.value = pan;
    gain.gain.value = volume;
    source.connect(location).connect(gain).connect(this.limiter);
    source.onended = () => {
      source.disconnect();
      location.disconnect();
      gain.disconnect();
      this.active--;
    };
    this.active++;
    source.start();
  }
}

export const combatAudio = new CombatAudio();
