"""SQLite database layer, 8+ core tables, auto-migrations, seeding, and full JSON backup/restore."""
from __future__ import annotations

import os
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Iterator

PROJECT_ROOT = Path(__file__).resolve().parents[2]


def get_db_path() -> Path:
    env_path = os.environ.get("READFLOW_DB_PATH")
    if env_path:
        path = Path(env_path)
    else:
        path = PROJECT_ROOT / "data" / "readflow.db"
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def get_audio_dir() -> Path:
    env_path = os.environ.get("READFLOW_AUDIO_DIR")
    if env_path:
        path = Path(env_path)
    else:
        path = PROJECT_ROOT / "data" / "audio_cache"
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_backup_dir() -> Path:
    path = get_db_path().parent / "backups"
    path.mkdir(parents=True, exist_ok=True)
    return path


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def today_str() -> str:
    return date.today().isoformat()


@contextmanager
def get_db() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(str(get_db_path()), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS articles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    source_name TEXT NOT NULL DEFAULT '手动导入',
    source_url TEXT DEFAULT '',
    content_raw TEXT NOT NULL,
    word_count INTEGER NOT NULL DEFAULT 0,
    unknown_ratio REAL NOT NULL DEFAULT 0.0,
    difficulty_level TEXT NOT NULL DEFAULT 'intermediate',
    outline_json TEXT,
    quiz_json TEXT,
    status TEXT NOT NULL DEFAULT 'unread' CHECK(status IN ('unread', 'reading', 'finished')),
    is_favorite INTEGER NOT NULL DEFAULT 0,
    last_sentence_index INTEGER NOT NULL DEFAULT 0,
    last_read_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sentences (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    article_id INTEGER NOT NULL,
    paragraph_index INTEGER NOT NULL,
    sentence_index INTEGER NOT NULL,
    text TEXT NOT NULL,
    block_type TEXT NOT NULL DEFAULT 'paragraph',
    analysis_json TEXT,
    audio_path TEXT,
    voice_name TEXT,
    FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sentences_article ON sentences(article_id, sentence_index);

CREATE TABLE IF NOT EXISTS sentence_qa (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sentence_id INTEGER NOT NULL,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (sentence_id) REFERENCES sentences(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sentence_qa_sid ON sentence_qa(sentence_id);

CREATE TABLE IF NOT EXISTS highlights_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    article_id INTEGER NOT NULL,
    sentence_id INTEGER NOT NULL,
    selected_text TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT 'yellow',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE,
    FOREIGN KEY (sentence_id) REFERENCES sentences(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_highlights_article ON highlights_notes(article_id);

CREATE TABLE IF NOT EXISTS vocabulary (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    word TEXT NOT NULL,
    lemma TEXT NOT NULL,
    phonetic TEXT DEFAULT '',
    meaning_context TEXT NOT NULL DEFAULT '',
    meaning_general TEXT NOT NULL DEFAULT '',
    memory_tip TEXT NOT NULL DEFAULT '',
    example_sentence TEXT NOT NULL DEFAULT '',
    example_translation TEXT NOT NULL DEFAULT '',
    article_id INTEGER,
    sentence_id INTEGER,
    status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'learning', 'mastered')),
    ease_factor REAL NOT NULL DEFAULT 2.5,
    interval_days INTEGER NOT NULL DEFAULT 0,
    repetitions INTEGER NOT NULL DEFAULT 0,
    next_review_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE SET NULL,
    FOREIGN KEY (sentence_id) REFERENCES sentences(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_vocab_lemma ON vocabulary(lemma);
CREATE INDEX IF NOT EXISTS idx_vocab_review ON vocabulary(status, next_review_at);

CREATE TABLE IF NOT EXISTS output_practices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    article_id INTEGER NOT NULL,
    question TEXT NOT NULL,
    difficulty TEXT NOT NULL DEFAULT 'medium',
    user_answer TEXT NOT NULL DEFAULT '',
    ai_feedback_json TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_output_article ON output_practices(article_id);

CREATE TABLE IF NOT EXISTS rss_feeds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    url TEXT NOT NULL UNIQUE,
    category TEXT NOT NULL DEFAULT '综合外刊',
    last_fetched_at TEXT
);

CREATE TABLE IF NOT EXISTS study_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    log_date TEXT NOT NULL UNIQUE,
    focus_minutes INTEGER NOT NULL DEFAULT 0,
    words_read INTEGER NOT NULL DEFAULT 0,
    sentences_analyzed INTEGER NOT NULL DEFAULT 0,
    vocab_reviewed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT ''
);
"""

DEFAULT_SETTINGS: dict[str, str] = {
    "llm_base_url": "https://api.openai.com/v1",
    "llm_api_key": "",
    "llm_model": "gpt-4o-mini",
    "tts_voice": "en-US-AriaNeural",
    "tts_rate": "1.0",
    "mock_mode": "true",
    "analysis_style": "tutor",  # "fast" (轻量速读) | "tutor" (保姆级精讲) | "exam" (考研/四六级深度冲刺)
    "auto_prefetch": "false",
}

DEFAULT_FEEDS: list[tuple[str, str, str]] = [
    ("BBC World News", "https://feeds.bbci.co.uk/news/world/rss.xml", "时事新闻"),
    ("NPR Top Stories", "https://feeds.npr.org/1001/rss.xml", "综合外刊"),
    ("MIT News · AI", "https://news.mit.edu/rss/topic/artificial-intelligence2", "科技前沿"),
    ("The Conversation", "https://theconversation.com/us/articles.atom", "深度社科"),
    ("Aeon Essays", "https://aeon.co/feed.rss", "人文思想"),
]

STARTER_ARTICLES: list[dict[str, str]] = [
    {
        "title": "Why Slow Reading Is Becoming a Quiet Superpower in an Age of Endless Feeds",
        "source_name": "ReadFlow 精选示例",
        "source_url": "",
        "content_raw": (
            "In a digital ecosystem engineered to reward rapid scrolling, the simple act of staying with a single paragraph has begun to feel strangely rebellious. "
            "Cognitive scientists note that while skimming helps us triage headlines, deep comprehension requires sustained mental bandwidth that fragmented attention rarely affords.\n\n"
            "## The Architecture of Deep Comprehension\n\n"
            "When readers slow down and wrestle with unfamiliar syntax, the brain constructs durable conceptual maps rather than fleeting impressions. "
            "Not only does deliberate reading strengthen analytical reasoning, but it also sharpens our sensitivity to nuance, irony, and subtle shifts in an author's stance.\n\n"
            "> \"Attention is the rarest and purest form of generosity—toward others, and toward our own thinking.\"\n\n"
            "For language learners in particular, intensive reading turns authentic journalism into a laboratory for real-world expression. "
            "Instead of memorizing isolated words from sterile lists, learners encounter idioms inside living arguments, absorb natural rhythm through repeated listening, and gradually transform passive vocabulary into confident speech."
        ),
    },
    {
        "title": "How Urban Micro-Forests Are Cooling Overheated Cities One Block at a Time",
        "source_name": "ReadFlow 精选示例",
        "source_url": "",
        "content_raw": (
            "Across densely built metropolitan areas, asphalt roads and concrete towers trap solar heat long after sunset, creating urban heat islands that threaten public health. "
            "To counter this rising thermal stress, city planners from Tokyo to Paris are planting pocket-sized native forests on vacant parking lots and narrow highway medians.\n\n"
            "## The Miyawaki Method in Practice\n\n"
            "Inspired by the botanist Akira Miyawaki, these dense woodlands combine dozens of indigenous tree species in plots no larger than a tennis court. "
            "Because saplings compete for sunlight within tightly prepared soil, they grow dramatically faster than conventional park trees and require minimal maintenance after their first three years.\n\n"
            "Early measurements suggest that even a modest canopy can lower nearby street temperatures by several degrees while absorbing stormwater runoff during extreme cloudbursts. "
            "More unexpectedly, residents report that walking past a miniature woodland on their morning commute restores a sense of calm that steel and glass architecture seldom provides."
        ),
    },
]


def _run_migrations(conn: sqlite3.Connection) -> None:
    """Safely upgrade existing V1 SQLite databases in-place without losing any user data."""
    article_cols = {r["name"] for r in conn.execute("PRAGMA table_info(articles)").fetchall()}
    if "last_sentence_index" not in article_cols:
        conn.execute("ALTER TABLE articles ADD COLUMN last_sentence_index INTEGER NOT NULL DEFAULT 0")
    if "last_read_at" not in article_cols:
        conn.execute("ALTER TABLE articles ADD COLUMN last_read_at TEXT")

    sentence_cols = {r["name"] for r in conn.execute("PRAGMA table_info(sentences)").fetchall()}
    if "block_type" not in sentence_cols:
        conn.execute("ALTER TABLE sentences ADD COLUMN block_type TEXT NOT NULL DEFAULT 'paragraph'")


def get_settings_dict(conn: sqlite3.Connection) -> dict[str, str]:
    rows = conn.execute("SELECT key, value FROM app_settings").fetchall()
    result = dict(DEFAULT_SETTINGS)
    for row in rows:
        result[row["key"]] = row["value"]
    return result


def upsert_study_log(
    conn: sqlite3.Connection,
    *,
    focus_minutes: int = 0,
    words_read: int = 0,
    sentences_analyzed: int = 0,
    vocab_reviewed: int = 0,
    log_date: str | None = None,
) -> None:
    target_date = log_date or today_str()
    conn.execute(
        """
        INSERT INTO study_logs (log_date, focus_minutes, words_read, sentences_analyzed, vocab_reviewed)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(log_date) DO UPDATE SET
            focus_minutes = focus_minutes + excluded.focus_minutes,
            words_read = words_read + excluded.words_read,
            sentences_analyzed = sentences_analyzed + excluded.sentences_analyzed,
            vocab_reviewed = vocab_reviewed + excluded.vocab_reviewed
        """,
        (target_date, focus_minutes, words_read, sentences_analyzed, vocab_reviewed),
    )


def init_db() -> None:
    """Create tables, run seamless migrations, seed default settings, feeds, and starter articles."""
    from app.services.text_processor import assess_difficulty, split_article_into_sentences

    get_audio_dir()
    with get_db() as conn:
        conn.executescript(SCHEMA_SQL)
        _run_migrations(conn)

        for key, value in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)",
                (key, value),
            )

        seeded_feeds = conn.execute(
            "SELECT value FROM app_settings WHERE key = '_seeded_feeds'"
        ).fetchone()
        if not seeded_feeds:
            for name, url, category in DEFAULT_FEEDS:
                conn.execute(
                    "INSERT OR IGNORE INTO rss_feeds (name, url, category) VALUES (?, ?, ?)",
                    (name, url, category),
                )
            conn.execute(
                "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('_seeded_feeds', 'true')"
            )

        seeded_articles = conn.execute(
            "SELECT value FROM app_settings WHERE key = '_seeded_articles'"
        ).fetchone()
        if not seeded_articles:
            count = conn.execute("SELECT COUNT(*) AS cnt FROM articles").fetchone()["cnt"]
            if count == 0:
                now = utc_now_iso()
                for item in STARTER_ARTICLES:
                    profile = assess_difficulty(item["content_raw"])
                    cur = conn.execute(
                        """
                        INSERT INTO articles (
                            title, source_name, source_url, content_raw,
                            word_count, unknown_ratio, difficulty_level,
                            status, is_favorite, last_sentence_index, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'unread', 0, 0, ?, ?)
                        """,
                        (
                            item["title"],
                            item["source_name"],
                            item["source_url"],
                            item["content_raw"],
                            profile.word_count,
                            profile.unknown_ratio,
                            profile.difficulty_level,
                            now,
                            now,
                        ),
                    )
                    article_id = cur.lastrowid
                    sents = split_article_into_sentences(item["content_raw"])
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
            conn.execute(
                "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('_seeded_articles', 'true')"
            )

    # Create one rolling daily auto-backup on first startup each day (keep latest 7 days)
    try:
        ensure_daily_auto_backup(keep_days=7, force=False)
    except Exception:
        pass


BACKUP_TABLES = [
    "app_settings",
    "rss_feeds",
    "articles",
    "sentences",
    "sentence_qa",
    "highlights_notes",
    "vocabulary",
    "output_practices",
    "study_logs",
]


def ensure_daily_auto_backup(keep_days: int = 7, force: bool = False) -> Path | None:
    """Create a rolling daily UTF-8 JSON backup inside data/backups/ and prune old snapshots."""
    import json

    backup_dir = get_backup_dir()
    target = backup_dir / f"readflow-auto-{today_str()}.json"
    if not force and target.is_file():
        return target

    data = export_full_database()
    tmp_path = target.with_suffix(".json.tmp")
    tmp_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp_path, target)

    # Prune old rolling backups beyond keep_days
    existing = sorted(backup_dir.glob("readflow-auto-*.json"), reverse=True)
    for old_file in existing[max(1, keep_days) :]:
        try:
            old_file.unlink()
        except OSError:
            pass

    return target


def list_auto_backups() -> list[dict[str, Any]]:
    backup_dir = get_backup_dir()
    items: list[dict[str, Any]] = []
    for f in sorted(backup_dir.glob("readflow-auto-*.json"), reverse=True):
        try:
            st = f.stat()
            date_part = f.stem.replace("readflow-auto-", "")
            items.append(
                {
                    "filename": f.name,
                    "date": date_part,
                    "size_bytes": st.st_size,
                    "updated_at": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc)
                    .replace(microsecond=0)
                    .isoformat(),
                }
            )
        except OSError:
            continue
    return items


def export_full_database() -> dict[str, Any]:
    """Export all tables as a portable UTF-8 JSON object."""
    with get_db() as conn:
        data: dict[str, Any] = {
            "version": 2,
            "exported_at": utc_now_iso(),
            "tables": {},
        }
        for table in BACKUP_TABLES:
            rows = conn.execute(f"SELECT * FROM {table}").fetchall()
            data["tables"][table] = [dict(r) for r in rows]
        return data


def restore_full_database(payload: dict[str, Any]) -> dict[str, int]:
    """Transactionally restore all tables from a JSON backup (V1 and V2 backups both supported)."""
    tables = payload.get("tables")
    if not isinstance(tables, dict):
        raise ValueError("无效的备份文件格式：缺少 tables 字段")

    counts: dict[str, int] = {}
    with get_db() as conn:
        conn.execute("PRAGMA foreign_keys = OFF;")
        try:
            for table in reversed(BACKUP_TABLES):
                conn.execute(f"DELETE FROM {table}")

            for table in BACKUP_TABLES:
                rows = tables.get(table, [])
                if not isinstance(rows, list):
                    continue
                if not rows:
                    counts[table] = 0
                    continue
                valid_cols = {
                    r["name"] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()
                }
                inserted = 0
                for row in rows:
                    if not isinstance(row, dict):
                        continue
                    cols = [c for c in row.keys() if c in valid_cols]
                    if not cols:
                        continue
                    placeholders = ", ".join(["?"] * len(cols))
                    col_sql = ", ".join(cols)
                    conn.execute(
                        f"INSERT INTO {table} ({col_sql}) VALUES ({placeholders})",
                        [row[c] for c in cols],
                    )
                    inserted += 1
                counts[table] = inserted
        finally:
            conn.execute("PRAGMA foreign_keys = ON;")

    return counts
