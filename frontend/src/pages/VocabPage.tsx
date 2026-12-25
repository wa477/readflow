import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  BookOpen,
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  Headphones,
  Layers,
  Loader2,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react'
import { api } from '../lib/api'
import type { ArticleSummary, VocabItem, VocabStatus } from '../types'

const STATUS_BADGE: Record<VocabStatus, { label: string; bg: string; color: string }> = {
  new: { label: '新词', bg: 'var(--accent-soft)', color: 'var(--accent)' },
  learning: { label: '复习中', bg: 'var(--warn-soft)', color: 'var(--warn)' },
  mastered: { label: '已掌握', bg: 'var(--success-soft)', color: 'var(--success)' },
}

function maskTargetInSentence(sentence: string, target: string): string {
  if (!sentence || !target) return sentence || '（该词暂无原句上下文）'
  const escaped = target.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const regex = new RegExp(`\\b${escaped}[a-z]*\\b`, 'gi')
  if (regex.test(sentence)) {
    return sentence.replace(regex, ' ________ ')
  }
  const loose = new RegExp(escaped, 'gi')
  return sentence.replace(loose, ' ________ ')
}

export function VocabPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [tab, setTab] = useState<'list' | 'review'>(
    searchParams.get('mode') === 'review' ? 'review' : 'list',
  )

  // List state
  const [items, setItems] = useState<VocabItem[]>([])
  const [articles, setArticles] = useState<ArticleSummary[]>([])
  const [dueCount, setDueCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [filterStatus, setFilterStatus] = useState('')
  const [filterArticleId, setFilterArticleId] = useState('')
  const [sortBy, setSortBy] = useState('due_first')
  const [searchQ, setSearchQ] = useState('')
  const [voice, setVoice] = useState('en-US-AriaNeural')

  // Inline editing state
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editContext, setEditContext] = useState('')
  const [editTip, setEditTip] = useState('')

  // SM-2 Review state
  const [reviewQueue, setReviewQueue] = useState<VocabItem[]>([])
  const [loadingQueue, setLoadingQueue] = useState(false)
  const [reviewStyle, setReviewStyle] = useState<'cloze' | 'flashcard' | 'audio'>('cloze')
  const [revealed, setRevealed] = useState(false)
  const [clozeInput, setClozeInput] = useState('')
  const [reviewedCountSession, setReviewedCountSession] = useState(0)
  const [submittingRating, setSubmittingRating] = useState(false)

  const loadList = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.listVocab({
        status: filterStatus || undefined,
        article_id: filterArticleId ? Number(filterArticleId) : undefined,
        q: searchQ.trim() || undefined,
        sort: sortBy,
      })
      setItems(res.items)
      setDueCount(res.due_count)
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }, [filterStatus, filterArticleId, searchQ, sortBy])

  const loadReviewQueue = useCallback(async (includeAhead = false) => {
    setLoadingQueue(true)
    setRevealed(false)
    setClozeInput('')
    try {
      const res = await api.getReviewQueue(includeAhead)
      setReviewQueue(res.items)
      setDueCount(res.total_due)
    } finally {
      setLoadingQueue(false)
    }
  }, [])

  useEffect(() => {
    api.getSettings().then((s) => {
      if (s.tts_voice) setVoice(s.tts_voice)
    }).catch(() => {})
    api.listArticles().then((res) => setArticles(res.articles)).catch(() => {})
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      loadList()
    }, 150)
    return () => clearTimeout(timer)
  }, [loadList])

  useEffect(() => {
    if (tab === 'review') {
      loadReviewQueue(false)
    }
  }, [tab, loadReviewQueue])

  const currentCard = reviewQueue[0] || null

  const playTextAudio = useCallback(
    (text: string) => {
      if (!text) return
      const audio = new Audio(api.textAudioUrl(text, voice))
      audio.play().catch(() => {
        if ('speechSynthesis' in window) {
          const u = new SpeechSynthesisUtterance(text)
          u.lang = 'en-US'
          window.speechSynthesis.speak(u)
        }
      })
    },
    [voice],
  )

  const playSentenceAudio = useCallback(
    (card: VocabItem) => {
      if (card.sentence_id) {
        const audio = new Audio(api.sentenceAudioUrl(card.sentence_id, voice))
        audio.play().catch(() => playTextAudio(card.example_sentence || card.word))
      } else {
        playTextAudio(card.example_sentence || card.word)
      }
    },
    [voice, playTextAudio],
  )

  const handleRating = useCallback(
    async (rating: 'again' | 'hard' | 'good' | 'easy') => {
      if (!currentCard || submittingRating) return
      setSubmittingRating(true)
      try {
        const res = await api.submitVocabReview(currentCard.id, rating)
        setReviewedCountSession((c) => c + 1)
        setRevealed(false)
        setClozeInput('')
        setReviewQueue((prev) => {
          const rest = prev.slice(1)
          // If user clicked 'again', re-queue it at the end of current session for immediate reinforcement
          return rating === 'again' ? [...rest, res.item] : rest
        })
        loadList()
      } finally {
        setSubmittingRating(false)
      }
    },
    [currentCard, submittingRating, loadList],
  )

  // Anki-style keyboard shortcuts in Review mode: Space = reveal, 1/2/3/4 = rate, A = replay audio
  useEffect(() => {
    if (tab !== 'review' || !currentCard) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      const inEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      if (inEditable) return

      if (e.code === 'Space' || e.key === 'Enter') {
        if (!revealed) {
          e.preventDefault()
          setRevealed(true)
        }
      } else if (e.key === 'a' || e.key === 'A') {
        e.preventDefault()
        if (reviewStyle === 'audio' && !revealed) {
          playTextAudio(currentCard.word)
        } else {
          playSentenceAudio(currentCard)
        }
      } else if (revealed && !submittingRating) {
        if (e.key === '1') {
          e.preventDefault()
          handleRating('again')
        } else if (e.key === '2') {
          e.preventDefault()
          handleRating('hard')
        } else if (e.key === '3') {
          e.preventDefault()
          handleRating('good')
        } else if (e.key === '4') {
          e.preventDefault()
          handleRating('easy')
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [tab, currentCard, revealed, submittingRating, reviewStyle, playTextAudio, playSentenceAudio, handleRating])

  const handleSaveEdit = async (id: number) => {
    const res = await api.updateVocab(id, {
      meaning_context: editContext,
      memory_tip: editTip,
    })
    setItems((prev) => prev.map((it) => (it.id === id ? res.item : it)))
    setEditingId(null)
  }

  const handleDelete = async (id: number) => {
    if (!window.confirm('确认从生词本中删除这个词条？')) return
    await api.deleteVocab(id)
    setItems((prev) => prev.filter((it) => it.id !== id))
  }

  const handleStatusChange = async (id: number, status: VocabStatus) => {
    const res = await api.updateVocab(id, { status })
    setItems((prev) => prev.map((it) => (it.id === id ? res.item : it)))
  }

  const clozeMatched = useMemo(() => {
    if (!currentCard || !clozeInput.trim()) return null
    const typed = clozeInput.trim().toLowerCase()
    return typed === currentCard.word.toLowerCase() || typed === currentCard.lemma.toLowerCase()
  }, [currentCard, clozeInput])

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">智能生词本与 SM-2 间隔复习</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
            全部词条自动关联外刊原句与声音语境，内置标准 SM-2 遗忘曲线算法，断网也能高效复习。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="inline-flex p-0.5 rounded-lg"
            style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border-color)' }}
          >
            <button
              type="button"
              onClick={() => setTab('list')}
              className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer"
              style={{
                background: tab === 'list' ? 'var(--bg-elevated)' : 'transparent',
                color: tab === 'list' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              词库列表 ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('review')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer"
              style={{
                background: tab === 'review' ? 'var(--bg-elevated)' : 'transparent',
                color: tab === 'review' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              今日复习
              {dueCount > 0 && (
                <span
                  className="px-1.5 py-0.2 rounded-full text-[10px] font-mono-ui"
                  style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
                >
                  {dueCount}
                </span>
              )}
            </button>
          </div>

          <a
            href={api.exportAnkiUrl}
            download
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium"
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <Download className="w-3.5 h-3.5" />
            导出 Anki CSV
          </a>
        </div>
      </div>

      {/* TAB 1: Vocabulary List View */}
      {tab === 'list' && (
        <div className="space-y-4">
          <div
            className="flex flex-wrap items-center gap-2.5 p-3 rounded-xl"
            style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
          >
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="搜索单词、原型或中文释义…"
                className="w-full pl-9 pr-3 py-1.5 rounded-lg text-sm outline-none"
                style={{
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg text-xs outline-none"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="">全部状态</option>
              <option value="new">新词</option>
              <option value="learning">复习中</option>
              <option value="mastered">已掌握</option>
            </select>

            <select
              value={filterArticleId}
              onChange={(e) => setFilterArticleId(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg text-xs outline-none max-w-[200px]"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="">全部来源文章</option>
              {articles.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg text-xs outline-none"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="due_first">排序：待复习优先</option>
              <option value="newest">排序：最新添加</option>
              <option value="mastery_asc">排序：熟悉度从低到高</option>
              <option value="alpha">排序：字母 A–Z</option>
            </select>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-20" style={{ color: 'var(--text-muted)' }}>
              <Loader2 className="w-5 h-5 animate-spin mr-2" />
              加载生词本…
            </div>
          ) : items.length === 0 ? (
            <div
              className="text-center py-20 rounded-xl space-y-3"
              style={{ background: 'var(--bg-surface)', border: '1px dashed var(--border-strong)' }}
            >
              <BookOpen className="w-8 h-8 mx-auto" style={{ color: 'var(--text-muted)' }} />
              <p className="text-sm font-medium">生词本暂时为空</p>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                前往「外刊书库」打开任意文章，单击正文中的陌生单词即可查词并一键收入生词本。
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item) => {
                const badge = STATUS_BADGE[item.status]
                const isEditing = editingId === item.id
                return (
                  <div
                    key={item.id}
                    className="rounded-xl p-4 sm:p-5 space-y-3"
                    style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-baseline gap-2.5 flex-wrap">
                        <span className="font-serif-reading text-lg font-bold">{item.word}</span>
                        {item.phonetic && (
                          <span className="text-xs font-mono-ui" style={{ color: 'var(--text-muted)' }}>
                            {item.phonetic}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => playTextAudio(item.word)}
                          className="p-1 rounded-md cursor-pointer"
                          style={{ background: 'var(--bg-elevated)', color: 'var(--accent)' }}
                          title="朗读发音"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        <span
                          className="text-[11px] font-medium px-2 py-0.5 rounded"
                          style={{ background: badge.bg, color: badge.color }}
                        >
                          {badge.label}
                        </span>
                        {item.is_due && (
                          <span
                            className="text-[10px] font-medium px-1.5 py-0.5 rounded"
                            style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
                          >
                            今日到期
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <select
                          value={item.status}
                          onChange={(e) => handleStatusChange(item.id, e.target.value as VocabStatus)}
                          className="text-xs px-2 py-1 rounded-md outline-none cursor-pointer"
                          style={{
                            background: 'var(--bg-elevated)',
                            border: '1px solid var(--border-color)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          <option value="new">新词</option>
                          <option value="learning">复习中</option>
                          <option value="mastered">已掌握</option>
                        </select>

                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(item.id)
                            setEditContext(item.meaning_context || item.meaning_general)
                            setEditTip(item.memory_tip)
                          }}
                          className="p-1.5 rounded-md cursor-pointer"
                          style={{ color: 'var(--text-muted)' }}
                          title="编辑释义与记忆法"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDelete(item.id)}
                          className="p-1.5 rounded-md cursor-pointer"
                          style={{ color: 'var(--text-muted)' }}
                          title="删除"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="space-y-2.5 p-3 rounded-lg" style={{ background: 'var(--bg-elevated)' }}>
                        <div>
                          <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                            语境释义
                          </label>
                          <input
                            type="text"
                            value={editContext}
                            onChange={(e) => setEditContext(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded text-xs outline-none"
                            style={{
                              background: 'var(--bg-page)',
                              border: '1px solid var(--border-color)',
                              color: 'var(--text-primary)',
                            }}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                            词根 / 记忆巧法
                          </label>
                          <input
                            type="text"
                            value={editTip}
                            onChange={(e) => setEditTip(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded text-xs outline-none"
                            style={{
                              background: 'var(--bg-page)',
                              border: '1px solid var(--border-color)',
                              color: 'var(--text-primary)',
                            }}
                          />
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-2.5 py-1 rounded text-xs cursor-pointer"
                            style={{ background: 'var(--bg-subtle)' }}
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(item.id)}
                            className="px-3 py-1 rounded text-xs font-medium cursor-pointer"
                            style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
                          >
                            保存修改
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5 text-xs">
                        <p className="font-medium">{item.meaning_context || item.meaning_general}</p>
                        {item.memory_tip && (
                          <p style={{ color: 'var(--text-secondary)' }}>记忆巧法：{item.memory_tip}</p>
                        )}
                      </div>
                    )}

                    {item.example_sentence && (
                      <div
                        className="p-3 rounded-lg space-y-1 text-xs"
                        style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-serif-reading leading-relaxed">{item.example_sentence}</p>
                          <button
                            type="button"
                            onClick={() => playSentenceAudio(item)}
                            className="p-1 rounded shrink-0 cursor-pointer"
                            style={{ color: 'var(--accent)' }}
                            title="朗读整句"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        {item.example_translation && (
                          <p style={{ color: 'var(--text-secondary)' }}>{item.example_translation}</p>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      <div className="flex items-center gap-3 font-mono-ui">
                        <span>EF {item.ease_factor.toFixed(2)}</span>
                        <span>间隔 {item.interval_days} 天</span>
                        <span>复习 {item.repetitions} 次</span>
                      </div>
                      {item.article_id && (
                        <button
                          type="button"
                          onClick={() =>
                            navigate(
                              `/read/${item.article_id}${
                                item.sentence_id ? `?sentence=${item.sentence_id}` : ''
                              }`,
                            )
                          }
                          className="inline-flex items-center gap-1 hover:underline cursor-pointer"
                          style={{ color: 'var(--accent)' }}
                        >
                          跳回原句：{item.article_title?.slice(0, 32) || '查看原文'}
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SM-2 Spaced Repetition Review Mode */}
      {tab === 'review' && (
        <div className="max-w-2xl mx-auto space-y-5">
          {/* Review Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="inline-flex p-0.5 rounded-lg"
              style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border-color)' }}
            >
              <button
                type="button"
                onClick={() => {
                  setReviewStyle('cloze')
                  setRevealed(false)
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer"
                style={{
                  background: reviewStyle === 'cloze' ? 'var(--bg-elevated)' : 'transparent',
                  color: reviewStyle === 'cloze' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <Layers className="w-3.5 h-3.5" />
                ① 语境挖空卡
              </button>
              <button
                type="button"
                onClick={() => {
                  setReviewStyle('flashcard')
                  setRevealed(false)
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer"
                style={{
                  background: reviewStyle === 'flashcard' ? 'var(--bg-elevated)' : 'transparent',
                  color: reviewStyle === 'flashcard' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <Sparkles className="w-3.5 h-3.5" />
                ② 经典闪卡
              </button>
              <button
                type="button"
                onClick={() => {
                  setReviewStyle('audio')
                  setRevealed(false)
                  setClozeInput('')
                  if (currentCard) playTextAudio(currentCard.word)
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer"
                style={{
                  background: reviewStyle === 'audio' ? 'var(--bg-elevated)' : 'transparent',
                  color: reviewStyle === 'audio' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <Headphones className="w-3.5 h-3.5" />
                ③ 听音拼写卡
              </button>
            </div>

            <div className="text-xs font-mono-ui" style={{ color: 'var(--text-muted)' }}>
              剩余待复习 {reviewQueue.length} · 本轮已巩固 {reviewedCountSession}
            </div>
          </div>

          {loadingQueue ? (
            <div className="flex items-center justify-center py-24" style={{ color: 'var(--text-muted)' }}>
              <Loader2 className="w-5 h-5 animate-spin mr-2" />
              正在拉取到期记忆卡片…
            </div>
          ) : !currentCard ? (
            <div
              className="rounded-2xl p-10 text-center space-y-4"
              style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
            >
              <CheckCircle2 className="w-10 h-10 mx-auto" style={{ color: 'var(--success)' }} />
              <div className="space-y-1">
                <h2 className="text-lg font-semibold">今日到期生词已全部复习完毕！</h2>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  本轮共完成 {reviewedCountSession} 次间隔重复强化，SM-2 已自动为你规划下次复习时间。
                </p>
              </div>
              <div className="flex justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => loadReviewQueue(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer"
                  style={{
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-strong)',
                  }}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  提前练习未到期词
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/library')}
                  className="px-4 py-2 rounded-lg text-xs font-medium cursor-pointer"
                  style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
                >
                  去读一篇新外刊
                </button>
              </div>
            </div>
          ) : (
            <div
              className="rounded-2xl p-6 sm:p-8 space-y-6 shadow-xs"
              style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
            >
              {/* Card Front */}
              {reviewStyle === 'cloze' ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                    <span>听原句声音并在语境中回忆缺失的单词</span>
                    <button
                      type="button"
                      onClick={() => playSentenceAudio(currentCard)}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg font-medium cursor-pointer"
                      style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      播放整句原声
                      <kbd className="text-[10px] font-mono-ui opacity-75 px-1 rounded" style={{ background: 'var(--bg-elevated)' }}>A</kbd>
                    </button>
                  </div>

                  <div
                    className="p-5 rounded-xl font-serif-reading text-lg leading-relaxed"
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
                  >
                    {revealed
                      ? currentCard.example_sentence || currentCard.word
                      : maskTargetInSentence(currentCard.example_sentence, currentCard.word)}
                  </div>

                  {currentCard.meaning_context && !revealed && (
                    <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      语境提示：{currentCard.meaning_context}
                    </div>
                  )}

                  {!revealed && (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={clozeInput}
                        onChange={(e) => setClozeInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            e.currentTarget.blur()
                            setRevealed(true)
                          }
                        }}
                        placeholder="选填：尝试拼写目标词，按 Enter 揭晓答案…"
                        className="flex-1 px-3.5 py-2 rounded-lg text-sm font-serif-reading outline-none"
                        style={{
                          background: 'var(--bg-page)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    </div>
                  )}
                </div>
              ) : reviewStyle === 'audio' ? (
                <div className="py-4 text-center space-y-4">
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    专治“看得懂却听不出”：盲听母语发音并直接拼写出单词
                  </div>
                  <div className="flex items-center justify-center gap-2.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => playTextAudio(currentCard.word)}
                      className="inline-flex items-center gap-2 px-5 py-3 rounded-full text-sm font-medium cursor-pointer transition-transform active:scale-95"
                      style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
                    >
                      <Headphones className="w-4 h-4" />
                      播放单词发音
                      <kbd className="text-[10px] font-mono-ui opacity-80 px-1 rounded bg-white/15">A</kbd>
                    </button>
                    {currentCard.example_sentence && (
                      <button
                        type="button"
                        onClick={() => playSentenceAudio(currentCard)}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-medium cursor-pointer"
                        style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        听原句语音提示
                      </button>
                    )}
                  </div>
                  {!revealed && (
                    <div className="max-w-md mx-auto pt-1">
                      <input
                        type="text"
                        autoFocus
                        value={clozeInput}
                        onChange={(e) => setClozeInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            e.currentTarget.blur()
                            setRevealed(true)
                          }
                        }}
                        placeholder="听音拼写单词，按 Enter 核对…"
                        className="w-full px-4 py-2.5 rounded-xl text-center text-base font-serif-reading outline-none"
                        style={{
                          background: 'var(--bg-page)',
                          border: '1px solid var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-6 text-center space-y-3">
                  <div className="font-serif-reading text-3xl font-bold tracking-tight">
                    {currentCard.word}
                  </div>
                  {currentCard.phonetic && (
                    <div className="text-sm font-mono-ui" style={{ color: 'var(--text-muted)' }}>
                      {currentCard.phonetic}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => playTextAudio(currentCard.word)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer"
                    style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    播放发音
                    <kbd className="text-[10px] font-mono-ui opacity-75 px-1 rounded" style={{ background: 'var(--bg-elevated)' }}>A</kbd>
                  </button>
                </div>
              )}

              {/* Reveal Trigger or Back Side */}
              {!revealed ? (
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="w-full py-3 rounded-xl text-sm font-medium cursor-pointer inline-flex items-center justify-center gap-2"
                  style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
                >
                  <span>显示答案与原句解析</span>
                  <kbd className="text-[11px] font-mono-ui px-1.5 py-0.5 rounded bg-white/15">Space</kbd>
                </button>
              ) : (
                <div className="space-y-5 pt-4" style={{ borderTop: '1px solid var(--border-color)' }}>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-baseline gap-2">
                        <span className="font-serif-reading text-xl font-bold">{currentCard.word}</span>
                        {currentCard.phonetic && (
                          <span className="text-xs font-mono-ui" style={{ color: 'var(--text-muted)' }}>
                            {currentCard.phonetic}
                          </span>
                        )}
                      </div>
                      {clozeMatched !== null && (
                        <span
                          className="text-xs font-medium px-2 py-0.5 rounded"
                          style={{
                            background: clozeMatched ? 'var(--success-soft)' : 'var(--warn-soft)',
                            color: clozeMatched ? 'var(--success)' : 'var(--warn)',
                          }}
                        >
                          {clozeMatched ? '拼写完全正确！' : `你的拼写：${clozeInput}`}
                        </span>
                      )}
                    </div>

                    <p className="text-sm font-medium">
                      {currentCard.meaning_context || currentCard.meaning_general}
                    </p>
                    {currentCard.memory_tip && (
                      <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        记忆巧法：{currentCard.memory_tip}
                      </p>
                    )}
                    {currentCard.example_translation && (
                      <p className="text-xs pt-1" style={{ color: 'var(--text-muted)' }}>
                        原句翻译：{currentCard.example_translation}
                      </p>
                    )}
                  </div>

                  {/* 4 SM-2 Rating Buttons */}
                  <div className="space-y-2">
                    <div className="text-[11px] text-center" style={{ color: 'var(--text-muted)' }}>
                      根据刚才的回忆流畅度打分（支持键盘 <kbd className="font-mono-ui">1</kbd>–<kbd className="font-mono-ui">4</kbd> 秒评）
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      {[
                        { id: 'again', keyNum: '1', label: '忘了', hint: '重新巩固', bg: 'var(--danger-soft)', color: 'var(--danger)' },
                        { id: 'hard', keyNum: '2', label: '困难', hint: '较短间隔', bg: 'var(--warn-soft)', color: 'var(--warn)' },
                        { id: 'good', keyNum: '3', label: '良好', hint: '标准递进', bg: 'var(--accent-soft)', color: 'var(--accent)' },
                        { id: 'easy', keyNum: '4', label: '轻松', hint: '拉长间隔', bg: 'var(--success-soft)', color: 'var(--success)' },
                      ].map((btn) => (
                        <button
                          key={btn.id}
                          type="button"
                          disabled={submittingRating}
                          onClick={() => handleRating(btn.id as 'again' | 'hard' | 'good' | 'easy')}
                          className="py-2.5 px-2 rounded-xl flex flex-col items-center gap-0.5 cursor-pointer transition-transform active:scale-95 disabled:opacity-50 relative"
                          style={{ background: btn.bg, color: btn.color }}
                        >
                          <span className="text-sm font-semibold inline-flex items-center gap-1">
                            {btn.label}
                            <kbd className="text-[10px] font-mono-ui opacity-75 px-1 rounded bg-black/5">{btn.keyNum}</kbd>
                          </span>
                          <span className="text-[10px] opacity-80">{btn.hint}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <div
                className="pt-2 text-[11px] text-center font-mono-ui"
                style={{ color: 'var(--text-muted)', borderTop: '1px dashed var(--border-color)' }}
              >
                快捷键：Space 翻面 · 1–4 评分 · A 重听原声
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
