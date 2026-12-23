import type { SfxName } from './state';

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

interface ToneOpts {
  freq: number;
  endFreq?: number;
  type?: OscillatorType;
  start?: number;
  dur: number;
  gain: number;
  attack?: number;
  filter?: { type: BiquadFilterType; freq: number; q?: number; endFreq?: number };
  detune?: number;
}

interface NoiseOpts {
  start?: number;
  dur: number;
  gain: number;
  filter?: { type: BiquadFilterType; freq: number; q?: number; endFreq?: number };
  attack?: number;
  playbackRate?: number;
}

/**
 * Tiny procedural WebAudio sound engine. No audio files are loaded.
 * Context creation is deferred until the first user gesture for Safari / iOS compatibility.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private ambienceGain: GainNode | null = null;
  private uvGain: GainNode | null = null;
  private uvTarget = 0;
  private volume = 0.72;
  private muted = false;
  private ready = false;

  get unlocked(): boolean {
    return this.ready && this.ctx !== null && this.ctx.state === 'running';
  }

  get isMuted(): boolean {
    return this.muted;
  }

  /** Must be called from a pointerdown / keydown user gesture at least once. */
  async unlock(): Promise<void> {
    const Ctor = getAudioContextCtor();
    if (!Ctor) return;
    try {
      if (!this.ctx) {
        this.ctx = new Ctor({ latencyHint: 'interactive' });
        this.buildGraph();
      }
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      this.ready = true;
      this.applyMasterGain();
    } catch (err) {
      console.warn('[audio] WebAudio unavailable:', err);
      this.ctx = null;
    }
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    this.applyMasterGain();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMasterGain();
  }

  getVolume(): number {
    return this.volume;
  }

  private applyMasterGain(): void {
    if (!this.ctx || !this.master) return;
    const target = this.muted ? 0 : this.volume;
    this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.03);
  }

  private buildGraph(): void {
    const ctx = this.ctx!;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;
    this.master.connect(compressor);
    compressor.connect(ctx.destination);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.9;
    this.sfxBus.connect(this.master);

    // 2 second noise bed
    const len = Math.floor(ctx.sampleRate * 2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i += 1) {
      const white = Math.random() * 2 - 1;
      // Paul Kellet pink-ish filter, keeps rustles and water from sounding harsh
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.22;
    }
    this.noiseBuffer = buf;

    // Room ambience: soft low hum + air
    this.ambienceGain = ctx.createGain();
    this.ambienceGain.gain.value = 0.0001;
    this.ambienceGain.gain.setTargetAtTime(0.16, ctx.currentTime, 1.2);
    this.ambienceGain.connect(this.master);

    const air = ctx.createBufferSource();
    air.buffer = buf;
    air.loop = true;
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'lowpass';
    airFilter.frequency.value = 280;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.3;
    air.connect(airFilter);
    airFilter.connect(airGain);
    airGain.connect(this.ambienceGain);
    air.start();

    const hum = ctx.createOscillator();
    hum.type = 'sine';
    hum.frequency.value = 50;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.035;
    hum.connect(humGain);
    humGain.connect(this.ambienceGain);
    hum.start();

    const hum2 = ctx.createOscillator();
    hum2.type = 'triangle';
    hum2.frequency.value = 100;
    const hum2Gain = ctx.createGain();
    hum2Gain.gain.value = 0.012;
    hum2.connect(hum2Gain);
    hum2Gain.connect(this.ambienceGain);
    hum2.start();

    // UV lamp ballast hum (gain controlled by setUvState)
    this.uvGain = ctx.createGain();
    this.uvGain.gain.value = 0.0001;
    this.uvGain.connect(this.master);

    const uvOsc = ctx.createOscillator();
    uvOsc.type = 'sawtooth';
    uvOsc.frequency.value = 120;
    const uvFilter = ctx.createBiquadFilter();
    uvFilter.type = 'bandpass';
    uvFilter.frequency.value = 900;
    uvFilter.Q.value = 0.8;
    const uvOscGain = ctx.createGain();
    uvOscGain.gain.value = 0.12;
    uvOsc.connect(uvFilter);
    uvFilter.connect(uvOscGain);
    uvOscGain.connect(this.uvGain);
    uvOsc.start();

    const uvBuzz = ctx.createOscillator();
    uvBuzz.type = 'square';
    uvBuzz.frequency.value = 60;
    const uvBuzzFilter = ctx.createBiquadFilter();
    uvBuzzFilter.type = 'lowpass';
    uvBuzzFilter.frequency.value = 240;
    const uvBuzzGain = ctx.createGain();
    uvBuzzGain.gain.value = 0.06;
    uvBuzz.connect(uvBuzzFilter);
    uvBuzzFilter.connect(uvBuzzGain);
    uvBuzzGain.connect(this.uvGain);
    uvBuzz.start();

    const uvAir = ctx.createBufferSource();
    uvAir.buffer = buf;
    uvAir.loop = true;
    const uvAirFilter = ctx.createBiquadFilter();
    uvAirFilter.type = 'bandpass';
    uvAirFilter.frequency.value = 1300;
    uvAirFilter.Q.value = 1.4;
    const uvAirGain = ctx.createGain();
    uvAirGain.gain.value = 0.5;
    uvAir.connect(uvAirFilter);
    uvAirFilter.connect(uvAirGain);
    uvAirGain.connect(this.uvGain);
    uvAir.start();
  }

  private tone(opts: ToneOpts): void {
    if (!this.ctx || !this.sfxBus) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + (opts.start ?? 0);
    const osc = ctx.createOscillator();
    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(Math.max(20, opts.freq), t0);
    if (opts.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), t0 + opts.dur);
    }
    if (opts.detune) osc.detune.value = opts.detune;
    const g = ctx.createGain();
    const attack = Math.max(0.002, opts.attack ?? 0.006);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, opts.gain), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
    let node: AudioNode = osc;
    if (opts.filter) {
      const f = ctx.createBiquadFilter();
      f.type = opts.filter.type;
      f.frequency.setValueAtTime(opts.filter.freq, t0);
      if (opts.filter.endFreq !== undefined) {
        f.frequency.exponentialRampToValueAtTime(Math.max(30, opts.filter.endFreq), t0 + opts.dur);
      }
      f.Q.value = opts.filter.q ?? 0.8;
      osc.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(this.sfxBus);
    osc.start(t0);
    osc.stop(t0 + opts.dur + 0.03);
  }

  private noise(opts: NoiseOpts): void {
    if (!this.ctx || !this.sfxBus || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + (opts.start ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = opts.playbackRate ?? 1;
    src.loop = true;
    src.loopStart = Math.random() * 0.5;
    const offset = Math.random() * 1.2;
    const g = ctx.createGain();
    const attack = Math.max(0.002, opts.attack ?? 0.012);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, opts.gain), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
    let node: AudioNode = src;
    if (opts.filter) {
      const f = ctx.createBiquadFilter();
      f.type = opts.filter.type;
      f.frequency.setValueAtTime(opts.filter.freq, t0);
      if (opts.filter.endFreq !== undefined) {
        f.frequency.exponentialRampToValueAtTime(Math.max(30, opts.filter.endFreq), t0 + opts.dur);
      }
      f.Q.value = opts.filter.q ?? 0.8;
      src.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(this.sfxBus);
    src.start(t0, offset);
    src.stop(t0 + opts.dur + 0.04);
  }

  play(name: SfxName, intensity = 1): void {
    if (!this.ctx || !this.ready) return;
    try {
      this.playUnsafe(name, intensity);
    } catch (err) {
      console.warn('[audio] sfx failed', name, err);
    }
  }

  private setUvHum(on: boolean): void {
    if (!this.ctx || !this.uvGain) return;
    this.uvTarget = on ? 0.12 : 0.0001;
    this.uvGain.gain.setTargetAtTime(this.uvTarget, this.ctx.currentTime, 0.08);
  }

  private playUnsafe(name: SfxName, intensity: number): void {
    const ctx = this.ctx!;
    switch (name) {
      case 'click':
        this.tone({ freq: 1500, type: 'square', dur: 0.035, gain: 0.03 * intensity });
        this.tone({ freq: 760, type: 'sine', dur: 0.05, gain: 0.035 * intensity });
        break;
      case 'rustle':
      case 'pickup':
      case 'split': {
        const bursts = name === 'split' ? 4 : 3;
        for (let i = 0; i < bursts; i += 1) {
          this.noise({
            start: i * (0.035 + Math.random() * 0.025),
            dur: 0.08 + Math.random() * 0.07,
            gain: (name === 'split' ? 0.3 : 0.22) * intensity,
            filter: { type: 'bandpass', freq: 1500 + Math.random() * 2600, q: 0.8, endFreq: 900 + Math.random() * 1500 },
            attack: 0.008,
          });
        }
        if (name === 'pickup') {
          this.tone({ freq: 420, endFreq: 560, type: 'sine', dur: 0.07, gain: 0.035 });
        }
        if (name === 'split') {
          this.tone({ freq: 1180, type: 'triangle', dur: 0.045, gain: 0.05, start: 0.09 });
        }
        break;
      }
      case 'drop':
        this.tone({ freq: 130, endFreq: 62, type: 'sine', dur: 0.14, gain: 0.16 });
        this.noise({ dur: 0.14, gain: 0.15, filter: { type: 'bandpass', freq: 900, q: 0.7 } });
        break;
      case 'bag':
        this.noise({ dur: 0.06, gain: 0.2, filter: { type: 'highpass', freq: 2200 } });
        for (let i = 0; i < 4; i += 1) {
          this.noise({
            start: 0.05 + i * 0.055,
            dur: 0.09,
            gain: 0.25,
            filter: { type: 'bandpass', freq: 1300 + Math.random() * 1500, q: 0.9, endFreq: 2400 },
          });
        }
        this.tone({ freq: 96, endFreq: 58, type: 'sine', dur: 0.16, gain: 0.12, start: 0.22 });
        break;
      case 'deny':
        this.tone({ freq: 240, endFreq: 170, type: 'square', dur: 0.075, gain: 0.045, filter: { type: 'lowpass', freq: 900 } });
        this.tone({ freq: 180, endFreq: 130, type: 'square', dur: 0.09, gain: 0.045, start: 0.09, filter: { type: 'lowpass', freq: 800 } });
        break;
      case 'uv-on':
        this.setUvHum(true);
        this.tone({ freq: 980, type: 'square', dur: 0.035, gain: 0.045 });
        this.tone({ freq: 80, type: 'sawtooth', dur: 0.22, gain: 0.04, endFreq: 130, filter: { type: 'lowpass', freq: 600 } });
        break;
      case 'uv-off':
        this.setUvHum(false);
        this.tone({ freq: 760, type: 'square', dur: 0.035, gain: 0.04 });
        this.tone({ freq: 150, type: 'sawtooth', dur: 0.18, gain: 0.035, endFreq: 70, filter: { type: 'lowpass', freq: 500 } });
        break;
      case 'wash':
        this.noise({ dur: 1.45, gain: 0.19, filter: { type: 'bandpass', freq: 480, q: 0.7, endFreq: 1900 }, attack: 0.18 });
        this.noise({ start: 0.1, dur: 1.2, gain: 0.09, filter: { type: 'highpass', freq: 2400 }, attack: 0.25 });
        for (let i = 0; i < 10; i += 1) {
          const t = 0.12 + i * 0.13 + Math.random() * 0.05;
          this.tone({ start: t, freq: 420 + Math.random() * 500, endFreq: 900 + Math.random() * 600, type: 'sine', dur: 0.07, gain: 0.05 });
        }
        break;
      case 'wash-done':
        this.tone({ freq: 880, endFreq: 1320, type: 'sine', dur: 0.16, gain: 0.07 });
        this.tone({ start: 0.1, freq: 1320, endFreq: 1760, type: 'sine', dur: 0.2, gain: 0.055 });
        this.noise({ dur: 0.28, gain: 0.06, filter: { type: 'highpass', freq: 3000 } });
        break;
      case 'wash-flag':
        this.tone({ freq: 370, type: 'square', dur: 0.11, gain: 0.055, filter: { type: 'lowpass', freq: 1000 } });
        this.tone({ freq: 370, type: 'square', dur: 0.11, gain: 0.055, start: 0.17, filter: { type: 'lowpass', freq: 1000 } });
        break;
      case 'counter': {
        const clicks = Math.max(8, Math.min(26, Math.round(8 + intensity * 0.35)));
        const step = 1.05 / clicks;
        for (let i = 0; i < clicks; i += 1) {
          this.noise({
            start: i * step,
            dur: 0.032,
            gain: 0.16,
            filter: { type: 'bandpass', freq: 2100 + Math.random() * 900, q: 2.2 },
          });
          this.tone({ start: i * step, freq: 900 + (i % 3) * 120, type: 'square', dur: 0.018, gain: 0.025 });
        }
        this.noise({ dur: 1.25, gain: 0.05, filter: { type: 'bandpass', freq: 320, q: 2 }, attack: 0.1 });
        this.tone({ start: 0.08, freq: 92, endFreq: 110, type: 'sawtooth', dur: 1.15, gain: 0.035, filter: { type: 'lowpass', freq: 380 } });
        this.tone({ start: 1.25, freq: 1320, type: 'sine', dur: 0.12, gain: 0.06 });
        break;
      }
      case 'strap':
        this.tone({ freq: 110, endFreq: 52, type: 'sine', dur: 0.18, gain: 0.2, start: 0.02 });
        this.noise({ start: 0.015, dur: 0.045, gain: 0.24, filter: { type: 'highpass', freq: 1800 } });
        this.noise({ start: 0.16, dur: 0.05, gain: 0.14, filter: { type: 'bandpass', freq: 3200, q: 2 } });
        this.tone({ start: 0.16, freq: 1900, type: 'square', dur: 0.035, gain: 0.04 });
        break;
      case 'buzzer':
        for (let i = 0; i < 3; i += 1) {
          this.tone({
            start: i * 0.2,
            freq: i % 2 === 0 ? 155 : 116,
            type: 'sawtooth',
            dur: 0.19,
            gain: 0.075,
            filter: { type: 'lowpass', freq: 1100, q: 1.5 },
          });
        }
        this.noise({ dur: 0.6, gain: 0.035, filter: { type: 'bandpass', freq: 500, q: 3 } });
        break;
      case 'shred':
        this.noise({ dur: 0.62, gain: 0.18, filter: { type: 'bandpass', freq: 1300, q: 0.6, endFreq: 480 }, attack: 0.03 });
        this.tone({ freq: 68, endFreq: 46, type: 'sawtooth', dur: 0.62, gain: 0.07, filter: { type: 'lowpass', freq: 320 } });
        for (let i = 0; i < 6; i += 1) {
          this.noise({ start: 0.06 + i * 0.08, dur: 0.035, gain: 0.1, filter: { type: 'highpass', freq: 2600 } });
        }
        break;
      case 'chute':
        this.noise({ dur: 0.62, gain: 0.22, filter: { type: 'bandpass', freq: 360, q: 0.9, endFreq: 2600 }, attack: 0.09 });
        this.tone({ freq: 84, endFreq: 170, type: 'sine', dur: 0.55, gain: 0.12, start: 0.05 });
        this.tone({ start: 0.52, freq: 130, endFreq: 58, type: 'sine', dur: 0.16, gain: 0.16 });
        break;
      case 'chime':
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
          this.tone({ start: i * 0.105, freq: f, type: 'triangle', dur: 0.75, gain: 0.095, attack: 0.012 });
          this.tone({ start: i * 0.105, freq: f * 2, type: 'sine', dur: 0.45, gain: 0.03, attack: 0.012 });
        });
        this.noise({ dur: 0.4, gain: 0.03, filter: { type: 'highpass', freq: 5200 } });
        break;
      case 'fail':
        [329.6, 261.6, 196, 146.8].forEach((f, i) => {
          this.tone({ start: i * 0.17, freq: f, type: 'sawtooth', dur: 0.28, gain: 0.06, filter: { type: 'lowpass', freq: 700 } });
        });
        break;
      case 'focus-in':
        this.tone({ freq: 190, endFreq: 360, type: 'sine', dur: 0.16, gain: 0.055, attack: 0.03 });
        this.noise({ dur: 0.16, gain: 0.03, filter: { type: 'bandpass', freq: 800, q: 1 } });
        break;
      case 'focus-out':
        this.tone({ freq: 360, endFreq: 180, type: 'sine', dur: 0.16, gain: 0.05, attack: 0.02 });
        break;
      default:
        break;
    }
    // Keep unused variable warning away while preserving context reference semantics.
    void ctx;
  }
}
