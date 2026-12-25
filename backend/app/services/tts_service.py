"""edge-tts audio generation and local disk cache management."""
from __future__ import annotations

import asyncio
import hashlib
import re
from pathlib import Path

import edge_tts

from app.database import get_audio_dir, get_db

_GENERATION_LOCKS: dict[str, asyncio.Lock] = {}


def _get_lock(key: str) -> asyncio.Lock:
    lock = _GENERATION_LOCKS.get(key)
    if lock is None:
        lock = asyncio.Lock()
        _GENERATION_LOCKS[key] = lock
    return lock


def _sanitize_voice(voice: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_-]", "", (voice or "").strip())
    return cleaned or "en-US-AriaNeural"


async def _synthesize_to_file(text: str, voice: str, target_path: Path) -> Path:
    """Atomically synthesize text to an MP3 file using edge-tts."""
    target_path.parent.mkdir(parents=True, exist_ok=True)
    lock = _get_lock(str(target_path))
    async with lock:
        if target_path.exists() and target_path.stat().st_size > 256:
            return target_path

        tmp_path = target_path.with_suffix(".tmp.mp3")
        try:
            communicate = edge_tts.Communicate(text.strip(), voice=voice)
            await communicate.save(str(tmp_path))
            if not tmp_path.exists() or tmp_path.stat().st_size < 128:
                raise RuntimeError("edge-tts 未生成有效音频文件")
            tmp_path.replace(target_path)
            return target_path
        except Exception:
            if tmp_path.exists():
                try:
                    tmp_path.unlink()
                except OSError:
                    pass
            raise


async def ensure_sentence_audio(sentence_id: int, voice: str) -> Path:
    """Return cached MP3 path for a sentence + voice, generating via edge-tts if missing."""
    safe_voice = _sanitize_voice(voice)
    with get_db() as conn:
        row = conn.execute(
            "SELECT id, text, audio_path, voice_name FROM sentences WHERE id = ?",
            (sentence_id,),
        ).fetchone()
    if not row:
        raise FileNotFoundError("句子不存在")

    audio_dir = get_audio_dir()
    target_path = audio_dir / f"sent_{sentence_id}_{safe_voice}.mp3"

    if not (target_path.exists() and target_path.stat().st_size > 256):
        await _synthesize_to_file(row["text"], safe_voice, target_path)

    # Record latest audio path & voice in SQLite
    with get_db() as conn:
        conn.execute(
            "UPDATE sentences SET audio_path = ?, voice_name = ? WHERE id = ?",
            (str(target_path), safe_voice, sentence_id),
        )
    return target_path


async def ensure_phrase_audio(text: str, voice: str) -> Path:
    """Generate and cache MP3 audio for any short English phrase, word, or upgraded output."""
    cleaned = text.strip()
    if not cleaned:
        raise ValueError("朗读文本不能为空")
    if len(cleaned) > 1200:
        cleaned = cleaned[:1200]

    safe_voice = _sanitize_voice(voice)
    digest = hashlib.sha1(f"{safe_voice}::{cleaned}".encode("utf-8")).hexdigest()[:16]
    target_path = get_audio_dir() / f"phrase_{digest}_{safe_voice}.mp3"

    if not (target_path.exists() and target_path.stat().st_size > 256):
        await _synthesize_to_file(cleaned, safe_voice, target_path)
    return target_path
