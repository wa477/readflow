"""Automated pytest suite verifying core ReadFlow backend APIs, SM-2, JSON cleaning, exports, and TTS."""
from __future__ import annotations

import json
import os
import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_readflow.db"
    audio_dir = tmp_path / "audio_cache"
    monkeypatch.setenv("READFLOW_DB_PATH", str(db_file))
    monkeypatch.setenv("READFLOW_AUDIO_DIR", str(audio_dir))

    from app.main import app

    with TestClient(app) as tc:
        yield tc


def test_health_and_eight_sqlite_tables(client: TestClient):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"

    db_path = Path(os.environ["READFLOW_DB_PATH"])
    conn = sqlite3.connect(str(db_path))
    tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
    conn.close()

    expected_tables = {
        "articles",
        "sentences",
        "highlights_notes",
        "vocabulary",
        "output_practices",
        "rss_feeds",
        "study_logs",
        "app_settings",
    }
    assert expected_tables.issubset(tables)


def test_settings_masking_and_backup_restore(client: TestClient):
    r = client.put(
        "/api/settings",
        json={
            "llm_base_url": "https://api.deepseek.com/v1",
            "llm_api_key": "sk-1234567890abcdef",
            "llm_model": "deepseek-chat",
            "tts_voice": "en-GB-SoniaNeural",
            "tts_rate": "0.9",
            "mock_mode": True,
        },
    )
    assert r.status_code == 200
    data = r.json()
    assert data["has_api_key"] is True
    assert "••••" in data["llm_api_key_masked"]
    assert "1234567890" not in data["llm_api_key_masked"]

    # Export JSON backup
    backup_resp = client.get("/api/settings/backup")
    assert backup_resp.status_code == 200
    backup_json = backup_resp.json()
    assert "tables" in backup_json
    assert len(backup_json["tables"]["articles"]) >= 2

    # Restore from JSON backup
    restore_resp = client.post(
        "/api/settings/restore",
        files={
            "file": (
                "backup.json",
                json.dumps(backup_json, ensure_ascii=False).encode("utf-8"),
                "application/json",
            )
        },
    )
    assert restore_resp.status_code == 200
    assert restore_resp.json()["ok"] is True


def test_article_text_and_file_import_and_difficulty_profiling(client: TestClient):
    # Text import with abbreviations (Dr., U.S.) preserved
    resp = client.post(
        "/api/articles/import/text",
        json={
            "title": "Test Intensive Article",
            "source_name": "Pytest Daily",
            "content": (
                "Dr. Smith visited the U.S. laboratory to examine algorithmic transparency.\n\n"
                "Nevertheless, pragmatic engineers prioritized reliability over speculative hype."
            ),
        },
    )
    assert resp.status_code == 200
    art = resp.json()["article"]
    assert art["word_count"] > 15
    assert art["difficulty_level"] in ("beginner", "intermediate", "challenge")

    detail = client.get(f"/api/articles/{art['id']}").json()
    assert len(detail["sentences"]) == 2

    # Upload UTF-8 .md file
    md_bytes = "# Markdown Upload Sample\n\nSimple everyday sentences make reading pleasant and accessible for learners.".encode(
        "utf-8"
    )
    up = client.post(
        "/api/articles/import/file",
        files={"file": ("sample.md", md_bytes, "text/markdown")},
    )
    assert up.status_code == 200
    assert up.json()["article"]["title"] == "Markdown Upload Sample"

    # Update favorite & finished status
    patch = client.patch(
        f"/api/articles/{art['id']}",
        json={"is_favorite": True, "status": "finished"},
    )
    assert patch.status_code == 200
    assert patch.json()["article"]["is_favorite"] is True
    assert patch.json()["article"]["status"] == "finished"

    # Filter favorites
    favs = client.get("/api/articles?favorite=true").json()["articles"]
    assert any(a["id"] == art["id"] for a in favs)


def test_llm_json_cleaning_and_sentence_analysis_caching(client: TestClient):
    from app.services.llm_service import clean_and_parse_json

    dirty = """Sure! Here is your JSON response:
```json
{
  "idiomatic_translation": "深度阅读重塑专注力。",
  "syntax_chunks": [
    {"text": "Deep reading", "role": "subject",},
  ],
}
```
Enjoy studying!"""
    cleaned = clean_and_parse_json(dirty)
    assert cleaned["idiomatic_translation"] == "深度阅读重塑专注力。"
    assert cleaned["syntax_chunks"][0]["role"] == "subject"

    art_id = client.get("/api/articles").json()["articles"][0]["id"]
    sent_id = client.get(f"/api/articles/{art_id}").json()["sentences"][0]["id"]

    # First analyze -> generated & persisted
    r1 = client.post(f"/api/reader/sentences/{sent_id}/analyze")
    assert r1.status_code == 200
    assert r1.json()["cached"] is False
    assert len(r1.json()["analysis"]["syntax_chunks"]) >= 1

    # Second analyze -> SQLite cache hit
    r2 = client.post(f"/api/reader/sentences/{sent_id}/analyze")
    assert r2.status_code == 200
    assert r2.json()["cached"] is True

    # Outline & 3-question quiz + highlights CRUD
    ro = client.post(f"/api/reader/articles/{art_id}/outline")
    assert ro.status_code == 200
    assert len(ro.json()["outline"]["paragraphs"]) >= 1

    rq = client.post(f"/api/reader/articles/{art_id}/quiz")
    assert rq.status_code == 200
    assert len(rq.json()["quiz"]["questions"]) == 3

    rh = client.post(
        f"/api/reader/articles/{art_id}/highlights",
        json={"sentence_id": sent_id, "selected_text": "digital ecosystem", "color": "yellow", "note": "核心背景"},
    )
    assert rh.status_code == 200
    hl_id = rh.json()["highlight"]["id"]
    assert client.patch(f"/api/reader/highlights/{hl_id}", json={"color": "blue"}).json()["highlight"]["color"] == "blue"
    assert client.delete(f"/api/reader/highlights/{hl_id}").status_code == 200


def test_sm2_algorithm_vocab_exports_and_dashboard_analytics(client: TestClient):
    from app.services.srs_service import calculate_sm2

    # Unit check standard SM-2 progression
    step1 = calculate_sm2(ease_factor=2.5, interval_days=0, repetitions=0, rating="good")
    assert step1.interval_days == 1 and step1.repetitions == 1
    step2 = calculate_sm2(
        ease_factor=step1.ease_factor,
        interval_days=step1.interval_days,
        repetitions=step1.repetitions,
        rating="good",
    )
    assert step2.interval_days == 6 and step2.repetitions == 2
    step3 = calculate_sm2(
        ease_factor=step2.ease_factor,
        interval_days=step2.interval_days,
        repetitions=step2.repetitions,
        rating="easy",
    )
    assert step3.interval_days >= 15
    forgot = calculate_sm2(
        ease_factor=step3.ease_factor,
        interval_days=step3.interval_days,
        repetitions=step3.repetitions,
        rating="again",
    )
    assert forgot.repetitions == 0 and forgot.interval_days == 1

    # Vocab CRUD + review + highlight map
    art_id = client.get("/api/articles").json()["articles"][0]["id"]
    sent_id = client.get(f"/api/articles/{art_id}").json()["sentences"][0]["id"]

    cv = client.post(
        "/api/vocab",
        json={
            "word": "ephemeral",
            "phonetic": "/ɪˈfem.ər.əl/",
            "meaning_context": "短暂的、转瞬即逝的",
            "meaning_general": "短暂的",
            "memory_tip": "词根 ephemer- (一天) + -al",
            "example_sentence": "Digital trends are often ephemeral.",
            "example_translation": "数字潮流往往转瞬即逝。",
            "article_id": art_id,
            "sentence_id": sent_id,
        },
    )
    assert cv.status_code == 200
    vocab_id = cv.json()["item"]["id"]

    hm = client.get("/api/vocab/highlight-map").json()["words"]
    assert "ephemeral" in hm

    rq = client.get("/api/vocab/review-queue").json()
    assert any(it["id"] == vocab_id for it in rq["items"])

    rev = client.post(f"/api/vocab/{vocab_id}/review", json={"rating": "good"})
    assert rev.status_code == 200
    assert rev.json()["item"]["repetitions"] == 1
    assert rev.json()["item"]["interval_days"] == 1

    # Anki UTF-8 BOM CSV export
    anki = client.get("/api/vocab/export/anki")
    assert anki.status_code == 200
    assert anki.content.startswith(b"\xef\xbb\xbf")
    csv_text = anki.content.decode("utf-8-sig")
    assert "Word,Phonetic,Meaning,ContextSentence,SentenceTranslation,ArticleTitle" in csv_text
    assert "ephemeral" in csv_text

    # Output Coach + Markdown review note export
    ev = client.post(
        f"/api/reader/articles/{art_id}/output/evaluate",
        json={
            "question": "Why does slow reading matter?",
            "difficulty": "opinion",
            "user_answer": "Slow reading helps me focus and learn real English.",
        },
    )
    assert ev.status_code == 200

    md = client.get(f"/api/articles/{art_id}/export/markdown")
    assert md.status_code == 200
    md_text = md.content.decode("utf-8")
    assert "## 三、本篇积累生词" in md_text
    assert "ephemeral" in md_text
    assert "## 四、实战口语与写作输出记录" in md_text

    # Focus logging & 90-day analytics dashboard
    fl = client.post("/api/analytics/focus", json={"minutes": 25, "article_id": art_id})
    assert fl.status_code == 200

    dash = client.get("/api/analytics/dashboard").json()
    assert dash["total_focus_minutes"] >= 25
    assert dash["streak_days"] >= 1
    assert len(dash["heatmap"]) == 90
    assert len(dash["trend"]) == 14


def test_feeds_crud_and_tts_audio_streaming(client: TestClient):
    f_add = client.post(
        "/api/feeds",
        json={"name": "Custom Test Feed", "url": "https://example.com/feed.xml", "category": "测试"},
    )
    assert f_add.status_code == 200
    fid = f_add.json()["feed"]["id"]
    assert client.delete(f"/api/feeds/{fid}").status_code == 200

    # Real edge-tts audio stream & HTTP 206 Range test
    art_id = client.get("/api/articles").json()["articles"][0]["id"]
    sent_id = client.get(f"/api/articles/{art_id}").json()["sentences"][0]["id"]
    audio_resp = client.get(f"/api/audio/sentence/{sent_id}?voice=en-US-AriaNeural")
    assert audio_resp.status_code == 200
    assert "audio/mpeg" in audio_resp.headers["content-type"]
    assert len(audio_resp.content) > 2000

    range_resp = client.get(
        f"/api/audio/sentence/{sent_id}?voice=en-US-AriaNeural",
        headers={"Range": "bytes=0-511"},
    )
    assert range_resp.status_code == 206
    assert len(range_resp.content) == 512


def test_v2_deep_analysis_qa_batch_preview_and_progress(client: TestClient):
    # 1. Settings analysis_style toggle
    s_put = client.put("/api/settings", json={"analysis_style": "exam"})
    assert s_put.status_code == 200
    assert s_put.json()["analysis_style"] == "exam"

    # 2. Import article with heading & quote block types
    imp = client.post(
        "/api/articles/import/text",
        json={
            "title": "V2 Structured Formatting Test",
            "source_name": "V2 Test",
            "content": (
                "## Core Thesis\n\n"
                "Prolonged cognitive deliberation fosters resilient analytical sophistication across unfamiliar domains.\n\n"
                "> \"Deliberate attention transforms fragmented noise into coherent understanding.\"\n\n"
                "Consequently, methodical practitioners routinely outperform impulsive multitaskers."
            ),
        },
    )
    assert imp.status_code == 200
    art_id = imp.json()["article"]["id"]

    detail = client.get(f"/api/articles/{art_id}").json()
    block_types = [s["block_type"] for s in detail["sentences"]]
    assert "heading" in block_types and "quote" in block_types and "paragraph" in block_types

    body_sent = next(s for s in detail["sentences"] if s["block_type"] == "paragraph")
    sent_id = body_sent["id"]

    # 3. V2 deep sentence analysis fields
    ra = client.post(f"/api/reader/sentences/{sent_id}/analyze")
    assert ra.status_code == 200
    analysis = ra.json()["analysis"]
    assert analysis["core_backbone_en"]
    assert analysis["simple_paraphrase"]
    assert len(analysis["pitfalls"]) >= 1
    assert analysis["listening_guide"]["breath_groups"]
    assert analysis["sentence_pattern"]["formula"]

    # 4. In-sentence follow-up Q&A CRUD
    qa_post = client.post(
        f"/api/reader/sentences/{sent_id}/qa",
        json={"question": "为什么这里用这个动词？"},
    )
    assert qa_post.status_code == 200
    qa_id = qa_post.json()["item"]["id"]
    qa_list = client.get(f"/api/reader/sentences/{sent_id}/qa").json()["items"]
    assert len(qa_list) == 1 and qa_list[0]["id"] == qa_id
    assert client.delete(f"/api/reader/qa/{qa_id}").status_code == 200

    # 5. Batch pre-analyze uncached sentences
    batch = client.post(f"/api/reader/articles/{art_id}/batch-analyze", json={"mode": "all", "limit": 10})
    assert batch.status_code == 200
    assert batch.json()["analyzed_count"] >= 2

    # 6. Pre-reading Top-10 difficult words preview
    preview = client.get(f"/api/articles/{art_id}/preview-words?limit=10")
    assert preview.status_code == 200
    assert len(preview.json()["words"]) >= 3

    # 7. Outline with hard_sentences & 5-question quiz with evidence_sentence_index
    outline = client.post(f"/api/reader/articles/{art_id}/outline").json()["outline"]
    assert len(outline["hard_sentences"]) >= 1
    assert outline["paragraphs"][0]["logic_connector"]

    quiz5 = client.post(f"/api/reader/articles/{art_id}/quiz?count=5").json()["quiz"]
    assert len(quiz5["questions"]) == 5
    assert quiz5["questions"][0]["evidence_sentence_index"] is not None

    # 8. Reading position breakpoint memory & analyzed sentence progress counts
    upd = client.patch(f"/api/articles/{art_id}", json={"last_sentence_index": 2}).json()["article"]
    assert upd["last_sentence_index"] == 2
    assert upd["analyzed_sentence_count"] >= 3
    assert upd["total_sentence_count"] == len(detail["sentences"])

    # 9. Vocab sort options
    for sort_mode in ("due_first", "newest", "mastery_asc", "alpha"):
        vr = client.get(f"/api/vocab?sort={sort_mode}")
        assert vr.status_code == 200


def test_fast_mode_and_auto_prefetch_toggle(client: TestClient):
    s_put = client.put("/api/settings", json={"analysis_style": "fast", "auto_prefetch": True})
    assert s_put.status_code == 200
    assert s_put.json()["analysis_style"] == "fast"
    assert s_put.json()["auto_prefetch"] is True

    art_id = client.get("/api/articles").json()["articles"][0]["id"]
    sent_id = client.get(f"/api/articles/{art_id}").json()["sentences"][0]["id"]

    # Fast mode returns lightweight breakdown without listening_guide / sentence_pattern
    r_fast = client.post(f"/api/reader/sentences/{sent_id}/analyze?force=true")
    assert r_fast.status_code == 200
    fast_analysis = r_fast.json()["analysis"]
    assert fast_analysis["idiomatic_translation"]
    assert fast_analysis["core_backbone_en"]
    assert fast_analysis["listening_guide"] is None
    assert fast_analysis["sentence_pattern"] is None

    # Per-sentence upgrade override to full tutor mode without changing global fast setting
    r_deep = client.post(f"/api/reader/sentences/{sent_id}/analyze?force=true&style=tutor")
    assert r_deep.status_code == 200
    deep_analysis = r_deep.json()["analysis"]
    assert deep_analysis["listening_guide"]["breath_groups"]
    assert deep_analysis["sentence_pattern"]["formula"]
    assert client.get("/api/settings").json()["analysis_style"] == "fast"

    # Toggle auto_prefetch back off
    s_off = client.put("/api/settings", json={"auto_prefetch": False})
    assert s_off.status_code == 200
    assert s_off.json()["auto_prefetch"] is False


def test_rss_initial_and_batch_difficulty_profiling(client: TestClient):
    from app.routers.feeds import _attach_initial_profiles

    long_body = (
        "Algorithmic accountability requires transparent methodologies and empirical validation. " * 25
    )
    entries = [
        {
            "title": "Full Embedded RSS Article",
            "url": "https://example.com/embedded-full",
            "summary": "Short summary.",
            "published": "2026-12-22T21:18:57Z",
            "source_name": "The Conversation",
            "_embedded_text": long_body,
        },
        {
            "title": "Summary Only RSS Article",
            "url": "https://example.com/summary-only",
            "summary": "Brief summary text here.",
            "published": "2026-12-22T21:18:57Z",
            "source_name": "BBC World News",
            "_embedded_text": "Brief summary text here.",
        },
    ]
    enriched = _attach_initial_profiles(entries, [], {})
    assert enriched[0]["profile_source"] == "full"
    assert enriched[0]["word_count"] >= 150
    assert enriched[0]["difficulty_level"] in ("beginner", "intermediate", "challenge")
    assert "_embedded_text" not in enriched[0]
    assert enriched[1]["profile_source"] == "pending"
    assert enriched[1]["word_count"] is None

    # Test batch endpoint fallback gracefully handles unreachable URLs without failing
    resp = client.post(
        "/api/feeds/profile-entries",
        json={
            "items": [
                {
                    "url": "http://127.0.0.1:1/unreachable-rss-test",
                    "title": "Unreachable Article",
                    "summary": "Pragmatic scientists evaluate complex climate policies across metropolitan regions.",
                    "source_name": "Test Feed",
                }
            ]
        },
    )
    assert resp.status_code == 200
    prof = resp.json()["profiles"]["http://127.0.0.1:1/unreachable-rss-test"]
    assert prof["profile_source"] == "summary"
    assert prof["difficulty_level"] in ("beginner", "intermediate", "challenge")


def test_phrase_lookup_audio_cleanup_and_rolling_auto_backup(client: TestClient, tmp_path: Path):
    import time

    # 1. Multi-word phrase lookup & save to vocab
    lp = client.post(
        "/api/vocab/lookup",
        json={
            "word": "  at odds with, ",
            "context_sentence": "The new policy is sharply at odds with public expectations.",
        },
    )
    assert lp.status_code == 200
    data = lp.json()
    assert data["word"] == "at odds with"
    assert data["lemma"] == "at odds with"
    assert data["meaning_context"]

    sv = client.post(
        "/api/vocab",
        json={
            "word": data["word"],
            "lemma": data["lemma"],
            "meaning_context": data["meaning_context"],
            "example_sentence": "The new policy is sharply at odds with public expectations.",
        },
    )
    assert sv.status_code == 200
    hm = client.get("/api/vocab/highlight-map").json()["words"]
    assert "at odds with" in hm

    # 2. Audio cache stats + 30-day cleanup + full cleanup
    audio_dir = tmp_path / "audio_cache"
    audio_dir.mkdir(parents=True, exist_ok=True)
    old_mp3 = audio_dir / "old_test.mp3"
    fresh_mp3 = audio_dir / "fresh_test.mp3"
    old_mp3.write_bytes(b"0" * 4096)
    fresh_mp3.write_bytes(b"1" * 2048)
    old_ts = time.time() - 40 * 86400
    os.utime(old_mp3, (old_ts, old_ts))

    st = client.get("/api/settings/storage")
    assert st.status_code == 200
    st_json = st.json()
    assert st_json["audio_file_count"] == 2
    assert st_json["audio_old_count"] == 1
    assert st_json["audio_old_bytes"] == 4096
    assert len(st_json["auto_backups"]) >= 1  # created automatically on startup!

    c30 = client.post("/api/settings/audio-cache/cleanup", json={"older_than_days": 30})
    assert c30.status_code == 200
    assert c30.json()["deleted_count"] == 1
    assert c30.json()["freed_bytes"] == 4096
    assert c30.json()["audio_file_count"] == 1
    assert fresh_mp3.exists() and not old_mp3.exists()

    c_all = client.post("/api/settings/audio-cache/cleanup", json={"older_than_days": 0})
    assert c_all.status_code == 200
    assert c_all.json()["deleted_count"] == 1
    assert c_all.json()["audio_file_count"] == 0

    # 3. Manual snapshot trigger + download + invalid filename rejection
    run_bk = client.post("/api/settings/auto-backups/run")
    assert run_bk.status_code == 200
    fname = run_bk.json()["filename"]
    assert fname.startswith("readflow-auto-") and fname.endswith(".json")

    dl = client.get(f"/api/settings/auto-backups/{fname}")
    assert dl.status_code == 200
    assert "tables" in dl.json()

    bad = client.get("/api/settings/auto-backups/evil.json")
    assert bad.status_code == 400

