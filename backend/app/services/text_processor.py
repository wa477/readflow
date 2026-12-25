"""Text splitting (preserving headings & quotes), i+1 difficulty profiling, and Top-10 preview words."""
from __future__ import annotations

import math
import re
from collections import Counter
from dataclasses import dataclass
from typing import Iterable

from app.data_lists.basic_words import get_basic_words, lemmatize_word

ABBREVIATIONS = {
    "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "rev", "gov", "sen", "rep",
    "gen", "col", "lt", "sgt", "capt", "cmdr", "adm", "pres", "vp",
    "vs", "etc", "e.g", "i.e", "cf", "al", "fig", "no", "vol", "pp", "ed", "eds",
    "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
    "u.s", "u.k", "u.n", "e.u", "a.m", "p.m", "b.c", "a.d", "inc", "corp", "ltd", "co",
    "dept", "est", "approx", "min", "max", "mt", "ave", "blvd", "rd",
}

WORD_TOKEN_RE = re.compile(r"[A-Za-z]+(?:['’-][A-Za-z]+)*")
SENTENCE_BOUNDARY_RE = re.compile(r'([.!?]["”’\')\]]*)(\s+)(?=[A-Z0-9"“‘(\[])')


@dataclass
class SentenceItem:
    paragraph_index: int
    sentence_index: int
    text: str
    block_type: str = "paragraph"  # "paragraph" | "heading" | "quote"


@dataclass
class DifficultyProfile:
    word_count: int
    estimated_minutes: int
    unknown_ratio: float
    difficulty_level: str  # "beginner" | "intermediate" | "challenge"
    difficulty_label: str  # "入门" | "进阶" | "挑战"


def normalize_text(raw: str) -> str:
    text = raw.replace("\r\n", "\n").replace("\r", "\n").strip()
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text


def split_paragraph_into_sentences(paragraph: str) -> list[str]:
    cleaned = re.sub(r"\s+", " ", paragraph).strip()
    if not cleaned:
        return []

    sentences: list[str] = []
    start = 0
    for match in SENTENCE_BOUNDARY_RE.finditer(cleaned):
        end_punct = match.end(1)
        candidate = cleaned[start:end_punct].strip()

        prev_word_match = re.search(r"([A-Za-z]+(?:\.[A-Za-z]+)*)\.$", candidate)
        if prev_word_match:
            token = prev_word_match.group(1).lower()
            if token in ABBREVIATIONS or (len(token) == 1 and token.isalpha()):
                continue

        if re.search(r"\b\d+\.$", candidate) and len(candidate) <= 5:
            continue

        if candidate:
            sentences.append(candidate)
        start = match.end(2)

    tail = cleaned[start:].strip()
    if tail:
        sentences.append(tail)

    return sentences if sentences else [cleaned]


def split_article_into_sentences(raw_text: str) -> list[SentenceItem]:
    """Split raw article into ordered blocks (headings, quotes, paragraphs) and sentences."""
    normalized = normalize_text(raw_text)
    if not normalized:
        return []

    raw_paragraphs = [p.strip() for p in re.split(r"\n\s*\n", normalized) if p.strip()]
    if len(raw_paragraphs) == 1 and "\n" in raw_paragraphs[0]:
        raw_paragraphs = [p.strip() for p in raw_paragraphs[0].split("\n") if p.strip()]

    items: list[SentenceItem] = []
    global_idx = 0
    para_counter = 0

    for para in raw_paragraphs:
        if re.fullmatch(r"[-*_]{3,}", para):
            continue

        block_type = "paragraph"
        cleaned_para = para

        if re.match(r"^#{1,6}\s+", para):
            block_type = "heading"
            cleaned_para = re.sub(r"^#{1,6}\s+", "", para).strip()
        elif para.startswith(">"):
            block_type = "quote"
            cleaned_para = "\n".join(re.sub(r"^>\s?", "", ln) for ln in para.splitlines()).strip()

        if not cleaned_para:
            continue

        if block_type == "heading":
            items.append(
                SentenceItem(
                    paragraph_index=para_counter,
                    sentence_index=global_idx,
                    text=re.sub(r"\s+", " ", cleaned_para).strip(),
                    block_type="heading",
                )
            )
            global_idx += 1
        else:
            sents = split_paragraph_into_sentences(cleaned_para)
            for sent in sents:
                if sent:
                    items.append(
                        SentenceItem(
                            paragraph_index=para_counter,
                            sentence_index=global_idx,
                            text=sent,
                            block_type=block_type,
                        )
                    )
                    global_idx += 1
        para_counter += 1

    return items


def extract_words(text: str) -> list[str]:
    return WORD_TOKEN_RE.findall(text)


def assess_difficulty(raw_text: str, mastered_lemmas: Iterable[str] = ()) -> DifficultyProfile:
    basic_words = get_basic_words()
    mastered = {w.lower().strip() for w in mastered_lemmas if w and w.strip()}
    known = basic_words | mastered

    tokens = extract_words(raw_text)
    word_count = len(tokens)
    if word_count == 0:
        return DifficultyProfile(
            word_count=0,
            estimated_minutes=1,
            unknown_ratio=0.0,
            difficulty_level="beginner",
            difficulty_label="入门",
        )

    evaluated_count = 0
    unknown_count = 0
    for tok in tokens:
        base_tok = re.split(r"['’]", tok)[0].lower()
        if len(base_tok) <= 2:
            continue
        evaluated_count += 1
        if "-" in base_tok:
            parts = [p for p in base_tok.split("-") if len(p) > 2]
            if parts and all(
                p in known or lemmatize_word(p, known) in known for p in parts
            ):
                continue
            unknown_count += 1
            continue

        if base_tok in known:
            continue
        lemma = lemmatize_word(base_tok, known)
        if lemma in known:
            continue
        unknown_count += 1

    unknown_ratio = round((unknown_count / evaluated_count) if evaluated_count > 0 else 0.0, 4)
    estimated_minutes = max(1, math.ceil(word_count / 80))

    if unknown_ratio < 0.10:
        level, label = "beginner", "入门"
    elif unknown_ratio < 0.20:
        level, label = "intermediate", "进阶"
    else:
        level, label = "challenge", "挑战"

    return DifficultyProfile(
        word_count=word_count,
        estimated_minutes=estimated_minutes,
        unknown_ratio=unknown_ratio,
        difficulty_level=level,
        difficulty_label=label,
    )


def extract_top_unknown_words(
    sentences: list[dict],
    mastered_lemmas: Iterable[str] = (),
    saved_lemmas: Iterable[str] = (),
    limit: int = 10,
) -> list[dict]:
    """Identify Top-N high-value unfamiliar words across an article for pre-reading warm-up."""
    basic_words = get_basic_words()
    mastered = {w.lower().strip() for w in mastered_lemmas if w and w.strip()}
    saved = {w.lower().strip() for w in saved_lemmas if w and w.strip()}
    known = basic_words | mastered

    counts: Counter[str] = Counter()
    first_occurrence: dict[str, dict] = {}

    for s in sentences:
        text = s.get("text", "")
        sent_id = s.get("id")
        sent_idx = s.get("sentence_index", 0)
        for tok in extract_words(text):
            clean = re.split(r"['’]", tok)[0]
            lower = clean.lower()
            # Skip short words, pure uppercase acronyms, or proper nouns mid-sentence if capitalized
            if len(lower) < 5 or clean.isupper():
                continue
            lemma = lemmatize_word(lower, known)
            if lower in known or lemma in known:
                continue
            counts[lemma] += 1
            if lemma not in first_occurrence:
                first_occurrence[lemma] = {
                    "word": lower,
                    "lemma": lemma,
                    "sentence_id": sent_id,
                    "sentence_index": sent_idx,
                    "context_sentence": text,
                    "is_saved": (lemma in saved or lower in saved),
                }

    # Rank by frequency first, then word length (longer academic/journalistic words tend to be key)
    ranked = sorted(
        counts.keys(),
        key=lambda lm: (counts[lm], len(lm)),
        reverse=True,
    )[:limit]

    result = []
    for lm in ranked:
        info = dict(first_occurrence[lm])
        info["count"] = counts[lm]
        result.append(info)
    return result
