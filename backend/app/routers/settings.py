"""Settings router: LLM/TTS configuration, connection tests, JSON backup & restore."""
from __future__ import annotations

import json
import re
import time
from typing import Any

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response

from app.database import (
    ensure_daily_auto_backup,
    export_full_database,
    get_audio_dir,
    get_backup_dir,
    get_db,
    get_db_path,
    get_settings_dict,
    list_auto_backups,
    restore_full_database,
    utc_now_iso,
)
from app.schemas import AudioCleanupRequest, SettingsResponse, SettingsUpdate
from app.services import llm_service

router = APIRouter(prefix="/settings", tags=["settings"])

VOICE_OPTIONS = [
    {"id": "en-US-AriaNeural", "label": "美音女声 · Aria (自然新闻)", "accent": "US", "gender": "Female"},
    {"id": "en-US-GuyNeural", "label": "美音男声 · Guy (沉稳播报)", "accent": "US", "gender": "Male"},
    {"id": "en-US-JennyNeural", "label": "美音女声 · Jenny (清晰亲切)", "accent": "US", "gender": "Female"},
    {"id": "en-GB-SoniaNeural", "label": "英音女声 · Sonia (优雅标准)", "accent": "UK", "gender": "Female"},
    {"id": "en-GB-RyanNeural", "label": "英音男声 · Ryan (BBC 质感)", "accent": "UK", "gender": "Male"},
]


def _mask_key(key: str) -> str:
    cleaned = (key or "").strip()
    if not cleaned:
        return ""
    if len(cleaned) <= 8:
        return "*" * len(cleaned)
    return f"{cleaned[:4]}••••••{cleaned[-4:]}"


def _build_settings_response(settings: dict[str, str]) -> SettingsResponse:
    raw_key = settings.get("llm_api_key", "")
    style = settings.get("analysis_style", "tutor")
    if style not in ("fast", "tutor", "exam"):
        style = "tutor"
    return SettingsResponse(
        llm_base_url=settings.get("llm_base_url", "https://api.openai.com/v1"),
        llm_api_key_masked=_mask_key(raw_key),
        has_api_key=bool(raw_key.strip()),
        llm_model=settings.get("llm_model", "gpt-4o-mini"),
        tts_voice=settings.get("tts_voice", "en-US-AriaNeural"),
        tts_rate=settings.get("tts_rate", "1.0"),
        mock_mode=settings.get("mock_mode", "true").lower() == "true",
        analysis_style=style,
        auto_prefetch=settings.get("auto_prefetch", "false").lower() == "true",
    )


@router.get("", response_model=SettingsResponse)
def get_settings() -> SettingsResponse:
    with get_db() as conn:
        settings = get_settings_dict(conn)
    return _build_settings_response(settings)


@router.get("/voices")
def list_voices() -> dict[str, Any]:
    return {"voices": VOICE_OPTIONS}


@router.put("", response_model=SettingsResponse)
def update_settings(payload: SettingsUpdate) -> SettingsResponse:
    updates: dict[str, str] = {}
    if payload.llm_base_url is not None:
        updates["llm_base_url"] = payload.llm_base_url.strip()
    if payload.llm_api_key is not None:
        # Ignore masked placeholder if user didn't modify it
        if "••••" not in payload.llm_api_key:
            updates["llm_api_key"] = payload.llm_api_key.strip()
    if payload.llm_model is not None:
        updates["llm_model"] = payload.llm_model.strip()
    if payload.tts_voice is not None:
        updates["tts_voice"] = payload.tts_voice.strip()
    if payload.tts_rate is not None:
        updates["tts_rate"] = str(payload.tts_rate).strip()
    if payload.mock_mode is not None:
        updates["mock_mode"] = "true" if payload.mock_mode else "false"
    if payload.analysis_style is not None:
        updates["analysis_style"] = payload.analysis_style
    if payload.auto_prefetch is not None:
        updates["auto_prefetch"] = "true" if payload.auto_prefetch else "false"

    with get_db() as conn:
        for k, v in updates.items():
            conn.execute(
                "INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)",
                (k, v),
            )
        settings = get_settings_dict(conn)
    return _build_settings_response(settings)


@router.post("/test-llm")
async def test_llm_connection() -> dict[str, Any]:
    with get_db() as conn:
        settings = get_settings_dict(conn)

    base_url = settings.get("llm_base_url", "").strip()
    api_key = settings.get("llm_api_key", "").strip()
    model = settings.get("llm_model", "").strip()
    mock_mode = settings.get("mock_mode", "true").lower() == "true"

    if not api_key and "localhost" not in base_url and "127.0.0.1" not in base_url:
        return {
            "ok": False,
            "mock_mode": mock_mode,
            "message": "尚未填写 LLM API Key。请填写 API Key（若使用本地 Ollama 请填入 http://localhost:11434/v1），或保持「本地演示模式」以免费体验全部界面。",
        }

    try:
        t0 = time.perf_counter()
        completion = await llm_service._create_completion_fast(
            base_url=base_url or "https://api.openai.com/v1",
            api_key=api_key or "ollama-local",
            model=model or "gpt-4o-mini",
            messages=[
                {"role": "system", "content": "Reply with exactly: ReadFlow OK"},
                {"role": "user", "content": "Ping"},
            ],
            temperature=0,
            want_json=False,
            max_tokens=16,
        )
        elapsed = time.perf_counter() - t0
        reply = (completion.choices[0].message.content or "").strip()
        return {
            "ok": True,
            "model": model,
            "reply": reply,
            "message": f"连接成功！模型 {model} 响应正常（耗时 {elapsed:.2f}s，回复：{reply[:40]}）。",
        }
    except Exception as exc:
        return {
            "ok": False,
            "message": f"LLM 连接失败：{type(exc).__name__}: {exc}",
        }


@router.get("/models")
async def list_available_models() -> dict[str, Any]:
    """Fetch available model IDs from the configured OpenAI-compatible endpoint."""
    with get_db() as conn:
        settings = get_settings_dict(conn)

    base_url = settings.get("llm_base_url", "").strip() or "https://api.openai.com/v1"
    api_key = settings.get("llm_api_key", "").strip()
    if not api_key and "localhost" not in base_url and "127.0.0.1" not in base_url:
        raise HTTPException(status_code=400, detail="请先填写并保存 API Key")

    try:
        client = llm_service.get_llm_client(base_url, api_key or "ollama-local")
        resp = await client.models.list()
        ids = [m.id for m in (resp.data or []) if getattr(m, "id", None)]

        def _rank(mid: str) -> tuple[int, str]:
            low = mid.lower()
            if any(k in low for k in ("image", "audio", "realtime", "tts", "asr", "embed", "rerank", "video")):
                return (3, low)
            if any(k in low for k in ("flash", "turbo", "mini", "fast", "highspeed", "ultraspeed")):
                return (0, low)
            if any(k in low for k in ("deepseek", "qwen", "gpt", "gemini", "kimi", "glm")):
                return (1, low)
            return (2, low)

        ids.sort(key=_rank)
        return {"models": ids[:60]}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"拉取模型列表失败：{exc}") from exc


@router.post("/test-tts")
async def test_tts_connection() -> Response:
    import edge_tts

    with get_db() as conn:
        settings = get_settings_dict(conn)
    voice = settings.get("tts_voice", "en-US-AriaNeural") or "en-US-AriaNeural"
    sample_text = "Welcome to ReadFlow. Slow reading builds lasting fluency."

    try:
        communicate = edge_tts.Communicate(sample_text, voice=voice)
        audio_chunks = bytearray()
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio_chunks.extend(chunk["data"])
        if not audio_chunks:
            raise RuntimeError("edge-tts 返回空音频数据")
        return Response(
            content=bytes(audio_chunks),
            media_type="audio/mpeg",
            headers={"X-ReadFlow-Voice": voice},
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"TTS 发音测试失败：{exc}") from exc


@router.get("/backup")
def download_backup() -> JSONResponse:
    data = export_full_database()
    filename = f"readflow-backup-{utc_now_iso()[:10]}.json"
    return JSONResponse(
        content=data,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Content-Type": "application/json; charset=utf-8",
        },
    )


@router.post("/restore")
async def upload_restore_backup(file: UploadFile = File(...)) -> dict[str, Any]:
    raw_bytes = await file.read()
    try:
        payload = json.loads(raw_bytes.decode("utf-8"))
        counts = restore_full_database(payload)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"备份恢复失败：{exc}") from exc
    return {"ok": True, "restored_counts": counts}


def _scan_audio_cache_stats(older_than_days: int = 30) -> dict[str, int]:
    audio_dir = get_audio_dir()
    cutoff = time.time() - older_than_days * 86400
    total_count = 0
    total_bytes = 0
    old_count = 0
    old_bytes = 0
    for f in audio_dir.glob("*.mp3"):
        try:
            st = f.stat()
            total_count += 1
            total_bytes += st.st_size
            if st.st_mtime < cutoff:
                old_count += 1
                old_bytes += st.st_size
        except OSError:
            continue
    return {
        "audio_file_count": total_count,
        "audio_total_bytes": total_bytes,
        "audio_old_count": old_count,
        "audio_old_bytes": old_bytes,
    }


@router.get("/storage")
def get_storage_stats() -> dict[str, Any]:
    """Inspect local audio cache footprint, DB size, and rolling daily auto-backups."""
    audio_stats = _scan_audio_cache_stats(older_than_days=30)
    db_path = get_db_path()
    db_size = db_path.stat().st_size if db_path.is_file() else 0
    backups = list_auto_backups()
    return {
        **audio_stats,
        "db_size_bytes": db_size,
        "backup_dir": str(get_backup_dir()),
        "auto_backups": backups,
    }


@router.post("/audio-cache/cleanup")
def cleanup_audio_cache(payload: AudioCleanupRequest) -> dict[str, Any]:
    """Delete cached MP3 files older than N days (or all when older_than_days=0) without touching study data."""
    audio_dir = get_audio_dir()
    cutoff = time.time() - payload.older_than_days * 86400 if payload.older_than_days > 0 else float("inf")
    deleted_count = 0
    freed_bytes = 0
    deleted_paths: list[str] = []

    for f in audio_dir.glob("*.mp3"):
        try:
            st = f.stat()
            if payload.older_than_days == 0 or st.st_mtime < cutoff:
                size = st.st_size
                f.unlink()
                deleted_count += 1
                freed_bytes += size
                deleted_paths.append(str(f))
        except OSError:
            continue

    if deleted_paths:
        with get_db() as conn:
            for p in deleted_paths:
                conn.execute("UPDATE sentences SET audio_path = NULL WHERE audio_path = ?", (p,))

    remaining = _scan_audio_cache_stats(older_than_days=30)
    return {
        "ok": True,
        "deleted_count": deleted_count,
        "freed_bytes": freed_bytes,
        **remaining,
    }


@router.post("/auto-backups/run")
def run_auto_backup_now() -> dict[str, Any]:
    """Manually trigger today's rolling local backup snapshot immediately."""
    target = ensure_daily_auto_backup(keep_days=7, force=True)
    return {
        "ok": True,
        "filename": target.name if target else "",
        "auto_backups": list_auto_backups(),
    }


_AUTO_BACKUP_RE = re.compile(r"^readflow-auto-\d{4}-\d{2}-\d{2}\.json$")


@router.get("/auto-backups/{filename}")
def download_auto_backup(filename: str) -> FileResponse:
    if not _AUTO_BACKUP_RE.match(filename):
        raise HTTPException(status_code=400, detail="无效的备份文件名")
    target = (get_backup_dir() / filename).resolve()
    if not target.is_file() or not target.is_relative_to(get_backup_dir().resolve()):
        raise HTTPException(status_code=404, detail="备份文件不存在")
    return FileResponse(
        path=str(target),
        media_type="application/json; charset=utf-8",
        filename=filename,
    )
