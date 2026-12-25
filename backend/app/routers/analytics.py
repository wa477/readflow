"""Analytics router: focus session logging, 90-day GitHub-style heatmap, streak, and growth metrics."""
from __future__ import annotations

import math
from datetime import date, timedelta
from typing import Any

from fastapi import APIRouter

from app.database import get_db, upsert_study_log, utc_now_iso
from app.schemas import FocusLogRequest

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.post("/focus")
def log_focus_session(payload: FocusLogRequest) -> dict[str, Any]:
    with get_db() as conn:
        upsert_study_log(conn, focus_minutes=payload.minutes)
    return {"ok": True, "minutes_logged": payload.minutes}


@router.get("/dashboard")
def get_dashboard_analytics() -> dict[str, Any]:
    today = date.today()
    now_iso = utc_now_iso()

    with get_db() as conn:
        due_vocab_count = conn.execute(
            "SELECT COUNT(*) AS cnt FROM vocabulary WHERE status != 'mastered' AND next_review_at <= ?",
            (now_iso,),
        ).fetchone()["cnt"]

        vocab_total = conn.execute("SELECT COUNT(*) AS cnt FROM vocabulary").fetchone()["cnt"]
        vocab_mastered = conn.execute(
            "SELECT COUNT(*) AS cnt FROM vocabulary WHERE status = 'mastered'"
        ).fetchone()["cnt"]

        total_articles = conn.execute("SELECT COUNT(*) AS cnt FROM articles").fetchone()["cnt"]
        finished_articles = conn.execute(
            "SELECT COUNT(*) AS cnt FROM articles WHERE status = 'finished'"
        ).fetchone()["cnt"]

        sums = conn.execute(
            """
            SELECT
                COALESCE(SUM(focus_minutes), 0) AS total_focus,
                COALESCE(SUM(words_read), 0) AS total_words,
                COALESCE(SUM(sentences_analyzed), 0) AS total_sentences
            FROM study_logs
            """
        ).fetchone()

        # Also count finished articles' words if greater than logged words_read
        finished_words = conn.execute(
            "SELECT COALESCE(SUM(word_count), 0) AS w FROM articles WHERE status = 'finished'"
        ).fetchone()["w"]

        recent_row = conn.execute(
            """
            SELECT * FROM articles
            ORDER BY CASE status WHEN 'reading' THEN 0 WHEN 'unread' THEN 1 ELSE 2 END, updated_at DESC
            LIMIT 1
            """
        ).fetchone()

        log_rows = conn.execute(
            "SELECT log_date, focus_minutes, words_read, sentences_analyzed, vocab_reviewed FROM study_logs ORDER BY log_date ASC"
        ).fetchall()

    log_map: dict[str, dict[str, int]] = {
        r["log_date"]: {
            "focus_minutes": int(r["focus_minutes"] or 0),
            "words_read": int(r["words_read"] or 0),
            "sentences_analyzed": int(r["sentences_analyzed"] or 0),
            "vocab_reviewed": int(r["vocab_reviewed"] or 0),
        }
        for r in log_rows
    }

    def _activity_score(entry: dict[str, int] | None) -> int:
        if not entry:
            return 0
        return (
            entry["focus_minutes"] * 2
            + entry["sentences_analyzed"] * 3
            + entry["vocab_reviewed"] * 2
            + (entry["words_read"] // 100)
        )

    # Calculate consecutive active streak ending today (or yesterday if today hasn't started yet)
    streak = 0
    cursor = today
    if _activity_score(log_map.get(cursor.isoformat())) == 0:
        cursor = today - timedelta(days=1)
    while _activity_score(log_map.get(cursor.isoformat())) > 0:
        streak += 1
        cursor -= timedelta(days=1)

    # Build 90-day heatmap (oldest -> today)
    heatmap: list[dict[str, Any]] = []
    for offset in range(89, -1, -1):
        d = today - timedelta(days=offset)
        ds = d.isoformat()
        entry = log_map.get(ds) or {
            "focus_minutes": 0,
            "words_read": 0,
            "sentences_analyzed": 0,
            "vocab_reviewed": 0,
        }
        heatmap.append(
            {
                "date": ds,
                "score": _activity_score(entry),
                **entry,
            }
        )

    # Build 14-day trend for Recharts
    trend = [
        {
            "date": h["date"],
            "label": h["date"][5:],
            "focus_minutes": h["focus_minutes"],
            "sentences_analyzed": h["sentences_analyzed"],
            "vocab_reviewed": h["vocab_reviewed"],
        }
        for h in heatmap[-14:]
    ]

    recent_article = None
    if recent_row:
        ra = dict(recent_row)
        ra["is_favorite"] = bool(ra.get("is_favorite", 0))
        ra["estimated_minutes"] = max(1, math.ceil((ra.get("word_count") or 0) / 80))
        ra["has_outline"] = bool(ra.get("outline_json"))
        ra["has_quiz"] = bool(ra.get("quiz_json"))
        ra.pop("content_raw", None)
        ra.pop("outline_json", None)
        ra.pop("quiz_json", None)
        recent_article = ra

    mastery_rate = round((vocab_mastered / vocab_total) * 100) if vocab_total > 0 else 0

    return {
        "due_vocab_count": due_vocab_count,
        "streak_days": streak,
        "total_articles": total_articles,
        "finished_articles": finished_articles,
        "total_words_read": max(int(sums["total_words"]), int(finished_words)),
        "total_focus_minutes": int(sums["total_focus"]),
        "total_sentences_analyzed": int(sums["total_sentences"]),
        "vocab_total": vocab_total,
        "vocab_mastered": vocab_mastered,
        "vocab_mastery_rate": mastery_rate,
        "recent_article": recent_article,
        "heatmap": heatmap,
        "trend": trend,
    }
