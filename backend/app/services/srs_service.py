"""SM-2 Spaced Repetition algorithm and Free Dictionary API lookup with graceful fallback."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Literal

import httpx

RatingType = Literal["again", "hard", "good", "easy"]


@dataclass
class SM2Result:
    ease_factor: float
    interval_days: int
    repetitions: int
    next_review_at: str
    status: Literal["new", "learning", "mastered"]


def calculate_sm2(
    *,
    ease_factor: float,
    interval_days: int,
    repetitions: int,
    rating: RatingType,
    now: datetime | None = None,
) -> SM2Result:
    """Standard SuperMemo-2 (SM-2) scheduling calculation."""
    current = now or datetime.now(timezone.utc)
    quality_map: dict[RatingType, int] = {
        "again": 1,
        "hard": 3,
        "good": 4,
        "easy": 5,
    }
    q = quality_map[rating]
    ef = max(1.3, float(ease_factor or 2.5))
    reps = int(repetitions or 0)
    interval = int(interval_days or 0)

    if q < 3:
        # Forgotten: reset repetitions and re-test in 1 day
        reps = 0
        interval = 1
        ef = max(1.3, round(ef - 0.2, 2))
        status: Literal["new", "learning", "mastered"] = "learning"
    else:
        ef = ef + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
        ef = max(1.3, round(ef, 2))

        if reps == 0:
            interval = 3 if rating == "easy" else 1
        elif reps == 1:
            if rating == "hard":
                interval = 4
            elif rating == "easy":
                interval = 8
            else:
                interval = 6
        else:
            modifier = 0.85 if rating == "hard" else (1.25 if rating == "easy" else 1.0)
            interval = max(1, round(interval * ef * modifier))

        reps += 1
        status = "mastered" if interval >= 21 else "learning"

    next_dt = (current + timedelta(days=interval)).replace(microsecond=0).isoformat()
    return SM2Result(
        ease_factor=ef,
        interval_days=interval,
        repetitions=reps,
        next_review_at=next_dt,
        status=status,
    )


_DICT_CLIENT: httpx.AsyncClient | None = None


def _get_dict_client() -> httpx.AsyncClient:
    global _DICT_CLIENT
    if _DICT_CLIENT is None:
        _DICT_CLIENT = httpx.AsyncClient(
            limits=httpx.Limits(max_connections=10, max_keepalive_connections=5),
        )
    return _DICT_CLIENT


async def fetch_free_dictionary(word: str, timeout: float = 1.5) -> tuple[str, str, str]:
    """Query Free Dictionary API with short timeout; return (phonetic, pos, meaning_summary) or empty."""
    cleaned = word.strip().lower()
    if not cleaned or " " in cleaned:
        return "", "", ""
    url = f"https://api.dictionaryapi.dev/api/v2/entries/en/{cleaned}"
    try:
        client = _get_dict_client()
        resp = await client.get(url, timeout=timeout)
        if resp.status_code != 200:
            return "", "", ""
        data = resp.json()
        if not isinstance(data, list) or not data:
            return "", "", ""
        entry = data[0]
        phonetic = entry.get("phonetic") or ""
        if not phonetic:
            for p in entry.get("phonetics") or []:
                if p.get("text"):
                    phonetic = p["text"]
                    break

        meanings = entry.get("meanings") or []
        pos = ""
        defs: list[str] = []
        for m in meanings[:2]:
            part = m.get("partOfSpeech") or ""
            if not pos and part:
                pos = part
            for d in (m.get("definitions") or [])[:2]:
                txt = d.get("definition")
                if txt:
                    defs.append(f"[{part}] {txt}" if part else txt)
        return phonetic, pos, "; ".join(defs[:3])
    except Exception:
        return "", "", ""
