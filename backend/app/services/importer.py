"""Web article extraction (trafilatura preserving headings/quotes) and RSS feed fetching."""
from __future__ import annotations

from collections import OrderedDict
import html
import json
import re
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlparse

import feedparser
import httpx
import trafilatura

DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
}


@dataclass
class ExtractedArticle:
    title: str
    content: str
    source_name: str
    source_url: str
    author: str = ""
    published_at: str = ""


# In-memory TTL LRU cache for recently fetched URLs (speeds up RSS preview -> 1-click import!)
_EXTRACTED_CACHE: OrderedDict[str, tuple[float, ExtractedArticle]] = OrderedDict()
_EXTRACTED_CACHE_MAX = 200
_EXTRACTED_CACHE_TTL = 1800.0  # 30 minutes


def get_cached_extracted_article(url: str) -> ExtractedArticle | None:
    key = url.strip()
    hit = _EXTRACTED_CACHE.get(key)
    if not hit:
        return None
    ts, article = hit
    if time.monotonic() - ts > _EXTRACTED_CACHE_TTL:
        _EXTRACTED_CACHE.pop(key, None)
        return None
    _EXTRACTED_CACHE.move_to_end(key)
    return article


def _put_cached_extracted_article(url: str, article: ExtractedArticle) -> None:
    key = url.strip()
    _EXTRACTED_CACHE[key] = (time.monotonic(), article)
    _EXTRACTED_CACHE.move_to_end(key)
    while len(_EXTRACTED_CACHE) > _EXTRACTED_CACHE_MAX:
        _EXTRACTED_CACHE.popitem(last=False)


def _strip_html(raw: str) -> str:
    if not raw:
        return ""
    text = re.sub(r"<script[^>]*>.*?</script>", " ", raw, flags=re.I | re.S)
    text = re.sub(r"<style[^>]*>.*?</style>", " ", text, flags=re.I | re.S)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.I)
    text = re.sub(r"</p>", "\n\n", text, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _domain_to_source(url: str) -> str:
    parsed = urlparse(url)
    host = parsed.netloc.lower()
    if host.startswith("www."):
        host = host[4:]
    return host or "网页抓取"


def _clean_markdown_body(md: str) -> str:
    """Keep section headings (##/###) and blockquotes (>), strip noisy markdown links/images."""
    if not md:
        return ""
    # Strip markdown images ![alt](url)
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", md)
    # Replace markdown links [label](url) with plain label
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    # Strip bold/italic wrappers cleanly
    text = re.sub(r"\*\*([^*]+)\*\*", r"\1", text)
    text = re.sub(r"__([^_]+)__", r"\1", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


async def fetch_and_extract_url(
    url: str,
    fallback_title: str | None = None,
    fallback_source: str | None = None,
    timeout: float = 20.0,
    use_cache: bool = True,
) -> ExtractedArticle:
    """Fetch a web URL and extract title, author, date, and clean structured text (with headings/quotes)."""
    target_url = url.strip()
    if not target_url.startswith(("http://", "https://")):
        target_url = "https://" + target_url

    if use_cache:
        cached = get_cached_extracted_article(target_url)
        if cached is not None:
            return cached

    async with httpx.AsyncClient(headers=DEFAULT_HEADERS, follow_redirects=True, timeout=timeout) as client:
        resp = await client.get(target_url)
        resp.raise_for_status()
        html_content = resp.text

    extracted_json = trafilatura.extract(
        html_content,
        url=target_url,
        output_format="json",
        include_comments=False,
        include_tables=False,
        no_fallback=False,
    )

    # Also extract markdown format to preserve ## subheadings and > quotes cleanly
    extracted_md = trafilatura.extract(
        html_content,
        url=target_url,
        output_format="markdown",
        include_formatting=True,
        include_comments=False,
        include_tables=False,
        no_fallback=False,
    )

    title = (fallback_title or "").strip()
    source_name = (fallback_source or "").strip()
    author = ""
    published_at = ""
    body_text = _clean_markdown_body(extracted_md or "")

    if extracted_json:
        try:
            meta = json.loads(extracted_json)
            if not body_text:
                body_text = (meta.get("text") or "").strip()
            if not title:
                title = (meta.get("title") or "").strip()
            if not source_name:
                source_name = (meta.get("sitename") or "").strip()
            author = (meta.get("author") or "").strip()
            published_at = (meta.get("date") or "").strip()
        except json.JSONDecodeError:
            pass

    if not body_text:
        plain = trafilatura.extract(html_content, url=target_url, include_comments=False)
        body_text = (plain or "").strip()

    if not body_text:
        paragraphs = re.findall(r"<p[^>]*>(.*?)</p>", html_content, flags=re.I | re.S)
        cleaned_ps = [_strip_html(p) for p in paragraphs]
        cleaned_ps = [p for p in cleaned_ps if len(p) > 40]
        body_text = "\n\n".join(cleaned_ps)

    if not body_text or len(body_text) < 40:
        raise ValueError("未能从该网址提取到有效正文（可能是反爬或付费墙页面），建议复制英文正文使用「粘贴文本」导入。")

    if not title:
        title_match = re.search(r"<title[^>]*>(.*?)</title>", html_content, flags=re.I | re.S)
        title = _strip_html(title_match.group(1)) if title_match else _domain_to_source(target_url)

    if not source_name:
        source_name = _domain_to_source(target_url)

    result = ExtractedArticle(
        title=title[:300],
        content=body_text,
        source_name=source_name[:120],
        source_url=target_url,
        author=author[:120],
        published_at=published_at[:64],
    )
    _put_cached_extracted_article(target_url, result)
    return result


def _extract_rss_embedded_text(entry: Any) -> str:
    """Extract the richest embedded text (content:encoded / Atom content / full summary) from an RSS entry."""
    candidates: list[str] = []
    content_blocks = getattr(entry, "content", None) or []
    if isinstance(content_blocks, list):
        parts = [_strip_html(blk.get("value", "")) for blk in content_blocks if isinstance(blk, dict)]
        joined = "\n\n".join(p for p in parts if p)
        if joined:
            candidates.append(joined)

    raw_summary = getattr(entry, "summary", "") or getattr(entry, "description", "") or ""
    stripped_summary = _strip_html(raw_summary)
    if stripped_summary:
        candidates.append(stripped_summary)

    return max(candidates, key=len) if candidates else ""


async def fetch_rss_entries(feed_url: str, feed_name: str, limit: int = 18) -> list[dict[str, Any]]:
    async with httpx.AsyncClient(headers=DEFAULT_HEADERS, follow_redirects=True, timeout=18.0) as client:
        resp = await client.get(feed_url)
        resp.raise_for_status()
        raw_xml = resp.text

    parsed = feedparser.parse(raw_xml)
    entries: list[dict[str, Any]] = []
    for entry in parsed.entries[:limit]:
        title = _strip_html(getattr(entry, "title", "") or "")
        link = (getattr(entry, "link", "") or "").strip()
        raw_summary = getattr(entry, "summary", "") or getattr(entry, "description", "") or ""
        summary = _strip_html(raw_summary)
        if len(summary) > 320:
            summary = summary[:317].rstrip() + "..."
        published = getattr(entry, "published", "") or getattr(entry, "updated", "") or ""
        embedded_text = _extract_rss_embedded_text(entry)
        if title and link:
            entries.append(
                {
                    "title": title,
                    "url": link,
                    "summary": summary,
                    "published": published,
                    "source_name": feed_name,
                    "_embedded_text": embedded_text,
                }
            )
    return entries
