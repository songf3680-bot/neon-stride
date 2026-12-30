import { THEMES } from './types.ts';

export type BgmMode = 'menu' | 'playing';

export interface BarHarmony {
  bass: number;
  pad: readonly number[];
  arp: readonly number[];
}

// 16-bar two-section Synthwave progression (A minor):
// Section A (0-7):  Am7 -> Fmaj7 -> Cmaj7 -> G6 | Dm9 -> Fmaj7 -> Em7 -> E7
// Section B (8-15): Fmaj7 -> G6 -> Am7 -> Em7   | Dm9 -> Cmaj7 -> Fmaj7 -> E7 (turnaround)
export const PROGRESSION: readonly BarHarmony[] = [
  // Section A — Neon Horizon
  { bass: 110.0, pad: [220.0, 261.63, 329.63, 392.0], arp: [220.0, 261.63, 329.63, 392.0, 440.0] },
  { bass: 87.31, pad: [174.61, 220.0, 261.63, 329.63], arp: [174.61, 220.0, 261.63, 329.63, 349.23] },
  { bass: 130.81, pad: [261.63, 329.63, 392.0, 493.88], arp: [261.63, 329.63, 392.0, 493.88, 523.25] },
  { bass: 98.0, pad: [196.0, 246.94, 293.66, 329.63], arp: [196.0, 246.94, 293.66, 392.0, 440.0] },
  { bass: 73.42, pad: [220.0, 261.63, 293.66, 329.63], arp: [293.66, 329.63, 349.23, 440.0, 523.25] },
  { bass: 87.31, pad: [174.61, 220.0, 261.63, 329.63], arp: [220.0, 261.63, 329.63, 440.0, 523.25] },
  { bass: 82.41, pad: [196.0, 246.94, 293.66, 329.63], arp: [246.94, 293.66, 329.63, 392.0, 493.88] },
  { bass: 82.41, pad: [207.65, 246.94, 293.66, 329.63], arp: [246.94, 311.13, 329.63, 415.3, 493.88] },
  // Section B — Cyber Lift
  { bass: 87.31, pad: [174.61, 220.0, 261.63, 329.63], arp: [220.0, 261.63, 329.63, 349.23, 440.0] },
  { bass: 98.0, pad: [196.0, 246.94, 293.66, 392.0], arp: [246.94, 293.66, 329.63, 392.0, 493.88] },
  { bass: 110.0, pad: [220.0, 261.63, 329.63, 392.0], arp: [261.63, 329.63, 392.0, 440.0, 523.25] },
  { bass: 82.41, pad: [196.0, 246.94, 329.63, 392.0], arp: [246.94, 293.66, 329.63, 392.0, 493.88] },
  { bass: 73.42, pad: [220.0, 261.63, 293.66, 349.23], arp: [261.63, 293.66, 349.23, 440.0, 523.25] },
  { bass: 130.81, pad: [261.63, 329.63, 392.0, 493.88], arp: [261.63, 329.63, 392.0, 493.88, 523.25] },
  { bass: 87.31, pad: [174.61, 220.0, 261.63, 329.63], arp: [220.0, 261.63, 329.63, 440.0, 523.25] },
  { bass: 82.41, pad: [207.65, 246.94, 293.66, 329.63], arp: [246.94, 329.63, 415.3, 493.88, 523.25] },
];

// 16-bar warm melodic lead hook (Hz, 0 = rest; 8 eighth-note slots per bar).
// Voiced in comfortable mid-register so jumps and climbs bloom warmly without shrillness.
export const LEAD_MELODY: readonly (readonly number[])[] = [
  // Section A
  [523.25, 0, 493.88, 440.0, 0, 392.0, 440.0, 0],
  [523.25, 0, 587.33, 523.25, 440.0, 0, 392.0, 0],
  [659.25, 0, 587.33, 523.25, 0, 493.88, 523.25, 587.33],
  [587.33, 0, 493.88, 440.0, 392.0, 0, 0, 0],
  [659.25, 0, 587.33, 523.25, 587.33, 0, 659.25, 0],
  [783.99, 0, 659.25, 587.33, 523.25, 0, 440.0, 0],
  [587.33, 0, 659.25, 587.33, 493.88, 0, 440.0, 493.88],
  [523.25, 493.88, 440.0, 0, 415.3, 0, 493.88, 0],
  // Section B — soaring chorus motif
  [659.25, 0, 659.25, 587.33, 523.25, 0, 440.0, 523.25],
  [587.33, 0, 659.25, 587.33, 493.88, 0, 392.0, 0],
  [523.25, 0, 659.25, 783.99, 659.25, 0, 523.25, 0],
  [587.33, 0, 523.25, 493.88, 0, 440.0, 493.88, 0],
  [587.33, 0, 659.25, 587.33, 523.25, 0, 440.0, 523.25],
  [659.25, 0, 783.99, 659.25, 587.33, 0, 523.25, 0],
  [523.25, 0, 587.33, 659.25, 523.25, 0, 440.0, 0],
  [493.88, 0, 523.25, 493.88, 415.3, 0, 493.88, 0],
];

const ARP_ORDER_A = [0, 1, 2, 4, 3, 2, 4, 1];
const ARP_ORDER_B = [0, 2, 4, 3, 2, 4, 1, 3];
const TOM_FILL_FREQS = [220, 185, 146.83];
const TOTAL_STEPS = PROGRESSION.length * 16; // 256 steps (16 bars)

export class SynthAudio {
  private ctx: AudioContext | null = null;
  private muted: boolean;
  private voiceEnabled: boolean;
  private voiceManifest: Record<string, string> | null = null;
  private voiceManifestPromise: Promise<void> | null = null;
  private voiceBaseUrl = './voice/';
  private voicePlayer: HTMLAudioElement | null = null;
  private voiceSource: AudioBufferSourceNode | null = null;
  private voiceBufferCache = new Map<string, AudioBuffer>();
  private voiceRequestId = 0;

  // Master & bus graph:
  // pumpBus (pads/bass/arp) + drums/lead/action + delayWet + reverbWet
  //   -> bgmFilter (menu / slide DJ sweep) -> bgmBus -> masterCompressor -> destination
  private bgmBus: GainNode | null = null;
  private bgmFilter: BiquadFilterNode | null = null;
  private pumpBus: GainNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private delaySend: GainNode | null = null;
  private delayNode: DelayNode | null = null;
  private reverbSend: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private reverbBuffer: AudioBuffer | null = null;

  private bgmWanted = false;
  private bgmMode: BgmMode = 'menu';
  private bgmTierIndex = 0;
  private bgmStep = 0;
  private bgmCurrentBar = 0;
  private jumpPhraseIndex = 0;
  private jumpLiftUntil = 0;
  private slideModActive = false;
  private bgmNextNoteTime = 0;
  private bgmTimerId: number | null = null;
  private tabHidden = false;
  private lastKickTime = -10;

  constructor(initialMuted = false, initialVoiceEnabled?: boolean) {
    this.muted = initialMuted;
    if (typeof initialVoiceEnabled === 'boolean') {
      this.voiceEnabled = initialVoiceEnabled;
    } else {
      let saved = true;
      try {
        const raw = typeof window !== 'undefined' ? window.localStorage?.getItem('neon_stride_voice_v1') : null;
        if (raw === '0') saved = false;
      } catch {
        // Ignore storage restrictions
      }
      this.voiceEnabled = saved;
    }
    this.loadVoiceManifest();
  }

  private loadVoiceManifest(): void {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;
    const base =
      (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
    this.voiceBaseUrl = `${base.endsWith('/') ? base : `${base}/`}voice/`;
    this.voiceManifestPromise = fetch(`${this.voiceBaseUrl}manifest.json`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { lines?: Record<string, string> } | null) => {
        if (data && data.lines && typeof data.lines === 'object') {
          this.voiceManifest = data.lines;
        }
      })
      .catch(() => {
        // Offline / missing static voice pack falls back to Web Speech API gracefully.
      })
      .finally(() => {
        this.voiceManifestPromise = null;
      });
  }

  public isVoiceEnabled(): boolean {
    return this.voiceEnabled;
  }

  public setVoiceEnabled(enabled: boolean): void {
    this.voiceEnabled = enabled;
    try {
      if (typeof window !== 'undefined') {
        window.localStorage?.setItem('neon_stride_voice_v1', enabled ? '1' : '0');
      }
    } catch {
      // Ignore storage restrictions
    }
    if (!enabled) {
      this.stopSpeech();
    }
  }

  public toggleVoice(): boolean {
    this.setVoiceEnabled(!this.voiceEnabled);
    return this.voiceEnabled;
  }

  public stopSpeech(): void {
    this.voiceRequestId += 1;
    if (this.voiceSource) {
      try {
        this.voiceSource.stop();
        this.voiceSource.disconnect();
      } catch {
        // Ignore already-stopped source errors.
      }
      this.voiceSource = null;
    }
    if (this.voicePlayer) {
      try {
        this.voicePlayer.pause();
        this.voicePlayer.currentTime = 0;
      } catch {
        // Ignore media reset errors.
      }
    }
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser speech synthesis cancel errors.
    }
  }

  private playVoiceViaElement(url: string, reqId: number, speaker: string, text: string, customLabel?: string): void {
    if (typeof Audio === 'undefined') {
      this.speakFallbackWebSpeech(speaker, text, customLabel);
      return;
    }
    if (!this.voicePlayer) {
      this.voicePlayer = new Audio();
      this.voicePlayer.preload = 'auto';
    }
    const player = this.voicePlayer;
    player.pause();
    player.src = url;
    player.volume = 0.96;
    const playPromise = player.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          if (reqId !== this.voiceRequestId || this.muted || !this.voiceEnabled || this.tabHidden) {
            player.pause();
            player.currentTime = 0;
          }
        })
        .catch(() => {
          if (reqId === this.voiceRequestId && !this.muted && this.voiceEnabled && !this.tabHidden) {
            this.speakFallbackWebSpeech(speaker, text, customLabel);
          }
        });
    }
  }

  private isMirrorVoice(text: string, customLabel?: string): boolean {
    return Boolean((customLabel && /MIRROR/i.test(customLabel)) || /^MIRROR-01\b/i.test(text.trim()));
  }

  private playResolvedVoice(reqId: number, speaker: string, text: string, customLabel?: string): void {
    if (reqId !== this.voiceRequestId || this.muted || !this.voiceEnabled || this.tabHidden) return;
    const lookupSpeaker = this.isMirrorVoice(text, customLabel) ? 'MIRROR-01' : speaker;
    const mappedFile =
      this.voiceManifest?.[`${lookupSpeaker}|${text}`] ??
      this.voiceManifest?.[`${speaker}|${text}`] ??
      null;

    if (mappedFile) {
      const url = `${this.voiceBaseUrl}${mappedFile}`;
      // Prefer already-unlocked Web Audio context so mid-run dialogue never hits iOS Safari autoplay blocks.
      if (this.ctx && this.ctx.state === 'running' && typeof fetch === 'function') {
        const ctx = this.ctx;
        const playBuf = (buf: AudioBuffer) => {
          if (reqId !== this.voiceRequestId || this.muted || !this.voiceEnabled || this.tabHidden) return;
          const src = ctx.createBufferSource();
          const gain = ctx.createGain();
          src.buffer = buf;
          gain.gain.setValueAtTime(1.0, ctx.currentTime);
          src.connect(gain);
          gain.connect(ctx.destination);
          this.voiceSource = src;
          src.onended = () => {
            if (this.voiceSource === src) this.voiceSource = null;
          };
          src.start();
        };
        const cached = this.voiceBufferCache.get(url);
        if (cached) {
          playBuf(cached);
          return;
        }
        void fetch(url)
          .then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.arrayBuffer();
          })
          .then((ab) => ctx.decodeAudioData(ab))
          .then((buf) => {
            if (this.voiceBufferCache.size >= 24) {
              const oldestKey = this.voiceBufferCache.keys().next().value;
              if (oldestKey !== undefined) this.voiceBufferCache.delete(oldestKey);
            }
            this.voiceBufferCache.set(url, buf);
            playBuf(buf);
          })
          .catch(() => {
            if (reqId === this.voiceRequestId && !this.muted && this.voiceEnabled && !this.tabHidden) {
              this.playVoiceViaElement(url, reqId, speaker, text, customLabel);
            }
          });
        return;
      }

      this.playVoiceViaElement(url, reqId, speaker, text, customLabel);
      return;
    }

    this.speakFallbackWebSpeech(speaker, text, customLabel);
  }

  /**
   * Plays pre-generated neural Chinese voice audio (Edge-TTS + ChatTTS hybrid pack)
   * when available in public/voice/manifest.json; falls back to Web Speech API otherwise.
   */
  public speak(speaker: string, text: string, customLabel?: string): void {
    if (this.muted || !this.voiceEnabled || this.tabHidden) return;
    if (typeof window === 'undefined') return;

    this.stopSpeech();
    const reqId = this.voiceRequestId;

    if (this.voiceManifest === null && this.voiceManifestPromise) {
      void this.voiceManifestPromise.then(() => {
        this.playResolvedVoice(reqId, speaker, text, customLabel);
      });
      return;
    }

    this.playResolvedVoice(reqId, speaker, text, customLabel);
  }

  private speakFallbackWebSpeech(speaker: string, text: string, customLabel?: string): void {
    if (this.muted || !this.voiceEnabled || this.tabHidden) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      return;
    }
    const clean = text.replace(/\/\/|『|』|「|」|【|】/g, ' ').trim();
    if (!clean) return;
    try {
      const synth = window.speechSynthesis;
      synth.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = 'zh-CN';

      const voices = synth.getVoices?.() ?? [];
      const zhVoice =
        voices.find((v) => /zh[-_]?CN/i.test(v.lang) && /Ting|Meijia|Xiaoxiao|Google|Natural|Enhanced/i.test(v.name)) ??
        voices.find((v) => /zh[-_]?CN/i.test(v.lang)) ??
        voices.find((v) => /^zh/i.test(v.lang));
      if (zhVoice) utter.voice = zhVoice;

      // Distinct voice timbre per character
      const isMirror = this.isMirrorVoice(text, customLabel);
      if (isMirror || speaker === 'SYSTEM') {
        utter.pitch = 0.72;
        utter.rate = 1.12;
      } else if (speaker === 'ARCHITECT' || speaker === 'PUNISHMENT') {
        utter.pitch = 0.8;
        utter.rate = 1.04;
      } else if (speaker === 'SUBJECT-00') {
        utter.pitch = 1.14;
        utter.rate = 1.04;
      } else if (speaker === 'SUBJECT-02') {
        utter.pitch = 1.26;
        utter.rate = 1.16;
      } else if (speaker === 'NARRATOR') {
        utter.pitch = 0.94;
        utter.rate = 1.02;
      } else {
        // SUBJECT-01 / protagonist
        utter.pitch = 1.0;
        utter.rate = 1.08;
      }
      utter.volume = 0.92;
      synth.speak(utter);
    } catch {
      // Ignore synthesis errors on restricted devices.
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.muted) {
      this.stopSpeech();
      this.pauseBgmLoop();
      if (this.ctx && this.ctx.state === 'running') {
        void this.ctx.suspend();
      }
    } else {
      this.unlock();
      if (this.bgmWanted && !this.tabHidden) {
        this.applyBgmMix(true);
        this.resumeBgmLoop();
      }
    }
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted) {
      this.stopSpeech();
      this.pauseBgmLoop();
      if (this.ctx && this.ctx.state === 'running') {
        void this.ctx.suspend();
      }
    } else {
      this.unlock();
      this.playUiClick();
      if (this.bgmWanted && !this.tabHidden) {
        this.applyBgmMix(true);
        this.resumeBgmLoop();
      }
    }
    return this.muted;
  }

  private getActiveBpm(): number {
    return this.bgmMode === 'menu' ? 102 : (THEMES[this.bgmTierIndex]?.bgmBpm ?? 112);
  }

  private buildReverbImpulse(ctx: AudioContext): AudioBuffer {
    if (this.reverbBuffer && this.reverbBuffer.sampleRate === ctx.sampleRate) {
      return this.reverbBuffer;
    }
    // 1.15s warm low-pass damped stereo tail for lush 80s synth space
    const length = Math.floor(ctx.sampleRate * 1.15);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const decay = Math.pow(1 - i / length, 2.7);
        const white = Math.random() * 2 - 1;
        // One-pole damping removes metallic fizz from synthetic reverb
        lp = lp * 0.72 + white * 0.28;
        data[i] = lp * decay;
      }
    }
    this.reverbBuffer = impulse;
    return impulse;
  }

  private initAudioGraph(ctx: AudioContext): void {
    // Master glue compressor keeps synth layers punchy and prevents clipping
    const masterOut: AudioNode =
      typeof ctx.createDynamicsCompressor === 'function'
        ? (() => {
            const comp = ctx.createDynamicsCompressor();
            comp.threshold.setValueAtTime(-15, ctx.currentTime);
            comp.knee.setValueAtTime(14, ctx.currentTime);
            comp.ratio.setValueAtTime(3.2, ctx.currentTime);
            comp.attack.setValueAtTime(0.008, ctx.currentTime);
            comp.release.setValueAtTime(0.16, ctx.currentTime);
            comp.connect(ctx.destination);
            this.masterCompressor = comp;
            return comp;
          })()
        : ctx.destination;

    this.bgmBus = ctx.createGain();
    this.bgmBus.connect(masterOut);

    this.bgmFilter = ctx.createBiquadFilter();
    this.bgmFilter.type = 'lowpass';
    this.bgmFilter.connect(this.bgmBus);

    // Sidechain pump sub-bus (pads, bass, arp duck gently on every kick)
    this.pumpBus = ctx.createGain();
    this.pumpBus.gain.setValueAtTime(1.0, ctx.currentTime);
    this.pumpBus.connect(this.bgmFilter);

    // Tempo-synced dotted-eighth Synthwave tape delay (routed into bgmFilter so slide sweeps echoes too)
    if (typeof ctx.createDelay === 'function') {
      const delaySend = ctx.createGain();
      delaySend.gain.setValueAtTime(1.0, ctx.currentTime);

      const delayNode = ctx.createDelay(1.2);
      const dottedEighth = (60 / this.getActiveBpm()) * 0.75;
      delayNode.delayTime.setValueAtTime(dottedEighth, ctx.currentTime);

      const delayTone = ctx.createBiquadFilter();
      delayTone.type = 'bandpass';
      delayTone.frequency.setValueAtTime(1550, ctx.currentTime);
      delayTone.Q.setValueAtTime(0.9, ctx.currentTime);

      const delayFeedback = ctx.createGain();
      delayFeedback.gain.setValueAtTime(0.28, ctx.currentTime);

      const delayWet = ctx.createGain();
      delayWet.gain.setValueAtTime(0.16, ctx.currentTime);

      delaySend.connect(delayNode);
      delayNode.connect(delayTone);
      delayTone.connect(delayFeedback);
      delayFeedback.connect(delayNode);
      delayTone.connect(delayWet);
      delayWet.connect(this.bgmFilter);

      this.delaySend = delaySend;
      this.delayNode = delayNode;
    }

    // Subtle procedural stereo reverb bus for pads, retro snare, and jump-lifted lead
    if (typeof ctx.createConvolver === 'function') {
      const reverbSend = ctx.createGain();
      reverbSend.gain.setValueAtTime(1.0, ctx.currentTime);

      const convolver = ctx.createConvolver();
      convolver.buffer = this.buildReverbImpulse(ctx);

      const reverbWet = ctx.createGain();
      reverbWet.gain.setValueAtTime(0.14, ctx.currentTime);

      reverbSend.connect(convolver);
      convolver.connect(reverbWet);
      reverbWet.connect(this.bgmFilter);

      this.reverbSend = reverbSend;
    }
  }

  private syncDelayTempo(immediate: boolean): void {
    if (!this.ctx || !this.delayNode) return;
    const target = Math.min(1.1, Math.max(0.18, (60 / this.getActiveBpm()) * 0.75));
    const now = this.ctx.currentTime;
    this.delayNode.delayTime.cancelScheduledValues(now);
    if (immediate) {
      this.delayNode.delayTime.setValueAtTime(target, now);
    } else {
      this.delayNode.delayTime.setValueAtTime(this.delayNode.delayTime.value, now);
      this.delayNode.delayTime.linearRampToValueAtTime(target, now + 0.35);
    }
  }

  private isContextRecoverable(ctx: AudioContext): boolean {
    const state = ctx.state as string;
    return state !== 'running' && state !== 'closed';
  }

  public unlock(): void {
    if (this.muted || this.tabHidden) return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.initAudioGraph(this.ctx);
      this.applyBgmMix(true);
    }
    if (this.isContextRecoverable(this.ctx)) {
      void this.ctx
        .resume()
        .then(() => {
          if (this.bgmWanted && !this.muted && !this.tabHidden) {
            this.applyBgmMix(true);
            this.resumeBgmLoop();
          }
        })
        .catch(() => {
          // Ignore resume failures outside a valid user gesture.
        });
    } else if (this.bgmWanted && !this.muted && this.bgmTimerId === null) {
      this.applyBgmMix(true);
      this.resumeBgmLoop();
    }
  }

  public setTabHidden(hidden: boolean): void {
    this.tabHidden = hidden;
    if (hidden) {
      this.stopSpeech();
      this.pauseBgmLoop();
      if (this.ctx && this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    } else if (!this.muted) {
      if (this.ctx && this.isContextRecoverable(this.ctx)) {
        void this.ctx
          .resume()
          .then(() => {
            if (this.bgmWanted && !this.muted && !this.tabHidden) {
              this.applyBgmMix(true);
              this.resumeBgmLoop();
            }
          })
          .catch(() => {
            // iOS may require next user gesture to finish resuming after interruption.
          });
      } else if (this.bgmWanted && this.bgmTimerId === null) {
        this.applyBgmMix(true);
        this.resumeBgmLoop();
      }
    }
  }

  public getDebugState(): { muted: boolean; mode: BgmMode; tier: number; slideMod: boolean; tabHidden: boolean } {
    return {
      muted: this.muted,
      mode: this.bgmMode,
      tier: this.bgmTierIndex,
      slideMod: this.slideModActive,
      tabHidden: this.tabHidden,
    };
  }

  private getContext(): AudioContext | null {
    if (this.muted || this.tabHidden) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  // --- Procedural 16-bar Adaptive Synthwave BGM (Menu lounge <-> 4-Tier Dynamic Run) ---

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
    this.syncDelayTempo(false);
    this.resumeBgmLoop();
  }

  public setBgmMode(mode: BgmMode): void {
    this.bgmMode = mode;
    this.bgmWanted = true;
    if (mode === 'menu') {
      this.slideModActive = false;
      this.jumpLiftUntil = 0;
    }
    this.applyBgmMix(false);
    this.syncDelayTempo(false);
    if (!this.muted && !this.tabHidden) {
      this.resumeBgmLoop();
    }
  }

  /** Sliding smoothly sweeps the song's own master filter down into a groovy resonant bass pocket, then opens back up on stand. */
  public setSlideModulation(active: boolean): void {
    if (this.slideModActive === active) return;
    this.slideModActive = active;
    if (this.bgmMode === 'playing') {
      this.applyBgmMix(false, active ? 0.1 : 0.16);
    }
  }

  private applyBgmMix(immediate: boolean, rampSeconds = 0.32): void {
    if (!this.ctx || !this.bgmFilter || !this.bgmBus) return;
    const now = this.ctx.currentTime;

    // Higher tiers open the master ceiling slightly for brighter overdrive energy
    let targetFreq = 8600 + this.bgmTierIndex * 950;
    let targetQ = 0.85;
    let targetGain = 0.24;

    if (this.bgmMode === 'menu') {
      targetFreq = 640;
      targetQ = 0.85;
      targetGain = 0.17;
    } else if (this.slideModActive) {
      // Silky DJ resonant low-pass filter sweep on the entire song while sliding
      targetFreq = 650;
      targetQ = 3.0;
      targetGain = 0.26;
    }

    this.bgmFilter.frequency.cancelScheduledValues(now);
    this.bgmFilter.Q.cancelScheduledValues(now);
    this.bgmBus.gain.cancelScheduledValues(now);

    if (immediate) {
      this.bgmFilter.frequency.setValueAtTime(targetFreq, now);
      this.bgmFilter.Q.setValueAtTime(targetQ, now);
      this.bgmBus.gain.setValueAtTime(targetGain, now);
    } else {
      const safeCurrentFreq = Math.max(80, this.bgmFilter.frequency.value);
      this.bgmFilter.frequency.setValueAtTime(safeCurrentFreq, now);
      this.bgmFilter.frequency.exponentialRampToValueAtTime(targetFreq, now + rampSeconds);
      this.bgmFilter.Q.setValueAtTime(this.bgmFilter.Q.value, now);
      this.bgmFilter.Q.linearRampToValueAtTime(targetQ, now + rampSeconds);
      this.bgmBus.gain.setValueAtTime(this.bgmBus.gain.value, now);
      this.bgmBus.gain.linearRampToValueAtTime(targetGain, now + rampSeconds);
    }
  }

  public setBgmTier(tierIndex: number): void {
    const clamped = Math.max(0, Math.min(THEMES.length - 1, tierIndex));
    if (clamped === this.bgmTierIndex) return;
    this.bgmTierIndex = clamped;
    this.syncDelayTempo(false);
    if (this.bgmMode === 'playing' && !this.slideModActive) {
      this.applyBgmMix(false, 0.4);
    }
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
    const len = Math.floor(ctx.sampleRate * 0.22);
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

    const bpm = this.getActiveBpm();
    const stepDur = 60 / bpm / 4; // 16th note duration
    const lookahead = 0.14;

    if (this.bgmNextNoteTime < ctx.currentTime - 0.25) {
      this.bgmNextNoteTime = ctx.currentTime + 0.04;
    }

    while (this.bgmNextNoteTime < ctx.currentTime + lookahead) {
      this.playBgmStep(ctx, this.bgmFilter, this.bgmStep, this.bgmNextNoteTime, stepDur);
      this.bgmNextNoteTime += stepDur;
      this.bgmStep = (this.bgmStep + 1) % TOTAL_STEPS;
    }
  }

  private triggerSidechainPump(time: number, isMenu: boolean): void {
    if (!this.pumpBus) return;
    const depth = isMenu ? 0.84 : 0.54;
    const release = isMenu ? 0.16 : 0.18;
    const g = this.pumpBus.gain;
    g.cancelScheduledValues(time);
    g.setValueAtTime(depth, time);
    g.linearRampToValueAtTime(1.0, time + release);
  }

  private playChordPad(
    ctx: AudioContext,
    dest: AudioNode,
    notes: readonly number[],
    time: number,
    barDur: number,
    isSectionB: boolean,
  ): void {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const baseCut = (isSectionB ? 660 : 560) + this.bgmTierIndex * 140;
    filter.frequency.setValueAtTime(baseCut, time);
    filter.frequency.linearRampToValueAtTime(baseCut + 480 + this.bgmTierIndex * 110, time + barDur * 0.48);
    filter.frequency.linearRampToValueAtTime(baseCut * 0.85, time + barDur * 0.96);

    // Balanced warm level (kept gently tucked under bass & lead)
    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0.001, time);
    padGain.gain.linearRampToValueAtTime(0.036, time + barDur * 0.2);
    padGain.gain.setValueAtTime(0.032, time + barDur * 0.72);
    padGain.gain.exponentialRampToValueAtTime(0.001, time + barDur * 0.98);

    filter.connect(padGain);
    padGain.connect(dest);
    if (this.reverbSend) padGain.connect(this.reverbSend);

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, time);
      osc.detune.setValueAtTime(idx % 2 === 0 ? -7 : 7, time);
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + barDur);
    });
  }

  private playKick(ctx: AudioContext, dest: AudioNode, time: number, isMenu: boolean): void {
    this.lastKickTime = time;
    this.triggerSidechainPump(time, isMenu);

    // Warm punchy analog kick body
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(138, time);
    osc.frequency.exponentialRampToValueAtTime(44, time + 0.095);
    gain.gain.setValueAtTime(isMenu ? 0.16 : 0.31, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.13);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(time);
    osc.stop(time + 0.14);

    // Subtle 12ms beater transient for punch on phone/laptop speakers
    if (!isMenu) {
      const click = ctx.createOscillator();
      const clickGain = ctx.createGain();
      click.type = 'triangle';
      click.frequency.setValueAtTime(1250, time);
      click.frequency.exponentialRampToValueAtTime(220, time + 0.012);
      clickGain.gain.setValueAtTime(0.09, time);
      clickGain.gain.exponentialRampToValueAtTime(0.001, time + 0.014);
      click.connect(clickGain);
      clickGain.connect(dest);
      click.start(time);
      click.stop(time + 0.016);
    }
  }

  private playSnare(ctx: AudioContext, dest: AudioNode, time: number, isFill: boolean, tierIndex: number): void {
    // 1. Snare tonal shell body
    const body = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(isFill ? 210 : 185, time);
    body.frequency.exponentialRampToValueAtTime(115, time + 0.075);
    bodyGain.gain.setValueAtTime(isFill ? 0.085 : 0.115, time);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, time + 0.085);
    body.connect(bodyGain);
    bodyGain.connect(dest);
    body.start(time);
    body.stop(time + 0.09);

    // 2. Retro gated noise crack + reverb bloom
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isFill ? 1850 : 1450 + tierIndex * 110, time);
    filter.Q.setValueAtTime(0.85, time);

    const noiseGain = ctx.createGain();
    const dur = isFill ? 0.085 : 0.125;
    noiseGain.gain.setValueAtTime(isFill ? 0.09 : 0.125, time);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, time + dur);

    src.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(dest);
    if (this.reverbSend && !isFill) noiseGain.connect(this.reverbSend);

    src.start(time);
    src.stop(time + dur + 0.015);
  }

  private playTom(ctx: AudioContext, dest: AudioNode, time: number, freq: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.56, time + 0.11);
    gain.gain.setValueAtTime(0.16, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.125);
    osc.connect(gain);
    gain.connect(dest);
    if (this.reverbSend) gain.connect(this.reverbSend);
    osc.start(time);
    osc.stop(time + 0.13);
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
    const isSectionB = bar >= 8;
    const harmony = PROGRESSION[bar];
    const barDur = stepDur * 16;
    const pumpDest = this.pumpBus ?? dest;

    // 1. Lush Synthwave Chord Pad on beat 1 of each bar
    if (beatStep === 0) {
      this.playChordPad(ctx, pumpDest, harmony.pad, time, barDur, isSectionB);
    }

    // 2. Warm Melodic Lead Hook (sits in groove; blooms with lush stereo delay & dual voice on player jump!)
    const isMenu = this.bgmMode === 'menu';
    const jumpLifted = !isMenu && time <= this.jumpLiftUntil;
    if (!isMenu && beatStep % 2 === 0) {
      const leadFreq = LEAD_MELODY[bar][beatStep / 2];
      if (leadFreq > 0) {
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        // Warm dual-detuned analog lead in comfortable mid-register (zero piercing high pitch)
        const baseFreq = leadFreq * 0.5;
        osc1.type = 'sawtooth';
        osc1.frequency.setValueAtTime(baseFreq, time);
        osc1.detune.setValueAtTime(-5, time);

        osc2.type = 'triangle';
        // When jump-lifted (or Section B in LV.3+), add warm harmonic sheen (capped <= 590Hz)
        const upperFreq = jumpLifted ? Math.min(590, leadFreq) : baseFreq;
        osc2.frequency.setValueAtTime(upperFreq, time);
        osc2.detune.setValueAtTime(6, time);

        filter.type = 'lowpass';
        const openCut = (jumpLifted ? 2150 : 1280) + this.bgmTierIndex * 210 + (isSectionB ? 180 : 0);
        filter.frequency.setValueAtTime(openCut, time);
        filter.frequency.exponentialRampToValueAtTime(jumpLifted ? 920 : 580, time + stepDur * 3.0);

        const peak = jumpLifted ? 0.14 : isSectionB ? 0.08 : 0.062;
        gain.gain.setValueAtTime(0.001, time);
        gain.gain.linearRampToValueAtTime(peak, time + 0.016);
        gain.gain.exponentialRampToValueAtTime(0.001, time + stepDur * 3.15);

        osc1.connect(filter);
        osc2.connect(filter);
        filter.connect(gain);
        gain.connect(dest);

        // Route lead into tempo-synced dotted-eighth delay & subtle reverb
        if (this.delaySend) gain.connect(this.delaySend);
        if (this.reverbSend) gain.connect(this.reverbSend);

        osc1.start(time);
        osc2.start(time);
        osc1.stop(time + stepDur * 3.25);
        osc2.stop(time + stepDur * 3.25);
      }
    }

    // 3. Harmonic Arpeggio (expands from 8th-notes in LV.1 to shimmering 16th-note pulse in LV.2+ or when jump-lifted)
    const arpInterval = isMenu ? 4 : jumpLifted || this.bgmTierIndex >= 1 ? 2 : 4;
    if (beatStep % arpInterval === 0) {
      const order = isSectionB ? ARP_ORDER_B : ARP_ORDER_A;
      const arpIdx = order[Math.floor(beatStep / 2) % order.length];
      const freq = harmony.arp[arpIdx];
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = this.bgmTierIndex >= 2 && !isMenu ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, time);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(jumpLifted ? 2400 : 1550 + this.bgmTierIndex * 240, time);

      const amp = isMenu ? 0.042 : jumpLifted ? 0.095 : 0.052;
      gain.gain.setValueAtTime(amp, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + stepDur * (arpInterval * 0.92));

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(pumpDest);
      if (this.delaySend && (jumpLifted || isMenu)) gain.connect(this.delaySend);

      osc.start(time);
      osc.stop(time + stepDur * arpInterval);
    }

    // 4. Rolling Synthwave Bass (8th notes in LV.1–3, driving 16th-note octave groove in LV.4; deepens on slide!)
    const bassInterval = !isMenu && this.bgmTierIndex >= 3 ? 1 : 2;
    if (beatStep % bassInterval === 0) {
      const root = harmony.bass;
      const useOctave =
        bassInterval === 1 ? beatStep % 2 === 1 : beatStep % 4 === 2 || (this.bgmTierIndex >= 1 && beatStep === 14);
      const freq = useOctave ? root * 2 : root;

      const osc = ctx.createOscillator();
      const sub = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, time);
      sub.type = 'sine';
      sub.frequency.setValueAtTime(root, time);

      filter.type = 'lowpass';
      const bassCut = (this.slideModActive ? 540 : 340) + this.bgmTierIndex * 75;
      filter.frequency.setValueAtTime(bassCut, time);
      filter.frequency.exponentialRampToValueAtTime(145, time + stepDur * (bassInterval * 0.85));

      const bassPeak = this.slideModActive ? 0.2 : bassInterval === 1 ? 0.115 : 0.14;
      gain.gain.setValueAtTime(bassPeak, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + stepDur * (bassInterval * 0.9));

      osc.connect(filter);
      sub.connect(filter);
      filter.connect(gain);
      gain.connect(pumpDest);

      osc.start(time);
      sub.start(time);
      osc.stop(time + stepDur * (bassInterval * 0.95));
      sub.stop(time + stepDur * (bassInterval * 0.95));
    }

    // 5. Tier-Evolving Synthwave Drums & Turnaround Fills
    const isEndOfSection = !isMenu && (bar === 7 || bar === 15);
    const isTomFill = isEndOfSection && beatStep >= 13;
    const isMiniFill = !isMenu && (bar === 3 || bar === 11) && beatStep === 15;

    // Kick: menu = beat 1; LV.1–2 = beats 1 & 3 (+ syncopated push); LV.3–4 = four-on-the-floor drive!
    const fourOnFloor = !isMenu && this.bgmTierIndex >= 2;
    const kickHit =
      beatStep === 0 ||
      (!isMenu && beatStep === 8) ||
      (fourOnFloor && (beatStep === 4 || beatStep === 12)) ||
      (!isMenu && !fourOnFloor && this.bgmTierIndex >= 1 && beatStep === 10 && !isTomFill);

    if (kickHit && !isTomFill) {
      this.playKick(ctx, dest, time, isMenu);
    }

    // Snare on backbeats 2 & 4 + subtle pre-turnaround hit
    if (!isMenu && (beatStep === 4 || beatStep === 12 || isMiniFill)) {
      this.playSnare(ctx, dest, time, isMiniFill, this.bgmTierIndex);
    }

    // Retro descending synth-tom turnaround fill on bars 8 & 16
    if (isTomFill) {
      const tomIdx = beatStep - 13;
      this.playTom(ctx, dest, time, TOM_FILL_FREQS[tomIdx] ?? 146.83);
    }

    // Hi-hats: crisp closed 16ths + shimmering offbeat open hat on LV.2+
    if (!isMenu && beatStep % 2 === 1 && !isTomFill) {
      const isOpenHat = this.bgmTierIndex >= 1 && (beatStep === 3 || beatStep === 11);
      const src = ctx.createBufferSource();
      src.buffer = this.getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(isOpenHat ? 5800 : 6800, time);
      const gain = ctx.createGain();
      const hatDur = isOpenHat ? 0.08 : 0.028;
      gain.gain.setValueAtTime(isOpenHat ? 0.036 : 0.024, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + hatDur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      src.start(time);
      src.stop(time + hatDur + 0.008);
    }
  }

  // --- Harmonically Synced Gameplay Instruments (locked to active BGM chord!) ---

  private getActiveHarmony(): BarHarmony {
    return PROGRESSION[this.bgmCurrentBar % PROGRESSION.length];
  }

  /**
   * Jump blooms the song's own lead melody, stereo delay, & upper arp layer for ~1.25s
   * and chimes a warm detuned mid-register synth chord motif inside the BGM bus.
   */
  public playJump(): void {
    const ctx = this.getContext();
    if (!ctx || !this.bgmFilter) return;
    const now = ctx.currentTime;
    this.jumpLiftUntil = now + 1.25;

    const harmony = this.getActiveHarmony();
    const noteIdx = (this.jumpPhraseIndex % 4) + 1;
    this.jumpPhraseIndex = (this.jumpPhraseIndex + 1) % 8;
    const freq = harmony.arp[Math.min(harmony.arp.length - 1, noteIdx)];

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, now);
    osc2.type = 'sawtooth';
    osc2.frequency.setValueAtTime(freq, now);
    osc2.detune.setValueAtTime(7, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1650, now);
    filter.frequency.exponentialRampToValueAtTime(680, now + 0.24);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.145, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmFilter);
    if (this.delaySend) gain.connect(this.delaySend);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.28);
    osc2.stop(now + 0.28);
  }

  /**
   * Slide triggers a warm tuned bass accent inside the BGM bus while the live
   * filter modulation (setSlideModulation) sweeps the whole song into a deep groove.
   */
  public playSlide(): void {
    const ctx = this.getContext();
    if (!ctx || !this.bgmFilter) return;
    const now = ctx.currentTime;
    const root = this.getActiveHarmony().bass;

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(root * 2, now);
    osc.frequency.exponentialRampToValueAtTime(root, now + 0.14);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(720, now);
    filter.frequency.exponentialRampToValueAtTime(240, now + 0.16);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmFilter);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  /** Drop-through / fast-fall blends a soft downward chord pluck inside the BGM bus. */
  public playDropThrough(): void {
    const ctx = this.getContext();
    if (!ctx || !this.bgmFilter) return;
    const now = ctx.currentTime;
    const harmony = this.getActiveHarmony();

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(harmony.arp[3], now);
    osc.frequency.exponentialRampToValueAtTime(harmony.arp[0], now + 0.12);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.13, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

    osc.connect(gain);
    gain.connect(this.bgmFilter);
    if (this.delaySend) gain.connect(this.delaySend);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  /** Landing adds a soft sub-kick pulse inside the BGM bus tuned to the current bar's root note. */
  public playLand(): void {
    const ctx = this.getContext();
    if (!ctx || !this.bgmFilter) return;
    const now = ctx.currentTime;
    const root = this.getActiveHarmony().bass;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(root * 1.4, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(46, root * 0.5), now + 0.065);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(gain);
    gain.connect(this.bgmFilter);
    osc.start(now);
    osc.stop(now + 0.08);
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
    const out = this.masterCompressor ?? ctx.destination;
    const notes = [440.0, 523.25, 659.25, 880.0];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.06;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.11, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
      osc.connect(gain);
      gain.connect(out);
      if (this.reverbSend) gain.connect(this.reverbSend);
      osc.start(start);
      osc.stop(start + 0.23);
    });
  }

  public playCrash(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.masterCompressor ?? ctx.destination;

    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.28);
    oscGain.gain.setValueAtTime(0.18, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(oscGain);
    oscGain.connect(out);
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
    noiseGain.connect(out);
    noise.start(now);
  }

  public playReward(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.masterCompressor ?? ctx.destination;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.05;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.12, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.17);
    });
  }

  public playShieldBreak(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.masterCompressor ?? ctx.destination;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(720, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.2);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.23);
  }

  public getBeatPulse(): number {
    if (this.muted || this.tabHidden || !this.ctx || this.ctx.state !== 'running') {
      return 0;
    }
    const elapsed = this.ctx.currentTime - this.lastKickTime;
    if (elapsed < 0 || elapsed > 0.24) return 0;
    const norm = 1 - elapsed / 0.24;
    return norm * norm;
  }

  public playCloseCall(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.masterCompressor ?? ctx.destination;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(740, now);
    osc.frequency.exponentialRampToValueAtTime(1110, now + 0.08);
    gain.gain.setValueAtTime(0.095, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playDimensionShift(dim: 'real' | 'virtual'): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.masterCompressor ?? ctx.destination;

    // Spatial phase sweep + dual detuned harmonic ping
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc1.type = dim === 'virtual' ? 'sawtooth' : 'triangle';
    osc2.type = 'sine';
    const startFreq = dim === 'virtual' ? 320 : 620;
    const endFreq = dim === 'virtual' ? 680 : 340;
    osc1.frequency.setValueAtTime(startFreq, now);
    osc1.frequency.exponentialRampToValueAtTime(endFreq, now + 0.14);
    osc2.frequency.setValueAtTime(startFreq * 1.5, now);
    osc2.frequency.exponentialRampToValueAtTime(endFreq * 1.5, now + 0.16);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(dim === 'virtual' ? 1400 : 1800, now);
    filter.Q.setValueAtTime(2.4, now);

    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.19);
    osc2.stop(now + 0.19);
  }

  public playDimensionBlocked(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.masterCompressor ?? ctx.destination;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(125, now + 0.09);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playGravityFlip(dir: 1 | -1): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.masterCompressor ?? ctx.destination;

    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    sub.type = 'triangle';

    // Inverted (-1) sweeps upward into weightlessness; normal (1) sweeps back down
    const f0 = dir === -1 ? 210 : 540;
    const f1 = dir === -1 ? 590 : 195;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f1, now + 0.22);
    sub.frequency.setValueAtTime(f0 * 0.5, now);
    sub.frequency.exponentialRampToValueAtTime(f1 * 0.5, now + 0.22);

    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    osc.connect(gain);
    sub.connect(gain);
    gain.connect(out);
    osc.start(now);
    sub.start(now);
    osc.stop(now + 0.25);
    sub.stop(now + 0.25);
  }

  public playAchievement(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.masterCompressor ?? ctx.destination;
    const chord = [587.33, 739.99, 880, 1174.66];
    chord.forEach((freq, i) => {
      const t0 = now + i * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.11, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t0);
      osc.stop(t0 + 0.23);
    });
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
