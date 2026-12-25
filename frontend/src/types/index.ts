export type ThemeMode = 'light' | 'sepia' | 'dark'
export type AnalysisStyle = 'fast' | 'tutor' | 'exam'
export type ReadingDisplayMode = 'english' | 'bilingual' | 'blind'

export type ArticleStatus = 'unread' | 'reading' | 'finished'
export type DifficultyLevel = 'beginner' | 'intermediate' | 'challenge'
export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink'
export type VocabStatus = 'new' | 'learning' | 'mastered'
export type BlockType = 'paragraph' | 'heading' | 'quote'

export interface SettingsData {
  llm_base_url: string
  llm_api_key_masked: string
  has_api_key: boolean
  llm_model: string
  tts_voice: string
  tts_rate: string
  mock_mode: boolean
  analysis_style: AnalysisStyle
  auto_prefetch: boolean
}

export interface AutoBackupItem {
  filename: string
  date: string
  size_bytes: number
  updated_at: string
}

export interface StorageStats {
  audio_file_count: number
  audio_total_bytes: number
  audio_old_count: number
  audio_old_bytes: number
  db_size_bytes: number
  backup_dir: string
  auto_backups: AutoBackupItem[]
}

export interface VoiceOption {
  id: string
  label: string
  accent: string
  gender: string
}

export interface ArticleSummary {
  id: number
  title: string
  source_name: string
  source_url: string
  word_count: number
  unknown_ratio: number
  difficulty_level: DifficultyLevel
  estimated_minutes: number
  status: ArticleStatus
  is_favorite: boolean
  has_outline: boolean
  has_quiz: boolean
  analyzed_sentence_count: number
  total_sentence_count: number
  last_sentence_index: number
  last_read_at: string | null
  created_at: string
  updated_at: string
}

export type SyntaxRole =
  | 'subject'
  | 'predicate'
  | 'object'
  | 'attributive'
  | 'adverbial'
  | 'parenthetical'
  | 'complement'
  | 'connector'
  | 'other'

export interface SyntaxChunk {
  text: string
  role: SyntaxRole
  role_label: string
  explanation: string
}

export interface ModifierLayer {
  fragment: string
  modifies: string
  layer_type: string
  removable: boolean
  explanation: string
}

export interface PitfallItem {
  category: string
  target: string
  explanation: string
}

export interface ListeningGuide {
  breath_groups: string
  stressed_words: string[]
  linking_tips: string[]
}

export interface SentencePattern {
  formula: string
  usage_tip: string
  spoken_imitation_en: string
  spoken_imitation_zh: string
  exam_imitation_en: string
  exam_imitation_zh: string
}

export interface GrammarPoint {
  title: string
  explanation: string
  exam_tag: string
}

export interface KeyExpression {
  phrase: string
  phonetic: string
  meaning: string
  example: string
  example_translation: string
}

export interface SentenceAnalysis {
  idiomatic_translation: string
  literal_translation: string
  backbone_summary: string
  core_backbone_en?: string
  core_backbone_zh?: string
  simple_paraphrase?: string
  syntax_chunks: SyntaxChunk[]
  modifier_layers?: ModifierLayer[]
  pitfalls?: PitfallItem[]
  listening_guide?: ListeningGuide | null
  sentence_pattern?: SentencePattern | null
  grammar_points: GrammarPoint[]
  key_expressions: KeyExpression[]
  is_mock?: boolean
}

export interface SentenceQAItem {
  id: number
  sentence_id: number
  question: string
  answer: string
  created_at: string
}

export interface SentenceItem {
  id: number
  article_id: number
  paragraph_index: number
  sentence_index: number
  text: string
  block_type: BlockType
  analysis: SentenceAnalysis | null
  has_analysis: boolean
  audio_path: string | null
  voice_name: string | null
}

export interface ParagraphOutline {
  paragraph_index: number
  role: string
  logic_connector?: string
  summary: string
}

export interface HardSentenceItem {
  sentence_index: number
  difficulty_tag: string
  reason: string
}

export interface ArticleOutline {
  main_idea: string
  author_attitude: string
  attitude_evidence: string
  structure_type: string
  paragraphs: ParagraphOutline[]
  hard_sentences?: HardSentenceItem[]
  is_mock?: boolean
}

export interface QuizQuestion {
  question: string
  question_type: string
  options: string[]
  correct_index: number
  explanations: string[]
  evidence_sentence_index?: number | null
  evidence_quote?: string
}

export interface ArticleQuiz {
  questions: QuizQuestion[]
  is_mock?: boolean
}

export interface PreviewWordItem {
  word: string
  lemma: string
  count: number
  sentence_id: number
  sentence_index: number
  context_sentence: string
  is_saved: boolean
}

export interface HighlightNote {
  id: number
  article_id: number
  sentence_id: number
  selected_text: string
  color: HighlightColor
  note: string
  created_at: string
}

export interface VocabItem {
  id: number
  word: string
  lemma: string
  phonetic: string
  meaning_context: string
  meaning_general: string
  memory_tip: string
  example_sentence: string
  example_translation: string
  article_id: number | null
  sentence_id: number | null
  article_title?: string
  status: VocabStatus
  ease_factor: number
  interval_days: number
  repetitions: number
  next_review_at: string
  created_at: string
  is_due?: boolean
}

export interface WordLookupResult {
  word: string
  lemma: string
  phonetic: string
  pos: string
  meaning_context: string
  meaning_general: string
  memory_tip: string
  example_translation: string
  source: string
}

export interface OutputPromptItem {
  question: string
  difficulty: 'fact' | 'opinion' | 'extension'
  difficulty_label: string
  hint: string
}

export interface OutputCorrection {
  original: string
  corrected: string
  reason: string
}

export interface StealableExpression {
  phrase: string
  phonetic: string
  meaning: string
  example: string
}

export interface OutputFeedback {
  encouragement: string
  corrections: OutputCorrection[]
  natural_spoken_upgrade: string
  formal_written_upgrade: string
  stealable_expressions: StealableExpression[]
  is_mock?: boolean
}

export interface OutputPractice {
  id: number
  article_id: number
  question: string
  difficulty: string
  user_answer: string
  ai_feedback: OutputFeedback | null
  created_at: string
}

export interface ArticleDetail {
  article: ArticleSummary & {
    content_raw: string
    outline: ArticleOutline | null
    quiz: ArticleQuiz | null
  }
  sentences: SentenceItem[]
  highlights: HighlightNote[]
  vocabulary: VocabItem[]
  output_practices: OutputPractice[]
}

export interface RssFeed {
  id: number
  name: string
  url: string
  category: string
  last_fetched_at: string | null
}

export interface RssEntry {
  title: string
  url: string
  summary: string
  published: string
  source_name: string
  feed_id?: number
  category?: string
  word_count?: number | null
  estimated_minutes?: number | null
  unknown_ratio?: number | null
  difficulty_level?: DifficultyLevel | null
  difficulty_label?: string | null
  profile_source?: 'full' | 'summary' | 'pending'
  imported_article_id?: number | null
}

export interface DashboardAnalytics {
  due_vocab_count: number
  streak_days: number
  total_articles: number
  finished_articles: number
  total_words_read: number
  total_focus_minutes: number
  total_sentences_analyzed: number
  vocab_total: number
  vocab_mastered: number
  vocab_mastery_rate: number
  recent_article: ArticleSummary | null
  heatmap: {
    date: string
    score: number
    focus_minutes: number
    words_read: number
    sentences_analyzed: number
    vocab_reviewed: number
  }[]
  trend: {
    date: string
    label: string
    focus_minutes: number
    sentences_analyzed: number
    vocab_reviewed: number
  }[]
}
