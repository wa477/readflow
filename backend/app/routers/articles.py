"""Articles router (V2): 3-channel import with block types, progress stats, preview words, reading position, and MD export."""
from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response

from app.database import get_db, upsert_study_log, utc_now_iso
from app.schemas import ArticleImportText, ArticleImportURL, ArticleUpdate
from app.services.export_service import generate_article_markdown
from app.services.importer import fetch_and_extract_url
from app.services.text_processor import (
    assess_difficulty,
    extract_top_unknown_words,
    split_article_into_sentences,
)

router = APIRouter(prefix="/articles", tags=["articles"])


def _serialize_article_summary(
    row: Any,
    analyzed_count: int | None = None,
    total_count: int | None = None,
) -> dict[str, Any]:
    d = dict(row)
    d["is_favorite"] = bool(d.get("is_favorite", 0))
    d["estimated_minutes"] = max(1, math.ceil((d.get("word_count") or 0) / 80))
    d["has_outline"] = bool(d.get("outline_json"))
    d["has_quiz"] = bool(d.get("quiz_json"))
    if analyzed_count is not None:
        d["analyzed_sentence_count"] = analyzed_count
    elif "analyzed_sentence_count" in d:
        d["analyzed_sentence_count"] = int(d["analyzed_sentence_count"] or 0)
    else:
        d["analyzed_sentence_count"] = 0

    if total_count is not None:
        d["total_sentence_count"] = total_count
    elif "total_sentence_count" in d:
        d["total_sentence_count"] = int(d["total_sentence_count"] or 0)
    else:
        d["total_sentence_count"] = 0

    d["last_sentence_index"] = int(d.get("last_sentence_index") or 0)
    d.pop("content_raw", None)
    d.pop("outline_json", None)
    d.pop("quiz_json", None)
    return d


def _insert_article_record(
    title: str,
    content_raw: str,
    source_name: str,
    source_url: str = "",
) -> dict[str, Any]:
    sents = split_article_into_sentences(content_raw)
    if not sents:
        raise HTTPException(status_code=400, detail="未能解析出有效英文句子，请检查导入内容。")

    with get_db() as conn:
        mastered_rows = conn.execute(
            "SELECT lemma FROM vocabulary WHERE status = 'mastered'"
        ).fetchall()
        mastered = [r["lemma"] for r in mastered_rows]
        profile = assess_difficulty(content_raw, mastered)
        now = utc_now_iso()

        cur = conn.execute(
            """
            INSERT INTO articles (
                title, source_name, source_url, content_raw,
                word_count, unknown_ratio, difficulty_level,
                status, is_favorite, last_sentence_index, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'unread', 0, 0, ?, ?)
            """,
            (
                title.strip()[:300],
                (source_name or "手动导入").strip()[:120],
                (source_url or "").strip(),
                content_raw.strip(),
                profile.word_count,
                profile.unknown_ratio,
                profile.difficulty_level,
                now,
                now,
            ),
        )
        article_id = cur.lastrowid
        conn.executemany(
            """
            INSERT INTO sentences (article_id, paragraph_index, sentence_index, text, block_type)
            VALUES (?, ?, ?, ?, ?)
            """,
            [
                (article_id, s.paragraph_index, s.sentence_index, s.text, s.block_type)
                for s in sents
            ],
        )
        row = conn.execute("SELECT * FROM articles WHERE id = ?", (article_id,)).fetchone()

    result = _serialize_article_summary(row, analyzed_count=0, total_count=len(sents))
    result["sentence_count"] = len(sents)
    return result


@router.get("")
def list_articles(
    status: str | None = Query(default=None),
    difficulty: str | None = Query(default=None),
    source: str | None = Query(default=None),
    favorite: bool | None = Query(default=None),
    q: str | None = Query(default=None),
) -> dict[str, Any]:
    clauses: list[str] = []
    params: list[Any] = []

    if status and status in ("unread", "reading", "finished"):
        clauses.append("a.status = ?")
        params.append(status)
    if difficulty and difficulty in ("beginner", "intermediate", "challenge"):
        clauses.append("a.difficulty_level = ?")
        params.append(difficulty)
    if source:
        clauses.append("a.source_name = ?")
        params.append(source)
    if favorite is True:
        clauses.append("a.is_favorite = 1")
    if q and q.strip():
        like = f"%{q.strip()}%"
        clauses.append("(a.title LIKE ? OR a.source_name LIKE ? OR a.content_raw LIKE ?)")
        params.extend([like, like, like])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with get_db() as conn:
        rows = conn.execute(
            f"""
            SELECT a.*,
                   (SELECT COUNT(*) FROM sentences s WHERE s.article_id = a.id) AS total_sentence_count,
                   (SELECT COUNT(*) FROM sentences s WHERE s.article_id = a.id AND s.analysis_json IS NOT NULL) AS analyzed_sentence_count
            FROM articles a
            {where_sql}
            ORDER BY COALESCE(a.last_read_at, a.updated_at) DESC, a.id DESC
            """,
            params,
        ).fetchall()
        sources = [
            r["source_name"]
            for r in conn.execute(
                "SELECT DISTINCT source_name FROM articles ORDER BY source_name ASC"
            ).fetchall()
        ]

    return {
        "articles": [_serialize_article_summary(r) for r in rows],
        "sources": sources,
    }


@router.post("/import/url")
async def import_article_url(payload: ArticleImportURL) -> dict[str, Any]:
    try:
        extracted = await fetch_and_extract_url(
            payload.url, fallback_title=payload.title, fallback_source=payload.source_name
        )
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"网页正文抓取失败：{exc}") from exc

    article = _insert_article_record(
        title=extracted.title,
        content_raw=extracted.content,
        source_name=extracted.source_name,
        source_url=extracted.source_url,
    )
    return {"article": article}


@router.post("/import/text")
def import_article_text(payload: ArticleImportText) -> dict[str, Any]:
    article = _insert_article_record(
        title=payload.title,
        content_raw=payload.content,
        source_name=payload.source_name or "手动粘贴",
        source_url=payload.source_url or "",
    )
    return {"article": article}


@router.post("/import/file")
async def import_article_file(
    file: UploadFile = File(...),
    title: str | None = Form(default=None),
    source_name: str = Form(default="本地文档"),
) -> dict[str, Any]:
    filename = file.filename or "untitled.txt"
    suffix = Path(filename).suffix.lower()
    if suffix not in (".txt", ".md", ".markdown"):
        raise HTTPException(status_code=400, detail="仅支持上传 .txt 或 .md 英文文章文件。")

    raw_bytes = await file.read()
    try:
        content = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        try:
            content = raw_bytes.decode("utf-8", errors="replace")
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"文件编码读取失败：{exc}") from exc

    derived_title = (title or "").strip()
    if not derived_title:
        first_line = next((ln.strip() for ln in content.splitlines() if ln.strip()), "")
        if first_line.startswith("# "):
            derived_title = first_line[2:].strip()
            content = "\n".join(content.splitlines()[1:]).strip()
        else:
            derived_title = Path(filename).stem

    if len(content.strip()) < 10:
        raise HTTPException(status_code=400, detail="文件内容过短，无法导入精读。")

    article = _insert_article_record(
        title=derived_title,
        content_raw=content,
        source_name=source_name or "本地文档",
        source_url="",
    )
    return {"article": article}


@router.get("/{article_id}")
def get_article_detail(article_id: int) -> dict[str, Any]:
    with get_db() as conn:
        article_row = conn.execute("SELECT * FROM articles WHERE id = ?", (article_id,)).fetchone()
        if not article_row:
            raise HTTPException(status_code=404, detail="文章不存在")

        sentence_rows = conn.execute(
            """
            SELECT id, article_id, paragraph_index, sentence_index, text, block_type, analysis_json, audio_path, voice_name
            FROM sentences
            WHERE article_id = ?
            ORDER BY sentence_index ASC
            """,
            (article_id,),
        ).fetchall()

        highlight_rows = conn.execute(
            """
            SELECT id, article_id, sentence_id, selected_text, color, note, created_at
            FROM highlights_notes
            WHERE article_id = ?
            ORDER BY created_at DESC
            """,
            (article_id,),
        ).fetchall()

        vocab_rows = conn.execute(
            """
            SELECT * FROM vocabulary
            WHERE article_id = ?
            ORDER BY created_at DESC
            """,
            (article_id,),
        ).fetchall()

        output_rows = conn.execute(
            """
            SELECT * FROM output_practices
            WHERE article_id = ?
            ORDER BY created_at DESC
            """,
            (article_id,),
        ).fetchall()

    article = dict(article_row)
    article["is_favorite"] = bool(article.get("is_favorite", 0))
    article["estimated_minutes"] = max(1, math.ceil((article.get("word_count") or 0) / 80))
    article["outline"] = json.loads(article["outline_json"]) if article.get("outline_json") else None
    article["quiz"] = json.loads(article["quiz_json"]) if article.get("quiz_json") else None
    article["last_sentence_index"] = int(article.get("last_sentence_index") or 0)
    article.pop("outline_json", None)
    article.pop("quiz_json", None)

    sentences = []
    analyzed_cnt = 0
    for s in sentence_rows:
        sd = dict(s)
        sd["block_type"] = sd.get("block_type") or "paragraph"
        sd["analysis"] = json.loads(sd["analysis_json"]) if sd.get("analysis_json") else None
        sd["has_analysis"] = sd["analysis"] is not None
        if sd["has_analysis"]:
            analyzed_cnt += 1
        sd.pop("analysis_json", None)
        sentences.append(sd)

    article["total_sentence_count"] = len(sentences)
    article["analyzed_sentence_count"] = analyzed_cnt

    outputs = []
    for o in output_rows:
        od = dict(o)
        od["ai_feedback"] = json.loads(od["ai_feedback_json"]) if od.get("ai_feedback_json") else None
        od.pop("ai_feedback_json", None)
        outputs.append(od)

    return {
        "article": article,
        "sentences": sentences,
        "highlights": [dict(h) for h in highlight_rows],
        "vocabulary": [dict(v) for v in vocab_rows],
        "output_practices": outputs,
    }


@router.get("/{article_id}/preview-words")
def get_article_preview_words(
    article_id: int,
    limit: int = Query(default=10, ge=3, le=20),
) -> dict[str, Any]:
    """Return Top-N difficult unfamiliar words for quick pre-reading warm-up."""
    with get_db() as conn:
        exists = conn.execute("SELECT id FROM articles WHERE id = ?", (article_id,)).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="文章不存在")
        sent_rows = [
            dict(r)
            for r in conn.execute(
                "SELECT id, sentence_index, text FROM sentences WHERE article_id = ? ORDER BY sentence_index ASC",
                (article_id,),
            ).fetchall()
        ]
        mastered = [
            r["lemma"]
            for r in conn.execute("SELECT lemma FROM vocabulary WHERE status = 'mastered'").fetchall()
        ]
        saved = [
            r["lemma"]
            for r in conn.execute("SELECT lemma FROM vocabulary").fetchall()
        ]

    words = extract_top_unknown_words(
        sent_rows,
        mastered_lemmas=mastered,
        saved_lemmas=saved,
        limit=limit,
    )
    return {"words": words}


@router.patch("/{article_id}")
def update_article(article_id: int, payload: ArticleUpdate) -> dict[str, Any]:
    with get_db() as conn:
        existing = conn.execute("SELECT * FROM articles WHERE id = ?", (article_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="文章不存在")

        updates: list[str] = []
        params: list[Any] = []
        now = utc_now_iso()

        if payload.title is not None:
            updates.append("title = ?")
            params.append(payload.title.strip())
        if payload.status is not None:
            updates.append("status = ?")
            params.append(payload.status)
            if payload.status == "finished" and existing["status"] != "finished":
                upsert_study_log(conn, words_read=existing["word_count"] or 0)
            if payload.status in ("reading", "finished"):
                updates.append("last_read_at = ?")
                params.append(now)
        if payload.is_favorite is not None:
            updates.append("is_favorite = ?")
            params.append(1 if payload.is_favorite else 0)
        if payload.last_sentence_index is not None:
            updates.append("last_sentence_index = ?")
            params.append(max(0, int(payload.last_sentence_index)))
            updates.append("last_read_at = ?")
            params.append(now)

        if updates:
            updates.append("updated_at = ?")
            params.append(now)
            params.append(article_id)
            conn.execute(f"UPDATE articles SET {', '.join(updates)} WHERE id = ?", params)

        updated = conn.execute(
            """
            SELECT a.*,
                   (SELECT COUNT(*) FROM sentences s WHERE s.article_id = a.id) AS total_sentence_count,
                   (SELECT COUNT(*) FROM sentences s WHERE s.article_id = a.id AND s.analysis_json IS NOT NULL) AS analyzed_sentence_count
            FROM articles a
            WHERE a.id = ?
            """,
            (article_id,),
        ).fetchone()

    return {"article": _serialize_article_summary(updated)}


@router.delete("/{article_id}")
def delete_article(article_id: int) -> dict[str, Any]:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM articles WHERE id = ?", (article_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="文章不存在")
    return {"ok": True}


@router.get("/{article_id}/export/markdown")
def export_article_markdown_endpoint(article_id: int) -> Response:
    with get_db() as conn:
        article_row = conn.execute("SELECT * FROM articles WHERE id = ?", (article_id,)).fetchone()
        if not article_row:
            raise HTTPException(status_code=404, detail="文章不存在")
        highlights = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM highlights_notes WHERE article_id = ? ORDER BY created_at ASC",
                (article_id,),
            ).fetchall()
        ]
        vocabulary = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM vocabulary WHERE article_id = ? ORDER BY created_at ASC",
                (article_id,),
            ).fetchall()
        ]
        output_rows = conn.execute(
            "SELECT * FROM output_practices WHERE article_id = ? ORDER BY created_at ASC",
            (article_id,),
        ).fetchall()

    article = dict(article_row)
    outline = json.loads(article["outline_json"]) if article.get("outline_json") else None
    practices = []
    for r in output_rows:
        d = dict(r)
        d["ai_feedback"] = json.loads(d["ai_feedback_json"]) if d.get("ai_feedback_json") else None
        practices.append(d)

    md_text = generate_article_markdown(
        article=article,
        outline=outline,
        highlights=highlights,
        vocabulary=vocabulary,
        output_practices=practices,
    )
    safe_name = quote(f"ReadFlow-{article['title'][:40]}.md")
    return Response(
        content=md_text.encode("utf-8"),
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{safe_name}"},
    )
