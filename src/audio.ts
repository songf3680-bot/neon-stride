import { THEMES } from './types.ts';

export type BgmMode = 'menu' | 'playing';

interface BarHarmony {
  bass: number;
  pad: readonly number[];
  arp: readonly number[];
}

// 8-bar two-section Synthwave progression:
// A-section: Am7 -> Fmaj7 -> Cmaj7 -> G6
// B-section: Dm9 -> Fmaj7 -> Em7   -> E7 (classic turnaround back to Am7)
const PROGRESSION: readonly BarHarmony[] = [
  { bass: 110.0, pad: [220.0, 261.63, 329.63, 392.0], arp: [220.0, 261.63, 329.63, 392.0, 440.0] },
  { bass: 87.31, pad: [174.61, 220.0, 261.63, 329.63], arp: [174.61, 220.0, 261.63, 329.63, 349.23] },
  { bass: 130.81, pad: [261.63, 329.63, 392.0, 493.88], arp: [261.63, 329.63, 392.0, 493.88, 523.25] },
  { bass: 98.0, pad: [196.0, 246.94, 293.66, 329.63], arp: [196.0, 246.94, 293.66, 392.0, 440.0] },
  { bass: 73.42, pad: [220.0, 261.63, 293.66, 329.63], arp: [293.66, 329.63, 349.23, 440.0, 523.25] },
  { bass: 87.31, pad: [174.61, 220.0, 261.63, 329.63], arp: [220.0, 261.63, 329.63, 440.0, 523.25] },
  { bass: 82.41, pad: [196.0, 246.94, 293.66, 329.63], arp: [246.94, 293.66, 329.63, 392.0, 493.88] },
  { bass: 82.41, pad: [207.65, 246.94, 293.66, 329.63], arp: [246.94, 311.13, 329.63, 415.3, 493.88] },
];

// 8-bar melodic cyber lead hook (Hz, 0 = rest; 8 eighth-note slots per bar)
const LEAD_MELODY: readonly (readonly number[])[] = [
  [523.25, 0, 493.88, 440.0, 0, 392.0, 440.0, 0], // Bar 1 (Am7)
  [523.25, 0, 587.33, 523.25, 440.0, 0, 392.0, 0], // Bar 2 (Fmaj7)
  [659.25, 0, 587.33, 523.25, 0, 493.88, 523.25, 587.33], // Bar 3 (Cmaj7)
  [587.33, 0, 493.88, 440.0, 392.0, 0, 0, 0], // Bar 4 (G6)
  [659.25, 0, 587.33, 523.25, 587.33, 0, 659.25, 0], // Bar 5 (Dm9)
  [783.99, 0, 659.25, 587.33, 523.25, 0, 440.0, 0], // Bar 6 (Fmaj7)
  [587.33, 0, 659.25, 587.33, 493.88, 0, 440.0, 493.88], // Bar 7 (Em7)
  [523.25, 493.88, 440.0, 0, 415.3, 0, 493.88, 0], // Bar 8 (E7 turnaround)
];

const ARP_ORDER = [0, 1, 2, 4, 3, 2, 4, 1];

export class SynthAudio {
  private ctx: AudioContext | null = null;
  private muted: boolean;
  private bgmBus: GainNode | null = null;
  private bgmFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private bgmWanted = false;
  private bgmMode: BgmMode = 'menu';
  private bgmTierIndex = 0;
  private bgmStep = 0;
  private bgmCurrentBar = 0;
  private jumpPhraseIndex = 0;
  private bgmNextNoteTime = 0;
  private bgmTimerId: number | null = null;
  private tabHidden = false;

  constructor(initialMuted = false) {
    this.muted = initialMuted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.muted) {
      this.pauseBgmLoop();
    } else if (this.bgmWanted) {
      this.unlock();
      this.resumeBgmLoop();
    }
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted) {
      this.pauseBgmLoop();
    } else {
      this.unlock();
      this.playUiClick();
      if (this.bgmWanted) {
        this.resumeBgmLoop();
      }
    }
    return this.muted;
  }

  public unlock(): void {
    if (this.muted || this.tabHidden) return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.bgmFilter = this.ctx.createBiquadFilter();
      this.bgmFilter.type = 'lowpass';
      this.bgmFilter.frequency.value = this.bgmMode === 'menu' ? 680 : 16000;

      this.bgmBus = this.ctx.createGain();
      this.bgmBus.gain.value = this.bgmMode === 'menu' ? 0.19 : 0.23;

      this.bgmFilter.connect(this.bgmBus);
      this.bgmBus.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().then(() => {
        if (this.bgmWanted && !this.muted && !this.tabHidden) {
          this.applyBgmMix(true);
          this.resumeBgmLoop();
        }
      });
    } else if (this.bgmWanted && !this.muted) {
      this.resumeBgmLoop();
    }
  }

  public setTabHidden(hidden: boolean): void {
    this.tabHidden = hidden;
    if (hidden) {
      this.pauseBgmLoop();
      if (this.ctx && this.ctx.state === 'running') {
        void this.ctx.suspend();
      }
    } else if (!this.muted) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().then(() => {
          if (this.bgmWanted && !this.muted && !this.tabHidden) {
            this.resumeBgmLoop();
          }
        });
      } else if (this.bgmWanted) {
        this.resumeBgmLoop();
      }
    }
  }

  private getContext(): AudioContext | null {
    if (this.muted || this.tabHidden) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  // --- Procedural 8-bar Adaptive Synthwave BGM (Menu lounge <-> Full Run) ---

  public startBgm(tierIndex = 0, mode: BgmMode = 'playing'): void {
    const wasRunning = this.bgmWanted && this.bgmTimerId !== null;
    this.bgmWanted = true;
    this.bgmTierIndex = Math.max(0, Math.min(THEMES.length - 1, tierIndex));
    this.bgmMode = mode;
    if (!wasRunning) {
      this.bgmStep = 0;
      this.bgmCurrentBar = 0;
      this.jumpPhraseIndex = 0;
    }
    if (this.muted || this.tabHidden) return;
    this.unlock();
    this.applyBgmMix(false);
    this.resumeBgmLoop();
  }

  public setBgmMode(mode: BgmMode): void {
    this.bgmMode = mode;
    this.bgmWanted = true;
    this.applyBgmMix(false);
    if (!this.muted && !this.tabHidden) {
      this.resumeBgmLoop();
    }
  }

  private applyBgmMix(immediate: boolean): void {
    if (!this.ctx || !this.bgmFilter || !this.bgmBus) return;
    const now = this.ctx.currentTime;
    const targetFreq = this.bgmMode === 'menu' ? 680 : 16000;
    const targetGain = this.bgmMode === 'menu' ? 0.19 : 0.23;

    this.bgmFilter.frequency.cancelScheduledValues(now);
    this.bgmBus.gain.cancelScheduledValues(now);
    if (immediate) {
      this.bgmFilter.frequency.setValueAtTime(targetFreq, now);
      this.bgmBus.gain.setValueAtTime(targetGain, now);
    } else {
      this.bgmFilter.frequency.setValueAtTime(this.bgmFilter.frequency.value, now);
      this.bgmFilter.frequency.exponentialRampToValueAtTime(targetFreq, now + 0.35);
      this.bgmBus.gain.setValueAtTime(this.bgmBus.gain.value, now);
      this.bgmBus.gain.linearRampToValueAtTime(targetGain, now + 0.3);
    }
  }

  public setBgmTier(tierIndex: number): void {
    this.bgmTierIndex = Math.max(0, Math.min(THEMES.length - 1, tierIndex));
  }

  public stopBgm(): void {
    this.bgmWanted = false;
    this.pauseBgmLoop();
  }

  private pauseBgmLoop(): void {
    if (this.bgmTimerId !== null) {
      window.clearInterval(this.bgmTimerId);
      this.bgmTimerId = null;
    }
  }

  private resumeBgmLoop(): void {
    if (this.muted || !this.bgmWanted) return;
    if (this.bgmTimerId !== null) return;
    const ctx = this.getContext();
    if (!ctx) return;

    this.bgmNextNoteTime = ctx.currentTime + 0.05;
    this.bgmTimerId = window.setInterval(() => {
      this.scheduleBgmNotes();
    }, 35);
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.18);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  private scheduleBgmNotes(): void {
    const ctx = this.getContext();
    if (!ctx || !this.bgmFilter || !this.bgmWanted) {
      this.pauseBgmLoop();
      return;
    }

    // Menu mode glides at a relaxed 102 BPM; gameplay locks to the active tier's BPM
    const bpm = this.bgmMode === 'menu' ? 102 : (THEMES[this.bgmTierIndex]?.bgmBpm ?? 112);
    const stepDur = 60 / bpm / 4; // 16th note duration
    const lookahead = 0.14;

    if (this.bgmNextNoteTime < ctx.currentTime - 0.25) {
      this.bgmNextNoteTime = ctx.currentTime + 0.04;
    }

    while (this.bgmNextNoteTime < ctx.currentTime + lookahead) {
      this.playBgmStep(ctx, this.bgmFilter, this.bgmStep, this.bgmNextNoteTime, stepDur);
      this.bgmNextNoteTime += stepDur;
      this.bgmStep = (this.bgmStep + 1) % 128; // 8 bars * 16 steps
    }
  }

  private playChordPad(
    ctx: AudioContext,
    dest: AudioNode,
    notes: readonly number[],
    time: number,
    barDur: number,
  ): void {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(580 + this.bgmTierIndex * 140, time);
    filter.frequency.linearRampToValueAtTime(1080 + this.bgmTierIndex * 180, time + barDur * 0.45);
    filter.frequency.linearRampToValueAtTime(520 + this.bgmTierIndex * 100, time + barDur * 0.96);

    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0.001, time);
    padGain.gain.linearRampToValueAtTime(0.042, time + barDur * 0.22);
    padGain.gain.setValueAtTime(0.036, time + barDur * 0.72);
    padGain.gain.exponentialRampToValueAtTime(0.001, time + barDur * 0.98);

    filter.connect(padGain);
    padGain.connect(dest);

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
      // Subtle chorus detune for lush retro-synth width
      osc.frequency.setValueAtTime(freq, time);
      osc.detune.setValueAtTime(idx % 2 === 0 ? -6 : 6, time);
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + barDur);
    });
  }

  private playBgmStep(
    ctx: AudioContext,
    dest: AudioNode,
    step: number,
    time: number,
    stepDur: number,
  ): void {
    const bar = Math.floor(step / 16);
    this.bgmCurrentBar = bar;
    const beatStep = step % 16;
    const harmony = PROGRESSION[bar];
    const barDur = stepDur * 16;

    // 1. Lush Synthwave Chord Pad on beat 1 of each bar (defines harmonic color clearly)
    if (beatStep === 0) {
      this.playChordPad(ctx, dest, harmony.pad, time, barDur);
    }

    // 2. Melodic Lead Hook (active during gameplay; rests cleanly during menu/game-over lounge mode)
    const isMenu = this.bgmMode === 'menu';
    if (!isMenu && beatStep % 2 === 0) {
      const leadFreq = LEAD_MELODY[bar][beatStep / 2];
      if (leadFreq > 0) {
        const osc = ctx.createOscillator();
        const sub = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(leadFreq, time);
        sub.type = 'triangle';
        sub.frequency.setValueAtTime(leadFreq, time);
        sub.detune.setValueAtTime(7, time);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(2200 + this.bgmTierIndex * 350, time);
        filter.frequency.exponentialRampToValueAtTime(950, time + stepDur * 3.1);

        gain.gain.setValueAtTime(0.001, time);
        gain.gain.linearRampToValueAtTime(0.11, time + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, time + stepDur * 3.2);

        osc.connect(filter);
        sub.connect(filter);
        filter.connect(gain);
        gain.connect(dest);

        osc.start(time);
        sub.start(time);
        osc.stop(time + stepDur * 3.3);
        sub.stop(time + stepDur * 3.3);
      }
    }

    // 3. Sparkling harmonic arpeggio (gentle quarter-note shimmer in menu, livelier in gameplay)
    const arpInterval = isMenu ? 4 : (this.bgmTierIndex >= 1 ? 2 : 4);
    if (beatStep % arpInterval === 0) {
      const arpIdx = ARP_ORDER[Math.floor(beatStep / 2) % ARP_ORDER.length];
      const octaveBoost = this.bgmTierIndex >= 3 && beatStep >= 8 ? 2 : 1;
      const freq = harmony.arp[arpIdx] * octaveBoost;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, time);
      gain.gain.setValueAtTime(0.075, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + stepDur * (arpInterval * 0.92));
      osc.connect(gain);
      gain.connect(dest);
      osc.start(time);
      osc.stop(time + stepDur * arpInterval);
    }

    // 4. Warm rolling Synthwave bass (pulled back so chords & melody shine)
    if (beatStep % 2 === 0) {
      const root = harmony.bass;
      const freq = beatStep % 4 === 2 ? root * 2 : root;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, time);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(300 + this.bgmTierIndex * 70, time);
      filter.frequency.exponentialRampToValueAtTime(150, time + stepDur * 1.6);
      gain.gain.setValueAtTime(0.13, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + stepDur * 1.75);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      osc.start(time);
      osc.stop(time + stepDur * 1.8);
    }

    // 5. Balanced kick, snare & turnaround fill on bar 8 (menu keeps only soft ambient pulse)
    const isTurnaroundFill = !isMenu && bar === 7 && (beatStep === 13 || beatStep === 14 || beatStep === 15);
    if (beatStep === 0 || (!isMenu && beatStep === 8) || (!isMenu && this.bgmTierIndex >= 2 && beatStep === 14 && !isTurnaroundFill)) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(120, time);
      osc.frequency.exponentialRampToValueAtTime(42, time + 0.1);
      gain.gain.setValueAtTime(isMenu ? 0.16 : 0.28, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.12);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(time);
      osc.stop(time + 0.13);
    }

    if (!isMenu && (beatStep === 4 || beatStep === 12 || isTurnaroundFill)) {
      const src = ctx.createBufferSource();
      src.buffer = this.getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(isTurnaroundFill ? 1700 : 1350, time);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(isTurnaroundFill ? 0.085 : 0.11, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.095);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      src.start(time);
      src.stop(time + 0.105);
    }

    if (!isMenu && beatStep % 2 === 1 && !isTurnaroundFill) {
      const src = ctx.createBufferSource();
      src.buffer = this.getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(6400, time);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.025, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.03);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      src.start(time);
      src.stop(time + 0.035);
    }
  }

  // --- Harmonically Synced Gameplay Instruments (locked to active BGM chord!) ---

  private getActiveHarmony(): BarHarmony {
    return PROGRESSION[this.bgmCurrentBar % PROGRESSION.length];
  }

  /** Jump plays a front-row 3-note rising synth lead phrase locked to the active bar's chord. */
  public playJump(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const harmony = this.getActiveHarmony();
    const baseIdx = this.jumpPhraseIndex % 3;
    this.jumpPhraseIndex = (this.jumpPhraseIndex + 1) % 6;

    const note1 = harmony.arp[baseIdx] * 2;
    const note2 = harmony.arp[Math.min(harmony.arp.length - 1, baseIdx + 1)] * 2;
    const note3 = harmony.arp[Math.min(harmony.arp.length - 1, baseIdx + 2)] * 2;

    const leadA = ctx.createOscillator();
    const leadB = ctx.createOscillator();
    const bell = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    leadA.type = 'sawtooth';
    leadB.type = 'triangle';
    bell.type = 'sine';

    leadA.frequency.setValueAtTime(note1, now);
    leadA.frequency.setValueAtTime(note2, now + 0.042);
    leadA.frequency.setValueAtTime(note3, now + 0.088);

    leadB.frequency.setValueAtTime(note1, now);
    leadB.frequency.setValueAtTime(note2, now + 0.042);
    leadB.frequency.setValueAtTime(note3, now + 0.088);
    leadB.detune.setValueAtTime(9, now);

    bell.frequency.setValueAtTime(note3 * 2, now + 0.088);

    filter.type = 'lowpass';
    filter.Q.setValueAtTime(2.6, now);
    filter.frequency.setValueAtTime(4800, now);
    filter.frequency.exponentialRampToValueAtTime(1600, now + 0.26);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.012);
    gain.gain.setValueAtTime(0.2, now + 0.11);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    leadA.connect(filter);
    leadB.connect(filter);
    bell.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    leadA.start(now);
    leadB.start(now);
    bell.start(now + 0.088);
    leadA.stop(now + 0.29);
    leadB.stop(now + 0.29);
    bell.stop(now + 0.29);
  }

  /** Slide plays a fat, front-row resonant Synthwave bass-chord filter drop rooted on the current bar. */
  public playSlide(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const harmony = this.getActiveHarmony();
    const root = harmony.bass;

    const bassSaw = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const fifth = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    bassSaw.type = 'sawtooth';
    sub.type = 'triangle';
    fifth.type = 'sawtooth';
    fifth.detune.setValueAtTime(-8, now);

    bassSaw.frequency.setValueAtTime(root * 2, now);
    bassSaw.frequency.exponentialRampToValueAtTime(root, now + 0.24);
    sub.frequency.setValueAtTime(root, now);
    sub.frequency.exponentialRampToValueAtTime(root * 0.5, now + 0.24);
    fifth.frequency.setValueAtTime(root * 3, now);
    fifth.frequency.exponentialRampToValueAtTime(root * 1.5, now + 0.24);

    filter.type = 'lowpass';
    filter.Q.setValueAtTime(3.6, now);
    filter.frequency.setValueAtTime(2800, now);
    filter.frequency.exponentialRampToValueAtTime(320, now + 0.26);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.015);
    gain.gain.setValueAtTime(0.19, now + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

    bassSaw.connect(filter);
    sub.connect(filter);
    fifth.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    bassSaw.start(now);
    sub.start(now);
    fifth.start(now);
    bassSaw.stop(now + 0.31);
    sub.stop(now + 0.31);
    fifth.stop(now + 0.31);
  }

  /** Drop-through / fast-fall plays a punchy descending 3-note chord arpeggio. */
  public playDropThrough(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const harmony = this.getActiveHarmony();
    const n1 = harmony.arp[4] * 2;
    const n2 = harmony.arp[2] * 2;
    const n3 = harmony.arp[0] * 2;

    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    sub.type = 'triangle';
    osc.frequency.setValueAtTime(n1, now);
    osc.frequency.setValueAtTime(n2, now + 0.038);
    osc.frequency.setValueAtTime(n3, now + 0.078);
    sub.frequency.setValueAtTime(n1 * 0.5, now);
    sub.frequency.setValueAtTime(n2 * 0.5, now + 0.038);
    sub.frequency.setValueAtTime(n3 * 0.5, now + 0.078);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3400, now);
    filter.frequency.exponentialRampToValueAtTime(900, now + 0.2);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.19, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(filter);
    sub.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    sub.start(now);
    osc.stop(now + 0.23);
    sub.stop(now + 0.23);
  }

  /** Landing adds a soft sub-kick pulse tuned to the current bar's root note. */
  public playLand(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const root = this.getActiveHarmony().bass;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(root * 1.4, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(46, root * 0.5), now + 0.065);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  /** Original crisp rising chirp for energy orb pickups. */
  public playOrb(comboStep: number): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const clampedStep = Math.min(comboStep, 10);
    const freq = 520 * Math.pow(1.075, clampedStep);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.45, now + 0.09);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playMilestone(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.11, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.19);
    });
  }

  public playCrash(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.28);
    oscGain.gain.setValueAtTime(0.18, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.31);

    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900, now);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.16, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);
  }

  public playReward(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [587.33, 739.99, 880, 1174.66];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.05;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.12, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.17);
    });
  }

  public playShieldBreak(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(720, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.2);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.23);
  }

  public playUiClick(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.045);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }
}
