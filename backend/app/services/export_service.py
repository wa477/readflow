"""Export generators: UTF-8 BOM Anki CSV and full Markdown article review notes."""
from __future__ import annotations

import csv
import io
from typing import Any


def generate_anki_csv(vocab_rows: list[dict[str, Any]]) -> bytes:
    """Export vocabulary to Anki-ready UTF-8 with BOM CSV."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Word",
            "Phonetic",
            "Meaning",
            "ContextSentence",
            "SentenceTranslation",
            "ArticleTitle",
        ]
    )
    for row in vocab_rows:
        meaning_parts = [
            p
            for p in [row.get("meaning_context", "").strip(), row.get("meaning_general", "").strip()]
            if p
        ]
        # Avoid duplicate identical lines
        if len(meaning_parts) == 2 and meaning_parts[0] == meaning_parts[1]:
            meaning = meaning_parts[0]
        else:
            meaning = " | ".join(meaning_parts)
        writer.writerow(
            [
                row.get("word", ""),
                row.get("phonetic", ""),
                meaning,
                row.get("example_sentence", ""),
                row.get("example_translation", ""),
                row.get("article_title", "") or "",
            ]
        )
    return ("\ufeff" + buf.getvalue()).encode("utf-8")


def generate_article_markdown(
    *,
    article: dict[str, Any],
    outline: dict[str, Any] | None,
    highlights: list[dict[str, Any]],
    vocabulary: list[dict[str, Any]],
    output_practices: list[dict[str, Any]],
) -> str:
    """Export a single article's complete intensive reading review note as UTF-8 Markdown."""
    diff_map = {"beginner": "入门", "intermediate": "进阶", "challenge": "挑战"}
    status_map = {"unread": "未读", "reading": "精读中", "finished": "已读完"}

    lines: list[str] = [
        f"# {article['title']}",
        "",
        f"- **来源**：{article.get('source_name', '未知')}",
        f"- **原文链接**：{article.get('source_url') or '本地导入'}",
        f"- **词数与难度**：{article.get('word_count', 0)} 词 · {diff_map.get(article.get('difficulty_level', ''), '进阶')}（生词率 {round(float(article.get('unknown_ratio', 0)) * 100)}%）",
        f"- **阅读状态**：{status_map.get(article.get('status', 'reading'), '精读中')}",
        "",
    ]

    # 1. Logic Outline
    lines.append("## 一、文章逻辑大纲")
    if outline:
        lines.append(f"**全文主旨**：{outline.get('main_idea', '')}")
        lines.append("")
        lines.append(f"**作者态度**：{outline.get('author_attitude', '')}")
        if outline.get("attitude_evidence"):
            lines.append(f"- 依据：{outline['attitude_evidence']}")
        if outline.get("structure_type"):
            lines.append(f"- 谋篇结构：{outline['structure_type']}")
        lines.append("")
        for idx, para in enumerate(outline.get("paragraphs", []), start=1):
            lines.append(f"{idx}. **{para.get('role', '')}**：{para.get('summary', '')}")
    else:
        lines.append("_尚未生成文章逻辑大纲。_")
    lines.append("")

    # 2. Highlights & Notes
    lines.append("## 二、划线高亮与随手批注")
    if highlights:
        for h in highlights:
            lines.append(f"> {h.get('selected_text', '')}")
            if h.get("note"):
                lines.append(f"- 笔记：{h['note']}")
            lines.append("")
    else:
        lines.append("_本篇暂无划线与批注。_")
        lines.append("")

    # 3. Vocabulary Table
    lines.append("## 三、本篇积累生词")
    if vocabulary:
        lines.append("| 单词 / 词块 | 音标 | 语境释义 | 原句上下文 |")
        lines.append("| --- | --- | --- | --- |")
        for v in vocabulary:
            word = str(v.get("word", "")).replace("|", "\\|")
            phon = str(v.get("phonetic", "")).replace("|", "\\|")
            meaning = str(v.get("meaning_context") or v.get("meaning_general") or "").replace("|", "\\|").replace("\n", " ")
            ctx = str(v.get("example_sentence", "")).replace("|", "\\|").replace("\n", " ")
            lines.append(f"| **{word}** | `{phon}` | {meaning} | {ctx} |")
    else:
        lines.append("_本篇暂未收录生词。_")
    lines.append("")

    # 4. Active Output Coach Records
    lines.append("## 四、实战口语与写作输出记录")
    if output_practices:
        for idx, p in enumerate(output_practices, start=1):
            lines.append(f"### 练习 {idx}：{p.get('question', '')}")
            lines.append(f"- **我的表达**：{p.get('user_answer', '')}")
            fb = p.get("ai_feedback") or {}
            if fb.get("natural_spoken_upgrade"):
                lines.append(f"- **日常自然口语升级版**：{fb['natural_spoken_upgrade']}")
            if fb.get("formal_written_upgrade"):
                lines.append(f"- **正式书面升级版**：{fb['formal_written_upgrade']}")
            stealable = fb.get("stealable_expressions") or []
            if stealable:
                phrases = " / ".join(f"`{s.get('phrase', '')}` ({s.get('meaning', '')})" for s in stealable)
                lines.append(f"- **地道词块**：{phrases}")
            lines.append("")
    else:
        lines.append("_本篇暂无输出练习记录。_")
        lines.append("")

    return "\n".join(lines)
