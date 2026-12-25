"""High-frequency English base vocabulary loader and lightweight lemmatizer."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Set

DATA_FILE = Path(__file__).resolve().parent / "basic_words.txt"

IRREGULAR_LEMMAS: dict[str, str] = {
    "am": "be", "is": "be", "are": "be", "was": "be", "were": "be", "been": "be", "being": "be",
    "has": "have", "had": "have", "having": "have",
    "does": "do", "did": "do", "done": "do", "doing": "do",
    "went": "go", "gone": "go", "goes": "go", "going": "go",
    "saw": "see", "seen": "see", "seeing": "see",
    "came": "come", "coming": "come",
    "took": "take", "taken": "take", "taking": "take",
    "made": "make", "making": "make",
    "got": "get", "gotten": "get", "getting": "get",
    "gave": "give", "given": "give", "giving": "give",
    "found": "find", "thought": "think", "told": "tell", "became": "become",
    "shown": "show", "showed": "show", "left": "leave", "felt": "feel",
    "brought": "bring", "began": "begin", "begun": "begin", "kept": "keep",
    "held": "hold", "wrote": "write", "written": "write", "stood": "stand",
    "heard": "hear", "meant": "mean", "met": "meet", "ran": "run", "running": "run",
    "paid": "pay", "sat": "sit", "spoke": "speak", "spoken": "speak",
    "lay": "lie", "lain": "lie", "led": "lead", "grew": "grow", "grown": "grow",
    "lost": "lose", "fell": "fall", "fallen": "fall", "sent": "send", "built": "build",
    "understood": "understand", "drew": "draw", "drawn": "draw",
    "broke": "break", "broken": "break", "spent": "spend", "rose": "rise", "risen": "rise",
    "drove": "drive", "driven": "drive", "bought": "buy", "wore": "wear", "worn": "wear",
    "chose": "choose", "chosen": "choose", "ate": "eat", "eaten": "eat",
    "drank": "drink", "drunk": "drink", "taught": "teach", "caught": "catch",
    "fought": "fight", "sought": "seek", "sold": "sell", "knew": "know", "known": "know",
    "flew": "fly", "flown": "fly", "threw": "throw", "thrown": "throw",
    "children": "child", "men": "man", "women": "woman", "people": "person",
    "mice": "mouse", "teeth": "tooth", "feet": "foot", "geese": "goose",
    "better": "good", "best": "good", "worse": "bad", "worst": "bad",
    "more": "much", "most": "much", "less": "little", "least": "little",
    "further": "far", "farther": "far", "older": "old", "elder": "old",
    "indices": "index", "analyses": "analysis", "crises": "crisis", "phenomena": "phenomenon",
    "criteria": "criterion", "data": "datum", "media": "medium",
}

FALLBACK_WORDS: Set[str] = {
    "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for", "of", "with", "by",
    "from", "up", "about", "into", "over", "after", "is", "are", "was", "were", "be", "been",
    "have", "has", "had", "do", "does", "did", "will", "would", "could", "should", "can", "may",
    "i", "you", "he", "she", "it", "we", "they", "me", "him", "her", "us", "them", "my", "your",
    "his", "its", "our", "their", "this", "that", "these", "those", "not", "no", "yes", "all",
    "some", "any", "one", "two", "three", "time", "year", "people", "way", "day", "man", "woman",
    "child", "world", "life", "hand", "part", "place", "case", "week", "work", "system", "make",
    "get", "go", "know", "take", "see", "come", "think", "look", "want", "give", "use", "find",
}


@lru_cache(maxsize=1)
def get_basic_words() -> frozenset[str]:
    """Load the local 3,500-word UTF-8 high-frequency base word list."""
    if DATA_FILE.exists():
        content = DATA_FILE.read_text(encoding="utf-8")
        words = {line.strip().lower() for line in content.splitlines() if line.strip()}
        if words:
            return frozenset(words | FALLBACK_WORDS)
    return frozenset(FALLBACK_WORDS)


def lemmatize_word(word: str, known_set: frozenset[str] | set[str] | None = None) -> str:
    """Lightweight English lemmatizer for difficulty profiling and vocabulary matching."""
    w = word.lower().strip("'-")
    if not w:
        return ""
    if w in IRREGULAR_LEMMAS:
        return IRREGULAR_LEMMAS[w]

    vocab = known_set if known_set is not None else get_basic_words()
    if w in vocab:
        return w

    candidates: list[str] = []

    # Plural / 3rd-person singular
    if w.endswith("ies") and len(w) > 4:
        candidates.append(w[:-3] + "y")
    if w.endswith(("ses", "xes", "zes", "ches", "shes")) and len(w) > 4:
        candidates.append(w[:-2])
    if w.endswith("ves") and len(w) > 4:
        candidates.append(w[:-3] + "f")
        candidates.append(w[:-3] + "fe")
    if w.endswith("s") and not w.endswith(("ss", "us", "is")) and len(w) > 3:
        candidates.append(w[:-1])

    # Past / participle (-ed)
    if w.endswith("ied") and len(w) > 4:
        candidates.append(w[:-3] + "y")
    if w.endswith("ed") and len(w) > 4:
        stem = w[:-2]
        candidates.append(stem)
        candidates.append(stem + "e")
        if len(stem) >= 3 and stem[-1] == stem[-2]:
            candidates.append(stem[:-1])

    # Progressive (-ing)
    if w.endswith("ing") and len(w) > 5:
        stem = w[:-3]
        candidates.append(stem)
        candidates.append(stem + "e")
        if len(stem) >= 3 and stem[-1] == stem[-2]:
            candidates.append(stem[:-1])

    # Adverbs (-ly) & comparatives (-er, -est)
    if w.endswith("ily") and len(w) > 5:
        candidates.append(w[:-3] + "y")
    if w.endswith("ly") and len(w) > 4:
        candidates.append(w[:-2])
    if w.endswith("ier") and len(w) > 4:
        candidates.append(w[:-3] + "y")
    if w.endswith("iest") and len(w) > 5:
        candidates.append(w[:-4] + "y")
    if w.endswith("er") and len(w) > 4:
        candidates.append(w[:-2])
        candidates.append(w[:-1])
    if w.endswith("est") and len(w) > 5:
        candidates.append(w[:-3])
        candidates.append(w[:-2])

    for cand in candidates:
        if cand in vocab:
            return cand

    return candidates[0] if candidates else w
