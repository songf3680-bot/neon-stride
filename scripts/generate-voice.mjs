import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import {
  CAMPAIGN_LEVELS,
  LIBERATED_QUIPS,
  PUNISHMENT_QUIPS,
  RIFT_CAMPAIGN_LEVELS,
} from '../src/campaign.ts';

const execFileAsync = promisify(execFile);

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'voice');
const MANIFEST_PATH = path.join(OUT_DIR, 'manifest.json');
const CUTSCENES_PATH = path.join(ROOT, 'data', 'cutscenes.json');

/** Microsoft Neural Chinese voice assignments per character (via rany2/edge-tts). */
const VOICE_PROFILES = {
  'SUBJECT-01': { voice: 'zh-CN-YunxiNeural', rate: '+4%', pitch: '+0Hz' },
  ARCHITECT: { voice: 'zh-CN-YunjianNeural', rate: '+2%', pitch: '-4Hz' },
  PUNISHMENT: { voice: 'zh-CN-YunjianNeural', rate: '+8%', pitch: '-2Hz' },
  'SUBJECT-00': { voice: 'zh-CN-XiaoxiaoNeural', rate: '+0%', pitch: '-2Hz' },
  'SUBJECT-02': { voice: 'zh-CN-XiaoyiNeural', rate: '+8%', pitch: '+2Hz' },
  LIBERATED: { voice: 'zh-CN-XiaoxiaoNeural', rate: '+4%', pitch: '+0Hz' },
  SYSTEM: { voice: 'zh-CN-YunyangNeural', rate: '+6%', pitch: '-4Hz' },
  'MIRROR-01': { voice: 'zh-CN-YunyangNeural', rate: '+4%', pitch: '-10Hz' },
  NARRATOR: { voice: 'zh-CN-YunxiNeural', rate: '-4%', pitch: '-4Hz' },
};

function sanitizeForTts(text) {
  return text
    .replace(/^[A-Z0-9-]+：\s*/i, '')
    .replace(/\/\/|『|』|「|」|【|】|——/g, '，')
    .replace(/\s+/g, ' ')
    .trim();
}

function hashKey(key) {
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 12);
}

export function collectAllVoiceEntries() {
  const cs = JSON.parse(fs.readFileSync(CUTSCENES_PATH, 'utf8'));
  const entries = new Map();

  const add = (sceneId, speaker, text, customLabel = '') => {
    const isMirror = Boolean(customLabel && /MIRROR/i.test(customLabel));
    const lookupSpeaker = isMirror ? 'MIRROR-01' : speaker;
    const key = `${lookupSpeaker}|${text}`;
    if (!entries.has(key)) {
      entries.set(key, {
        key,
        sceneId,
        speaker: lookupSpeaker,
        text,
        spokenText: sanitizeForTts(text),
        id: `v_${hashKey(key)}`,
      });
    }
  };

  for (const [sceneId, scene] of Object.entries(cs.scenes)) {
    for (const beat of scene.beats) {
      add(sceneId, beat.speaker, beat.text, beat.speakerLabel);
      if (beat.choices) {
        for (const c of beat.choices) {
          for (const r of c.reply) {
            add(sceneId, r.speaker, r.text, r.speakerLabel);
          }
        }
      }
    }
  }

  for (const level of [...CAMPAIGN_LEVELS, ...RIFT_CAMPAIGN_LEVELS]) {
    for (const comm of level.midComms) {
      const isMirror = /^MIRROR-01/i.test(comm.text);
      add(`mid_${level.id}`, comm.speaker, comm.text, isMirror ? 'MIRROR-01' : '');
    }
  }

  for (const q of PUNISHMENT_QUIPS) add('punishment', 'PUNISHMENT', q);
  for (const q of LIBERATED_QUIPS) add('liberated', 'LIBERATED', q);

  // Add system voice toggle feedback + key runtime banners
  add('ui', 'SYSTEM', '语音播报已开启');
  add('rift_endless', 'SYSTEM', '裂缝无尽模式已启动：Q 切换维度 · E 反转重力');
  add('endless_punish', 'SYSTEM', '惩罚循环已启动：受试者 = ARCHITECT · 无限循环无退出键');
  add('endless_free', 'LIBERATED', 'SUBJECT-00：开源自由赛道上线！全员安全归来，放开跑吧！');

  return Array.from(entries.values());
}

async function synthEdgeTts(entry, outFile) {
  const prof = VOICE_PROFILES[entry.speaker] ?? VOICE_PROFILES.SYSTEM;
  const args = [
    '--from',
    'edge-tts',
    'edge-tts',
    '--voice',
    prof.voice,
    `--rate=${prof.rate}`,
    `--pitch=${prof.pitch}`,
    '--text',
    entry.spokenText,
    '--write-media',
    outFile,
  ];
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await execFileAsync('uvx', args, { timeout: 25000 });
      if (fs.existsSync(outFile) && fs.statSync(outFile).size > 1000) {
        return true;
      }
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  return false;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const entries = collectAllVoiceEntries();
  let existing = { version: 1, engines: {}, lines: {} };
  if (fs.existsSync(MANIFEST_PATH)) {
    try {
      existing = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    } catch {
      // start fresh
    }
  }

  const linesMap = { ...(existing.lines ?? {}) };
  const enginesMap = { ...(existing.engines ?? {}) };

  const pending = [];
  for (const entry of entries) {
    const existingFile = linesMap[entry.key];
    if (existingFile && fs.existsSync(path.join(OUT_DIR, existingFile)) && fs.statSync(path.join(OUT_DIR, existingFile)).size > 1000) {
      continue;
    }
    pending.push(entry);
  }

  console.log(`Total lines: ${entries.length}, generating ${pending.length} via edge-tts...`);

  const concurrency = 6;
  let cursor = 0;
  let done = 0;
  let failed = 0;

  async function worker() {
    while (cursor < pending.length) {
      const idx = cursor++;
      const entry = pending[idx];
      const fileName = `${entry.id}.mp3`;
      const outPath = path.join(OUT_DIR, fileName);
      try {
        await synthEdgeTts(entry, outPath);
        linesMap[entry.key] = fileName;
        enginesMap[entry.key] = 'edge-tts';
        done++;
        if (done % 25 === 0 || done === pending.length) {
          console.log(`  progress: ${done}/${pending.length}`);
        }
      } catch (err) {
        failed++;
        console.error(`  failed [${entry.id}]:`, err?.message ?? err);
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const manifest = {
    version: 1,
    generatedAt: new Date().toISOString(),
    stats: {
      total: Object.keys(linesMap).length,
      edgeTts: Object.values(enginesMap).filter((e) => e === 'edge-tts').length,
      chatTts: Object.values(enginesMap).filter((e) => e === 'chattts').length,
    },
    engines: enginesMap,
    lines: linesMap,
  };
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
  console.log(`Manifest written: ${manifest.stats.total} lines (edge-tts=${manifest.stats.edgeTts}, chattts=${manifest.stats.chatTts}, failed=${failed})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
