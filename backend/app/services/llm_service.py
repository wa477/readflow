"""OpenAI-compatible LLM service (V2 Tutor-Level Depth), resilient JSON cleaner, and rich Mock Demo engine."""
from __future__ import annotations

import json
import re
from typing import Any, TypeVar

import httpx
from openai import AsyncOpenAI, BadRequestError, UnprocessableEntityError
from pydantic import BaseModel

from app.data_lists.basic_words import get_basic_words, lemmatize_word
from app.schemas import (
    ArticleOutlineResult,
    ArticleQuizResult,
    GrammarPoint,
    HardSentenceItem,
    KeyExpression,
    ListeningGuide,
    ModifierLayer,
    OutputCorrection,
    OutputFeedbackResult,
    OutputPromptItem,
    OutputPromptsResult,
    ParagraphOutline,
    PitfallItem,
    QuizQuestion,
    SentenceAnalysisResult,
    SentencePattern,
    StealableExpression,
    SyntaxChunk,
    WordLookupResult,
)

T = TypeVar("T", bound=BaseModel)

# Reusable Keep-Alive OpenAI clients & per-endpoint capability cache
_CLIENT_CACHE: dict[tuple[str, str], AsyncOpenAI] = {}
_ENDPOINT_CAPS: dict[tuple[str, str], dict[str, bool]] = {}


def get_llm_client(base_url: str, api_key: str) -> AsyncOpenAI:
    """Return a cached AsyncOpenAI client with HTTP keep-alive connection pooling."""
    norm_url = base_url.strip() or "https://api.openai.com/v1"
    norm_key = api_key.strip() or "ollama-local"
    cache_key = (norm_url, norm_key)
    client = _CLIENT_CACHE.get(cache_key)
    if client is None:
        http_client = httpx.AsyncClient(
            limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
            timeout=httpx.Timeout(75.0, connect=10.0),
        )
        client = AsyncOpenAI(
            api_key=norm_key,
            base_url=norm_url,
            http_client=http_client,
            max_retries=1,
        )
        _CLIENT_CACHE[cache_key] = client
    return client


def _get_endpoint_caps(base_url: str, model: str) -> dict[str, bool]:
    key = (base_url.strip().lower(), model.strip().lower())
    caps = _ENDPOINT_CAPS.get(key)
    if caps is None:
        # Providers like Aliyun MaaS/DashScope/DeepSeek/Ollama often support enable_thinking=False
        # to skip huge hidden reasoning chains (saving 5x-10x latency!).
        # Native OpenAI & Google Gemini OpenAI-compat reject unknown `enable_thinking` field.
        is_strict_openai_or_google = (
            "api.openai.com" in key[0]
            or "generativelanguage.googleapis.com" in key[0]
        )
        caps = {
            "json_object": True,
            "disable_thinking": not is_strict_openai_or_google,
        }
        _ENDPOINT_CAPS[key] = caps
    return caps


async def _create_completion_fast(
    *,
    base_url: str,
    api_key: str,
    model: str,
    messages: list[dict[str, str]],
    temperature: float,
    want_json: bool,
    max_tokens: int | None = None,
) -> Any:
    """Call chat completions with thinking disabled (when supported) and cached param capability fallback."""
    client = get_llm_client(base_url, api_key)
    caps = _get_endpoint_caps(base_url, model)

    def _build_kwargs(use_json: bool, disable_thinking: bool) -> dict[str, Any]:
        kw: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
        }
        if max_tokens is not None:
            kw["max_tokens"] = max_tokens
        if use_json:
            kw["response_format"] = {"type": "json_object"}
        if disable_thinking:
            kw["extra_body"] = {"enable_thinking": False}
        return kw

    use_json = want_json and caps["json_object"]
    disable_thinking = caps["disable_thinking"]

    for _ in range(3):
        try:
            return await client.chat.completions.create(
                **_build_kwargs(use_json=use_json, disable_thinking=disable_thinking)
            )
        except (BadRequestError, UnprocessableEntityError) as exc:
            err_lower = str(exc).lower()
            if disable_thinking and ("enable_thinking" in err_lower or "extra" in err_lower or "unknown" in err_lower or "unrecognized" in err_lower):
                caps["disable_thinking"] = False
                disable_thinking = False
                continue
            if use_json and ("response_format" in err_lower or "json_object" in err_lower):
                caps["json_object"] = False
                use_json = False
                continue
            # Generic 400 fallback: drop optional flags one by one
            if disable_thinking:
                caps["disable_thinking"] = False
                disable_thinking = False
                continue
            if use_json:
                caps["json_object"] = False
                use_json = False
                continue
            raise

    return await client.chat.completions.create(
        **_build_kwargs(use_json=False, disable_thinking=False)
    )


def clean_and_parse_json(raw_text: str) -> dict[str, Any]:
    """Robustly extract and parse a JSON object from LLM text (handles markdown fences & prose)."""
    if not raw_text or not raw_text.strip():
        raise ValueError("LLM 返回内容为空")

    text = raw_text.strip()

    fence_match = re.search(r"```(?:json|JSON)?\s*([\s\S]*?)```", text)
    if fence_match:
        text = fence_match.group(1).strip()

    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    start_idx = text.find("{")
    end_idx = text.rfind("}")
    if start_idx != -1 and end_idx != -1 and end_idx > start_idx:
        candidate = text[start_idx : end_idx + 1]
        candidate_fixed = re.sub(r",\s*([}\]])", r"\1", candidate)
        try:
            parsed = json.loads(candidate_fixed)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError as exc:
            raise ValueError(f"无法将模型输出解析为有效 JSON：{exc}") from exc

    raise ValueError("模型输出中未找到合法的 JSON 对象")


def _should_use_mock(settings: dict[str, str]) -> bool:
    mock_flag = settings.get("mock_mode", "true").lower() == "true"
    api_key = settings.get("llm_api_key", "").strip()
    base_url = settings.get("llm_base_url", "").strip()
    is_local_ollama = "localhost" in base_url or "127.0.0.1" in base_url
    if mock_flag:
        return True
    if not api_key and not is_local_ollama:
        return True
    return False


async def _call_llm_json(
    settings: dict[str, str],
    system_prompt: str,
    user_prompt: str,
    schema_cls: type[T],
    temperature: float = 0.25,
    max_tokens: int | None = None,
) -> T:
    base_url = settings.get("llm_base_url", "https://api.openai.com/v1").strip() or "https://api.openai.com/v1"
    api_key = settings.get("llm_api_key", "").strip() or "ollama-local"
    model = settings.get("llm_model", "gpt-4o-mini").strip() or "gpt-4o-mini"

    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]
    resp = await _create_completion_fast(
        base_url=base_url,
        api_key=api_key,
        model=model,
        messages=messages,
        temperature=temperature,
        want_json=True,
        max_tokens=max_tokens,
    )

    raw_content = resp.choices[0].message.content or ""
    data = clean_and_parse_json(raw_content)
    data["is_mock"] = False
    return schema_cls.model_validate(data)


async def _call_llm_text(
    settings: dict[str, str],
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.3,
    max_tokens: int | None = 600,
) -> str:
    base_url = settings.get("llm_base_url", "https://api.openai.com/v1").strip() or "https://api.openai.com/v1"
    api_key = settings.get("llm_api_key", "").strip() or "ollama-local"
    model = settings.get("llm_model", "gpt-4o-mini").strip() or "gpt-4o-mini"

    resp = await _create_completion_fast(
        base_url=base_url,
        api_key=api_key,
        model=model,
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        temperature=temperature,
        want_json=False,
        max_tokens=max_tokens,
    )
    return (resp.choices[0].message.content or "").strip()


# ---------- Rich V2 Mock Generators ----------

def _mock_analyze_sentence(sentence: str, analysis_style: str = "tutor") -> SentenceAnalysisResult:
    text = sentence.strip()
    words = re.findall(r"[A-Za-z]+(?:-[A-Za-z]+)*", text)
    basic = get_basic_words()

    chunks: list[SyntaxChunk] = []
    parts = [p.strip() for p in re.split(r"(,\s*)", text) if p.strip()]
    merged_clauses: list[str] = []
    i = 0
    while i < len(parts):
        seg = parts[i]
        if i + 1 < len(parts) and parts[i + 1].startswith(","):
            seg = seg + parts[i + 1].rstrip()
            i += 2
        else:
            i += 1
        merged_clauses.append(seg)

    subordinators = (
        "when ", "while ", "although ", "though ", "because ", "if ", "instead of ",
        "across ", "in ", "for ", "to ", "inspired by ", "more unexpectedly",
    )
    relatives = ("that ", "which ", "who ", "where ")

    modifier_layers: list[ModifierLayer] = []
    core_parts: list[str] = []

    for idx, clause in enumerate(merged_clauses):
        lower = clause.lower()
        if idx == 0 and any(lower.startswith(s) for s in subordinators) and len(merged_clauses) > 1:
            chunks.append(
                SyntaxChunk(
                    text=clause,
                    role="adverbial",
                    role_label="状语/背景铺垫",
                    explanation="置于句首交代背景、条件或方式，阅读时可先划括号，真正主角在逗号之后。",
                )
            )
            modifier_layers.append(
                ModifierLayer(
                    fragment=clause,
                    modifies="整个主句",
                    layer_type="句首状语铺垫",
                    removable=True,
                    explanation="交代动作发生的背景或前提；即使先拿掉它，后面的主干依然语法完整。",
                )
            )
        elif any(lower.startswith(r) for r in relatives):
            chunks.append(
                SyntaxChunk(
                    text=clause,
                    role="attributive",
                    role_label="定语/补充从句",
                    explanation="紧贴前面名词或分句，进一步限定范围或补充解释结果。",
                )
            )
            modifier_layers.append(
                ModifierLayer(
                    fragment=clause,
                    modifies="前文核心名词或主句",
                    layer_type="后置定语/从句",
                    removable=True,
                    explanation="用来给前面的核心概念贴标签、加细节，中文翻译时通常提前到名词前或拆成独立短句。",
                )
            )
        elif idx > 0 and idx < len(merged_clauses) - 1 and len(clause.split()) <= 8:
            chunks.append(
                SyntaxChunk(
                    text=clause,
                    role="parenthetical",
                    role_label="插入语/同位成分",
                    explanation="双逗号夹住的补充成分，精读抓主干时可以先跳过去，读懂大意再回看。",
                )
            )
            modifier_layers.append(
                ModifierLayer(
                    fragment=clause,
                    modifies="相邻主干成分",
                    layer_type="插入语",
                    removable=True,
                    explanation="不影响核心主谓结构，起强调、限定或举例说明的作用。",
                )
            )
        else:
            verb_match = re.search(
                r"\b(is|are|was|were|has|have|had|can|could|will|would|may|might|note|notes|suggest|suggests|combine|grow|trap|require|turns|constructs|strengthen|sharpens|report|restores|argued|remain|remains|begun|creating)\b",
                clause,
                flags=re.I,
            )
            if verb_match and verb_match.start() > 3:
                subj = clause[: verb_match.start()].strip()
                pred = clause[verb_match.start() : verb_match.end()].strip()
                rest = clause[verb_match.end() :].strip()
                if subj:
                    chunks.append(
                        SyntaxChunk(
                            text=subj,
                            role="subject",
                            role_label="主语",
                            explanation="全句核心主体，发出核心动作或被评价的对象。",
                        )
                    )
                    core_parts.append(" ".join(subj.split()[:4]))
                chunks.append(
                    SyntaxChunk(
                        text=pred,
                        role="predicate",
                        role_label="核心谓语",
                        explanation="全句的动词引擎，决定时态与动作方向。",
                    )
                )
                core_parts.append(pred)
                if rest:
                    chunks.append(
                        SyntaxChunk(
                            text=rest,
                            role="object",
                            role_label="宾语/核心补足",
                            explanation="承接谓语动词，给出具体对象、状态或结果。",
                        )
                    )
                    core_parts.append(" ".join(rest.split()[:4]))
            else:
                chunks.append(
                    SyntaxChunk(
                        text=clause,
                        role="object" if idx > 0 else "subject",
                        role_label="核心主干" if idx == 0 else "并列/承接成分",
                        explanation="推进核心论述，与前文紧密衔接。",
                    )
                )
                core_parts.append(" ".join(clause.split()[:5]))

    core_backbone_en = " ".join(core_parts).strip() or " ".join(words[:7])
    if len(core_backbone_en.split()) > 12:
        core_backbone_en = " ".join(core_backbone_en.split()[:10]) + "..."

    # Detect realistic pitfalls
    lower_full = text.lower()
    pitfalls: list[PitfallItem] = []
    if re.search(r"\b(it|this|these|they|their|that)\b", lower_full):
        pitfalls.append(
            PitfallItem(
                category="指代还原",
                target="句中代词 / 指示词（it / this / these / that）",
                explanation="外刊高频陷阱：遇到代词切忌一扫而过，请往前找最近的核心名词复原指代对象（开启真实 LLM 后会自动结合上文精准定位原词）。",
            )
        )
    if "afford" in lower_full or "address" in lower_full or "trap" in lower_full or "triage" in lower_full:
        pitfalls.append(
            PitfallItem(
                category="熟词僻义",
                target="外刊引申动词/名词",
                explanation="很多基础词在外刊里会取抽象引申义（例如 afford 常译为「提供/给予」而非仅仅「买得起」），结合宾语判断最稳妥。",
            )
        )
    if not pitfalls:
        pitfalls.append(
            PitfallItem(
                category="省略与修饰陷阱",
                target="修饰语后置习惯",
                explanation="中文习惯把定语全堆在名词前面，而英文喜欢把长定语（介词短语、分词、定语从句）甩在名词后面，切忌从右往左硬倒腾。",
            )
        )

    # Listening guide: breath groups + stressed words + linking tips
    breath_groups = " / ".join(c.text for c in chunks)
    stressed_words = [w for w in words if len(w) >= 6][:5] or words[:4]
    linking_tips = [
        "意群内连读：介词/冠词（in / of / the / an / to）通常会弱读且与后面实词连成一个整体，切勿逐词停顿。",
        "重读节奏：优先听清上方列出的核心实词重音，虚词一带而过即可抓住整句大意。",
    ]

    # Grammar points
    grammar_points: list[GrammarPoint] = []
    if "not only" in lower_full and "but" in lower_full:
        grammar_points.append(
            GrammarPoint(
                title="Not only ... but also 部分倒装",
                explanation="Not only 放在句首时，前半句必须将助动词（does/did/can）提前到主语前，形成「Not only + 助动词 + 主语 + 动词原形」的倒装结构。",
                exam_tag="考研/六级必考倒装",
            )
        )
    if re.search(r"\b(that|which|who)\b", lower_full):
        grammar_points.append(
            GrammarPoint(
                title="定语从句 / 宾语从句嵌套拆分",
                explanation="遇到 that/which/who 先用括号标出从句起点与终点，先读括号外主干，再把括号内当作补充说明顺译。",
                exam_tag="四六级长难句核心",
            )
        )
    if not grammar_points:
        grammar_points.append(
            GrammarPoint(
                title="长句顺译与主干锁定法",
                explanation="按英文原始意群顺序逐块消化，先确定「谁 + 做什么」，再把状语与定语自然衔接成顺畅中文。",
                exam_tag="考研冲刺提速" if analysis_style == "exam" else "弱基础顺译技巧",
            )
        )

    interesting: list[str] = []
    seen = set()
    for w in words:
        lw = w.lower()
        if len(lw) >= 6 and lw not in basic and lemmatize_word(lw, basic) not in basic and lw not in seen:
            seen.add(lw)
            interesting.append(w)
        if len(interesting) >= 3:
            break
    if len(interesting) < 2:
        for w in words:
            lw = w.lower()
            if len(lw) >= 5 and lw not in seen:
                seen.add(lw)
                interesting.append(w)
            if len(interesting) >= 2:
                break

    key_expressions = [
        KeyExpression(
            phrase=w.lower(),
            phonetic=f"/{w.lower()}/",
            meaning=f"【演示释义】本句核心高价值词「{w}」（在设置中心填好真实 API Key 并关闭本地演示模式后，将输出名师级精准语境释义）。",
            example=f"Paying close attention to '{w.lower()}' in authentic articles helps you use it naturally.",
            example_translation=f"在真实外刊中留意「{w.lower()}」的搭配，能帮你自然地用到自己的表达中。",
        )
        for w in interesting
    ]

    if analysis_style == "fast":
        return SentenceAnalysisResult(
            idiomatic_translation=f"【轻量速读演示】{text}（配置真实 API Key 后输出极速精简解析）",
            literal_translation="",
            backbone_summary="先抓住核心主谓宾主干，再顺读修饰成分即可快速理解。",
            core_backbone_en=core_backbone_en,
            core_backbone_zh="核心主干精炼译文",
            simple_paraphrase="",
            syntax_chunks=chunks,
            modifier_layers=[],
            pitfalls=[],
            listening_guide=None,
            sentence_pattern=None,
            grammar_points=grammar_points[:1],
            key_expressions=[
                KeyExpression(
                    phrase=e.phrase,
                    phonetic=e.phonetic,
                    meaning=e.meaning,
                    example="",
                    example_translation="",
                )
                for e in key_expressions[:2]
            ],
            is_mock=True,
        )

    style_label = "考研深度模式" if analysis_style == "exam" else "保姆级精讲"
    return SentenceAnalysisResult(
        idiomatic_translation=f"【本地演示模式 · {style_label}】{text}（提示：前往右上角「设置中心」填入真实 API Key 并关闭演示模式，即可解锁完整 AI 名师级精解。）",
        literal_translation=f"【按英文语序顺译】{' / '.join(c.text for c in chunks)}",
        backbone_summary="先抓住极简核心骨架（谁做了什么），再按下方修饰层级逐个挂回定语和状语。",
        core_backbone_en=core_backbone_en,
        core_backbone_zh="【骨架极简中文】核心主体 + 核心动作/状态（接入真实 LLM 后精准提炼极简 10 字主干）。",
        simple_paraphrase="In plain English: This sentence explains a core idea clearly by pairing a concrete observation with its deeper consequence.",
        syntax_chunks=chunks,
        modifier_layers=modifier_layers,
        pitfalls=pitfalls,
        listening_guide=ListeningGuide(
            breath_groups=breath_groups,
            stressed_words=stressed_words,
            linking_tips=linking_tips,
        ),
        sentence_pattern=SentencePattern(
            formula="[背景/方式状语], [核心主语] + [精准动词] + [核心结果/影响]",
            usage_tip="外刊和考研大作文最爱用的高级展开结构：前半句铺垫场景，后半句抛出观点。",
            spoken_imitation_en="In a world full of notifications, simply turning off your phone for an hour feels surprisingly liberating.",
            spoken_imitation_zh="在充满消息弹窗的世界里，仅仅关掉手机一小时都会让人感到出奇的轻松。",
            exam_imitation_en="In an era driven by instant gratification, cultivating deep focus has become an indispensable competitive advantage.",
            exam_imitation_zh="在即时满足盛行的时代，培养深度专注力已成为不可或缺的核心竞争力。",
        ),
        grammar_points=grammar_points,
        key_expressions=key_expressions,
        is_mock=True,
    )


def _mock_generate_outline(
    title: str,
    paragraphs: list[tuple[int, str]],
    sentences: list[dict[str, Any]],
) -> ArticleOutlineResult:
    roles = ["引出背景与核心问题", "展开原理解析与论据支撑", "呈现实际影响与延伸洞见", "深化讨论与总结观点"]
    connectors = ["开篇立意（现象切入）", "因果/机制递进", "实证举例支撑", "转折升华与总结"]
    para_items = []
    for idx, (p_idx, p_text) in enumerate(paragraphs):
        snippet = p_text[:110].rstrip() + ("..." if len(p_text) > 110 else "")
        para_items.append(
            ParagraphOutline(
                paragraph_index=p_idx,
                role=roles[min(idx, len(roles) - 1)],
                logic_connector=connectors[min(idx, len(connectors) - 1)],
                summary=f"第 {idx + 1} 段围绕「{snippet}」展开论证，承接全文核心主线。",
            )
        )

    # Pick top 3-5 longest non-heading sentences as hard sentences
    ranked_sents = sorted(
        [s for s in sentences if s.get("block_type", "paragraph") != "heading"],
        key=lambda s: len(s.get("text", "").split()),
        reverse=True,
    )[: min(4, len(sentences))]

    hard_sentences = [
        HardSentenceItem(
            sentence_index=int(s["sentence_index"]),
            difficulty_tag=f"{len(s['text'].split())} 词长难句",
            reason="句长较长且包含多层定状修饰或从句嵌套，建议点击跳转做骨架剥离精读。",
        )
        for s in ranked_sents
    ]

    return ArticleOutlineResult(
        main_idea=f"【演示大纲】本文《{title}》围绕核心议题，从现实背景切入，分析关键机制与深层原因，并揭示其对个体或社会的长期意义。",
        author_attitude="客观审慎且积极肯定（Constructive & Analytical）",
        attitude_evidence="文中多采用现象对比与实证研究口吻，强调长期正向价值（接入真实 LLM 后将精准摘录原文立场词句）。",
        structure_type="现象引入 → 机制剖析 → 价值升华（四六级/考研高频议论文结构）",
        paragraphs=para_items,
        hard_sentences=hard_sentences,
        is_mock=True,
    )


def _mock_generate_quiz(
    title: str,
    sentences: list[dict[str, Any]],
    question_count: int = 3,
) -> ArticleQuizResult:
    body_sents = [s for s in sentences if s.get("block_type", "paragraph") != "heading"] or sentences
    s0 = body_sents[0] if body_sents else {"sentence_index": 0, "text": title}
    s_mid = body_sents[len(body_sents) // 2] if body_sents else s0
    s_last = body_sents[-1] if body_sents else s0

    all_questions = [
        QuizQuestion(
            question=f'What is the central focus of the passage "{title}"?',
            question_type="主旨大意题",
            options=[
                "A. Exploring why deliberate, well-designed solutions outperform superficial habits.",
                "B. Arguing that modern life should completely reject all new developments.",
                "C. Listing unrelated historical anecdotes without a clear thesis.",
                "D. Criticizing all researchers for exaggerating minor trends.",
            ],
            correct_index=0,
            explanations=[
                "A 正确：准确概括了全文围绕核心现象展开机制分析与正向价值的论证主线。",
                "B 错误：属于「过度绝对化」干扰项，原文并未主张彻底抛弃现代发展。",
                "C 错误：与文章严谨的递进式逻辑结构相反。",
                "D 错误：无中生有，原文对相关研究者或实践者持客观认可态度。",
            ],
            evidence_sentence_index=int(s0["sentence_index"]),
            evidence_quote=s0["text"][:140],
        ),
        QuizQuestion(
            question="According to the opening section of the passage, what context does the author highlight first?",
            question_type="细节理解题",
            options=[
                "A. A complete lack of public interest in everyday improvements.",
                f"B. The tension introduced in the opening statement regarding {title[:42]}...",
                "C. An urgent legal ban scheduled to take effect next month.",
                "D. A financial crisis caused exclusively by local universities.",
            ],
            correct_index=1,
            explanations=[
                "A 错误：原文并未否定公众兴趣。",
                "B 正确：直接对应首段核心铺垫句，点击下方「回文定位」即可查看原句依据。",
                "C 错误：属于典型的「无中生有」干扰项。",
                "D 错误：原文未提及相关金融危机。",
            ],
            evidence_sentence_index=int(s0["sentence_index"]),
            evidence_quote=s0["text"][:140],
        ),
        QuizQuestion(
            question="What is the author's overall tone toward the subject discussed in the passage?",
            question_type="观点态度题",
            options=[
                "A. Dismissive and sarcastic.",
                "B. Indifferent and detached.",
                "C. Analytical and cautiously optimistic.",
                "D. Anxious and entirely pessimistic.",
            ],
            correct_index=2,
            explanations=[
                "A 错误：文中没有轻蔑或讽刺语气。",
                "B 错误：作者明确阐述了积极影响，并非漠不关心。",
                "C 正确：外刊评论常见立场——基于事实客观剖析并展现审慎乐观。",
                "D 错误：过于悲观，与文章结尾的建设性基调不符。",
            ],
            evidence_sentence_index=int(s_last["sentence_index"]),
            evidence_quote=s_last["text"][:140],
        ),
        QuizQuestion(
            question="What mechanism or key factor is emphasized in the middle of the article?",
            question_type="推理判断题",
            options=[
                "A. Short-term shortcuts generally produce the strongest lasting change.",
                "B. Deeper structural engagement creates stronger, longer-lasting benefits.",
                "C. External incentives are the only factor that ever matters.",
                "D. Traditional practices are impossible to adapt to modern environments.",
            ],
            correct_index=1,
            explanations=[
                "A 错误：与原文强调的深度投入方向相反。",
                "B 正确：呼应文章中段关于深层机制带来持久回报的论述。",
                "C 错误：属于「唯一化/绝对化」陷阱。",
                "D 错误：原文恰恰展示了现代语境下的有效实践。",
            ],
            evidence_sentence_index=int(s_mid["sentence_index"]),
            evidence_quote=s_mid["text"][:140],
        ),
        QuizQuestion(
            question="What can readers reasonably infer from the concluding part of the passage?",
            question_type="主旨推断题",
            options=[
                "A. Small intentional changes can yield meaningful real-world rewards over time.",
                "B. Only academic specialists can benefit from the approach described.",
                "C. The phenomenon discussed has already disappeared globally.",
                "D. Readers should avoid questioning established assumptions.",
            ],
            correct_index=0,
            explanations=[
                "A 正确：总结段明确指向可持续、有意识的实践会在真实生活中产生正向价值。",
                "B 错误：缩小了原文受众范围。",
                "C 错误：与现实趋势相反。",
                "D 错误：原文鼓励批判性理解与主动体验。",
            ],
            evidence_sentence_index=int(s_last["sentence_index"]),
            evidence_quote=s_last["text"][:140],
        ),
    ]
    return ArticleQuizResult(questions=all_questions[: max(1, min(5, question_count))], is_mock=True)


def _mock_output_prompts(title: str) -> OutputPromptsResult:
    return OutputPromptsResult(
        prompts=[
            OutputPromptItem(
                question=f'In 2–3 simple sentences, how would you explain the main idea of "{title}" to a friend over coffee?',
                difficulty="fact",
                difficulty_label="Lv.1 事实复述",
                hint="试着用一句话概括现象 + 一句话说明原因（如 Basically, the article talks about...）",
            ),
            OutputPromptItem(
                question="Do you personally relate to the problem or solution described in this article? Why or why not?",
                difficulty="opinion",
                difficulty_label="Lv.2 个人观点",
                hint="可以用 I totally relate to... / From my own experience... 开头，想不起的词可用中文括号代替。",
            ),
            OutputPromptItem(
                question="If you could apply one insight from this piece to your daily routine or your city next month, what small change would you start with?",
                difficulty="extension",
                difficulty_label="Lv.3 延伸联想",
                hint="尝试用 If I could..., I would start by... 表达一个小而具体的行动想法。",
            ),
        ],
        is_mock=True,
    )


def _mock_evaluate_output(question: str, user_answer: str) -> OutputFeedbackResult:
    cleaned = user_answer.strip()
    has_cn = bool(re.search(r"[\u4e00-\u9fff]", cleaned))
    corrections = []
    if has_cn:
        corrections.append(
            OutputCorrection(
                original="句子中夹杂了中文括号占位词",
                corrected="已在下方升级版中自动替换为地道英文表达",
                reason="输出阶段用中文占位是极好的流利度策略！重点是记住升级版里对应的自然词块。",
            )
        )
    else:
        corrections.append(
            OutputCorrection(
                original=cleaned[:90],
                corrected="句意清晰流畅，可进一步用动词词块替代偏平淡的表达",
                reason="整体意思完全能让母语者听懂；加入自然过渡词（honestly / in the long run）会更像真实聊天。",
            )
        )

    return OutputFeedbackResult(
        encouragement="非常棒的输出尝试！你的核心观点已经表达得很清楚了（当前为本地演示模式，接入真实 LLM 后将针对你的每个词做精准母语级诊断）。",
        corrections=corrections,
        natural_spoken_upgrade=(
            "Honestly, this article really hit home for me. It made me realize that slowing down and focusing on "
            "small, intentional habits actually pays off much more in the long run."
        ),
        formal_written_upgrade=(
            "This passage underscores a compelling insight: cultivating deliberate, sustainable practices yields "
            "far more enduring benefits than chasing rapid yet fragmented efficiency."
        ),
        stealable_expressions=[
            StealableExpression(
                phrase="hit home",
                phonetic="/hɪt hoʊm/",
                meaning="戳中内心、让人深有感触（极高频日常口语）",
                example="Her comment about digital fatigue really hit home.",
            ),
            StealableExpression(
                phrase="pay off in the long run",
                phonetic="/peɪ ɒf ɪn ðə lɒŋ rʌn/",
                meaning="从长远来看终有回报",
                example="Daily intensive reading always pays off in the long run.",
            ),
            StealableExpression(
                phrase="yield enduring benefits",
                phonetic="/jiːld ɪnˈdjʊərɪŋ ˈbenɪfɪts/",
                meaning="带来持久收益（考研/雅思书面加分表达）",
                example="Consistent reflection yields enduring benefits for critical thinking.",
            ),
        ],
        is_mock=True,
    )


# ---------- Public Service Functions ----------

async def analyze_sentence(
    settings: dict[str, str],
    sentence_text: str,
    article_title: str = "",
    prev_sentence: str = "",
    next_sentence: str = "",
) -> SentenceAnalysisResult:
    analysis_style = settings.get("analysis_style", "tutor")
    if _should_use_mock(settings):
        return _mock_analyze_sentence(sentence_text, analysis_style=analysis_style)

    if analysis_style == "fast":
        fast_prompt = """你是高效外刊精读教练。请以**极简高密度**风格拆解目标句，仅输出合法 JSON（严控总字数在 320–520 字内，直击核心，零废话）：
{
  "idiomatic_translation": "自然地道中文意译",
  "core_backbone_en": "极简英文主干（3–10词）",
  "core_backbone_zh": "极简主干中文（≤14字）",
  "backbone_summary": "1句点透句子结构（≤30字）",
  "syntax_chunks": [
    {
      "text": "连续意群（合并为3–5块覆盖原句）",
      "role": "subject|predicate|object|attributive|adverbial|parenthetical|complement|connector|other",
      "role_label": "简短标签如 主语/谓语/定语/状语",
      "explanation": "≤15字作用说明"
    }
  ],
  "grammar_points": [
    {
      "title": "1–2个最核心语法/指代/熟词僻义难点",
      "explanation": "简明点拨（≤35字）",
      "exam_tag": "如 长难句/考研高频/熟词僻义"
    }
  ],
  "key_expressions": [
    {
      "phrase": "2–3个高价值词块或生词",
      "phonetic": "IPA音标",
      "meaning": "语境精准中文释义（≤20字）"
    }
  ]
}"""
        context_lines = [f"标题：{article_title}"]
        if prev_sentence:
            context_lines.append(f"上句：{prev_sentence}")
        context_lines.append(f"目标句：{sentence_text}")
        return await _call_llm_json(
            settings,
            fast_prompt,
            "\n".join(context_lines),
            SentenceAnalysisResult,
            temperature=0.15,
            max_tokens=950,
        )

    style_instruction = (
        "风格：【保姆级精讲】用通俗大白话直击核心，杜绝语法黑话和重复啰嗦。"
        if analysis_style != "exam"
        else "风格：【考研/六级冲刺】聚焦长难句主干、真题陷阱（熟词僻义/跨句指代/非谓语）与高分书面迁移，精炼无废话。"
    )

    system_prompt = f"""你是外刊精读名师。{style_instruction}
请结合上下文对目标句做**高密度、精炼直白**的拆解，仅输出严格合法 JSON（不加多余解释，控制总字数在 900–1300 字内以保证极速响应）：
{{
  "idiomatic_translation": "自然地道中文意译",
  "literal_translation": "按英文语序用 / 分隔意群的中文顺译",
  "core_backbone_en": "去修饰后的极简英文主干（3–10词）",
  "core_backbone_zh": "极简主干中文（≤15字）",
  "backbone_summary": "1句话点透主干与修饰怎么组装（≤45字）",
  "simple_paraphrase": "用最简单的 B1 日常英文改写本句",
  "syntax_chunks": [
    {{
      "text": "原句连续意群（按合理意群合并为3–6块，拼起来覆盖原句）",
      "role": "subject|predicate|object|attributive|adverbial|parenthetical|complement|connector|other",
      "role_label": "简短标签如 主语/谓语/定语从句/状语",
      "explanation": "作用说明（10–25字）"
    }}
  ],
  "modifier_layers": [
    {{
      "fragment": "1–3个核心修饰语/从句",
      "modifies": "所修饰的词或主句",
      "layer_type": "修饰类型",
      "removable": true,
      "explanation": "简明作用（≤25字）"
    }}
  ],
  "pitfalls": [
    {{
      "category": "指代还原|熟词僻义|省略补全|易错陷阱",
      "target": "具体词或结构",
      "explanation": "1–2个最易错痛点解析（≤35字）"
    }}
  ],
  "listening_guide": {{
    "breath_groups": "用 / 标出自然朗读停顿",
    "stressed_words": ["3–5个核心重读实词"],
    "linking_tips": ["1–2条具体连读/弱读提醒（每条≤25字）"]
  }},
  "sentence_pattern": {{
    "formula": "1个可复用黄金句型公式",
    "usage_tip": "适用场景（≤25字）",
    "spoken_imitation_en": "1句日常口语仿写",
    "spoken_imitation_zh": "口语仿写译文",
    "exam_imitation_en": "1句考研/六级书面仿写",
    "exam_imitation_zh": "书面仿写译文"
  }},
  "grammar_points": [
    {{
      "title": "1–2个核心语法考点",
      "explanation": "拆解与识别技巧（25–50字）",
      "exam_tag": "如 考研高频/六级考点"
    }}
  ],
  "key_expressions": [
    {{
      "phrase": "2–3个高价值词块或熟词僻义",
      "phonetic": "IPA音标",
      "meaning": "语境精准释义+常见搭配（≤25字）",
      "example": "1句简短例句",
      "example_translation": "例句译文"
    }}
  ]
}}"""

    context_lines = [f"标题：{article_title}"]
    if prev_sentence:
        context_lines.append(f"上句：{prev_sentence}")
    context_lines.append(f"目标句：{sentence_text}")
    if next_sentence:
        context_lines.append(f"下句：{next_sentence}")

    return await _call_llm_json(
        settings,
        system_prompt,
        "\n".join(context_lines),
        SentenceAnalysisResult,
        temperature=0.2,
        max_tokens=2000,
    )


async def answer_sentence_question(
    settings: dict[str, str],
    *,
    article_title: str,
    sentence_text: str,
    prev_sentence: str,
    analysis_summary: str,
    question: str,
    history: list[dict[str, str]],
) -> str:
    """Answer an interactive follow-up question about a specific sentence."""
    if _should_use_mock(settings):
        return (
            f"【本地演示模式 · 追问回答】关于你问的「{question}」：\n"
            f"在这句话（“{sentence_text[:68]}...”）里，建议先剥离逗号前后的修饰成分，重点关注主句谓语动词的时态与逻辑主语。\n"
            "提示：前往「设置中心」配置真实 LLM API Key 并关闭本地演示模式，即可获得针对你具体问题的 1 对 1 实时名师答疑！"
        )

    system_prompt = (
        "你是一位耐心、清晰、极其专业的英语精读一对一老师。学生正在精读一句外刊英文，并对某个语法、词汇、逻辑或听觉细节发起了追问。"
        "请直接针对学生的问题用清晰通俗的中文回答（可适当举 1 个简短对比例子），条理分明，控制在 120-260 字左右，不要废话。"
    )
    hist_text = ""
    if history:
        hist_text = "\n".join(f"学生问：{h['question']}\n老师答：{h['answer']}" for h in history[-4:])

    user_prompt = (
        f"文章标题：{article_title}\n"
        f"上一句：{prev_sentence or '无'}\n"
        f"当前目标句：{sentence_text}\n"
        f"已有精解摘要：{analysis_summary[:500]}\n"
        + (f"历史追问：\n{hist_text}\n" if hist_text else "")
        + f"\n学生当前追问：{question}"
    )
    return await _call_llm_text(settings, system_prompt, user_prompt, temperature=0.3)


async def generate_article_outline(
    settings: dict[str, str],
    title: str,
    paragraphs: list[tuple[int, str]],
    sentences: list[dict[str, Any]],
) -> ArticleOutlineResult:
    if _should_use_mock(settings):
        return _mock_generate_outline(title, paragraphs, sentences)

    system_prompt = """你是考研/四六级与外刊精读逻辑分析专家。请分析全文脉络、段间逻辑关系，并挑出全文最值得精读的 3-5 个长难句（准确填写 sentence_index），输出严格合法 JSON：
{
  "main_idea": "用 2-3 句清晰中文概括全文核心主旨",
  "author_attitude": "作者立场与情感态度（附英文态度词，如 Cautiously Optimistic）",
  "attitude_evidence": "支撑作者态度的原文依据说明",
  "structure_type": "文章谋篇布局类型（如 现象引入-原因剖析-对策展望）",
  "paragraphs": [
    {
      "paragraph_index": 0,
      "role": "该段在全文中的功能角色（4-10字）",
      "logic_connector": "本段与上段的逻辑关系（如 开篇立意 / 转折反驳 / 因果深入 / 举例支撑 / 总结升华）",
      "summary": "该段核心论点（1-2句中文）"
    }
  ],
  "hard_sentences": [
    {
      "sentence_index": 0,
      "difficulty_tag": "如 倒装长难句 / 多重定语从句 / 非谓语嵌套",
      "reason": "用一句话说明为什么这句最容易看错、值得重点精拆"
    }
  ]
}"""

    para_block = "\n\n".join(f"[Paragraph {p_idx}] {txt}" for p_idx, txt in paragraphs)
    sent_index_block = "\n".join(
        f"[S{s['sentence_index']}] {s['text']}" for s in sentences[:60]
    )
    user_prompt = (
        f"文章标题：{title}\n\n"
        f"文章分段：\n{para_block[:4500]}\n\n"
        f"带编号句子清单（请从中挑选 3-5 个最难的句子的 sentence_index）：\n{sent_index_block[:4500]}"
    )
    return await _call_llm_json(settings, system_prompt, user_prompt, ArticleOutlineResult)


async def generate_article_quiz(
    settings: dict[str, str],
    title: str,
    sentences: list[dict[str, Any]],
    question_count: int = 3,
) -> ArticleQuizResult:
    count = 5 if question_count >= 5 else 3
    if _should_use_mock(settings):
        return _mock_generate_quiz(title, sentences, question_count=count)

    system_prompt = f"""你是四六级/考研英语阅读命题专家。请基于给定带编号句子的英文文章命制 {count} 道高质量英语阅读理解单选题（覆盖主旨、细节、推理、态度/词义），并精准标注每道题对应的原文证据句编号 `evidence_sentence_index`，输出严格合法 JSON：
{{
  "questions": [
    {{
      "question": "英文题干",
      "question_type": "主旨大意题 / 细节理解题 / 推理判断题 / 观点态度题 / 词义猜测题",
      "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
      "correct_index": 0,
      "explanations": ["A 项中文解析", "B 项中文解析", "C 项中文解析", "D 项中文解析"],
      "evidence_sentence_index": 0,
      "evidence_quote": "原文中直接支撑正确答案的关键短语或原句摘录"
    }}
  ]
}}"""

    numbered = "\n".join(f"[S{s['sentence_index']}] {s['text']}" for s in sentences[:80])
    user_prompt = f"文章标题：{title}\n\n带句子编号的文章正文：\n{numbered[:6500]}"
    return await _call_llm_json(settings, system_prompt, user_prompt, ArticleQuizResult)


async def generate_output_prompts(
    settings: dict[str, str],
    title: str,
    content: str,
) -> OutputPromptsResult:
    if _should_use_mock(settings):
        return _mock_output_prompts(title)

    system_prompt = """你是外语口语与实战交流教练。请基于这篇文章设计 3 个贴近真实老外日常聊天场景的英文讨论问题（难度递进：1道事实复述 + 1道个人观点 + 1道延伸联想），输出严格合法 JSON：
{
  "prompts": [
    {
      "question": "自然口语化的英文讨论问题",
      "difficulty": "fact | opinion | extension",
      "difficulty_label": "Lv.1 事实复述 | Lv.2 个人观点 | Lv.3 延伸联想",
      "hint": "给英语基础偏弱用户的简短中文作答思路或英文句式脚手架"
    }
  ]
}"""

    user_prompt = f"文章标题：{title}\n\n文章摘要/正文：\n{content[:4500]}"
    return await _call_llm_json(settings, system_prompt, user_prompt, OutputPromptsResult, temperature=0.45)


async def evaluate_user_output(
    settings: dict[str, str],
    title: str,
    question: str,
    user_answer: str,
) -> OutputFeedbackResult:
    if _should_use_mock(settings):
        return _mock_evaluate_output(question, user_answer)

    system_prompt = """你是温柔、鼓励式且极度专业的母语口语与写作教练。
用户英语基础偏弱，作答中可能夹杂中文括号词（如 (取代)）。请帮用户把意思完整顺畅地表达出来，输出严格合法 JSON：
{
  "encouragement": "真诚温暖的一两句正向反馈，先肯定用户表达清楚的亮点",
  "corrections": [
    {
      "original": "用户原句中存在语法、搭配或中文占位的问题片段",
      "corrected": "修改后的自然英文",
      "reason": "温和清晰地解释背后的语法或搭配原因"
    }
  ],
  "natural_spoken_upgrade": "地道日常口语升级版（像真实母语者聊天一样自然，2-5句）",
  "formal_written_upgrade": "正式考试/书面写作升级版（适合四六级/考研/雅思写作，2-5句）",
  "stealable_expressions": [
    {
      "phrase": "升级版中最值得偷师的 2-3 个地道词组",
      "phonetic": "IPA 音标",
      "meaning": "简洁精准中文释义",
      "example": "简短例句"
    }
  ]
}"""

    user_prompt = f"文章主题：{title}\n讨论问题：{question}\n用户作答：{user_answer}"
    return await _call_llm_json(settings, system_prompt, user_prompt, OutputFeedbackResult, temperature=0.35)


async def lookup_word_with_llm(
    settings: dict[str, str],
    word: str,
    lemma: str,
    context_sentence: str,
    dict_phonetic: str = "",
    dict_meaning: str = "",
) -> WordLookupResult:
    is_phrase = " " in word.strip()
    if _should_use_mock(settings):
        if is_phrase:
            return WordLookupResult(
                word=word,
                lemma=lemma,
                phonetic="",
                pos="词组/搭配",
                meaning_context=f"【语境短语演示】「{word}」（开启真实 LLM 后将输出精准地道词组释义、固定搭配结构与迁移例句）",
                meaning_general=f"{word}（常见外刊搭配）",
                memory_tip="把整个词块连同介词一起打包朗读 3 遍，比拆成单个词死记更牢。",
                example_translation="",
                source="mock",
            )
        meaning_gen = dict_meaning or f"{word}（常见义项，开启真实 LLM 后获取完整中文释义）"
        return WordLookupResult(
            word=word,
            lemma=lemma,
            phonetic=dict_phonetic or f"/{lemma}/",
            pos="词项",
            meaning_context=f"【结合本句语境】{meaning_gen}",
            meaning_general=meaning_gen,
            memory_tip=f"词根/记忆联想：结合本句语境记忆「{lemma}」，可将其拆解并大声朗读 3 遍强化声音记忆。",
            example_translation="",
            source="dictionary+mock" if dict_meaning else "mock",
        )

    if is_phrase:
        system_prompt = """外刊英语词组与固定搭配教练。请结合原句精准解释目标短语/搭配，仅输出合法 JSON：
{
  "word": "原短语",
  "lemma": "标准词典搭配形式（如 bear the brunt of / at odds with）",
  "phonetic": "",
  "pos": "词组 | 固定搭配 | 习语",
  "meaning_context": "结合当前原句最精准地道的中文释义（1句）",
  "meaning_general": "常见搭配结构与适用语境（≤35字）",
  "memory_tip": "拆词逻辑、地道近义替换或 1 句超短实用例句（≤45字）",
  "example_translation": "当前原句简短中文译文",
  "source": "llm"
}"""
        user_prompt = f"目标短语/词组：{word}\n所在原句：{context_sentence or '无'}"
        return await _call_llm_json(
            settings,
            system_prompt,
            user_prompt,
            WordLookupResult,
            temperature=0.15,
            max_tokens=450,
        )

    system_prompt = """英语词汇教练。结合原句简明精准释义，仅输出合法 JSON：
{
  "word": "原词",
  "lemma": "原型",
  "phonetic": "IPA音标",
  "pos": "词性如 n./v./adj.",
  "meaning_context": "结合当前原句的精准中文释义（1句，熟词僻义请标明）",
  "meaning_general": "常见2–3个核心义项",
  "memory_tip": "词根词缀或巧记（≤35字）",
  "example_translation": "原句简短中文译文",
  "source": "llm"
}"""

    user_prompt = (
        f"单词：{word}（原型：{lemma}）\n"
        + (f"参考音标：{dict_phonetic}\n" if dict_phonetic else "")
        + (f"参考英解：{dict_meaning}\n" if dict_meaning else "")
        + f"原句：{context_sentence or '无'}"
    )
    return await _call_llm_json(
        settings,
        system_prompt,
        user_prompt,
        WordLookupResult,
        temperature=0.15,
        max_tokens=420,
    )
