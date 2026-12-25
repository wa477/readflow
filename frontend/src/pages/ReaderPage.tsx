import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  BookOpenCheck,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudDownload,
  Download,
  EyeOff,
  GripVertical,
  Headphones,
  Languages,
  Loader2,
  Maximize2,
  MessageSquare,
  Mic,
  PanelRightClose,
  PanelRightOpen,
  Sparkles,
  Star,
  Trash2,
  Volume2,
  X,
  Zap,
} from 'lucide-react'
import { api } from '../lib/api'
import { useTheme } from '../context/ThemeContext'
import { SyntaxBreakdown } from '../components/SyntaxBreakdown'
import { ArticleStructurePanel } from '../components/ArticleStructurePanel'
import { HighlightToolbar } from '../components/HighlightToolbar'
import { AudioPlayerBar } from '../components/AudioPlayerBar'
import { DictationShadowModal } from '../components/DictationShadowModal'
import { OutputCoachPanel } from '../components/OutputCoachPanel'
import { WordPopover } from '../components/WordPopover'
import { ZenControls } from '../components/ZenControls'
import type {
  AnalysisStyle,
  ArticleDetail,
  ArticleStatus,
  HighlightColor,
  HighlightNote,
  KeyExpression,
  PreviewWordItem,
  ReadingDisplayMode,
  SentenceItem,
  StealableExpression,
  VocabStatus,
  VoiceOption,
  WordLookupResult,
} from '../types'

const DIFF_LABELS = {
  beginner: '入门',
  intermediate: '进阶',
  challenge: '挑战',
}

const HL_BG_MAP: Record<HighlightColor, string> = {
  yellow: 'var(--hl-yellow)',
  green: 'var(--hl-green)',
  blue: 'var(--hl-blue)',
  pink: 'var(--hl-pink)',
}

const HL_DOT_MAP: Record<HighlightColor, string> = {
  yellow: '#e5bc3a',
  green: '#56b97d',
  blue: '#5da8eb',
  pink: '#e57b9c',
}

type VocabHighlightInfo = { id: number; status: string; is_due: boolean }

function normalizeLookupKey(raw: string): string {
  return raw.toLowerCase().replace(/^[^a-z]+|[^a-z-]+$/g, '')
}

function findVocabMatch(
  word: string,
  vocabMap: Record<string, VocabHighlightInfo>,
): VocabHighlightInfo | null {
  const key = normalizeLookupKey(word)
  if (!key || key.length < 2) return null
  if (vocabMap[key]) return vocabMap[key]
  if (key.endsWith('s') && vocabMap[key.slice(0, -1)]) return vocabMap[key.slice(0, -1)]
  if (key.endsWith('ed') && vocabMap[key.slice(0, -2)]) return vocabMap[key.slice(0, -2)]
  if (key.endsWith('ed') && vocabMap[key.slice(0, -1)]) return vocabMap[key.slice(0, -1)]
  if (key.endsWith('ing') && vocabMap[key.slice(0, -3)]) return vocabMap[key.slice(0, -3)]
  if (key.endsWith('ing') && vocabMap[key.slice(0, -3) + 'e']) return vocabMap[key.slice(0, -3) + 'e']
  if (key.endsWith('ies') && vocabMap[key.slice(0, -3) + 'y']) return vocabMap[key.slice(0, -3) + 'y']
  return null
}

function renderInteractiveWords(
  text: string,
  vocabMap: Record<string, VocabHighlightInfo>,
  onWordClick: (e: React.MouseEvent, word: string) => void,
  keyPrefix: string,
): React.ReactNode {
  const parts = text.split(/([A-Za-z]+(?:['’-][A-Za-z]+)*)/g)
  return parts.map((part, idx) => {
    if (!part) return null
    if (/^[A-Za-z]+(?:['’-][A-Za-z]+)*$/.test(part)) {
      const vocabHit = findVocabMatch(part, vocabMap)
      const style: React.CSSProperties = vocabHit
        ? {
            background: vocabHit.is_due ? 'var(--vocab-due-bg)' : 'var(--vocab-learning-bg)',
            borderBottom: `1.5px solid ${
              vocabHit.is_due ? 'var(--vocab-due-border)' : 'var(--vocab-learning-border)'
            }`,
            borderRadius: '3px',
            padding: '0 1px',
          }
        : {}
      return (
        <span
          key={`${keyPrefix}-w-${idx}`}
          onClick={(e) => onWordClick(e, part)}
          className="hover:underline decoration-dotted underline-offset-4 transition-colors"
          style={style}
          title={
            vocabHit
              ? vocabHit.is_due
                ? '待复习生词 · 点击查看释义'
                : '学习中生词 · 点击查看释义'
              : undefined
          }
        >
          {part}
        </span>
      )
    }
    return <React.Fragment key={`${keyPrefix}-p-${idx}`}>{part}</React.Fragment>
  })
}

function renderSentenceContent(
  text: string,
  highlights: HighlightNote[],
  vocabMap: Record<string, VocabHighlightInfo>,
  onWordClick: (e: React.MouseEvent, word: string) => void,
): React.ReactNode {
  if (!highlights.length) {
    return renderInteractiveWords(text, vocabMap, onWordClick, 'plain')
  }

  type Segment = { start: number; end: number; color: HighlightColor; note: string }
  const segments: Segment[] = []
  const lowerText = text.toLowerCase()

  for (const h of highlights) {
    const needle = h.selected_text.trim().toLowerCase()
    if (!needle) continue
    const idx = lowerText.indexOf(needle)
    if (idx === -1) continue
    const end = idx + needle.length
    const overlaps = segments.some((s) => !(end <= s.start || idx >= s.end))
    if (!overlaps) {
      segments.push({ start: idx, end, color: h.color, note: h.note })
    }
  }

  if (!segments.length) {
    return renderInteractiveWords(text, vocabMap, onWordClick, 'plain')
  }
  segments.sort((a, b) => a.start - b.start)

  const nodes: React.ReactNode[] = []
  let cursor = 0
  segments.forEach((seg, idx) => {
    if (seg.start > cursor) {
      nodes.push(
        <React.Fragment key={`t-${idx}`}>
          {renderInteractiveWords(text.slice(cursor, seg.start), vocabMap, onWordClick, `t-${idx}`)}
        </React.Fragment>,
      )
    }
    nodes.push(
      <mark
        key={`m-${idx}`}
        className="rounded px-0.5"
        style={{ background: HL_BG_MAP[seg.color], color: 'inherit' }}
        title={seg.note || '已划线高亮'}
      >
        {renderInteractiveWords(text.slice(seg.start, seg.end), vocabMap, onWordClick, `m-${idx}`)}
      </mark>,
    )
    cursor = seg.end
  })
  if (cursor < text.length) {
    nodes.push(
      <React.Fragment key="tail">
        {renderInteractiveWords(text.slice(cursor), vocabMap, onWordClick, 'tail')}
      </React.Fragment>,
    )
  }
  return nodes
}

export function ReaderPage() {
  const { id } = useParams<{ id: string }>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { fontSize, setFontSize, lineHeight, setLineHeight, zenMode, setZenMode } = useTheme()

  const [detail, setDetail] = useState<ArticleDetail | null>(null)
  const [vocabMap, setVocabMap] = useState<Record<string, VocabHighlightInfo>>({})
  const [previewWords, setPreviewWords] = useState<PreviewWordItem[]>([])
  const [showPreviewWords, setShowPreviewWords] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [selectedSentenceId, setSelectedSentenceId] = useState<number | null>(null)
  const [pulsedSentenceId, setPulsedSentenceId] = useState<number | null>(null)
  const [displayMode, setDisplayMode] = useState<ReadingDisplayMode>('english')
  const [revealedBlindIds, setRevealedBlindIds] = useState<Record<number, boolean>>({})

  // Responsive & Resizable Sidebar (works seamlessly on MacBook Air split-screen!)
  const [isDesktop, setIsDesktop] = useState(() => window.innerWidth >= 1024)
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 1024)
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('readflow_sidebar_w'))
    return saved >= 340 && saved <= 620 ? saved : 460
  })
  const [isResizing, setIsResizing] = useState(false)
  const [sidebarTab, setSidebarTab] = useState<'sentence' | 'structure' | 'notes' | 'vocab'>('sentence')

  // Audio & Studio state
  const [voices, setVoices] = useState<VoiceOption[]>([])
  const [voice, setVoice] = useState('en-US-AriaNeural')
  const [rate, setRate] = useState(1.0)
  const [isAudioPlaying, setIsAudioPlaying] = useState(false)
  const [playTriggerToken, setPlayTriggerToken] = useState(0)
  const [studioModal, setStudioModal] = useState<{ mode: 'dictation' | 'shadowing' } | null>(null)

  // AI & Pre-Cache Loading states
  const [analysisStyle, setAnalysisStyle] = useState<AnalysisStyle>('tutor')
  const [autoPrefetch, setAutoPrefetch] = useState(false)
  const [analyzingSentId, setAnalyzingSentId] = useState<number | null>(null)
  const [lastAnalysisCached, setLastAnalysisCached] = useState(true)
  const [analysisError, setAnalysisError] = useState('')
  const [loadingOutline, setLoadingOutline] = useState(false)
  const [loadingQuiz, setLoadingQuiz] = useState(false)
  const [batchAnalyzing, setBatchAnalyzing] = useState(false)
  const [audioCacheProgress, setAudioCacheProgress] = useState<{ done: number; total: number } | null>(null)

  // Floating highlight & word lookup popovers
  const [selectionBox, setSelectionBox] = useState<{
    sentenceId: number
    text: string
    top: number
    left: number
  } | null>(null)
  const [wordPopover, setWordPopover] = useState<{
    word: string
    sentenceId: number
    contextSentence: string
    top: number
    left: number
  } | null>(null)

  const [editingNoteId, setEditingNoteId] = useState<number | null>(null)
  const [editingNoteText, setEditingNoteText] = useState('')
  const [toastMsg, setToastMsg] = useState('')

  const sentenceRefs = useRef<Record<number, HTMLSpanElement | null>>({})
  const lastSavedIdxRef = useRef<number>(-1)
  const prefetchInFlightRef = useRef<Set<number>>(new Set())
  const activeArticleIdRef = useRef<number | null>(null)
  const detailRef = useRef<ArticleDetail | null>(null)
  const autoPrefetchRef = useRef<boolean>(false)

  useEffect(() => {
    detailRef.current = detail
    activeArticleIdRef.current = detail?.article.id ?? null
  }, [detail])

  useEffect(() => {
    autoPrefetchRef.current = autoPrefetch
  }, [autoPrefetch])

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg)
    setTimeout(() => setToastMsg((curr) => (curr === msg ? '' : curr)), 2800)
  }, [])

  // Track desktop vs narrow viewport for drawer vs split-pane
  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 1024)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Handle draggable sidebar resize on desktop
  useEffect(() => {
    if (!isResizing) return
    const onMouseMove = (e: MouseEvent) => {
      const next = Math.min(620, Math.max(340, window.innerWidth - e.clientX))
      setSidebarWidth(next)
    }
    const onMouseUp = () => {
      setIsResizing(false)
      localStorage.setItem('readflow_sidebar_w', String(sidebarWidth))
    }
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }
  }, [isResizing, sidebarWidth])

  const refreshVocabMap = useCallback(() => {
    api
      .getVocabLookupMap()
      .then((res) => setVocabMap(res.words))
      .catch(() => {})
  }, [])

  useEffect(() => {
    Promise.all([api.getSettings(), api.getVoices()])
      .then(([s, v]) => {
        if (s.tts_voice) setVoice(s.tts_voice)
        if (Number(s.tts_rate)) setRate(Number(s.tts_rate))
        if (s.analysis_style) setAnalysisStyle(s.analysis_style)
        setAutoPrefetch(Boolean(s.auto_prefetch))
        setVoices(v.voices)
      })
      .catch(() => {})
    refreshVocabMap()
  }, [refreshVocabMap])

  useEffect(() => {
    return () => setZenMode(false)
  }, [setZenMode])

  useEffect(() => {
    if (!id) return
    setLoading(true)
    const targetSentenceParam = Number(searchParams.get('sentence'))
    Promise.all([api.getArticle(Number(id)), api.getPreviewWords(Number(id), 10)])
      .then(([res, preview]) => {
        setDetail(res)
        setPreviewWords(preview.words)
        lastSavedIdxRef.current = res.article.last_sentence_index || 0

        if (targetSentenceParam && res.sentences.some((s) => s.id === targetSentenceParam)) {
          setSelectedSentenceId(targetSentenceParam)
          setTimeout(() => {
            sentenceRefs.current[targetSentenceParam]?.scrollIntoView({ behavior: 'smooth', block: 'center' })
            setPulsedSentenceId(targetSentenceParam)
            setTimeout(() => setPulsedSentenceId(null), 1000)
          }, 220)
        } else if (res.article.last_sentence_index > 0 && res.sentences.length > 0) {
          const resumeSent =
            res.sentences.find((s) => s.sentence_index === res.article.last_sentence_index) ||
            res.sentences[0]
          setSelectedSentenceId(resumeSent.id)
          setTimeout(() => {
            sentenceRefs.current[resumeSent.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' })
            setPulsedSentenceId(resumeSent.id)
            setTimeout(() => setPulsedSentenceId(null), 1000)
          }, 250)
          showToast(`已定位到上次精读位置（第 ${resumeSent.sentence_index + 1} 句）`)
        } else if (res.sentences.length > 0) {
          setSelectedSentenceId(res.sentences[0].id)
        }

        if (res.article.status === 'unread') {
          api.updateArticle(res.article.id, { status: 'reading' }).then((updated) => {
            setDetail((prev) =>
              prev ? { ...prev, article: { ...prev.article, status: updated.article.status } } : prev,
            )
          })
        }
      })
      .catch((err) => setError(err.message || '加载文章失败'))
      .finally(() => setLoading(false))
  }, [id, searchParams, showToast])

  // Debounced auto-save reading breakpoint position
  useEffect(() => {
    if (!detail || selectedSentenceId === null) return
    const current = detail.sentences.find((s) => s.id === selectedSentenceId)
    if (!current || current.sentence_index === lastSavedIdxRef.current) return
    const timer = window.setTimeout(() => {
      lastSavedIdxRef.current = current.sentence_index
      api
        .updateArticle(detail.article.id, { last_sentence_index: current.sentence_index })
        .catch(() => {})
    }, 900)
    return () => window.clearTimeout(timer)
  }, [detail, selectedSentenceId])

  const paragraphs = useMemo(() => {
    if (!detail) return []
    const map = new Map<number, SentenceItem[]>()
    for (const s of detail.sentences) {
      const list = map.get(s.paragraph_index) || []
      list.push(s)
      map.set(s.paragraph_index, list)
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0])
  }, [detail])

  const highlightsBySentence = useMemo(() => {
    const map = new Map<number, HighlightNote[]>()
    if (!detail) return map
    for (const h of detail.highlights) {
      const arr = map.get(h.sentence_id) || []
      arr.push(h)
      map.set(h.sentence_id, arr)
    }
    return map
  }, [detail])

  const selectedSentence = useMemo(
    () => detail?.sentences.find((s) => s.id === selectedSentenceId) || null,
    [detail, selectedSentenceId],
  )

  const analyzedCount = useMemo(
    () => detail?.sentences.filter((s) => s.has_analysis).length || 0,
    [detail],
  )

  // Silently prefetch next 2 uncached body sentences in the background (only when autoPrefetch is enabled)
  const prefetchUpcomingSentences = useCallback((anchorSentenceId: number) => {
    if (!autoPrefetchRef.current) return
    const curr = detailRef.current
    if (!curr) return
    const articleId = curr.article.id
    const anchorIdx = curr.sentences.findIndex((s) => s.id === anchorSentenceId)
    if (anchorIdx === -1) return

    const targets: SentenceItem[] = []
    for (let i = anchorIdx + 1; i < curr.sentences.length && targets.length < 2; i++) {
      const candidate = curr.sentences[i]
      if (
        candidate.block_type !== 'heading' &&
        !candidate.analysis &&
        !candidate.has_analysis &&
        !prefetchInFlightRef.current.has(candidate.id)
      ) {
        targets.push(candidate)
      }
    }

    for (const target of targets) {
      prefetchInFlightRef.current.add(target.id)
      api
        .analyzeSentence(target.id, false)
        .then((res) => {
          if (activeArticleIdRef.current !== articleId) return
          setDetail((prev) => {
            if (!prev || prev.article.id !== articleId) return prev
            return {
              ...prev,
              sentences: prev.sentences.map((s) =>
                s.id === target.id ? { ...s, analysis: res.analysis, has_analysis: true } : s,
              ),
            }
          })
        })
        .catch(() => {
          // Silent background prefetch: ignore transient errors
        })
        .finally(() => {
          prefetchInFlightRef.current.delete(target.id)
        })
    }
  }, [])

  const triggerSentenceAnalysis = useCallback(
    async (sentenceId: number, force = false, styleOverride?: AnalysisStyle) => {
      setAnalysisError('')
      setAnalyzingSentId(sentenceId)
      try {
        const res = await api.analyzeSentence(sentenceId, force, styleOverride)
        setLastAnalysisCached(res.cached)
        setDetail((prev) => {
          if (!prev) return prev
          return {
            ...prev,
            sentences: prev.sentences.map((s) =>
              s.id === sentenceId ? { ...s, analysis: res.analysis, has_analysis: true } : s,
            ),
          }
        })
        // Warm up the next 2 sentences silently when auto-prefetch is enabled
        if (autoPrefetchRef.current) {
          window.setTimeout(() => prefetchUpcomingSentences(sentenceId), 150)
        }
      } catch (err: unknown) {
        setAnalysisError(err instanceof Error ? err.message : '单句解析失败')
      } finally {
        setAnalyzingSentId(null)
      }
    },
    [prefetchUpcomingSentences],
  )

  const handleChangeAnalysisStyle = async (nextStyle: AnalysisStyle) => {
    setAnalysisStyle(nextStyle)
    try {
      await api.updateSettings({ analysis_style: nextStyle })
      const labels: Record<AnalysisStyle, string> = {
        fast: '轻量速读模式（约 2–3 秒，最省 token）',
        tutor: '保姆级精讲模式（完整 8 板块）',
        exam: '考研 / 六级深度模式（完整 8 板块）',
      }
      showToast(`已切换为「${labels[nextStyle]}」`)
    } catch {
      showToast('切换精解模式失败')
    }
  }

  const handleToggleAutoPrefetch = async () => {
    const next = !autoPrefetch
    setAutoPrefetch(next)
    autoPrefetchRef.current = next
    try {
      await api.updateSettings({ auto_prefetch: next })
      showToast(
        next
          ? '已开启自动预加载：读当前句时后台悄悄缓存后 2 句'
          : '已关闭自动预加载：严格按点击解析，零多余 token 消耗',
      )
      if (next && selectedSentenceId !== null) {
        prefetchUpcomingSentences(selectedSentenceId)
      }
    } catch {
      showToast('更新预加载开关失败')
    }
  }

  const selectAndAnalyzeSentence = useCallback(
    (sent: SentenceItem) => {
      setSelectedSentenceId(sent.id)
      setRevealedBlindIds((prev) => ({ ...prev, [sent.id]: true }))
      setSidebarTab('sentence')
      if (!sidebarOpen && !zenMode) setSidebarOpen(true)
      if (!sent.analysis) {
        triggerSentenceAnalysis(sent.id, false)
      } else {
        setLastAnalysisCached(true)
        setAnalysisError('')
        window.setTimeout(() => prefetchUpcomingSentences(sent.id), 150)
      }
    },
    [sidebarOpen, zenMode, triggerSentenceAnalysis, prefetchUpcomingSentences],
  )

  const handleSentenceClick = (sent: SentenceItem) => {
    const sel = window.getSelection()
    if (sel && sel.toString().trim().length > 0) return
    setSelectionBox(null)
    setWordPopover(null)
    selectAndAnalyzeSentence(sent)
  }

  const handleWordClick = (e: React.MouseEvent, word: string, sent: SentenceItem) => {
    const sel = window.getSelection()
    if (sel && sel.toString().trim().length > 0) return
    e.stopPropagation()
    setSelectionBox(null)
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setWordPopover({
      word,
      sentenceId: sent.id,
      contextSentence: sent.text,
      top: rect.bottom + 8,
      left: rect.left - 40,
    })
    setSelectedSentenceId(sent.id)
    setRevealedBlindIds((prev) => ({ ...prev, [sent.id]: true }))
  }

  const handlePreviewWordClick = (e: React.MouseEvent, pw: PreviewWordItem) => {
    e.stopPropagation()
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setWordPopover({
      word: pw.word,
      sentenceId: pw.sentence_id,
      contextSentence: pw.context_sentence,
      top: rect.bottom + 8,
      left: rect.left,
    })
  }

  const handleSentenceMouseUp = (sent: SentenceItem) => {
    const sel = window.getSelection()
    const raw = sel?.toString().trim() || ''
    if (!sel || raw.length < 2) {
      setSelectionBox(null)
      return
    }
    setWordPopover(null)
    const range = sel.getRangeAt(0)
    const rect = range.getBoundingClientRect()
    setSelectionBox({
      sentenceId: sent.id,
      text: raw,
      top: rect.top - 52,
      left: rect.left + rect.width / 2 - 100,
    })
  }

  const handleLookupSelectedPhrase = () => {
    if (!detail || !selectionBox) return
    const targetSent = detail.sentences.find((s) => s.id === selectionBox.sentenceId)
    if (!targetSent) return
    const phrase = selectionBox.text.trim()
    if (!phrase) return
    setWordPopover({
      word: phrase,
      sentenceId: targetSent.id,
      contextSentence: targetSent.text,
      top: selectionBox.top + 46,
      left: selectionBox.left,
    })
    setSelectedSentenceId(targetSent.id)
    setRevealedBlindIds((prev) => ({ ...prev, [targetSent.id]: true }))
    setSelectionBox(null)
    window.getSelection()?.removeAllRanges()
  }

  const handleSaveHighlight = async (color: HighlightColor, note: string) => {
    if (!detail || !selectionBox) return
    const res = await api.createHighlight(detail.article.id, {
      sentence_id: selectionBox.sentenceId,
      selected_text: selectionBox.text,
      color,
      note,
    })
    setDetail((prev) =>
      prev ? { ...prev, highlights: [res.highlight, ...prev.highlights] } : prev,
    )
    setSelectionBox(null)
    window.getSelection()?.removeAllRanges()
    showToast(note ? '已添加划线高亮与笔记' : '已添加划线高亮')
  }

  const handleUpdateNote = async (hlId: number) => {
    const res = await api.updateHighlight(hlId, { note: editingNoteText })
    setDetail((prev) =>
      prev
        ? {
            ...prev,
            highlights: prev.highlights.map((h) => (h.id === hlId ? res.highlight : h)),
          }
        : prev,
    )
    setEditingNoteId(null)
    showToast('笔记已更新')
  }

  const handleDeleteHighlight = async (hlId: number) => {
    await api.deleteHighlight(hlId)
    setDetail((prev) =>
      prev ? { ...prev, highlights: prev.highlights.filter((h) => h.id !== hlId) } : prev,
    )
    showToast('已删除高亮批注')
  }

  const jumpToSentence = useCallback((sentenceId: number, pulse = true) => {
    setSelectedSentenceId(sentenceId)
    setRevealedBlindIds((prev) => ({ ...prev, [sentenceId]: true }))
    const el = sentenceRefs.current[sentenceId]
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      if (pulse) {
        setPulsedSentenceId(sentenceId)
        setTimeout(() => setPulsedSentenceId(null), 950)
      }
    }
  }, [])

  // Reader keyboard shortcuts: E = analyze active sentence (Shift+E = deep re-analyze), J/K = next/prev sentence
  useEffect(() => {
    if (studioModal || wordPopover) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      const curr = detailRef.current
      if (!curr || !curr.sentences.length) return

      const key = e.key.toLowerCase()
      if (key === 'e') {
        e.preventDefault()
        const active =
          curr.sentences.find((s) => s.id === selectedSentenceId) || curr.sentences[0]
        if (!active) return
        setSelectedSentenceId(active.id)
        setRevealedBlindIds((prev) => ({ ...prev, [active.id]: true }))
        setSidebarTab('sentence')
        if (!sidebarOpen && !zenMode) setSidebarOpen(true)
        if (e.shiftKey) {
          triggerSentenceAnalysis(active.id, true, analysisStyle === 'exam' ? 'exam' : 'tutor')
        } else if (!active.analysis) {
          triggerSentenceAnalysis(active.id, false)
        } else {
          setLastAnalysisCached(true)
          setAnalysisError('')
          setPulsedSentenceId(active.id)
          setTimeout(() => setPulsedSentenceId(null), 700)
        }
      } else if (key === 'j' || key === 'k') {
        e.preventDefault()
        const idx = curr.sentences.findIndex((s) => s.id === selectedSentenceId)
        const base = idx >= 0 ? idx : 0
        const nextIdx =
          key === 'j'
            ? Math.min(curr.sentences.length - 1, base + 1)
            : Math.max(0, base - 1)
        const nextSent = curr.sentences[nextIdx]
        if (nextSent) {
          jumpToSentence(nextSent.id, false)
          if (nextSent.analysis) {
            setLastAnalysisCached(true)
            setAnalysisError('')
          }
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    studioModal,
    wordPopover,
    selectedSentenceId,
    sidebarOpen,
    zenMode,
    analysisStyle,
    triggerSentenceAnalysis,
    jumpToSentence,
  ])

  const jumpToParagraph = (paragraphIndex: number) => {
    const first = detail?.sentences.find((s) => s.paragraph_index === paragraphIndex)
    if (first) jumpToSentence(first.id)
  }

  const jumpToSentenceIndex = (sentenceIndex: number, openAnalysis = false) => {
    const target = detail?.sentences.find((s) => s.sentence_index === sentenceIndex)
    if (!target) return
    jumpToSentence(target.id, true)
    if (openAnalysis) {
      selectAndAnalyzeSentence(target)
    }
  }

  const handleBatchPreAnalyze = async (mode: 'hard' | 'all') => {
    if (!detail || batchAnalyzing) return
    setBatchAnalyzing(true)
    try {
      const limit = mode === 'hard' ? 6 : Math.min(35, detail.sentences.length)
      const res = await api.batchAnalyze(detail.article.id, mode, limit)
      if (res.analyzed_count === 0) {
        showToast('本篇句子已经全部解析并缓存在本地啦！')
      } else {
        setDetail((prev) => {
          if (!prev) return prev
          return {
            ...prev,
            sentences: prev.sentences.map((s) => {
              const found = res.results[String(s.id)]
              return found ? { ...s, analysis: found, has_analysis: true } : s
            }),
          }
        })
        showToast(`已完成 ${res.analyzed_count} 句深度精解并写入本地缓存！`)
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '批量预解析失败')
    } finally {
      setBatchAnalyzing(false)
    }
  }

  const handlePreCacheAllAudio = async () => {
    if (!detail || audioCacheProgress) return
    const total = detail.sentences.length
    setAudioCacheProgress({ done: 0, total })
    let ok = 0
    for (let i = 0; i < total; i++) {
      const sent = detail.sentences[i]
      try {
        const resp = await fetch(api.sentenceAudioUrl(sent.id, voice))
        if (resp.ok) ok++
      } catch {
        // continue caching remaining
      }
      setAudioCacheProgress({ done: i + 1, total })
    }
    setAudioCacheProgress(null)
    showToast(`已完成 ${ok}/${total} 句母语音频本地缓存，断网也可完整精听！`)
  }

  const handleGenerateOutline = async (force = false) => {
    if (!detail) return
    setLoadingOutline(true)
    try {
      const res = await api.generateOutline(detail.article.id, force)
      setDetail((prev) =>
        prev ? { ...prev, article: { ...prev.article, outline: res.outline } } : prev,
      )
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '生成大纲失败')
    } finally {
      setLoadingOutline(false)
    }
  }

  const handleGenerateQuiz = async (force = false, count = 3) => {
    if (!detail) return
    setLoadingQuiz(true)
    try {
      const res = await api.generateQuiz(detail.article.id, force, count)
      setDetail((prev) =>
        prev ? { ...prev, article: { ...prev.article, quiz: res.quiz } } : prev,
      )
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '生成阅读测验失败')
    } finally {
      setLoadingQuiz(false)
    }
  }

  const handleSaveWordLookup = async (lookup: WordLookupResult) => {
    if (!detail || !wordPopover) return
    const targetSent = detail.sentences.find((s) => s.id === wordPopover.sentenceId)
    const res = await api.createVocab({
      word: lookup.word,
      lemma: lookup.lemma,
      phonetic: lookup.phonetic,
      meaning_context: lookup.meaning_context,
      meaning_general: lookup.meaning_general,
      memory_tip: lookup.memory_tip,
      example_sentence: wordPopover.contextSentence,
      example_translation:
        lookup.example_translation || targetSent?.analysis?.idiomatic_translation || '',
      article_id: detail.article.id,
      sentence_id: wordPopover.sentenceId,
    })
    setDetail((prev) => {
      if (!prev) return prev
      const exists = prev.vocabulary.some((v) => v.id === res.item.id)
      return {
        ...prev,
        vocabulary: exists
          ? prev.vocabulary.map((v) => (v.id === res.item.id ? res.item : v))
          : [res.item, ...prev.vocabulary],
      }
    })
    setPreviewWords((prev) =>
      prev.map((pw) =>
        pw.lemma === lookup.lemma || pw.word === lookup.word.toLowerCase()
          ? { ...pw, is_saved: true }
          : pw,
      ),
    )
    refreshVocabMap()
    showToast(`已将「${lookup.word}」收入生词本，全站已高亮标记`)
  }

  const handleSavePhraseToVocab = async (
    expr: KeyExpression | StealableExpression,
    contextSentence?: string,
  ) => {
    if (!detail) return
    const res = await api.createVocab({
      word: expr.phrase,
      phonetic: expr.phonetic,
      meaning_context: expr.meaning,
      meaning_general: expr.meaning,
      example_sentence: contextSentence || selectedSentence?.text || expr.example || '',
      example_translation:
        selectedSentence?.analysis?.idiomatic_translation ||
        ('example_translation' in expr ? expr.example_translation : ''),
      article_id: detail.article.id,
      sentence_id: selectedSentence?.id || null,
    })
    setDetail((prev) => {
      if (!prev) return prev
      const exists = prev.vocabulary.some((v) => v.id === res.item.id)
      return {
        ...prev,
        vocabulary: exists
          ? prev.vocabulary.map((v) => (v.id === res.item.id ? res.item : v))
          : [res.item, ...prev.vocabulary],
      }
    })
    refreshVocabMap()
    showToast(`已将「${expr.phrase}」收入生词本`)
  }

  const handleVocabStatusQuickChange = async (vocabId: number, status: VocabStatus) => {
    const res = await api.updateVocab(vocabId, { status })
    setDetail((prev) =>
      prev
        ? { ...prev, vocabulary: prev.vocabulary.map((v) => (v.id === vocabId ? res.item : v)) }
        : prev,
    )
    refreshVocabMap()
  }

  const handleStatusChange = async (status: ArticleStatus) => {
    if (!detail) return
    const res = await api.updateArticle(detail.article.id, { status })
    setDetail((prev) =>
      prev ? { ...prev, article: { ...prev.article, status: res.article.status } } : prev,
    )
    if (status === 'finished') {
      showToast('已标记为「已读完」，阅读词数已计入成长统计！')
    }
  }

  const handleToggleFav = async () => {
    if (!detail) return
    const res = await api.updateArticle(detail.article.id, { is_favorite: !detail.article.is_favorite })
    setDetail((prev) =>
      prev ? { ...prev, article: { ...prev.article, is_favorite: res.article.is_favorite } } : prev,
    )
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-28" style={{ color: 'var(--text-muted)' }}>
        <Loader2 className="w-5 h-5 animate-spin mr-2" />
        加载精读工作台…
      </div>
    )
  }

  if (error || !detail) {
    return (
      <div className="max-w-xl mx-auto py-20 text-center space-y-4">
        <p style={{ color: 'var(--danger)' }}>{error || '文章不存在'}</p>
        <button
          type="button"
          onClick={() => navigate('/library')}
          className="px-4 py-2 rounded-lg text-sm cursor-pointer"
          style={{ background: 'var(--bg-subtle)' }}
        >
          返回书库
        </button>
      </div>
    )
  }

  const { article } = detail

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div
        className="flex items-center justify-between px-2 pt-1.5 pb-1.5 gap-1 shrink-0"
        style={{ borderBottom: '1px solid var(--border-color)' }}
      >
        <div className="grid grid-cols-4 gap-1 flex-1">
          {[
            { id: 'sentence', label: '单句精解' },
            { id: 'structure', label: '篇章结构' },
            { id: 'notes', label: `笔记(${detail.highlights.length})` },
            { id: 'vocab', label: `生词(${detail.vocabulary.length})` },
          ].map((tab) => {
            const active = sidebarTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSidebarTab(tab.id as typeof sidebarTab)}
                className="py-1.5 px-1 rounded-md text-xs font-medium cursor-pointer transition-colors truncate"
                style={{
                  background: active ? 'var(--bg-elevated)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                {tab.label}
              </button>
            )
          })}
        </div>
        {!isDesktop && (
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="p-1.5 rounded-md cursor-pointer shrink-0"
            style={{ color: 'var(--text-muted)' }}
            aria-label="收起精读栏"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="p-4 pb-24 flex-1 overflow-y-auto">
        {/* TAB 1: Single Sentence V2 Deep Analysis + Follow-up Q&A */}
        {sidebarTab === 'sentence' && (
          <div className="space-y-4">
            {selectedSentence ? (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    <span>
                      第 {selectedSentence.sentence_index + 1} / {detail.sentences.length} 句
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPlayTriggerToken((t) => t + 1)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded cursor-pointer"
                        style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-color)' }}
                      >
                        <Volume2 className="w-3 h-3" style={{ color: 'var(--accent)' }} />
                        朗读
                      </button>
                      <button
                        type="button"
                        onClick={() => setStudioModal({ mode: 'dictation' })}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded cursor-pointer"
                        style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-color)' }}
                      >
                        <Headphones className="w-3 h-3" style={{ color: 'var(--accent)' }} />
                        听写
                      </button>
                      <button
                        type="button"
                        onClick={() => setStudioModal({ mode: 'shadowing' })}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded cursor-pointer"
                        style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-color)' }}
                      >
                        <Mic className="w-3 h-3" style={{ color: 'var(--accent)' }} />
                        跟读
                      </button>
                    </div>
                  </div>
                  <div
                    className="p-3 rounded-lg font-serif-reading text-sm leading-relaxed"
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
                  >
                    {selectedSentence.text}
                  </div>
                </div>

                {analyzingSentId === selectedSentence.id ? (
                  <div className="flex flex-col items-center justify-center py-12 gap-2" style={{ color: 'var(--text-muted)' }}>
                    <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--accent)' }} />
                    <span className="text-xs">
                      {analysisStyle === 'fast'
                        ? '正在轻量速读拆解（意译/主干/语法/词块）…'
                        : '正在进行名师级深度拆解（骨架/修饰/指代/连读/仿写）…'}
                    </span>
                  </div>
                ) : analysisError ? (
                  <div
                    className="p-3.5 rounded-lg text-xs space-y-2"
                    style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
                  >
                    <div>{analysisError}</div>
                    <button
                      type="button"
                      onClick={() => triggerSentenceAnalysis(selectedSentence.id, true)}
                      className="underline cursor-pointer"
                    >
                      重试
                    </button>
                  </div>
                ) : selectedSentence.analysis ? (
                  <SyntaxBreakdown
                    sentenceId={selectedSentence.id}
                    voice={voice}
                    analysis={selectedSentence.analysis}
                    cached={lastAnalysisCached}
                    loading={analyzingSentId === selectedSentence.id}
                    onReanalyze={() => triggerSentenceAnalysis(selectedSentence.id, true)}
                    onUpgradeDeep={() =>
                      triggerSentenceAnalysis(
                        selectedSentence.id,
                        true,
                        analysisStyle === 'exam' ? 'exam' : 'tutor',
                      )
                    }
                    onSaveExpression={(expr) => handleSavePhraseToVocab(expr)}
                  />
                ) : (
                  <div
                    className="p-6 rounded-xl text-center space-y-3"
                    style={{ background: 'var(--bg-elevated)', border: '1px dashed var(--border-strong)' }}
                  >
                    <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      点击按钮、直接点击正文任意句子或按 <kbd className="font-mono-ui px-1 rounded" style={{ background: 'var(--bg-subtle)' }}>E</kbd> 键，即可触发结构化拆解并永久缓存（<kbd className="font-mono-ui">J</kbd>/<kbd className="font-mono-ui">K</kbd> 切换上下句，<kbd className="font-mono-ui">Shift+E</kbd> 深度重析）。
                    </p>
                    <button
                      type="button"
                      onClick={() => triggerSentenceAnalysis(selectedSentence.id, false)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer"
                      style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      AI 深度拆解本句
                    </button>
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-center py-12" style={{ color: 'var(--text-muted)' }}>
                点击左侧正文任意句子开始精读拆解。
              </p>
            )}
          </div>
        )}

        {/* TAB 2: Article Structure & Exam Quiz */}
        {sidebarTab === 'structure' && (
          <ArticleStructurePanel
            outline={article.outline}
            quiz={article.quiz}
            loadingOutline={loadingOutline}
            loadingQuiz={loadingQuiz}
            onGenerateOutline={handleGenerateOutline}
            onGenerateQuiz={handleGenerateQuiz}
            onJumpToParagraph={jumpToParagraph}
            onJumpToSentenceIndex={jumpToSentenceIndex}
          />
        )}

        {/* TAB 3: Highlights & Notes */}
        {sidebarTab === 'notes' && (
          <div className="space-y-3">
            {detail.highlights.length === 0 ? (
              <div
                className="text-center py-14 px-4 rounded-xl space-y-2"
                style={{ background: 'var(--bg-elevated)', border: '1px dashed var(--border-strong)' }}
              >
                <MessageSquare className="w-6 h-6 mx-auto" style={{ color: 'var(--text-muted)' }} />
                <p className="text-xs font-medium">还没有划线或随手笔记</p>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  用鼠标在左侧英文正文中划选任意词句，即可选择 4 种颜色高亮并记录想法。
                </p>
              </div>
            ) : (
              detail.highlights.map((hl) => (
                <div
                  key={hl.id}
                  className="rounded-xl p-3.5 space-y-2"
                  style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => jumpToSentence(hl.sentence_id)}
                      className="text-left flex items-start gap-2 flex-1 cursor-pointer group"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 mt-1"
                        style={{ background: HL_DOT_MAP[hl.color] }}
                      />
                      <span className="font-serif-reading text-xs leading-relaxed group-hover:underline">
                        “{hl.selected_text}”
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteHighlight(hl.id)}
                      className="p-1 rounded cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                      title="删除"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {editingNoteId === hl.id ? (
                    <div className="space-y-2">
                      <textarea
                        rows={2}
                        value={editingNoteText}
                        onChange={(e) => setEditingNoteText(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded text-xs outline-none"
                        style={{
                          background: 'var(--bg-page)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                        }}
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingNoteId(null)}
                          className="px-2 py-1 text-[11px] rounded cursor-pointer"
                          style={{ background: 'var(--bg-subtle)' }}
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateNote(hl.id)}
                          className="px-2.5 py-1 text-[11px] rounded cursor-pointer"
                          style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
                        >
                          保存
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      onClick={() => {
                        setEditingNoteId(hl.id)
                        setEditingNoteText(hl.note)
                      }}
                      className="text-xs px-2.5 py-1.5 rounded cursor-pointer"
                      style={{
                        background: 'var(--bg-surface)',
                        color: hl.note ? 'var(--text-secondary)' : 'var(--text-muted)',
                      }}
                    >
                      {hl.note || '点击添加个人批注…'}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 4: Article Vocabulary */}
        {sidebarTab === 'vocab' && (
          <div className="space-y-3">
            {detail.vocabulary.length === 0 ? (
              <div
                className="text-center py-14 px-4 rounded-xl space-y-2"
                style={{ background: 'var(--bg-elevated)', border: '1px dashed var(--border-strong)' }}
              >
                <p className="text-xs font-medium">本篇暂未收藏生词</p>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  单击正文任意英文单词或顶部的读前难词胶囊，即可查词并一键收录。
                </p>
              </div>
            ) : (
              detail.vocabulary.map((v) => (
                <div
                  key={v.id}
                  className="rounded-xl p-3.5 space-y-2"
                  style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => v.sentence_id && jumpToSentence(v.sentence_id)}
                        className="font-serif-reading text-sm font-semibold hover:underline truncate cursor-pointer"
                      >
                        {v.word}
                      </button>
                      {v.phonetic && (
                        <span className="text-[11px] font-mono-ui truncate" style={{ color: 'var(--text-muted)' }}>
                          {v.phonetic}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => new Audio(api.textAudioUrl(v.word, voice)).play().catch(() => {})}
                        className="p-1 rounded cursor-pointer"
                        style={{ color: 'var(--accent)' }}
                        title="朗读发音"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                      <select
                        value={v.status}
                        onChange={(e) => handleVocabStatusQuickChange(v.id, e.target.value as VocabStatus)}
                        className="text-[11px] px-1.5 py-0.5 rounded outline-none cursor-pointer"
                        style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                      >
                        <option value="new">新词</option>
                        <option value="learning">复习中</option>
                        <option value="mastered">已掌握</option>
                      </select>
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {v.meaning_context || v.meaning_general}
                  </p>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  )

  return (
    <div className="flex flex-col min-h-[calc(100vh-3.5rem)]">
      {toastMsg && (
        <div
          className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full text-xs font-medium shadow-lg"
          style={{ background: 'var(--text-primary)', color: 'var(--bg-page)' }}
        >
          {toastMsg}
        </div>
      )}

      {selectionBox && (
        <HighlightToolbar
          top={selectionBox.top}
          left={selectionBox.left}
          selectedText={selectionBox.text}
          onSave={handleSaveHighlight}
          onLookupPhrase={handleLookupSelectedPhrase}
          onClose={() => setSelectionBox(null)}
        />
      )}

      {wordPopover && (
        <WordPopover
          word={wordPopover.word}
          contextSentence={wordPopover.contextSentence}
          top={wordPopover.top}
          left={wordPopover.left}
          voice={voice}
          alreadySaved={Boolean(
            vocabMap[wordPopover.word.trim().toLowerCase()] ||
              findVocabMatch(wordPopover.word, vocabMap),
          )}
          onSaveToVocab={handleSaveWordLookup}
          onClose={() => setWordPopover(null)}
        />
      )}

      {studioModal && selectedSentence && (
        <DictationShadowModal
          sentence={selectedSentence}
          initialMode={studioModal.mode}
          voice={voice}
          rate={rate}
          onClose={() => setStudioModal(null)}
          onInspectAnalysis={() => {
            setSidebarTab('sentence')
            setSidebarOpen(true)
            if (!selectedSentence.analysis) triggerSentenceAnalysis(selectedSentence.id, false)
          }}
        />
      )}

      {/* Zen Mode Top Control Bar OR Standard Compact Reader Toolbar */}
      {zenMode ? (
        <ZenControls
          articleId={article.id}
          onExitZen={() => setZenMode(false)}
          onLoggedFocus={(mins) => showToast(`已记录 ${mins} 分钟心流专注时间`)}
        />
      ) : (
        <div
          className="sticky top-0 z-20 px-3 sm:px-5 min-h-12 py-1.5 flex flex-wrap items-center justify-between gap-2"
          style={{
            background: 'color-mix(in srgb, var(--bg-page) 92%, transparent)',
            borderBottom: '1px solid var(--border-color)',
            backdropFilter: 'blur(8px)',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/library')}
              className="p-1.5 rounded-md cursor-pointer shrink-0"
              style={{ color: 'var(--text-secondary)' }}
              title="返回书库"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-medium truncate max-w-[160px] sm:max-w-[260px]" style={{ color: 'var(--text-secondary)' }}>
              {article.title}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {/* 3 Reading Display Modes: Pure English / Bilingual / Blind Blur */}
            <div
              className="inline-flex p-0.5 rounded-md text-[11px]"
              style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border-color)' }}
              role="group"
              aria-label="切换阅读显示模式"
            >
              {[
                { id: 'english', label: '纯英', icon: BookOpenCheck },
                { id: 'bilingual', label: '双语', icon: Languages },
                { id: 'blind', label: '盲听', icon: EyeOff },
              ].map(({ id: modeId, label, icon: Icon }) => {
                const active = displayMode === modeId
                return (
                  <button
                    key={modeId}
                    type="button"
                    onClick={() => setDisplayMode(modeId as ReadingDisplayMode)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded cursor-pointer font-medium transition-colors"
                    style={{
                      background: active ? 'var(--bg-elevated)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                    title={
                      modeId === 'bilingual'
                        ? '已解析句子下方展示淡雅中文对照'
                        : modeId === 'blind'
                        ? '模糊遮罩正文专心盲听，悬停或点击即刻揭晓'
                        : '纯英文沉浸模式'
                    }
                  >
                    <Icon className="w-3 h-3" />
                    <span>{label}</span>
                  </button>
                )
              })}
            </div>

            <div
              className="hidden md:flex items-center gap-1 px-2 py-1 rounded-md text-xs"
              style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border-color)' }}
            >
              <button type="button" onClick={() => setFontSize(fontSize - 1)} className="px-1 cursor-pointer" title="缩小字号">
                A-
              </button>
              <span className="font-mono-ui text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {fontSize}
              </span>
              <button type="button" onClick={() => setFontSize(fontSize + 1)} className="px-1 cursor-pointer" title="放大字号">
                A+
              </button>
              <span className="mx-0.5" style={{ color: 'var(--border-strong)' }}>|</span>
              <button
                type="button"
                onClick={() => setLineHeight(lineHeight === 1.85 ? 2.05 : lineHeight === 2.05 ? 1.65 : 1.85)}
                className="px-1 cursor-pointer text-[11px]"
                title="切换行距"
              >
                行距 {lineHeight}
              </button>
            </div>

            <select
              value={article.status}
              onChange={(e) => handleStatusChange(e.target.value as ArticleStatus)}
              className="px-2 py-1 rounded-md text-xs outline-none cursor-pointer"
              style={{
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="unread">未读</option>
              <option value="reading">精读中</option>
              <option value="finished">已读完</option>
            </select>

            <a
              href={api.exportArticleMarkdownUrl(article.id)}
              download
              className="hidden lg:inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium"
              style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
              title="导出本篇完整 Markdown 精读复盘笔记"
            >
              <Download className="w-3.5 h-3.5" />
              MD
            </a>

            <button
              type="button"
              onClick={handleToggleFav}
              className="p-1.5 rounded-md cursor-pointer"
              style={{ color: article.is_favorite ? 'var(--warn)' : 'var(--text-muted)' }}
              title="收藏文章"
            >
              <Star className={`w-4 h-4 ${article.is_favorite ? 'fill-current' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => setZenMode(true)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium cursor-pointer"
              style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
              title="进入心流专注模式（番茄钟 + 布朗噪音）"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">专注</span>
            </button>

            <button
              type="button"
              onClick={() => setSidebarOpen((o) => !o)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium cursor-pointer"
              style={{
                background: sidebarOpen ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                color: sidebarOpen ? 'var(--accent)' : 'var(--text-secondary)',
              }}
              title="展开/收起精读辅助栏"
            >
              {sidebarOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
              <span className="hidden sm:inline">{sidebarOpen ? '收起精解' : '精解栏'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Two-Column Reading Workspace */}
      <div className="flex-1 flex relative">
        <div
          className="flex-1 overflow-y-auto px-5 sm:px-10 pt-8 pb-32"
          onClick={() => {
            setSelectionBox(null)
            setWordPopover(null)
          }}
        >
          <div className="mx-auto" style={{ maxWidth: '70ch' }}>
            <header className="mb-6 space-y-3 pb-5" style={{ borderBottom: '1px solid var(--border-color)' }}>
              <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                <span className="font-medium" style={{ color: 'var(--accent)' }}>
                  {article.source_name}
                </span>
                <span>·</span>
                <span>{article.word_count} 词</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />约 {article.estimated_minutes} 分钟
                </span>
                <span>·</span>
                <span>
                  {DIFF_LABELS[article.difficulty_level]}（生词率 {Math.round(article.unknown_ratio * 100)}%）
                </span>
                <span>·</span>
                <span className="font-mono-ui">
                  已精解 {analyzedCount}/{detail.sentences.length} 句
                </span>
              </div>

              <h1 className="font-serif-reading text-2xl sm:text-3xl font-bold leading-tight tracking-tight">
                {article.title}
              </h1>

              {/* One-Click Pre-Cache & AI Speed Controls Strip */}
              {!zenMode && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {/* Inline 3-way AI depth mode switcher */}
                  <div
                    className="inline-flex p-0.5 rounded-lg text-[11px]"
                    style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border-color)' }}
                    role="group"
                    aria-label="切换 AI 单句精解模式"
                  >
                    {[
                      { id: 'fast' as AnalysisStyle, label: '速读省流', tip: '仅意译/主干/语法/词块，约 2–3 秒且省一半以上 token' },
                      { id: 'tutor' as AnalysisStyle, label: '保姆精讲', tip: '完整 8 板块通俗精讲' },
                      { id: 'exam' as AnalysisStyle, label: '考研冲刺', tip: '完整 8 板块考研/六级真题深度剖析' },
                    ].map((opt) => {
                      const active = analysisStyle === opt.id
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleChangeAnalysisStyle(opt.id)}
                          title={opt.tip}
                          className="px-2 py-1 rounded-md font-medium cursor-pointer transition-colors"
                          style={{
                            background: active ? 'var(--bg-elevated)' : 'transparent',
                            color: active ? 'var(--accent)' : 'var(--text-muted)',
                          }}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={handleToggleAutoPrefetch}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors"
                    style={{
                      background: autoPrefetch ? 'var(--accent-soft)' : 'var(--bg-surface)',
                      border: `1px solid ${autoPrefetch ? 'var(--accent)' : 'var(--border-color)'}`,
                      color: autoPrefetch ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                    title="开启后读当前句时自动后台缓存后 2 句（翻句秒开）；关闭时严格按需解析最省 token"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    自动预加载：{autoPrefetch ? '开' : '关'}
                  </button>

                  <button
                    type="button"
                    disabled={batchAnalyzing}
                    onClick={() => handleBatchPreAnalyze('hard')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
                    style={{
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                    }}
                    title="并发预解析全文最难的 6 个未缓存句子，翻句零等待"
                  >
                    {batchAnalyzing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: 'var(--accent)' }} />
                    ) : (
                      <Zap className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                    )}
                    {batchAnalyzing ? '正在批量预解析…' : '一键预解析长难句'}
                  </button>

                  <button
                    type="button"
                    disabled={batchAnalyzing || analyzedCount >= detail.sentences.length}
                    onClick={() => handleBatchPreAnalyze('all')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-45"
                    style={{
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-secondary)',
                    }}
                    title="缓存全篇精解，方便开启「双语对照」或离线精读"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    全篇预解析
                  </button>

                  <button
                    type="button"
                    disabled={Boolean(audioCacheProgress)}
                    onClick={handlePreCacheAllAudio}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
                    style={{
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-secondary)',
                    }}
                    title="将整篇 edge-tts 母语音频预缓存到本地，断网也能整篇连播"
                  >
                    {audioCacheProgress ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: 'var(--accent)' }} />
                    ) : (
                      <CloudDownload className="w-3.5 h-3.5" />
                    )}
                    {audioCacheProgress
                      ? `缓存音频 ${audioCacheProgress.done}/${audioCacheProgress.total}`
                      : '预缓存整篇音频'}
                  </button>
                </div>
              )}
            </header>

            {/* V2 Pre-Reading Top-10 Core Difficult Words Warm-up Strip */}
            {!zenMode && previewWords.length > 0 && (
              <div
                className="mb-7 rounded-xl px-4 py-3 space-y-2.5"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
              >
                <button
                  type="button"
                  onClick={() => setShowPreviewWords((s) => !s)}
                  className="w-full flex items-center justify-between text-xs font-medium cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span>
                    读前核心难词预习 Top {previewWords.length}（点击单词立即查词并加入生词本）
                  </span>
                  {showPreviewWords ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {showPreviewWords && (
                  <div className="flex flex-wrap gap-1.5">
                    {previewWords.map((pw) => (
                      <button
                        key={pw.lemma}
                        type="button"
                        onClick={(e) => handlePreviewWordClick(e, pw)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-serif-reading cursor-pointer transition-colors"
                        style={{
                          background: pw.is_saved ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                          border: `1px solid ${pw.is_saved ? 'var(--accent)' : 'var(--border-color)'}`,
                          color: pw.is_saved ? 'var(--accent)' : 'var(--text-primary)',
                        }}
                        title={`文中出现 ${pw.count} 次 · 点击查词`}
                      >
                        <span>{pw.word}</span>
                        {pw.count > 1 && (
                          <span className="text-[10px] font-mono-ui opacity-65">×{pw.count}</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {displayMode === 'bilingual' && analyzedCount === 0 && (
              <div
                className="mb-6 px-4 py-2.5 rounded-lg text-xs flex items-center justify-between gap-3"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <span>当前处于「双语对照」模式：点击任意句子解析，或点上方「全篇预解析」即可在段下显示完整中文对照。</span>
              </div>
            )}

            {displayMode === 'blind' && (
              <div
                className="mb-6 px-4 py-2.5 rounded-lg text-xs"
                style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }}
              >
                已进入「盲听遮罩模式」：请按 <kbd className="font-mono-ui">Space</kbd> 专注盲听，鼠标悬停或点击任意句子即可清晰揭晓原文。
              </div>
            )}

            {/* Article Body with Preserved Headings, Quotes, Bilingual & Blind Modes */}
            <div
              className="font-serif-reading space-y-6"
              style={{ fontSize: `${fontSize}px`, lineHeight }}
            >
              {paragraphs.map(([pIdx, sents]) => {
                const blockType = sents[0]?.block_type || 'paragraph'

                if (blockType === 'heading') {
                  const hSent = sents[0]
                  return (
                    <h2
                      key={pIdx}
                      ref={(el) => {
                        sentenceRefs.current[hSent.id] = el
                      }}
                      onClick={(e) => {
                        e.stopPropagation()
                        handleSentenceClick(hSent)
                      }}
                      className="text-xl sm:text-[22px] font-bold tracking-tight pt-3 pb-1 cursor-pointer"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {hSent.text}
                    </h2>
                  )
                }

                const paraTranslations =
                  displayMode === 'bilingual'
                    ? sents
                        .map((s) => s.analysis?.idiomatic_translation)
                        .filter((t): t is string => Boolean(t))
                    : []

                const contentBlock = (
                  <>
                    <p className="m-0">
                      {sents.map((sent) => {
                        const isSelected = sent.id === selectedSentenceId
                        const isPlayingThis = isSelected && isAudioPlaying
                        const isPulsed = sent.id === pulsedSentenceId
                        const sentHighlights = highlightsBySentence.get(sent.id) || []
                        const isBlindBlurred =
                          displayMode === 'blind' && !revealedBlindIds[sent.id] && !isSelected

                        return (
                          <span
                            key={sent.id}
                            ref={(el) => {
                              sentenceRefs.current[sent.id] = el
                            }}
                            onClick={(e) => {
                              e.stopPropagation()
                              handleSentenceClick(sent)
                            }}
                            onMouseUp={() => handleSentenceMouseUp(sent)}
                            className={`rounded px-0.5 py-0.5 transition-colors cursor-pointer ${
                              isPulsed ? 'sentence-pulse' : ''
                            } ${isBlindBlurred ? 'blind-masked' : 'blind-revealed'}`}
                            style={{
                              background: isPlayingThis
                                ? 'var(--sent-playing)'
                                : isSelected
                                ? 'var(--sent-active)'
                                : 'transparent',
                              borderBottom: sent.has_analysis ? '1px dotted var(--border-strong)' : 'none',
                            }}
                          >
                            {renderSentenceContent(sent.text, sentHighlights, vocabMap, (e, word) =>
                              handleWordClick(e, word, sent),
                            )}{' '}
                          </span>
                        )
                      })}
                    </p>

                    {paraTranslations.length > 0 && (
                      <div
                        className="mt-2 pl-3 font-sans text-[13.5px] leading-relaxed space-y-1"
                        style={{
                          borderLeft: '2px solid var(--border-strong)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {paraTranslations.map((tr, tIdx) => (
                          <p key={tIdx} className="m-0">
                            {tr}
                          </p>
                        ))}
                      </div>
                    )}
                  </>
                )

                if (blockType === 'quote') {
                  return (
                    <blockquote
                      key={pIdx}
                      className="my-5 pl-5 py-2 italic rounded-r-lg"
                      style={{
                        borderLeft: '3px solid var(--accent)',
                        background: 'var(--bg-surface)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {contentBlock}
                    </blockquote>
                  )
                }

                return <div key={pIdx}>{contentBlock}</div>
              })}
            </div>

            {/* Active Output Coach at Bottom of Article */}
            {!zenMode && (
              <OutputCoachPanel
                articleId={article.id}
                voice={voice}
                rate={rate}
                practices={detail.output_practices}
                onPracticeAdded={(practice) =>
                  setDetail((prev) =>
                    prev
                      ? { ...prev, output_practices: [practice, ...prev.output_practices] }
                      : prev,
                  )
                }
                onSaveStealable={async (expr, ctx) => handleSavePhraseToVocab(expr, ctx)}
              />
            )}
          </div>
        </div>

        {/* Desktop Resizable Study Sidebar */}
        {sidebarOpen && !zenMode && isDesktop && (
          <>
            <div
              onMouseDown={() => setIsResizing(true)}
              className="w-1.5 cursor-col-resize flex items-center justify-center group shrink-0 select-none"
              style={{
                background: isResizing ? 'var(--accent)' : 'var(--border-color)',
                transition: 'background 0.15s',
              }}
              title="左右拖动调节精读栏宽度"
            >
              <GripVertical className="w-3 h-3 opacity-0 group-hover:opacity-80" style={{ color: 'var(--text-muted)' }} />
            </div>
            <aside
              style={{
                width: `${sidebarWidth}px`,
                background: 'var(--bg-surface)',
              }}
              className="shrink-0 h-[calc(100vh-6.5rem)] sticky top-12"
            >
              {sidebarContent}
            </aside>
          </>
        )}

        {/* Narrow Screen / MacBook Air Split-Screen Slide-Over Drawer */}
        {sidebarOpen && !zenMode && !isDesktop && (
          <div className="fixed inset-0 z-40 flex justify-end">
            <div
              className="flex-1 bg-black/35 backdrop-blur-xs"
              onClick={() => setSidebarOpen(false)}
            />
            <aside
              className="w-[92vw] max-w-[460px] h-full shadow-2xl"
              style={{
                background: 'var(--bg-surface)',
                borderLeft: '1px solid var(--border-strong)',
              }}
            >
              {sidebarContent}
            </aside>
          </div>
        )}
      </div>

      {/* Bottom Floating Professional Audio Player */}
      <AudioPlayerBar
        sentences={detail.sentences}
        activeSentenceId={selectedSentenceId}
        voice={voice}
        rate={rate}
        voices={voices}
        onVoiceChange={setVoice}
        onRateChange={setRate}
        onActiveSentenceChange={(sid) => jumpToSentence(sid, false)}
        onPlayingStateChange={setIsAudioPlaying}
        onOpenStudio={(mode) => setStudioModal({ mode })}
        playTriggerToken={playTriggerToken}
        disabledShortcuts={Boolean(studioModal || wordPopover)}
      />
    </div>
  )
}
