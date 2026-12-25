"""Vocabulary router: contextual lookup, CRUD, site-wide highlight map, SM-2 review, and Anki CSV export."""
from __future__ import annotations

import asyncio
from collections import OrderedDict
import re
from typing import Any

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response

from app.data_lists.basic_words import lemmatize_word
from app.database import get_db, get_settings_dict, upsert_study_log, utc_now_iso
from app.schemas import VocabCreate, VocabReviewSubmit, VocabUpdate, WordLookupRequest, WordLookupResult
from app.services import llm_service
from app.services.export_service import generate_anki_csv
from app.services.srs_service import calculate_sm2, fetch_free_dictionary

router = APIRouter(prefix="/vocab", tags=["vocab"])

# In-memory LRU cache for instant repeat word lookups (max 500 entries)
_LOOKUP_CACHE: OrderedDict[tuple[str, str, bool, str], WordLookupResult] = OrderedDict()
_LOOKUP_CACHE_MAX = 500


def _cache_put_lookup(key: tuple[str, str, bool, str], value: WordLookupResult) -> None:
    _LOOKUP_CACHE[key] = value
    _LOOKUP_CACHE.move_to_end(key)
    while len(_LOOKUP_CACHE) > _LOOKUP_CACHE_MAX:
        _LOOKUP_CACHE.popitem(last=False)


def _enrich_vocab_row(row: Any, now_iso: str) -> dict[str, Any]:
    d = dict(row)
    d["is_due"] = d["status"] != "mastered" and (d["next_review_at"] or "") <= now_iso
    return d


@router.post("/lookup", response_model=WordLookupResult)
async def lookup_word(payload: WordLookupRequest) -> WordLookupResult:
    normalized = re.sub(r"\s+", " ", payload.word.strip())
    cleaned = re.sub(r"^[^A-Za-z0-9]+|[^A-Za-z0-9-]+$", "", normalized)[:160].strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="请输入有效英文单词或词组")

    is_phrase = " " in cleaned
    lemma = cleaned.lower() if is_phrase else (lemmatize_word(cleaned) or cleaned.lower())
    ctx = (payload.context_sentence or "").strip()

    with get_db() as conn:
        settings = get_settings_dict(conn)

    use_mock = llm_service._should_use_mock(settings)
    model_id = settings.get("llm_model", "")
    cache_key = (cleaned.lower(), ctx[:160], use_mock, model_id)
    cached = _LOOKUP_CACHE.get(cache_key)
    if cached is not None:
        _LOOKUP_CACHE.move_to_end(cache_key)
        return cached

    if use_mock:
        dict_phonetic, dict_pos, dict_meaning = ("", "词组", "") if is_phrase else await fetch_free_dictionary(lemma, timeout=1.5)
        if not is_phrase and not dict_meaning and cleaned.lower() != lemma:
            dict_phonetic, dict_pos, dict_meaning = await fetch_free_dictionary(cleaned.lower(), timeout=1.5)
        res = await llm_service.lookup_word_with_llm(
            settings=settings,
            word=cleaned,
            lemma=lemma,
            context_sentence=ctx,
            dict_phonetic=dict_phonetic,
            dict_meaning=dict_meaning,
        )
        if not res.phonetic and dict_phonetic:
            res.phonetic = dict_phonetic
        if (not res.pos or res.pos == "词项") and dict_pos:
            res.pos = dict_pos
        _cache_put_lookup(cache_key, res)
        return res

    # Real LLM mode: start LLM immediately without blocking on overseas Free Dictionary API!
    dict_task = None if is_phrase else asyncio.create_task(fetch_free_dictionary(lemma, timeout=1.2))
    try:
        res = await llm_service.lookup_word_with_llm(
            settings=settings,
            word=cleaned,
            lemma=lemma,
            context_sentence=ctx,
        )
        if dict_task is not None:
            if dict_task.done():
                dict_phonetic, dict_pos, _ = dict_task.result()
                if not res.phonetic and dict_phonetic:
                    res.phonetic = dict_phonetic
                if (not res.pos or res.pos == "词项") and dict_pos:
                    res.pos = dict_pos
            else:
                dict_task.cancel()
        _cache_put_lookup(cache_key, res)
        return res
    except Exception:
        dict_phonetic, dict_pos, dict_meaning = "", "", ""
        if dict_task is not None:
            try:
                dict_phonetic, dict_pos, dict_meaning = await dict_task
            except Exception:
                pass
        return WordLookupResult(
            word=cleaned,
            lemma=lemma,
            phonetic=dict_phonetic or ("" if is_phrase else f"/{lemma}/"),
            pos=dict_pos or ("词组" if is_phrase else ""),
            meaning_context=dict_meaning or f"离线查词：{cleaned}（请联网或配置 LLM 以获取语境中文精解）",
            meaning_general=dict_meaning or "",
            memory_tip="离线状态下暂无法生成记忆提示，你仍可直接加入生词本并手动补充笔记。",
            example_translation="",
            source="dictionary_fallback" if dict_meaning else "offline_fallback",
        )


@router.get("/highlight-map")
def get_highlight_map() -> dict[str, Any]:
    """Compact map keyed by lowercase word & lemma for fast site-wide highlighting in Reader."""
    now = utc_now_iso()
    with get_db() as conn:
        rows = conn.execute(
            "SELECT id, word, lemma, status, next_review_at FROM vocabulary WHERE status != 'mastered'"
        ).fetchall()

    words_map: dict[str, dict[str, Any]] = {}
    for r in rows:
        info = {
            "id": r["id"],
            "status": r["status"],
            "is_due": (r["next_review_at"] or "") <= now,
        }
        w_key = (r["word"] or "").strip().lower()
        l_key = (r["lemma"] or "").strip().lower()
        if w_key:
            words_map[w_key] = info
        if l_key and " " not in l_key:
            words_map[l_key] = info
    return {"words": words_map}


@router.get("")
def list_vocab(
    status: str | None = Query(default=None),
    article_id: int | None = Query(default=None),
    q: str | None = Query(default=None),
    sort: str = Query(default="newest"),
) -> dict[str, Any]:
    clauses: list[str] = []
    params: list[Any] = []

    if status and status in ("new", "learning", "mastered"):
        clauses.append("v.status = ?")
        params.append(status)
    if article_id is not None:
        clauses.append("v.article_id = ?")
        params.append(article_id)
    if q and q.strip():
        like = f"%{q.strip()}%"
        clauses.append(
            "(v.word LIKE ? OR v.lemma LIKE ? OR v.meaning_context LIKE ? OR v.meaning_general LIKE ?)"
        )
        params.extend([like, like, like, like])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    now = utc_now_iso()

    if sort == "due_first":
        order_sql = (
            "ORDER BY CASE WHEN v.status != 'mastered' AND v.next_review_at <= ? THEN 0 ELSE 1 END ASC, "
            "v.next_review_at ASC, v.id DESC"
        )
        order_params: list[Any] = [now]
    elif sort == "mastery_asc":
        order_sql = "ORDER BY v.interval_days ASC, v.ease_factor ASC, v.id DESC"
        order_params = []
    elif sort == "alpha":
        order_sql = "ORDER BY LOWER(v.word) ASC"
        order_params = []
    else:
        order_sql = "ORDER BY v.created_at DESC, v.id DESC"
        order_params = []

    with get_db() as conn:
        rows = conn.execute(
            f"""
            SELECT v.*, a.title AS article_title
            FROM vocabulary v
            LEFT JOIN articles a ON a.id = v.article_id
            {where_sql}
            {order_sql}
            """,
            params + order_params,
        ).fetchall()
        due_count = conn.execute(
            "SELECT COUNT(*) AS cnt FROM vocabulary WHERE status != 'mastered' AND next_review_at <= ?",
            (now,),
        ).fetchone()["cnt"]

    return {
        "items": [_enrich_vocab_row(r, now) for r in rows],
        "due_count": due_count,
    }


@router.post("")
def create_vocab(payload: VocabCreate) -> dict[str, Any]:
    word = payload.word.strip()
    lemma = (payload.lemma or "").strip().lower()
    if not lemma:
        lemma = word.lower() if " " in word else (lemmatize_word(word) or word.lower())
    now = utc_now_iso()

    with get_db() as conn:
        # Check if same word+article already exists to avoid accidental duplicates
        existing = conn.execute(
            "SELECT id FROM vocabulary WHERE LOWER(word) = LOWER(?) AND (article_id IS ? OR article_id = ?)",
            (word, payload.article_id, payload.article_id),
        ).fetchone()
        if existing:
            conn.execute(
                """
                UPDATE vocabulary
                SET phonetic = COALESCE(NULLIF(?, ''), phonetic),
                    meaning_context = COALESCE(NULLIF(?, ''), meaning_context),
                    meaning_general = COALESCE(NULLIF(?, ''), meaning_general),
                    memory_tip = COALESCE(NULLIF(?, ''), memory_tip)
                WHERE id = ?
                """,
                (
                    payload.phonetic.strip(),
                    payload.meaning_context.strip(),
                    payload.meaning_general.strip(),
                    payload.memory_tip.strip(),
                    existing["id"],
                ),
            )
            vocab_id = existing["id"]
        else:
            cur = conn.execute(
                """
                INSERT INTO vocabulary (
                    word, lemma, phonetic, meaning_context, meaning_general, memory_tip,
                    example_sentence, example_translation, article_id, sentence_id,
                    status, ease_factor, interval_days, repetitions, next_review_at, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', 2.5, 0, 0, ?, ?)
                """,
                (
                    word,
                    lemma,
                    payload.phonetic.strip(),
                    payload.meaning_context.strip(),
                    payload.meaning_general.strip(),
                    payload.memory_tip.strip(),
                    payload.example_sentence.strip(),
                    payload.example_translation.strip(),
                    payload.article_id,
                    payload.sentence_id,
                    now,
                    now,
                ),
            )
            vocab_id = cur.lastrowid

        row = conn.execute(
            """
            SELECT v.*, a.title AS article_title
            FROM vocabulary v
            LEFT JOIN articles a ON a.id = v.article_id
            WHERE v.id = ?
            """,
            (vocab_id,),
        ).fetchone()

    return {"item": _enrich_vocab_row(row, now)}


@router.patch("/{vocab_id}")
def update_vocab(vocab_id: int, payload: VocabUpdate) -> dict[str, Any]:
    now = utc_now_iso()
    with get_db() as conn:
        existing = conn.execute("SELECT * FROM vocabulary WHERE id = ?", (vocab_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="生词记录不存在")

        updates: list[str] = []
        params: list[Any] = []
        for field in ("phonetic", "meaning_context", "meaning_general", "memory_tip", "status"):
            val = getattr(payload, field)
            if val is not None:
                updates.append(f"{field} = ?")
                params.append(val.strip() if isinstance(val, str) else val)

        if updates:
            params.append(vocab_id)
            conn.execute(f"UPDATE vocabulary SET {', '.join(updates)} WHERE id = ?", params)

        row = conn.execute(
            """
            SELECT v.*, a.title AS article_title
            FROM vocabulary v
            LEFT JOIN articles a ON a.id = v.article_id
            WHERE v.id = ?
            """,
            (vocab_id,),
        ).fetchone()

    return {"item": _enrich_vocab_row(row, now)}


@router.delete("/{vocab_id}")
def delete_vocab(vocab_id: int) -> dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM vocabulary WHERE id = ?", (vocab_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="生词记录不存在")
    return {"ok": True}


@router.get("/review-queue")
def get_review_queue(include_ahead: bool = Query(default=False)) -> dict[str, Any]:
    now = utc_now_iso()
    with get_db() as conn:
        total_due = conn.execute(
            "SELECT COUNT(*) AS cnt FROM vocabulary WHERE status != 'mastered' AND next_review_at <= ?",
            (now,),
        ).fetchone()["cnt"]

        if include_ahead:
            rows = conn.execute(
                """
                SELECT v.*, a.title AS article_title
                FROM vocabulary v
                LEFT JOIN articles a ON a.id = v.article_id
                WHERE v.status != 'mastered'
                ORDER BY v.next_review_at ASC
                LIMIT 50
                """
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT v.*, a.title AS article_title
                FROM vocabulary v
                LEFT JOIN articles a ON a.id = v.article_id
                WHERE v.status != 'mastered' AND v.next_review_at <= ?
                ORDER BY v.next_review_at ASC
                LIMIT 50
                """,
                (now,),
            ).fetchall()

    return {
        "items": [_enrich_vocab_row(r, now) for r in rows],
        "total_due": total_due,
    }


@router.post("/{vocab_id}/review")
def submit_vocab_review(vocab_id: int, payload: VocabReviewSubmit) -> dict[str, Any]:
    now = utc_now_iso()
    with get_db() as conn:
        existing = conn.execute("SELECT * FROM vocabulary WHERE id = ?", (vocab_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="生词记录不存在")

        sm2 = calculate_sm2(
            ease_factor=existing["ease_factor"],
            interval_days=existing["interval_days"],
            repetitions=existing["repetitions"],
            rating=payload.rating,
        )
        conn.execute(
            """
            UPDATE vocabulary
            SET ease_factor = ?, interval_days = ?, repetitions = ?, next_review_at = ?, status = ?
            WHERE id = ?
            """,
            (
                sm2.ease_factor,
                sm2.interval_days,
                sm2.repetitions,
                sm2.next_review_at,
                sm2.status,
                vocab_id,
            ),
        )
        upsert_study_log(conn, vocab_reviewed=1)

        row = conn.execute(
            """
            SELECT v.*, a.title AS article_title
            FROM vocabulary v
            LEFT JOIN articles a ON a.id = v.article_id
            WHERE v.id = ?
            """,
            (vocab_id,),
        ).fetchone()

    return {"item": _enrich_vocab_row(row, now)}


@router.get("/export/anki")
def export_anki_csv_endpoint() -> Response:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT v.*, a.title AS article_title
            FROM vocabulary v
            LEFT JOIN articles a ON a.id = v.article_id
            ORDER BY v.created_at DESC
            """
        ).fetchall()

    csv_bytes = generate_anki_csv([dict(r) for r in rows])
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="readflow-anki-vocab.csv"'},
    )
