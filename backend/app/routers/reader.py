"""Reader router (V2): context-aware deep sentence analysis, batch pre-cache, in-sentence Q&A, outline/quiz, highlights, output coach."""
from __future__ import annotations

import asyncio
import json
from collections import defaultdict
from typing import Any

from fastapi import APIRouter, HTTPException, Query

from app.database import get_db, get_settings_dict, upsert_study_log, utc_now_iso
from app.schemas import (
    AnalysisStyleType,
    BatchAnalyzeRequest,
    HighlightCreate,
    HighlightUpdate,
    OutputSubmitRequest,
    SentenceQARequest,
)
from app.services import llm_service

router = APIRouter(prefix="/reader", tags=["reader"])

# Deduplicate concurrent analyses of the same sentence (e.g., background prefetch + user click)
_INFLIGHT_ANALYSES: dict[int, asyncio.Task[dict[str, Any]]] = {}


def _get_surrounding_sentences(conn: Any, article_id: int, sentence_index: int) -> tuple[str, str]:
    prev_row = conn.execute(
        "SELECT text FROM sentences WHERE article_id = ? AND sentence_index = ?",
        (article_id, sentence_index - 1),
    ).fetchone()
    next_row = conn.execute(
        "SELECT text FROM sentences WHERE article_id = ? AND sentence_index = ?",
        (article_id, sentence_index + 1),
    ).fetchone()
    return (prev_row["text"] if prev_row else ""), (next_row["text"] if next_row else "")


async def _run_and_persist_sentence_analysis(
    *,
    sentence_id: int,
    sentence_text: str,
    article_title: str,
    prev_text: str,
    next_text: str,
    settings: dict[str, str],
) -> dict[str, Any]:
    result = await llm_service.analyze_sentence(
        settings=settings,
        sentence_text=sentence_text,
        article_title=article_title,
        prev_sentence=prev_text,
        next_sentence=next_text,
    )
    analysis_dict = result.model_dump()
    with get_db() as conn:
        conn.execute(
            "UPDATE sentences SET analysis_json = ? WHERE id = ?",
            (json.dumps(analysis_dict, ensure_ascii=False), sentence_id),
        )
        upsert_study_log(conn, sentences_analyzed=1)
    return analysis_dict


@router.post("/sentences/{sentence_id}/analyze")
async def analyze_sentence_endpoint(
    sentence_id: int,
    force: bool = Query(default=False),
    style: AnalysisStyleType | None = Query(default=None),
) -> dict[str, Any]:
    with get_db() as conn:
        row = conn.execute(
            """
            SELECT s.id, s.article_id, s.sentence_index, s.text, s.analysis_json, a.title AS article_title
            FROM sentences s
            JOIN articles a ON a.id = s.article_id
            WHERE s.id = ?
            """,
            (sentence_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="句子不存在")

        if row["analysis_json"] and not force:
            return {
                "sentence_id": sentence_id,
                "cached": True,
                "analysis": json.loads(row["analysis_json"]),
            }
        prev_text, next_text = _get_surrounding_sentences(conn, row["article_id"], row["sentence_index"])
        settings = get_settings_dict(conn)
        if style is not None:
            settings = dict(settings, analysis_style=style)

    # If a prefetch or another tab is already analyzing this sentence, await it instead of calling LLM twice
    existing_task = _INFLIGHT_ANALYSES.get(sentence_id) if not force else None
    if existing_task is not None and not existing_task.done():
        try:
            analysis_dict = await existing_task
            return {
                "sentence_id": sentence_id,
                "cached": False,
                "analysis": analysis_dict,
            }
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"AI 单句精解失败：{exc}") from exc

    task = asyncio.create_task(
        _run_and_persist_sentence_analysis(
            sentence_id=sentence_id,
            sentence_text=row["text"],
            article_title=row["article_title"],
            prev_text=prev_text,
            next_text=next_text,
            settings=settings,
        )
    )
    _INFLIGHT_ANALYSES[sentence_id] = task
    try:
        analysis_dict = await task
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"AI 单句精解失败：{exc}") from exc
    finally:
        if _INFLIGHT_ANALYSES.get(sentence_id) is task:
            _INFLIGHT_ANALYSES.pop(sentence_id, None)

    return {
        "sentence_id": sentence_id,
        "cached": False,
        "analysis": analysis_dict,
    }


@router.post("/articles/{article_id}/batch-analyze")
async def batch_analyze_article(
    article_id: int,
    payload: BatchAnalyzeRequest,
) -> dict[str, Any]:
    """Pre-analyze and cache multiple sentences (either top hardest or all uncached) with bounded concurrency."""
    with get_db() as conn:
        article = conn.execute("SELECT id, title FROM articles WHERE id = ?", (article_id,)).fetchone()
        if not article:
            raise HTTPException(status_code=404, detail="文章不存在")
        all_sents = [
            dict(r)
            for r in conn.execute(
                """
                SELECT id, sentence_index, text, block_type, analysis_json
                FROM sentences
                WHERE article_id = ?
                ORDER BY sentence_index ASC
                """,
                (article_id,),
            ).fetchall()
        ]
        settings = get_settings_dict(conn)

    by_index = {s["sentence_index"]: s["text"] for s in all_sents}
    uncached = [
        s
        for s in all_sents
        if not s["analysis_json"] and s.get("block_type", "paragraph") != "heading"
    ]

    if payload.mode == "hard":
        targets = sorted(uncached, key=lambda s: len(s["text"].split()), reverse=True)[: payload.limit]
    else:
        targets = uncached[: payload.limit]

    if not targets:
        return {"analyzed_count": 0, "results": {}}

    sem = asyncio.Semaphore(6)
    results: dict[int, dict[str, Any]] = {}
    errors = 0

    async def _worker(sent: dict[str, Any]) -> None:
        nonlocal errors
        sid = sent["id"]
        async with sem:
            try:
                existing = _INFLIGHT_ANALYSES.get(sid)
                if existing is not None and not existing.done():
                    results[sid] = await existing
                    return
                res = await llm_service.analyze_sentence(
                    settings=settings,
                    sentence_text=sent["text"],
                    article_title=article["title"],
                    prev_sentence=by_index.get(sent["sentence_index"] - 1, ""),
                    next_sentence=by_index.get(sent["sentence_index"] + 1, ""),
                )
                results[sid] = res.model_dump()
            except Exception:
                errors += 1

    await asyncio.gather(*(_worker(s) for s in targets))

    if results:
        with get_db() as conn:
            for sid, analysis_dict in results.items():
                conn.execute(
                    "UPDATE sentences SET analysis_json = ? WHERE id = ?",
                    (json.dumps(analysis_dict, ensure_ascii=False), sid),
                )
            upsert_study_log(conn, sentences_analyzed=len(results))

    return {
        "analyzed_count": len(results),
        "failed_count": errors,
        "results": {str(k): v for k, v in results.items()},
    }


# ---------- In-Sentence Follow-up AI Q&A ----------

@router.get("/sentences/{sentence_id}/qa")
def list_sentence_qa(sentence_id: int) -> dict[str, Any]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT id, sentence_id, question, answer, created_at FROM sentence_qa WHERE sentence_id = ? ORDER BY id ASC",
            (sentence_id,),
        ).fetchall()
    return {"items": [dict(r) for r in rows]}


@router.post("/sentences/{sentence_id}/qa")
async def ask_sentence_qa(sentence_id: int, payload: SentenceQARequest) -> dict[str, Any]:
    with get_db() as conn:
        row = conn.execute(
            """
            SELECT s.id, s.article_id, s.sentence_index, s.text, s.analysis_json, a.title AS article_title
            FROM sentences s
            JOIN articles a ON a.id = s.article_id
            WHERE s.id = ?
            """,
            (sentence_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="句子不存在")
        prev_text, _ = _get_surrounding_sentences(conn, row["article_id"], row["sentence_index"])
        history = [
            dict(r)
            for r in conn.execute(
                "SELECT question, answer FROM sentence_qa WHERE sentence_id = ? ORDER BY id ASC",
                (sentence_id,),
            ).fetchall()
        ]
        settings = get_settings_dict(conn)

    analysis_summary = ""
    if row["analysis_json"]:
        try:
            a_obj = json.loads(row["analysis_json"])
            analysis_summary = f"{a_obj.get('idiomatic_translation', '')} | {a_obj.get('backbone_summary', '')}"
        except Exception:
            pass

    try:
        answer = await llm_service.answer_sentence_question(
            settings=settings,
            article_title=row["article_title"],
            sentence_text=row["text"],
            prev_sentence=prev_text,
            analysis_summary=analysis_summary,
            question=payload.question.strip(),
            history=history,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"AI 追问解答失败：{exc}") from exc

    now = utc_now_iso()
    with get_db() as conn:
        cur = conn.execute(
            "INSERT INTO sentence_qa (sentence_id, question, answer, created_at) VALUES (?, ?, ?, ?)",
            (sentence_id, payload.question.strip(), answer, now),
        )
        saved = conn.execute("SELECT * FROM sentence_qa WHERE id = ?", (cur.lastrowid,)).fetchone()

    return {"item": dict(saved)}


@router.delete("/qa/{qa_id}")
def delete_sentence_qa(qa_id: int) -> dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM sentence_qa WHERE id = ?", (qa_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="追问记录不存在")
    return {"ok": True}


# ---------- Article Outline & Exam Quiz ----------

@router.post("/articles/{article_id}/outline")
async def generate_outline_endpoint(
    article_id: int,
    force: bool = Query(default=False),
) -> dict[str, Any]:
    with get_db() as conn:
        article = conn.execute("SELECT * FROM articles WHERE id = ?", (article_id,)).fetchone()
        if not article:
            raise HTTPException(status_code=404, detail="文章不存在")
        if article["outline_json"] and not force:
            return {
                "article_id": article_id,
                "cached": True,
                "outline": json.loads(article["outline_json"]),
            }
        sent_rows = [
            dict(r)
            for r in conn.execute(
                "SELECT paragraph_index, sentence_index, text, block_type FROM sentences WHERE article_id = ? ORDER BY sentence_index ASC",
                (article_id,),
            ).fetchall()
        ]
        settings = get_settings_dict(conn)

    grouped: dict[int, list[str]] = defaultdict(list)
    for s in sent_rows:
        grouped[s["paragraph_index"]].append(s["text"])
    paragraphs = [(p_idx, " ".join(txts)) for p_idx, txts in sorted(grouped.items())]

    try:
        result = await llm_service.generate_article_outline(
            settings, article["title"], paragraphs, sent_rows
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"生成文章逻辑大纲失败：{exc}") from exc

    outline_dict = result.model_dump()
    with get_db() as conn:
        conn.execute(
            "UPDATE articles SET outline_json = ?, updated_at = ? WHERE id = ?",
            (json.dumps(outline_dict, ensure_ascii=False), utc_now_iso(), article_id),
        )

    return {"article_id": article_id, "cached": False, "outline": outline_dict}


@router.post("/articles/{article_id}/quiz")
async def generate_quiz_endpoint(
    article_id: int,
    force: bool = Query(default=False),
    count: int = Query(default=3, ge=3, le=5),
) -> dict[str, Any]:
    with get_db() as conn:
        article = conn.execute("SELECT * FROM articles WHERE id = ?", (article_id,)).fetchone()
        if not article:
            raise HTTPException(status_code=404, detail="文章不存在")
        if article["quiz_json"] and not force:
            cached_quiz = json.loads(article["quiz_json"])
            if len(cached_quiz.get("questions", [])) == count:
                return {
                    "article_id": article_id,
                    "cached": True,
                    "quiz": cached_quiz,
                }
        sent_rows = [
            dict(r)
            for r in conn.execute(
                "SELECT sentence_index, text, block_type FROM sentences WHERE article_id = ? ORDER BY sentence_index ASC",
                (article_id,),
            ).fetchall()
        ]
        settings = get_settings_dict(conn)

    try:
        result = await llm_service.generate_article_quiz(
            settings, article["title"], sent_rows, question_count=count
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"生成阅读理解题失败：{exc}") from exc

    quiz_dict = result.model_dump()
    with get_db() as conn:
        conn.execute(
            "UPDATE articles SET quiz_json = ?, updated_at = ? WHERE id = ?",
            (json.dumps(quiz_dict, ensure_ascii=False), utc_now_iso(), article_id),
        )

    return {"article_id": article_id, "cached": False, "quiz": quiz_dict}


# ---------- Highlights & Notes ----------

@router.post("/articles/{article_id}/highlights")
def create_highlight(article_id: int, payload: HighlightCreate) -> dict[str, Any]:
    now = utc_now_iso()
    with get_db() as conn:
        sent = conn.execute(
            "SELECT id FROM sentences WHERE id = ? AND article_id = ?",
            (payload.sentence_id, article_id),
        ).fetchone()
        if not sent:
            raise HTTPException(status_code=404, detail="关联句子不存在")

        cur = conn.execute(
            """
            INSERT INTO highlights_notes (article_id, sentence_id, selected_text, color, note, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                article_id,
                payload.sentence_id,
                payload.selected_text.strip(),
                payload.color,
                payload.note.strip(),
                now,
            ),
        )
        row = conn.execute("SELECT * FROM highlights_notes WHERE id = ?", (cur.lastrowid,)).fetchone()
    return {"highlight": dict(row)}


@router.patch("/highlights/{highlight_id}")
def update_highlight(highlight_id: int, payload: HighlightUpdate) -> dict[str, Any]:
    with get_db() as conn:
        existing = conn.execute("SELECT * FROM highlights_notes WHERE id = ?", (highlight_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="高亮批注不存在")
        color = payload.color if payload.color is not None else existing["color"]
        note = payload.note.strip() if payload.note is not None else existing["note"]
        conn.execute(
            "UPDATE highlights_notes SET color = ?, note = ? WHERE id = ?",
            (color, note, highlight_id),
        )
        row = conn.execute("SELECT * FROM highlights_notes WHERE id = ?", (highlight_id,)).fetchone()
    return {"highlight": dict(row)}


@router.delete("/highlights/{highlight_id}")
def delete_highlight(highlight_id: int) -> dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM highlights_notes WHERE id = ?", (highlight_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="高亮批注不存在")
    return {"ok": True}


# ---------- Active Output Coach ----------

@router.post("/articles/{article_id}/output/prompts")
async def generate_output_prompts_endpoint(article_id: int) -> dict[str, Any]:
    with get_db() as conn:
        article = conn.execute("SELECT * FROM articles WHERE id = ?", (article_id,)).fetchone()
        if not article:
            raise HTTPException(status_code=404, detail="文章不存在")
        settings = get_settings_dict(conn)

    try:
        result = await llm_service.generate_output_prompts(settings, article["title"], article["content_raw"])
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"生成讨论话题失败：{exc}") from exc

    return result.model_dump()


@router.post("/articles/{article_id}/output/evaluate")
async def evaluate_output_endpoint(article_id: int, payload: OutputSubmitRequest) -> dict[str, Any]:
    with get_db() as conn:
        article = conn.execute("SELECT * FROM articles WHERE id = ?", (article_id,)).fetchone()
        if not article:
            raise HTTPException(status_code=404, detail="文章不存在")
        settings = get_settings_dict(conn)

    try:
        feedback = await llm_service.evaluate_user_output(
            settings=settings,
            title=article["title"],
            question=payload.question,
            user_answer=payload.user_answer,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"AI 输出润色评估失败：{exc}") from exc

    feedback_dict = feedback.model_dump()
    now = utc_now_iso()
    with get_db() as conn:
        cur = conn.execute(
            """
            INSERT INTO output_practices (article_id, question, difficulty, user_answer, ai_feedback_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                article_id,
                payload.question.strip(),
                payload.difficulty.strip() or "opinion",
                payload.user_answer.strip(),
                json.dumps(feedback_dict, ensure_ascii=False),
                now,
            ),
        )
        row = conn.execute("SELECT * FROM output_practices WHERE id = ?", (cur.lastrowid,)).fetchone()

    practice = dict(row)
    practice["ai_feedback"] = feedback_dict
    practice.pop("ai_feedback_json", None)
    return {"practice": practice}
