"""Pydantic models for ReadFlow V2 API payloads and rich tutor-level LLM structured outputs."""
from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field, field_validator


# ---------- Settings ----------
AnalysisStyleType = Literal["fast", "tutor", "exam"]


class SettingsUpdate(BaseModel):
    llm_base_url: str | None = None
    llm_api_key: str | None = None
    llm_model: str | None = None
    tts_voice: str | None = None
    tts_rate: str | None = None
    mock_mode: bool | None = None
    analysis_style: AnalysisStyleType | None = None
    auto_prefetch: bool | None = None


class SettingsResponse(BaseModel):
    llm_base_url: str
    llm_api_key_masked: str
    has_api_key: bool
    llm_model: str
    tts_voice: str
    tts_rate: str
    mock_mode: bool
    analysis_style: AnalysisStyleType = "tutor"
    auto_prefetch: bool = False


class AudioCleanupRequest(BaseModel):
    older_than_days: int = Field(default=30, ge=0, le=3650)


# ---------- Articles & Feeds ----------
class ArticleImportURL(BaseModel):
    url: str = Field(..., min_length=4)
    source_name: str | None = None
    title: str | None = None


class ArticleImportText(BaseModel):
    title: str = Field(..., min_length=1)
    content: str = Field(..., min_length=10)
    source_name: str = "手动粘贴"
    source_url: str = ""


class ArticleUpdate(BaseModel):
    title: str | None = None
    status: Literal["unread", "reading", "finished"] | None = None
    is_favorite: bool | None = None
    last_sentence_index: int | None = None


class FeedCreate(BaseModel):
    name: str = Field(..., min_length=1)
    url: str = Field(..., min_length=4)
    category: str = "综合外刊"


class FeedEntryImport(BaseModel):
    title: str
    url: str
    source_name: str
    summary: str = ""


class FeedProfileItemInput(BaseModel):
    url: str = Field(..., min_length=4)
    title: str = ""
    summary: str = ""
    source_name: str = ""


class FeedProfileBatchRequest(BaseModel):
    items: list[FeedProfileItemInput] = Field(..., min_length=1, max_length=25)


# ---------- LLM Strict Structured Outputs (V2 Tutor-Level Depth) ----------
SyntaxRole = Literal[
    "subject",
    "predicate",
    "object",
    "attributive",
    "adverbial",
    "parenthetical",
    "complement",
    "connector",
    "other",
]


_VALID_SYNTAX_ROLES = {
    "subject",
    "predicate",
    "object",
    "attributive",
    "adverbial",
    "parenthetical",
    "complement",
    "connector",
    "other",
}


class SyntaxChunk(BaseModel):
    text: str
    role: SyntaxRole = "other"
    role_label: str = "成分"
    explanation: str = ""

    @field_validator("role", mode="before")
    @classmethod
    def _normalize_role(cls, v: Any) -> str:
        if isinstance(v, str):
            low = v.strip().lower()
            if low in _VALID_SYNTAX_ROLES:
                return low
        return "other"


class ModifierLayer(BaseModel):
    fragment: str
    modifies: str = ""
    layer_type: str = "修饰成分"
    removable: bool = True
    explanation: str = ""


class PitfallItem(BaseModel):
    category: str = "易错陷阱"  # 指代还原 / 熟词僻义 / 省略补全 / 易错陷阱
    target: str
    explanation: str


class ListeningGuide(BaseModel):
    breath_groups: str = ""
    stressed_words: list[str] = Field(default_factory=list)
    linking_tips: list[str] = Field(default_factory=list)


class SentencePattern(BaseModel):
    formula: str
    usage_tip: str = ""
    spoken_imitation_en: str = ""
    spoken_imitation_zh: str = ""
    exam_imitation_en: str = ""
    exam_imitation_zh: str = ""


class GrammarPoint(BaseModel):
    title: str
    explanation: str
    exam_tag: str = "长难句考点"


class KeyExpression(BaseModel):
    phrase: str
    phonetic: str = ""
    meaning: str
    example: str = ""
    example_translation: str = ""


class SentenceAnalysisResult(BaseModel):
    idiomatic_translation: str
    literal_translation: str = ""
    backbone_summary: str = ""
    core_backbone_en: str = ""
    core_backbone_zh: str = ""
    simple_paraphrase: str = ""
    syntax_chunks: list[SyntaxChunk] = Field(default_factory=list)
    modifier_layers: list[ModifierLayer] = Field(default_factory=list)
    pitfalls: list[PitfallItem] = Field(default_factory=list)
    listening_guide: ListeningGuide | None = None
    sentence_pattern: SentencePattern | None = None
    grammar_points: list[GrammarPoint] = Field(default_factory=list)
    key_expressions: list[KeyExpression] = Field(default_factory=list)
    is_mock: bool = False


class SentenceQARequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=600)


class BatchAnalyzeRequest(BaseModel):
    mode: Literal["hard", "all"] = "hard"
    limit: int = Field(default=6, ge=1, le=40)


class ParagraphOutline(BaseModel):
    paragraph_index: int
    role: str
    logic_connector: str = ""
    summary: str


class HardSentenceItem(BaseModel):
    sentence_index: int
    difficulty_tag: str = "长难句"
    reason: str


class ArticleOutlineResult(BaseModel):
    main_idea: str
    author_attitude: str
    attitude_evidence: str = ""
    structure_type: str = ""
    paragraphs: list[ParagraphOutline] = Field(default_factory=list)
    hard_sentences: list[HardSentenceItem] = Field(default_factory=list)
    is_mock: bool = False


class QuizQuestion(BaseModel):
    question: str
    question_type: str = "细节理解题"
    options: list[str] = Field(..., min_length=4, max_length=4)
    correct_index: int = Field(..., ge=0, le=3)
    explanations: list[str] = Field(default_factory=list)
    evidence_sentence_index: int | None = None
    evidence_quote: str = ""


class ArticleQuizResult(BaseModel):
    questions: list[QuizQuestion] = Field(..., min_length=1)
    is_mock: bool = False


# ---------- Highlights & Notes ----------
class HighlightCreate(BaseModel):
    sentence_id: int
    selected_text: str = Field(..., min_length=1)
    color: Literal["yellow", "green", "blue", "pink"] = "yellow"
    note: str = ""


class HighlightUpdate(BaseModel):
    color: Literal["yellow", "green", "blue", "pink"] | None = None
    note: str | None = None


# ---------- Active Output Coach ----------
class OutputPromptItem(BaseModel):
    question: str
    difficulty: Literal["fact", "opinion", "extension"]
    difficulty_label: str
    hint: str = ""


class OutputPromptsResult(BaseModel):
    prompts: list[OutputPromptItem] = Field(..., min_length=1)
    is_mock: bool = False


class OutputCorrection(BaseModel):
    original: str
    corrected: str
    reason: str


class StealableExpression(BaseModel):
    phrase: str
    phonetic: str = ""
    meaning: str
    example: str = ""


class OutputFeedbackResult(BaseModel):
    encouragement: str
    corrections: list[OutputCorrection] = Field(default_factory=list)
    natural_spoken_upgrade: str
    formal_written_upgrade: str
    stealable_expressions: list[StealableExpression] = Field(default_factory=list)
    is_mock: bool = False


class OutputSubmitRequest(BaseModel):
    question: str = Field(..., min_length=1)
    difficulty: str = "opinion"
    user_answer: str = Field(..., min_length=2)


# ---------- Vocabulary & SM-2 ----------
class WordLookupRequest(BaseModel):
    word: str = Field(..., min_length=1)
    context_sentence: str = ""


class WordLookupResult(BaseModel):
    word: str
    lemma: str
    phonetic: str = ""
    pos: str = ""
    meaning_context: str
    meaning_general: str
    memory_tip: str = ""
    example_translation: str = ""
    source: str = "dictionary"


class VocabCreate(BaseModel):
    word: str = Field(..., min_length=1)
    lemma: str | None = None
    phonetic: str = ""
    meaning_context: str = ""
    meaning_general: str = ""
    memory_tip: str = ""
    example_sentence: str = ""
    example_translation: str = ""
    article_id: int | None = None
    sentence_id: int | None = None


class VocabUpdate(BaseModel):
    phonetic: str | None = None
    meaning_context: str | None = None
    meaning_general: str | None = None
    memory_tip: str | None = None
    status: Literal["new", "learning", "mastered"] | None = None


class VocabReviewSubmit(BaseModel):
    rating: Literal["again", "hard", "good", "easy"]


# ---------- Analytics ----------
class FocusLogRequest(BaseModel):
    minutes: int = Field(..., ge=1, le=600)
    article_id: int | None = None
