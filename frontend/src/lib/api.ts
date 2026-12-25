import type {
  AnalysisStyle,
  ArticleDetail,
  ArticleOutline,
  ArticleQuiz,
  ArticleSummary,
  DashboardAnalytics,
  HighlightColor,
  HighlightNote,
  OutputPractice,
  OutputPromptItem,
  PreviewWordItem,
  RssEntry,
  RssFeed,
  SentenceAnalysis,
  SentenceQAItem,
  SettingsData,
  StorageStats,
  VocabItem,
  VoiceOption,
  WordLookupResult,
} from '../types'

const BASE = '/api'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers || {}),
    },
    ...init,
  })
  if (!res.ok) {
    let msg = `请求失败 (${res.status})`
    try {
      const data = await res.json()
      if (data?.detail) {
        msg = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)
      }
    } catch {
      // keep fallback message
    }
    throw new Error(msg)
  }
  return res.json() as Promise<T>
}

export const api = {
  // Settings
  getSettings: () => request<SettingsData>('/settings'),
  getVoices: () => request<{ voices: VoiceOption[] }>('/settings/voices'),
  updateSettings: (payload: {
    llm_base_url?: string
    llm_api_key?: string
    llm_model?: string
    tts_voice?: string
    tts_rate?: string
    mock_mode?: boolean
    analysis_style?: AnalysisStyle
    auto_prefetch?: boolean
  }) =>
    request<SettingsData>('/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  testLLM: () =>
    request<{ ok: boolean; message: string; model?: string; reply?: string }>(
      '/settings/test-llm',
      { method: 'POST' },
    ),
  listModels: () => request<{ models: string[] }>('/settings/models'),
  testTTS: async (): Promise<Blob> => {
    const res = await fetch(`${BASE}/settings/test-tts`, { method: 'POST' })
    if (!res.ok) {
      let msg = 'TTS 测试失败'
      try {
        const j = await res.json()
        if (j.detail) msg = j.detail
      } catch {
        // ignore
      }
      throw new Error(msg)
    }
    return res.blob()
  },
  backupUrl: `${BASE}/settings/backup`,
  restoreBackup: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request<{ ok: boolean; restored_counts: Record<string, number> }>('/settings/restore', {
      method: 'POST',
      body: form,
    })
  },
  getStorageStats: () => request<StorageStats>('/settings/storage'),
  cleanupAudioCache: (older_than_days = 30) =>
    request<{
      ok: boolean
      deleted_count: number
      freed_bytes: number
      audio_file_count: number
      audio_total_bytes: number
      audio_old_count: number
      audio_old_bytes: number
    }>('/settings/audio-cache/cleanup', {
      method: 'POST',
      body: JSON.stringify({ older_than_days }),
    }),
  runAutoBackup: () =>
    request<{ ok: boolean; filename: string; auto_backups: StorageStats['auto_backups'] }>(
      '/settings/auto-backups/run',
      { method: 'POST' },
    ),
  autoBackupDownloadUrl: (filename: string) =>
    `${BASE}/settings/auto-backups/${encodeURIComponent(filename)}`,

  // Articles
  listArticles: (params?: {
    status?: string
    difficulty?: string
    source?: string
    favorite?: boolean
    q?: string
  }) => {
    const qs = new URLSearchParams()
    if (params?.status) qs.set('status', params.status)
    if (params?.difficulty) qs.set('difficulty', params.difficulty)
    if (params?.source) qs.set('source', params.source)
    if (params?.favorite) qs.set('favorite', 'true')
    if (params?.q) qs.set('q', params.q)
    const query = qs.toString() ? `?${qs.toString()}` : ''
    return request<{ articles: ArticleSummary[]; sources: string[] }>(`/articles${query}`)
  },
  getArticle: (id: number) => request<ArticleDetail>(`/articles/${id}`),
  getPreviewWords: (id: number, limit = 10) =>
    request<{ words: PreviewWordItem[] }>(`/articles/${id}/preview-words?limit=${limit}`),
  importUrl: (payload: { url: string; title?: string; source_name?: string }) =>
    request<{ article: ArticleSummary }>('/articles/import/url', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  importText: (payload: {
    title: string
    content: string
    source_name?: string
    source_url?: string
  }) =>
    request<{ article: ArticleSummary }>('/articles/import/text', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  importFile: (file: File, title?: string, source_name?: string) => {
    const form = new FormData()
    form.append('file', file)
    if (title) form.append('title', title)
    if (source_name) form.append('source_name', source_name)
    return request<{ article: ArticleSummary }>('/articles/import/file', {
      method: 'POST',
      body: form,
    })
  },
  updateArticle: (
    id: number,
    payload: {
      title?: string
      status?: 'unread' | 'reading' | 'finished'
      is_favorite?: boolean
      last_sentence_index?: number
    },
  ) =>
    request<{ article: ArticleSummary }>(`/articles/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteArticle: (id: number) =>
    request<{ ok: boolean }>(`/articles/${id}`, { method: 'DELETE' }),
  exportArticleMarkdownUrl: (id: number) => `${BASE}/articles/${id}/export/markdown`,

  // Feeds
  listFeeds: () => request<{ feeds: RssFeed[] }>('/feeds'),
  createFeed: (payload: { name: string; url: string; category: string }) =>
    request<{ feed: RssFeed }>('/feeds', { method: 'POST', body: JSON.stringify(payload) }),
  deleteFeed: (id: number) => request<{ ok: boolean }>(`/feeds/${id}`, { method: 'DELETE' }),
  refreshFeed: (id: number) =>
    request<{ feed_id: number; feed_name: string; fetched_at: string; entries: RssEntry[] }>(
      `/feeds/${id}/refresh`,
      { method: 'POST' },
    ),
  refreshAllFeeds: () =>
    request<{
      entries: RssEntry[]
      errors: { feed_name: string; error: string }[]
      fetched_at: string
    }>('/feeds/refresh-all', { method: 'POST' }),
  profileFeedEntries: (
    items: { url: string; title: string; summary: string; source_name: string }[],
  ) =>
    request<{
      profiles: Record<
        string,
        {
          word_count: number | null
          estimated_minutes: number | null
          unknown_ratio: number | null
          difficulty_level: 'beginner' | 'intermediate' | 'challenge' | null
          difficulty_label: string | null
          profile_source: 'full' | 'summary' | 'pending'
          imported_article_id: number | null
        }
      >
    }>('/feeds/profile-entries', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),
  importFeedEntry: (entry: {
    title: string
    url: string
    source_name: string
    summary: string
  }) =>
    request<{ article: ArticleSummary }>('/feeds/import-entry', {
      method: 'POST',
      body: JSON.stringify(entry),
    }),

  // Reader AI, Batch Cache, Q&A & Highlights
  analyzeSentence: (sentenceId: number, force = false, style?: AnalysisStyle) => {
    const qs = new URLSearchParams({ force: force ? 'true' : 'false' })
    if (style) qs.set('style', style)
    return request<{ sentence_id: number; cached: boolean; analysis: SentenceAnalysis }>(
      `/reader/sentences/${sentenceId}/analyze?${qs.toString()}`,
      { method: 'POST' },
    )
  },
  batchAnalyze: (articleId: number, mode: 'hard' | 'all' = 'hard', limit = 6) =>
    request<{
      analyzed_count: number
      failed_count?: number
      results: Record<string, SentenceAnalysis>
    }>(`/reader/articles/${articleId}/batch-analyze`, {
      method: 'POST',
      body: JSON.stringify({ mode, limit }),
    }),
  listSentenceQA: (sentenceId: number) =>
    request<{ items: SentenceQAItem[] }>(`/reader/sentences/${sentenceId}/qa`),
  askSentenceQA: (sentenceId: number, question: string) =>
    request<{ item: SentenceQAItem }>(`/reader/sentences/${sentenceId}/qa`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),
  deleteSentenceQA: (qaId: number) =>
    request<{ ok: boolean }>(`/reader/qa/${qaId}`, { method: 'DELETE' }),

  generateOutline: (articleId: number, force = false) =>
    request<{ article_id: number; cached: boolean; outline: ArticleOutline }>(
      `/reader/articles/${articleId}/outline?force=${force ? 'true' : 'false'}`,
      { method: 'POST' },
    ),
  generateQuiz: (articleId: number, force = false, count = 3) =>
    request<{ article_id: number; cached: boolean; quiz: ArticleQuiz }>(
      `/reader/articles/${articleId}/quiz?force=${force ? 'true' : 'false'}&count=${count}`,
      { method: 'POST' },
    ),
  createHighlight: (
    articleId: number,
    payload: { sentence_id: number; selected_text: string; color: HighlightColor; note: string },
  ) =>
    request<{ highlight: HighlightNote }>(`/reader/articles/${articleId}/highlights`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateHighlight: (highlightId: number, payload: { color?: HighlightColor; note?: string }) =>
    request<{ highlight: HighlightNote }>(`/reader/highlights/${highlightId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteHighlight: (highlightId: number) =>
    request<{ ok: boolean }>(`/reader/highlights/${highlightId}`, { method: 'DELETE' }),

  // Audio & Output Coach
  sentenceAudioUrl: (sentenceId: number, voice?: string) => {
    const qs = voice ? `?voice=${encodeURIComponent(voice)}` : ''
    return `${BASE}/audio/sentence/${sentenceId}${qs}`
  },
  textAudioUrl: (text: string, voice?: string) => {
    const qs = new URLSearchParams({ text })
    if (voice) qs.set('voice', voice)
    return `${BASE}/audio/speak?${qs.toString()}`
  },
  generateOutputPrompts: (articleId: number) =>
    request<{ prompts: OutputPromptItem[]; is_mock?: boolean }>(
      `/reader/articles/${articleId}/output/prompts`,
      { method: 'POST' },
    ),
  submitOutputPractice: (
    articleId: number,
    payload: { question: string; difficulty: string; user_answer: string },
  ) =>
    request<{ practice: OutputPractice }>(`/reader/articles/${articleId}/output/evaluate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Vocabulary & SM-2
  lookupWord: (word: string, context_sentence: string) =>
    request<WordLookupResult>('/vocab/lookup', {
      method: 'POST',
      body: JSON.stringify({ word, context_sentence }),
    }),
  listVocab: (params?: { status?: string; article_id?: number; q?: string; sort?: string }) => {
    const qs = new URLSearchParams()
    if (params?.status) qs.set('status', params.status)
    if (params?.article_id) qs.set('article_id', String(params.article_id))
    if (params?.q) qs.set('q', params.q)
    if (params?.sort) qs.set('sort', params.sort)
    const query = qs.toString() ? `?${qs.toString()}` : ''
    return request<{ items: VocabItem[]; due_count: number }>(`/vocab${query}`)
  },
  getVocabLookupMap: () =>
    request<{ words: Record<string, { id: number; status: string; is_due: boolean }> }>(
      '/vocab/highlight-map',
    ),
  createVocab: (payload: {
    word: string
    lemma?: string
    phonetic?: string
    meaning_context?: string
    meaning_general?: string
    memory_tip?: string
    example_sentence?: string
    example_translation?: string
    article_id?: number | null
    sentence_id?: number | null
  }) => request<{ item: VocabItem }>('/vocab', { method: 'POST', body: JSON.stringify(payload) }),
  updateVocab: (
    id: number,
    payload: {
      phonetic?: string
      meaning_context?: string
      meaning_general?: string
      memory_tip?: string
      status?: 'new' | 'learning' | 'mastered'
    },
  ) =>
    request<{ item: VocabItem }>(`/vocab/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteVocab: (id: number) => request<{ ok: boolean }>(`/vocab/${id}`, { method: 'DELETE' }),
  getReviewQueue: (includeAhead = false) =>
    request<{ items: VocabItem[]; total_due: number }>(
      `/vocab/review-queue?include_ahead=${includeAhead ? 'true' : 'false'}`,
    ),
  submitVocabReview: (id: number, rating: 'again' | 'hard' | 'good' | 'easy') =>
    request<{ item: VocabItem }>(`/vocab/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ rating }),
    }),
  exportAnkiUrl: `${BASE}/vocab/export/anki`,

  // Analytics & Zen Focus
  getDashboardAnalytics: () => request<DashboardAnalytics>('/analytics/dashboard'),
  logFocusSession: (minutes: number, article_id?: number) =>
    request<{ ok: boolean; minutes_logged: number }>('/analytics/focus', {
      method: 'POST',
      body: JSON.stringify({ minutes, article_id }),
    }),
}
