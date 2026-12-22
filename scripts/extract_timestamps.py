#!/usr/bin/env python3
"""
Step 3: GPU word-level timestamp extraction for 3D cutaway explainer.
Uses ffprobe for exact audio duration/format + faster-whisper on NVIDIA L4 CUDA
(compute_type="float16", word_timestamps=True) to generate src/timeline.json.
"""

import json
import os
import re
import subprocess
import sys
from pathlib import Path

PROJECT_DIR = Path(__file__).resolve().parent.parent
AUDIO_PATH = PROJECT_DIR / "assets" / "voiceover.mp3"
NARRATION_PATH = PROJECT_DIR / "assets" / "narration.txt"
OUTPUT_PATH = PROJECT_DIR / "src" / "timeline.json"

# 5 semantic stage anchors (matched dynamically against transcript word timestamps)
SCENE_SPECS = [
    {
        "id": 1,
        "key": "start",
        "stage": "Start",
        "title": "颠覆认知：八成推力不靠喷火",
        "anchor_phrases": ["客机引擎", "客机", "惊人推力"],
    },
    {
        "id": 2,
        "key": "early_middle",
        "stage": "Early Middle",
        "title": "外壳剖开：大风扇与内外涵道分流",
        "anchor_phrases": ["拆开流线型", "拆开", "流线型外壳"],
    },
    {
        "id": 3,
        "key": "deep_middle",
        "stage": "Deep Middle",
        "title": "核心机制：多级压气机与环形燃烧室",
        "anchor_phrases": ["进入核心机的空气", "进入核心机", "层层收窄"],
    },
    {
        "id": 4,
        "key": "near_ending",
        "stage": "Near-Ending",
        "title": "能量闭环：多级涡轮驱动同轴双轴",
        "anchor_phrases": ["这股炽热燃气", "炽热燃气", "冲刷后方"],
    },
    {
        "id": 5,
        "key": "final_ending",
        "stage": "Final Ending",
        "title": "澎湃推力：冷热汇合与反作用力收束",
        "anchor_phrases": ["外圈海量冷气流", "外圈海量", "海量冷气流"],
    },
]


def probe_audio(audio_path: Path) -> dict:
    cmd = [
        "ffprobe",
        "-v", "error",
        "-show_entries", "format=duration:stream=sample_rate,channels,codec_name",
        "-of", "json",
        str(audio_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=True)
    data = json.loads(res.stdout)
    duration = float(data["format"]["duration"])
    stream = data["streams"][0] if data.get("streams") else {}
    return {
        "duration": round(duration, 4),
        "sample_rate": int(stream.get("sample_rate", 0)),
        "channels": int(stream.get("channels", 0)),
        "codec": stream.get("codec_name", "unknown"),
    }


def clean_text(s: str) -> str:
    return re.sub(r"[\s，。！？、；：“”\"'—\-：（）()]+", "", s)


def find_anchor_time(words: list[dict], phrases: list[str], search_from_idx: int = 0) -> tuple[float | None, int]:
    """Find earliest start time matching any semantic anchor phrase in concatenated word stream."""
    cleaned_words = [clean_text(w["word"]) for w in words]
    # Build char-index -> word-index map from search_from_idx onward
    joined = ""
    char_to_word = []
    for idx in range(search_from_idx, len(cleaned_words)):
        cw = cleaned_words[idx]
        for _ in cw:
            char_to_word.append(idx)
        joined += cw

    for phrase in phrases:
        target = clean_text(phrase)
        pos = joined.find(target)
        if pos != -1:
            w_idx = char_to_word[pos]
            return float(words[w_idx]["start"]), w_idx
    return None, search_from_idx


def decode_audio_ffmpeg(audio_path: Path, sample_rate: int = 16000):
    import numpy as np
    cmd = [
        "ffmpeg", "-v", "error", "-i", str(audio_path),
        "-f", "f32le", "-ac", "1", "-ar", str(sample_rate), "-"
    ]
    res = subprocess.run(cmd, capture_output=True, check=True)
    return np.frombuffer(res.stdout, dtype=np.float32)


def extract_with_whisper(audio_path: Path, initial_prompt: str) -> list[dict]:
    from faster_whisper import WhisperModel
    import torch

    use_cuda = torch.cuda.is_available()
    device = "cuda" if use_cuda else "cpu"
    compute_type = "float16" if use_cuda else "int8"
    model_size = os.environ.get("WHISPER_MODEL", "large-v3")
    print(f"[extract_timestamps] Loading faster-whisper '{model_size}' on {device} ({compute_type})...")

    audio_np = decode_audio_ffmpeg(audio_path, sample_rate=16000)
    model = WhisperModel(model_size, device=device, compute_type=compute_type)
    segments, info = model.transcribe(
        audio_np,
        language="zh",
        word_timestamps=True,
        vad_filter=False,
        initial_prompt=initial_prompt,
        beam_size=5,
    )
    print(f"[extract_timestamps] Detected language={info.language} prob={info.language_probability:.3f}")

    words = []
    for seg in segments:
        if not seg.words:
            continue
        for w in seg.words:
            token = w.word.strip()
            if not token:
                continue
            words.append({
                "word": token,
                "start": round(float(w.start), 3),
                "end": round(float(w.end), 3),
            })
    return words


def build_scenes(words: list[dict], duration: float) -> list[dict]:
    starts = [0.0]
    cursor = 0
    for spec in SCENE_SPECS[1:]:
        t, idx = find_anchor_time(words, spec["anchor_phrases"], search_from_idx=cursor)
        if t is None:
            raise RuntimeError(
                f"Could not find semantic anchor for scene {spec['id']} ({spec['stage']}): {spec['anchor_phrases']}"
            )
        starts.append(round(t, 3))
        cursor = idx

    scenes = []
    for i, spec in enumerate(SCENE_SPECS):
        s_start = starts[i]
        s_end = starts[i + 1] if i + 1 < len(starts) else round(duration, 3)
        scenes.append({
            "id": spec["id"],
            "key": spec["key"],
            "stage": spec["stage"],
            "title": spec["title"],
            "start": round(s_start, 3),
            "end": round(s_end, 3),
        })
    return scenes


def main():
    if not AUDIO_PATH.exists():
        print(f"ERROR: Audio not found at {AUDIO_PATH}", file=sys.stderr)
        sys.exit(1)

    audio_info = probe_audio(AUDIO_PATH)
    print("[extract_timestamps] ffprobe:", json.dumps(audio_info, ensure_ascii=False))

    initial_prompt = ""
    if NARRATION_PATH.exists():
        initial_prompt = NARRATION_PATH.read_text(encoding="utf-8").strip()

    words = extract_with_whisper(AUDIO_PATH, initial_prompt)
    print(f"[extract_timestamps] Extracted {len(words)} word tokens.")

    scenes = build_scenes(words, audio_info["duration"])
    print("[extract_timestamps] Semantic scenes:")
    for sc in scenes:
        print(f"  Stage {sc['id']} ({sc['stage']}): {sc['start']:.3f}s -> {sc['end']:.3f}s  [{sc['title']}]")

    timeline = {
        "topic": "涡扇喷气发动机是怎么产生推力的",
        "fps": 60,
        "duration": audio_info["duration"],
        "audio": audio_info,
        "scenes": scenes,
        "words": words,
    }

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(timeline, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[extract_timestamps] Wrote {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
