"""RSS Feeds router: manage subscriptions, refresh latest entries with difficulty/word-count profiling, and import."""
from __future__ import annotations

import asyncio
import sqlite3
from typing import Any

from fastapi import APIRouter, HTTPException

from app.database import get_db, utc_now_iso
from app.schemas import FeedCreate, FeedEntryImport, FeedProfileBatchRequest
from app.services.importer import (
    fetch_and_extract_url,
    fetch_rss_entries,
    get_cached_extracted_article,
)
from app.services.text_processor import assess_difficulty, split_article_into_sentences

router = APIRouter(prefix="/feeds", tags=["feeds"])


def _load_mastered_and_imported() -> tuple[list[str], dict[str, dict[str, Any]]]:
    with get_db() as conn:
        mastered = [
            r["lemma"]
            for r in conn.execute("SELECT lemma FROM vocabulary WHERE status = 'mastered'").fetchall()
        ]
        imported_by_url: dict[str, dict[str, Any]] = {}
        for r in conn.execute(
            "SELECT id, source_url, word_count, unknown_ratio, difficulty_level FROM articles WHERE source_url != ''"
        ).fetchall():
            imported_by_url[r["source_url"].strip()] = dict(r)
    return mastered, imported_by_url


def _difficulty_label_for(level: str) -> str:
    return {"beginner": "入门", "intermediate": "进阶", "challenge": "挑战"}.get(level, "进阶")


def _attach_initial_profiles(
    entries: list[dict[str, Any]],
    mastered: list[str],
    imported_by_url: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    """Compute instant word_count & difficulty from embedded RSS full-text, local DB, or extraction cache."""
    enriched: list[dict[str, Any]] = []
    for raw in entries:
        item = {k: v for k, v in raw.items() if not k.startswith("_")}
        embedded_text = raw.get("_embedded_text", "") or ""
        url = (item.get("url") or "").strip()

        imported = imported_by_url.get(url)
        if imported is not None:
            wc = int(imported["word_count"] or 0)
            lvl = imported["difficulty_level"] or "intermediate"
            item.update(
                {
                    "word_count": wc,
                    "estimated_minutes": max(1, (wc + 79) // 80) if wc > 0 else 1,
                    "unknown_ratio": float(imported["unknown_ratio"] or 0.0),
                    "difficulty_level": lvl,
                    "difficulty_label": _difficulty_label_for(lvl),
                    "profile_source": "full",
                    "imported_article_id": imported["id"],
                }
            )
            enriched.append(item)
            continue

        item["imported_article_id"] = None

        cached_art = get_cached_extracted_article(url)
        if cached_art is not None and cached_art.content:
            profile = assess_difficulty(cached_art.content, mastered)
            item.update(
                {
                    "word_count": profile.word_count,
                    "estimated_minutes": profile.estimated_minutes,
                    "unknown_ratio": profile.unknown_ratio,
                    "difficulty_level": profile.difficulty_level,
                    "difficulty_label": profile.difficulty_label,
                    "profile_source": "full",
                }
            )
            enriched.append(item)
            continue

        # Many RSS feeds (e.g., The Conversation, MIT News) already include full text in XML
        if embedded_text:
            profile = assess_difficulty(embedded_text, mastered)
            if profile.word_count >= 120:
                item.update(
                    {
                        "word_count": profile.word_count,
                        "estimated_minutes": profile.estimated_minutes,
                        "unknown_ratio": profile.unknown_ratio,
                        "difficulty_level": profile.difficulty_level,
                        "difficulty_label": profile.difficulty_label,
                        "profile_source": "full",
                    }
                )
                enriched.append(item)
                continue

        # Summary-only feed: mark pending so frontend progressively fetches exact word count & difficulty
        item.update(
            {
                "word_count": None,
                "estimated_minutes": None,
                "unknown_ratio": None,
                "difficulty_level": None,
                "difficulty_label": None,
                "profile_source": "pending",
            }
        )
        enriched.append(item)
    return enriched


@router.get("")
def list_feeds() -> dict[str, Any]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT id, name, url, category, last_fetched_at FROM rss_feeds ORDER BY id ASC"
        ).fetchall()
    return {"feeds": [dict(r) for r in rows]}


@router.post("")
def create_feed(payload: FeedCreate) -> dict[str, Any]:
    url = payload.url.strip()
    if not url.startswith(("http://", "https://")):
        url = "https://" + url
    try:
        with get_db() as conn:
            cur = conn.execute(
                "INSERT INTO rss_feeds (name, url, category) VALUES (?, ?, ?)",
                (payload.name.strip(), url, payload.category.strip() or "综合外刊"),
            )
            feed_id = cur.lastrowid
            row = conn.execute("SELECT * FROM rss_feeds WHERE id = ?", (feed_id,)).fetchone()
        return {"feed": dict(row)}
    except sqlite3.IntegrityError as exc:
        raise HTTPException(status_code=409, detail="该 RSS 订阅源已存在") from exc


@router.delete("/{feed_id}")
def delete_feed(feed_id: int) -> dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM rss_feeds WHERE id = ?", (feed_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="订阅源不存在")
    return {"ok": True}


@router.post("/{feed_id}/refresh")
async def refresh_single_feed(feed_id: int) -> dict[str, Any]:
    with get_db() as conn:
        feed = conn.execute("SELECT * FROM rss_feeds WHERE id = ?", (feed_id,)).fetchone()
    if not feed:
        raise HTTPException(status_code=404, detail="订阅源不存在")

    try:
        entries = await fetch_rss_entries(feed["url"], feed["name"])
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"拉取订阅失败（{feed['name']}）：{exc}") from exc

    now = utc_now_iso()
    with get_db() as conn:
        conn.execute("UPDATE rss_feeds SET last_fetched_at = ? WHERE id = ?", (now, feed_id))

    mastered, imported_by_url = _load_mastered_and_imported()
    enriched = _attach_initial_profiles(entries, mastered, imported_by_url)
    return {"feed_id": feed_id, "feed_name": feed["name"], "fetched_at": now, "entries": enriched}


@router.post("/refresh-all")
async def refresh_all_feeds() -> dict[str, Any]:
    with get_db() as conn:
        feeds = [dict(r) for r in conn.execute("SELECT * FROM rss_feeds ORDER BY id ASC").fetchall()]

    all_entries: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []
    now = utc_now_iso()

    async def _fetch_one(feed: dict[str, Any]) -> tuple[dict[str, Any], list[dict[str, Any]] | None, str | None]:
        try:
            entries = await fetch_rss_entries(feed["url"], feed["name"], limit=8)
            for item in entries:
                item["feed_id"] = feed["id"]
                item["category"] = feed["category"]
            return feed, entries, None
        except Exception as exc:
            return feed, None, str(exc)

    results = await asyncio.gather(*(_fetch_one(f) for f in feeds))
    ok_ids: list[int] = []
    for feed, entries, err in results:
        if err is not None:
            errors.append({"feed_name": feed["name"], "error": err})
        elif entries is not None:
            all_entries.extend(entries)
            ok_ids.append(feed["id"])

    if ok_ids:
        with get_db() as conn:
            for fid in ok_ids:
                conn.execute("UPDATE rss_feeds SET last_fetched_at = ? WHERE id = ?", (now, fid))

    mastered, imported_by_url = _load_mastered_and_imported()
    enriched = _attach_initial_profiles(all_entries, mastered, imported_by_url)
    return {"entries": enriched, "errors": errors, "fetched_at": now}


@router.post("/profile-entries")
async def profile_feed_entries(payload: FeedProfileBatchRequest) -> dict[str, Any]:
    """Concurrently fetch & compute exact word_count + i+1 difficulty for summary-only RSS entries."""
    mastered, imported_by_url = _load_mastered_and_imported()
    sem = asyncio.Semaphore(6)
    profiles: dict[str, dict[str, Any]] = {}

    async def _worker(item: Any) -> None:
        url = item.url.strip()
        imported = imported_by_url.get(url)
        if imported is not None:
            wc = int(imported["word_count"] or 0)
            lvl = imported["difficulty_level"] or "intermediate"
            profiles[url] = {
                "word_count": wc,
                "estimated_minutes": max(1, (wc + 79) // 80) if wc > 0 else 1,
                "unknown_ratio": float(imported["unknown_ratio"] or 0.0),
                "difficulty_level": lvl,
                "difficulty_label": _difficulty_label_for(lvl),
                "profile_source": "full",
                "imported_article_id": imported["id"],
            }
            return

        async with sem:
            try:
                extracted = await fetch_and_extract_url(
                    url,
                    fallback_title=item.title or None,
                    fallback_source=item.source_name or None,
                    timeout=10.0,
                    use_cache=True,
                )
                prof = assess_difficulty(extracted.content, mastered)
                profiles[url] = {
                    "word_count": prof.word_count,
                    "estimated_minutes": prof.estimated_minutes,
                    "unknown_ratio": prof.unknown_ratio,
                    "difficulty_level": prof.difficulty_level,
                    "difficulty_label": prof.difficulty_label,
                    "profile_source": "full",
                    "imported_article_id": None,
                }
            except Exception:
                # Fallback to summary-based rough estimate if site blocks direct fetch
                fallback_text = f"{item.title} {item.summary}".strip()
                prof = assess_difficulty(fallback_text, mastered)
                profiles[url] = {
                    "word_count": None,
                    "estimated_minutes": None,
                    "unknown_ratio": prof.unknown_ratio,
                    "difficulty_level": prof.difficulty_level,
                    "difficulty_label": prof.difficulty_label,
                    "profile_source": "summary",
                    "imported_article_id": None,
                }

    await asyncio.gather(*(_worker(it) for it in payload.items))
    return {"profiles": profiles}


@router.post("/import-entry")
async def import_feed_entry(payload: FeedEntryImport) -> dict[str, Any]:
    """Import an RSS item directly into the articles library for intensive reading."""
    content = ""
    title = payload.title.strip()
    source_name = payload.source_name.strip() or "RSS 订阅"
    source_url = payload.url.strip()

    try:
        extracted = await fetch_and_extract_url(
            source_url, fallback_title=title, fallback_source=source_name
        )
        title = extracted.title or title
        content = extracted.content
    except Exception as exc:
        if payload.summary and len(payload.summary.strip()) >= 80:
            content = payload.summary.strip()
        else:
            raise HTTPException(
                status_code=422,
                detail=f"抓取原文正文失败：{exc}",
            ) from exc

    with get_db() as conn:
        mastered_rows = conn.execute(
            "SELECT lemma FROM vocabulary WHERE status = 'mastered'"
        ).fetchall()
        mastered = [r["lemma"] for r in mastered_rows]
        profile = assess_difficulty(content, mastered)
        now = utc_now_iso()

        cur = conn.execute(
            """
            INSERT INTO articles (
                title, source_name, source_url, content_raw,
                word_count, unknown_ratio, difficulty_level,
                status, is_favorite, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'unread', 0, ?, ?)
            """,
            (
                title,
                source_name,
                source_url,
                content,
                profile.word_count,
                profile.unknown_ratio,
                profile.difficulty_level,
                now,
                now,
            ),
        )
        article_id = cur.lastrowid
        sents = split_article_into_sentences(content)
        conn.executemany(
            """
            INSERT INTO sentences (article_id, paragraph_index, sentence_index, text, block_type)
            VALUES (?, ?, ?, ?, ?)
            """,
            [(article_id, s.paragraph_index, s.sentence_index, s.text, s.block_type) for s in sents],
        )
        row = conn.execute("SELECT * FROM articles WHERE id = ?", (article_id,)).fetchone()

    article_dict = dict(row)
    article_dict["estimated_minutes"] = profile.estimated_minutes
    return {"article": article_dict}
