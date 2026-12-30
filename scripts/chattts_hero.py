"""
Plan 2 Emotional Hero Voice Override Generator using 2noise/ChatTTS.
Synthesizes key emotional hero cutscene lines (SUBJECT-01 / SUBJECT-00 / SUBJECT-02)
with natural conversational pauses and consistent speaker embeddings, converts WAV -> M4A
via macOS native afconvert, validates duration/RMS, and updates public/voice/manifest.json.
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
import ChatTTS

ROOT = Path(__file__).resolve().parent.parent
VOICE_DIR = ROOT / "public" / "voice"
MANIFEST_PATH = VOICE_DIR / "manifest.json"
CUTSCENES_PATH = ROOT / "data" / "cutscenes.json"

HERO_SCENES = {
    "prologue",
    "level_1_clear",
    "level_3_clear",
    "level_12_clear",
    "rift_intro",
    "rift_5_clear",
}
HERO_SPEAKERS = {"SUBJECT-01", "SUBJECT-00", "SUBJECT-02"}

# Deterministic speaker seeds for consistent character voices
SPEAKER_SEEDS = {
    "SUBJECT-01": 1104,
    "SUBJECT-00": 2208,
    "SUBJECT-02": 3315,
}


def hash_key(key: str) -> str:
    return hashlib.sha1(key.encode("utf-8")).hexdigest()[:12]


def clean_for_chattts(text: str) -> str:
    # ChatTTS prefers clean Chinese text without symbols/ASCII brackets
    t = re.sub(r"[A-Z0-9-]+：\s*", "", text)
    t = t.replace("——", "，").replace("……", "，").replace("『", "").replace("』", "")
    t = t.replace("「", "").replace("」", "").replace("//", "，")
    # Convert digits like 30, 00, 01, 02, B2, 7F to spoken Chinese for natural ChatTTS pronunciation
    repl = {
        "SUBJECT-01": "零一号",
        "SUBJECT-00": "零零号",
        "SUBJECT-02": "零二号",
        "MIRROR-01": "镜像零一",
        "ROOT CORE": "根核心",
        "ROOT": "根权限",
        "BGM": "背景音乐",
        "AI": "人工智能",
        "B2": "地下二层",
        "7F": "七楼",
        "7楼": "七楼",
        "30秒": "三十秒",
        "00号": "零零号",
        "01号": "零一号",
        "02号": "零二号",
        "800米": "八百米",
        "24小时": "二十四小时",
        "8秒": "八秒",
    }
    for k, v in repl.items():
        t = t.replace(k, v)
    t = re.sub(r"[A-Za-z0-9#/_-]+", "", t)
    t = re.sub(r"[！？]+", "。", t)
    t = re.sub(r"\s+", " ", t).strip()
    return t


def collect_hero_targets():
    cs = json.loads(CUTSCENES_PATH.read_text(encoding="utf-8"))
    targets = []
    seen = set()
    for scene_id in HERO_SCENES:
        scene = cs["scenes"].get(scene_id)
        if not scene:
            continue
        for beat in scene["beats"]:
            sp = beat["speaker"]
            label = beat.get("speakerLabel", "")
            if sp in HERO_SPEAKERS and "MIRROR" not in label:
                key = f"{sp}|{beat['text']}"
                if key not in seen:
                    seen.add(key)
                    targets.append((scene_id, sp, beat["text"], key))
    return targets


def main():
    if not MANIFEST_PATH.exists():
        print("manifest.json missing; run scripts/generate-voice.mjs first.", file=sys.stderr)
        sys.exit(1)

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    targets = collect_hero_targets()
    print(f"Found {len(targets)} hero emotional lines for ChatTTS upgrade.")

    chat = ChatTTS.Chat()
    print("Loading ChatTTS model weights (first run downloads from HuggingFace)...")
    ok = chat.load(compile=False)
    if not ok:
        print("ChatTTS failed to load.", file=sys.stderr)
        sys.exit(2)

    # Prepare deterministic speaker embeddings per character
    spk_embs = {}
    for sp, seed in SPEAKER_SEEDS.items():
        torch.manual_seed(seed)
        spk_embs[sp] = chat.sample_random_speaker()

    upgraded = 0
    kept_edge = 0

    for scene_id, sp, raw_text, key in targets:
        spoken = clean_for_chattts(raw_text)
        if len(spoken) < 4:
            kept_edge += 1
            continue

        params_infer = ChatTTS.Chat.InferCodeParams(
            spk_emb=spk_embs[sp],
            temperature=0.28,
            top_P=0.7,
            top_K=20,
        )
        params_refine = ChatTTS.Chat.RefineTextParams(
            prompt="[oral_2][laugh_0][break_3]",
        )

        try:
            wavs = chat.infer(
                [spoken],
                params_refine_text=params_refine,
                params_infer_code=params_infer,
                use_decoder=True,
                do_text_normalization=True,
            )
            wav = np.asarray(wavs[0], dtype=np.float32).squeeze()
            dur = len(wav) / 24000.0
            rms = float(np.sqrt(np.mean(wav ** 2))) if len(wav) > 0 else 0.0
            # Sanity gate: reject clipped/silent/runaway generations and keep edge-tts fallback
            if dur < 0.7 or dur > 14.0 or rms < 0.008:
                print(f"  [skip->edge] {scene_id} {sp}: dur={dur:.2f}s rms={rms:.4f}")
                kept_edge += 1
                continue

            # Peak normalize cleanly to -1 dB
            peak = float(np.max(np.abs(wav)))
            if peak > 0:
                wav = wav * (0.89 / peak)

            file_name = f"v_{hash_key(key)}_chat.m4a"
            out_m4a = VOICE_DIR / file_name
            with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
                tmp_wav = tf.name
            try:
                sf.write(tmp_wav, wav, 24000, subtype="PCM_16")
                subprocess.run(
                    ["afconvert", "-f", "m4af", "-d", "aac", "-b", "64000", tmp_wav, str(out_m4a)],
                    check=True,
                    capture_output=True,
                )
            finally:
                if os.path.exists(tmp_wav):
                    os.remove(tmp_wav)

            manifest["lines"][key] = file_name
            manifest.setdefault("engines", {})[key] = "chattts"
            upgraded += 1
            print(f"  [chattts ok] {scene_id} {sp} ({dur:.2f}s) -> {file_name}")
        except Exception as exc:
            print(f"  [err->edge] {scene_id} {sp}: {exc}")
            kept_edge += 1

    engines_vals = list(manifest.get("engines", {}).values())
    manifest["stats"] = {
        "total": len(manifest["lines"]),
        "edgeTts": sum(1 for e in engines_vals if e == "edge-tts"),
        "chatTts": sum(1 for e in engines_vals if e == "chattts"),
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Done! ChatTTS upgraded={upgraded}, kept_edge={kept_edge}, stats={manifest['stats']}")


if __name__ == "__main__":
    main()
