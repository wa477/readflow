"""Audio streaming router: cached sentence TTS & on-demand phrase TTS with HTTP Range support."""
from __future__ import annotations

import os

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse

from app.database import get_db, get_settings_dict
from app.services.tts_service import ensure_phrase_audio, ensure_sentence_audio

router = APIRouter(prefix="/audio", tags=["audio"])


def _touch_audio_played(path: os.PathLike[str] | str) -> None:
    """Update file mtime when played so 30-day inactive cleanup reflects actual last playback."""
    try:
        os.utime(path, None)
    except OSError:
        pass


def _resolve_voice(voice: str | None) -> str:
    if voice and voice.strip():
        return voice.strip()
    with get_db() as conn:
        settings = get_settings_dict(conn)
    return settings.get("tts_voice", "en-US-AriaNeural") or "en-US-AriaNeural"


@router.get("/sentence/{sentence_id}")
async def stream_sentence_audio(
    sentence_id: int,
    voice: str | None = Query(default=None),
) -> FileResponse:
    chosen_voice = _resolve_voice(voice)
    try:
        audio_path = await ensure_sentence_audio(sentence_id, chosen_voice)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail=f"生成音频失败（当前可能离线或 TTS 暂不可达；已缓存句子可离线播放）：{exc}",
        ) from exc

    _touch_audio_played(audio_path)
    return FileResponse(
        path=str(audio_path),
        media_type="audio/mpeg",
        filename=audio_path.name,
        headers={
            "Cache-Control": "public, max-age=31536000",
            "X-ReadFlow-Voice": chosen_voice,
        },
    )


@router.get("/speak")
async def stream_phrase_audio(
    text: str = Query(..., min_length=1, max_length=1200),
    voice: str | None = Query(default=None),
) -> FileResponse:
    chosen_voice = _resolve_voice(voice)
    try:
        audio_path = await ensure_phrase_audio(text, chosen_voice)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail=f"语音生成失败：{exc}",
        ) from exc

    _touch_audio_played(audio_path)
    return FileResponse(
        path=str(audio_path),
        media_type="audio/mpeg",
        filename=audio_path.name,
        headers={
            "Cache-Control": "public, max-age=31536000",
            "X-ReadFlow-Voice": chosen_voice,
        },
    )
