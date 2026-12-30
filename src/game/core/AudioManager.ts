import type { EnemyState, GameSettings } from '../types.ts';

export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;

  private ambientGain: GainNode | null = null;
  private tensionGain: GainNode | null = null;
  private tensionOsc: OscillatorNode | null = null;
  private tensionLfo: OscillatorNode | null = null;
  private creaturePanner: PannerNode | null = null;
  private creatureBreathGain: GainNode | null = null;

  private settings: GameSettings;
  private initialized = false;
  private lastHeartbeat = 0;
  private lastDistantBang = 0;
  private noiseBuffer: AudioBuffer | null = null;

  constructor(settings: GameSettings) {
    this.settings = settings;
  }

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();

      this.sfxGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(2.0);
      this.startAmbientBed();
      this.setupCreatureSpatialLoop();
      this.applyVolumes();
      this.initialized = true;
    } catch {
      // Audio unavailable in restricted WebView
    }
  }

  public applySettings(settings: GameSettings): void {
    this.settings = settings;
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.musicGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.settings.masterVolume, now, 0.05);
    this.sfxGain.gain.setTargetAtTime(this.settings.sfxVolume, now, 0.05);
    this.musicGain.gain.setTargetAtTime(this.settings.musicVolume, now, 0.05);
  }

  private createNoiseBuffer(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private startAmbientBed(): void {
    if (!this.ctx || !this.musicGain || !this.noiseBuffer) return;

    // Low eerie hospital drone
    this.ambientGain = this.ctx.createGain();
    this.ambientGain.gain.value = 0.16;
    this.ambientGain.connect(this.musicGain);

    const drone1 = this.ctx.createOscillator();
    drone1.type = 'sawtooth';
    drone1.frequency.value = 46;
    const filter1 = this.ctx.createBiquadFilter();
    filter1.type = 'lowpass';
    filter1.frequency.value = 110;
    drone1.connect(filter1);
    filter1.connect(this.ambientGain);
    drone1.start();

    const drone2 = this.ctx.createOscillator();
    drone2.type = 'triangle';
    drone2.frequency.value = 69.3; // dissonant fifth/flat vibe
    const g2 = this.ctx.createGain();
    g2.gain.value = 0.32;
    drone2.connect(g2);
    g2.connect(this.ambientGain);
    drone2.start();

    // Subtle filtered air hiss (abandoned building wind)
    const hiss = this.ctx.createBufferSource();
    hiss.buffer = this.noiseBuffer;
    hiss.loop = true;
    const hissFilter = this.ctx.createBiquadFilter();
    hissFilter.type = 'bandpass';
    hissFilter.frequency.value = 340;
    hissFilter.Q.value = 1.4;
    const hissGain = this.ctx.createGain();
    hissGain.gain.value = 0.08;
    hiss.connect(hissFilter);
    hissFilter.connect(hissGain);
    hissGain.connect(this.ambientGain);
    hiss.start();

    // Dynamic suspense / chase layer
    this.tensionGain = this.ctx.createGain();
    this.tensionGain.gain.value = 0.0;
    this.tensionGain.connect(this.musicGain);

    this.tensionOsc = this.ctx.createOscillator();
    this.tensionOsc.type = 'sawtooth';
    this.tensionOsc.frequency.value = 62;
    const tFilter = this.ctx.createBiquadFilter();
    tFilter.type = 'lowpass';
    tFilter.frequency.value = 260;

    this.tensionLfo = this.ctx.createOscillator();
    this.tensionLfo.frequency.value = 1.2;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 140;
    this.tensionLfo.connect(lfoGain);
    lfoGain.connect(tFilter.frequency);

    this.tensionOsc.connect(tFilter);
    tFilter.connect(this.tensionGain);
    this.tensionOsc.start();
    this.tensionLfo.start();
  }

  private setupCreatureSpatialLoop(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;

    this.creaturePanner = this.ctx.createPanner();
    this.creaturePanner.panningModel = 'HRTF';
    this.creaturePanner.distanceModel = 'inverse';
    this.creaturePanner.refDistance = 2.0;
    this.creaturePanner.maxDistance = 22.0;
    this.creaturePanner.rolloffFactor = 1.35;

    this.creatureBreathGain = this.ctx.createGain();
    this.creatureBreathGain.gain.value = 0.0;

    const breathSrc = this.ctx.createBufferSource();
    breathSrc.buffer = this.noiseBuffer;
    breathSrc.loop = true;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 520;
    bp.Q.value = 3.2;

    // Rhythmic raspy breathing modulator
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.48;
    const lfoG = this.ctx.createGain();
    lfoG.gain.value = 240;
    lfo.connect(lfoG);
    lfoG.connect(bp.frequency);

    breathSrc.connect(bp);
    bp.connect(this.creatureBreathGain);
    this.creatureBreathGain.connect(this.creaturePanner);
    this.creaturePanner.connect(this.sfxGain);

    breathSrc.start();
    lfo.start();
  }

  public updateListener(
    x: number,
    y: number,
    z: number,
    forwardX: number,
    forwardZ: number
  ): void {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const now = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(x, now, 0.03);
      l.positionY.setTargetAtTime(y, now, 0.03);
      l.positionZ.setTargetAtTime(z, now, 0.03);
      l.forwardX.setTargetAtTime(forwardX, now, 0.03);
      l.forwardY.setTargetAtTime(0, now, 0.03);
      l.forwardZ.setTargetAtTime(forwardZ, now, 0.03);
      l.upX.setTargetAtTime(0, now, 0.03);
      l.upY.setTargetAtTime(1, now, 0.03);
      l.upZ.setTargetAtTime(0, now, 0.03);
    }
  }

  public updateAtmosphere(
    nowSec: number,
    enemyX: number,
    enemyZ: number,
    enemyState: EnemyState,
    dangerLevel: number,
    isPlaying: boolean
  ): void {
    if (!this.ctx || !this.tensionGain || !this.tensionLfo || !this.creaturePanner || !this.creatureBreathGain) {
      return;
    }
    const now = this.ctx.currentTime;

    // Position 3D creature breathing
    this.creaturePanner.positionX.setTargetAtTime(enemyX, now, 0.05);
    this.creaturePanner.positionY.setTargetAtTime(1.85, now, 0.05);
    this.creaturePanner.positionZ.setTargetAtTime(enemyZ, now, 0.05);

    const targetBreath = isPlaying ? Math.min(0.45, 0.06 + dangerLevel * 0.38) : 0.0;
    this.creatureBreathGain.gain.setTargetAtTime(targetBreath, now, 0.15);

    // Dynamic suspense / chase score
    const targetTension = !isPlaying
      ? 0.0
      : enemyState === 'chase'
      ? 0.34
      : enemyState === 'search' || enemyState === 'suspicious'
      ? Math.max(0.14, dangerLevel * 0.28)
      : dangerLevel * 0.2;
    this.tensionGain.gain.setTargetAtTime(targetTension, now, 0.2);
    this.tensionLfo.frequency.setTargetAtTime(enemyState === 'chase' ? 4.4 : 1.3 + dangerLevel * 1.6, now, 0.18);

    // Player heartbeat when creature is dangerously close
    if (isPlaying && dangerLevel > 0.32) {
      const interval = enemyState === 'chase' ? 0.52 : Math.max(0.58, 1.35 - dangerLevel * 0.7);
      if (nowSec - this.lastHeartbeat >= interval) {
        this.lastHeartbeat = nowSec;
        this.playHeartbeat(dangerLevel * 0.42);
      }
    }

    // Occasional distant eerie hospital bang/creak during exploration
    if (isPlaying && enemyState === 'patrol' && nowSec - this.lastDistantBang > 19 + Math.random() * 14) {
      this.lastDistantBang = nowSec;
      this.playDistantMetallicSound();
    }
  }

  private playHeartbeat(volume: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    for (const offset of [0, 0.16]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(offset === 0 ? 64 : 52, now + offset);
      osc.frequency.exponentialRampToValueAtTime(28, now + offset + 0.12);
      g.gain.setValueAtTime(0.001, now + offset);
      g.gain.exponentialRampToValueAtTime(volume * (offset === 0 ? 1 : 0.65), now + offset + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.16);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.18);
    }
  }

  private playDistantMetallicSound(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const p = this.ctx.createPanner();
    p.positionX.value = (Math.random() - 0.5) * 20;
    p.positionY.value = 1.5;
    p.positionZ.value = (Math.random() - 0.5) * 18;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140 + Math.random() * 90, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.9);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    osc.connect(g);
    g.connect(p);
    p.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 1.0);
  }

  public playFootstep(isRunning: boolean, isCrouching: boolean): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = isRunning ? 320 + Math.random() * 80 : 210 + Math.random() * 60;
    filter.Q.value = 1.8;

    const g = this.ctx.createGain();
    const vol = isRunning ? 0.18 : isCrouching ? 0.04 : 0.09;
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    src.start(now, Math.random() * 0.8, 0.11);
  }

  public playCreatureStep(x: number, z: number, running: boolean): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF';
    p.refDistance = 2.0;
    p.maxDistance = 24;
    p.rolloffFactor = 1.2;
    p.positionX.value = x;
    p.positionY.value = 0.2;
    p.positionZ.value = z;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = running ? 280 : 165;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(running ? 0.38 : 0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    src.connect(filter);
    filter.connect(g);
    g.connect(p);
    p.connect(this.sfxGain);
    src.start(now, Math.random(), 0.18);
  }

  public playFlashlightClick(): void {
    this.playTone(980, 420, 0.045, 'square', 0.12);
  }

  public playPickup(): void {
    this.playTone(440, 660, 0.12, 'triangle', 0.18);
    setTimeout(() => this.playTone(660, 880, 0.14, 'triangle', 0.12), 70);
  }

  public playDoor(opening: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(opening ? 130 : 180, now);
    osc.frequency.exponentialRampToValueAtTime(opening ? 76 : 64, now + 0.32);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  public playDoorLocked(): void {
    this.playTone(120, 90, 0.09, 'square', 0.16);
    setTimeout(() => this.playTone(110, 80, 0.09, 'square', 0.14), 110);
  }

  public playLocker(): void {
    this.playTone(210, 92, 0.18, 'sawtooth', 0.14);
  }

  public playBreakerRestore(): void {
    this.playTone(90, 260, 0.45, 'sawtooth', 0.24);
    setTimeout(() => this.playTone(220, 60, 0.65, 'square', 0.18), 140);
  }

  public playKeypadBeep(ok = false, error = false): void {
    if (error) {
      this.playTone(220, 150, 0.22, 'sawtooth', 0.2);
    } else if (ok) {
      this.playTone(620, 940, 0.26, 'triangle', 0.22);
    } else {
      this.playTone(760, 740, 0.055, 'sine', 0.12);
    }
  }

  public playAlertSting(): void {
    this.playTone(145, 58, 0.55, 'sawtooth', 0.28);
    this.playTone(412, 390, 0.48, 'sawtooth', 0.16);
  }

  public playDeathSting(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    for (const freq of [110, 117, 234, 466]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.45, now + 0.95);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 1.1);
    }
  }

  private playTone(
    fStart: number,
    fEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number
  ): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(fStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), now + duration);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(volume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }
}
