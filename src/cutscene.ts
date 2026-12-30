import rawCutscenes from '../data/cutscenes.json' with { type: 'json' };
import { getStoryLevelById, type StorySpeaker } from './campaign.ts';
import type { AlignmentAxis, StoryBuffKind } from './types.ts';

export type CutsceneBackdrop = 'real_office' | 'black_hole' | 'cyber_terminal' | 'b2_cryo' | 'root_core';
export type CutsceneActorKind = 'protagonist_human' | 'protagonist_cyber' | 'architect' | 'subject00' | 'subject02';
export type CutscenePropKind =
  | 'none'
  | 'work_badge'
  | 'hologram_terminal'
  | 'audio_core'
  | 'cryo_pod'
  | 'root_throne'
  | 'black_hole';
export type CutscenePose = 'idle' | 'walk_in' | 'talk' | 'shock' | 'confront' | 'fall' | 'kneel' | 'vanish';
export type CutsceneEffect = 'none' | 'glitch' | 'shake' | 'flash' | 'vortex_pull' | 'alarm';

export interface CutsceneChoice {
  id: string;
  label: string;
  alignment: AlignmentAxis;
  buff?: StoryBuffKind;
  reply: CutsceneBeat[];
}

export interface CutsceneBeat {
  backdrop?: CutsceneBackdrop;
  prop?: CutscenePropKind;
  leftActor?: CutsceneActorKind | null;
  leftPose?: CutscenePose;
  rightActor?: CutsceneActorKind | null;
  rightPose?: CutscenePose;
  speaker: StorySpeaker | 'NARRATOR';
  speakerLabel?: string;
  text: string;
  effect?: CutsceneEffect;
  choices?: [CutsceneChoice, CutsceneChoice];
}

export interface CutsceneDef {
  id: string;
  title: string;
  subtitle: string;
  locationTag: string;
  beats: CutsceneBeat[];
}

interface CutscenesBundle {
  version: number;
  scenes: Record<string, CutsceneDef>;
}

export const STORY_BUFF_META: Record<StoryBuffKind, { label: string; short: string; color: string }> = {
  start_shield: {
    label: '下关开局 8s 记忆护盾',
    short: '开局 8s 护盾',
    color: '#00f0ff',
  },
  magnet_boost: {
    label: '下关 +36px 光粒磁吸',
    short: '+36px 磁吸',
    color: '#d473ff',
  },
  charge_boost: {
    label: '下关护盾充能需求 -2',
    short: '护盾充能 -2',
    color: '#ffe64d',
  },
};

const BUNDLE = rawCutscenes as unknown as CutscenesBundle;

export function getAllAuthoredCutscenes(): Record<string, CutsceneDef> {
  return BUNDLE.scenes;
}

export function getPrologueCutscene(): CutsceneDef {
  return BUNDLE.scenes.prologue;
}

export function getRiftIntroCutscene(): CutsceneDef {
  return (
    BUNDLE.scenes.rift_intro ?? {
      id: 'rift_intro',
      title: '扩展章节 · 维度裂缝',
      subtitle: '现实与虚拟开始互相侵蚀',
      locationTag: '现实边缘 // 裂缝监测点 00',
      beats: [
        {
          backdrop: 'real_office',
          prop: 'hologram_terminal',
          leftActor: 'protagonist_human',
          leftPose: 'shock',
          rightActor: null,
          rightPose: 'idle',
          speaker: 'SUBJECT-01',
          text: '窗外雨滴停在半空……现实世界的天空里，竟然浮现出了红色系统代码？',
          effect: 'glitch',
        },
      ],
    }
  );
}

export function getRiftClearCutscene(levelId: number): CutsceneDef {
  const key = `rift_${levelId}_clear`;
  const authored = BUNDLE.scenes[key];
  if (authored) return authored;
  return {
    id: key,
    title: `维度裂缝 · 第 ${levelId} 关`,
    subtitle: '节点同步完成',
    locationTag: `裂缝节点 0${levelId} // 双世界交叠区`,
    beats: [
      {
        backdrop: 'root_core',
        prop: 'hologram_terminal',
        leftActor: 'protagonist_cyber',
        leftPose: 'confront',
        rightActor: 'architect',
        rightPose: 'idle',
        speaker: 'SYSTEM',
        text: `裂缝节点 0${levelId} 已突破，双维度边界进一步崩解。`,
      },
    ],
  };
}

export function getLevelClearCutscene(levelId: number): CutsceneDef {
  const key = `level_${levelId}_clear`;
  const authored = BUNDLE.scenes[key];
  if (authored) return authored;

  // Fallback builder for levels not yet populated in data/cutscenes.json
  const level = getStoryLevelById(levelId);
  const outro = level?.outro ?? [{ speaker: 'SYSTEM' as const, text: `第 ${levelId} 关防火墙已突破。` }];
  const beats: CutsceneBeat[] = outro.map((line, idx) => {
    const rightActor: CutsceneActorKind | null =
      line.speaker === 'SUBJECT-00'
        ? 'subject00'
        : line.speaker === 'SUBJECT-02'
          ? 'subject02'
          : 'architect';
    return {
      backdrop: levelId >= 10 ? 'root_core' : levelId >= 7 ? 'b2_cryo' : 'cyber_terminal',
      prop: levelId >= 10 ? 'root_throne' : levelId >= 7 ? 'cryo_pod' : 'hologram_terminal',
      leftActor: 'protagonist_cyber',
      leftPose: idx === 0 ? 'walk_in' : line.speaker === 'SUBJECT-01' ? 'confront' : 'idle',
      rightActor,
      rightPose: line.speaker === 'SUBJECT-01' ? 'shock' : 'talk',
      speaker: line.speaker,
      text: line.text,
      effect: idx === 0 ? 'flash' : 'none',
    };
  });

  return {
    id: key,
    title: level ? `第 ${level.id} 关 · ${level.title}` : `第 ${levelId} 关 · 突破完成`,
    subtitle: level?.actTitle ?? '剧情演出',
    locationTag: `扇区 ${String(levelId).padStart(2, '0')} 终点 // 节点突破`,
    beats,
  };
}

export interface CutsceneChoiceEvent {
  sceneId: string;
  choiceId: string;
  alignment: AlignmentAxis;
  buff?: StoryBuffKind;
}

export interface CutsceneHooks {
  onComplete: (sceneId: string, skipped: boolean) => void;
  onChoice?: (event: CutsceneChoiceEvent) => void;
  onBeatChange?: (beat: CutsceneBeat) => void;
}

const CHARS_PER_SECOND = 38;

export class CutscenePlayer {
  private scene: CutsceneDef | null = null;
  private queue: CutsceneBeat[] = [];
  private index = 0;
  private beatElapsed = 0;
  private revealedChars = 0;
  private choiceMade = false;
  private hooks: CutsceneHooks;

  constructor(hooks: CutsceneHooks) {
    this.hooks = hooks;
  }

  public isActive(): boolean {
    return this.scene !== null;
  }

  public getScene(): CutsceneDef | null {
    return this.scene;
  }

  public getCurrentBeat(): CutsceneBeat | null {
    if (!this.scene) return null;
    return this.queue[this.index] ?? null;
  }

  public getBeatElapsed(): number {
    return this.beatElapsed;
  }

  public getProgress(): { current: number; total: number } {
    return {
      current: Math.min(this.index + 1, Math.max(1, this.queue.length)),
      total: Math.max(1, this.queue.length),
    };
  }

  public isTyping(): boolean {
    const beat = this.getCurrentBeat();
    if (!beat) return false;
    return this.revealedChars < beat.text.length;
  }

  public isWaitingForChoice(): boolean {
    const beat = this.getCurrentBeat();
    if (!beat || !beat.choices || this.choiceMade) return false;
    return !this.isTyping();
  }

  public getDisplayedText(): string {
    const beat = this.getCurrentBeat();
    if (!beat) return '';
    return beat.text.slice(0, Math.floor(this.revealedChars));
  }

  public start(scene: CutsceneDef): void {
    if (!scene.beats.length) {
      this.hooks.onComplete(scene.id, false);
      return;
    }
    this.scene = scene;
    this.queue = scene.beats.slice();
    this.index = 0;
    this.beatElapsed = 0;
    this.revealedChars = 0;
    this.choiceMade = false;
    this.hooks.onBeatChange?.(this.queue[0]);
  }

  public update(rawDt: number): void {
    const beat = this.getCurrentBeat();
    if (!beat) return;
    const dt = Math.min(Math.max(rawDt, 0), 0.05);
    this.beatElapsed += dt;
    if (this.revealedChars < beat.text.length) {
      this.revealedChars = Math.min(beat.text.length, this.revealedChars + CHARS_PER_SECOND * dt);
    }
  }

  /** Advance dialogue: finishes typewriter first; if waiting on choices, does nothing until choose() is called. */
  public advance(): void {
    const beat = this.getCurrentBeat();
    if (!beat || !this.scene) return;

    if (this.revealedChars < beat.text.length) {
      this.revealedChars = beat.text.length;
      return;
    }

    if (beat.choices && !this.choiceMade) {
      return;
    }

    const nextIndex = this.index + 1;
    if (nextIndex >= this.queue.length) {
      const finishedId = this.scene.id;
      this.reset();
      this.hooks.onComplete(finishedId, false);
      return;
    }

    this.index = nextIndex;
    this.beatElapsed = 0;
    this.revealedChars = 0;
    this.choiceMade = false;
    this.hooks.onBeatChange?.(this.queue[this.index]);
  }

  public choose(optionIndex: 0 | 1): boolean {
    const beat = this.getCurrentBeat();
    if (!beat || !beat.choices || !this.scene || this.choiceMade) return false;
    const picked = beat.choices[optionIndex];
    if (!picked) return false;

    this.choiceMade = true;
    this.revealedChars = beat.text.length;
    this.hooks.onChoice?.({
      sceneId: this.scene.id,
      choiceId: picked.id,
      alignment: picked.alignment,
      buff: picked.buff,
    });

    if (picked.reply.length > 0) {
      // Splice reply beats immediately after the current beat
      this.queue.splice(this.index + 1, 0, ...picked.reply);
    }
    this.advance();
    return true;
  }

  public skip(): void {
    if (!this.scene) return;
    const skippedId = this.scene.id;
    this.reset();
    this.hooks.onComplete(skippedId, true);
  }

  public reset(): void {
    this.scene = null;
    this.queue = [];
    this.index = 0;
    this.beatElapsed = 0;
    this.revealedChars = 0;
    this.choiceMade = false;
  }
}
