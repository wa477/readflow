import { useEffect, useState } from 'react'
import { Check, Loader2, Plus, Sparkles, Volume2, X } from 'lucide-react'
import { api } from '../lib/api'
import type { WordLookupResult } from '../types'

interface WordPopoverProps {
  word: string
  contextSentence: string
  top: number
  left: number
  voice: string
  alreadySaved: boolean
  onSaveToVocab: (lookup: WordLookupResult) => Promise<void>
  onClose: () => void
}

export function WordPopover({
  word,
  contextSentence,
  top,
  left,
  voice,
  alreadySaved,
  onSaveToVocab,
  onClose,
}: WordPopoverProps) {
  const [loading, setLoading] = useState(true)
  const [result, setResult] = useState<WordLookupResult | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(alreadySaved)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setSaved(alreadySaved)
    api
      .lookupWord(word, contextSentence)
      .then((res) => {
        if (active) setResult(res)
      })
      .catch((err) => {
        if (active) setError(err.message || '查词失败')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [word, contextSentence, alreadySaved])

  const speakWord = () => {
    const audio = new Audio(api.textAudioUrl(result?.word || word, voice))
    audio.play().catch(() => {
      if ('speechSynthesis' in window) {
        const u = new SpeechSynthesisUtterance(result?.word || word)
        u.lang = 'en-US'
        window.speechSynthesis.speak(u)
      }
    })
  }

  const handleSave = async () => {
    if (!result) return
    setSaving(true)
    try {
      await onSaveToVocab(result)
      setSaved(true)
    } finally {
      setSaving(false)
    }
  }

  const isPhrase = word.trim().includes(' ')
  const clampedLeft = Math.min(Math.max(12, left), window.innerWidth - 376)
  const clampedTop = Math.min(Math.max(16, top), window.innerHeight - 300)

  return (
    <div
      className="fixed z-50 w-[360px] max-w-[calc(100vw-24px)] rounded-2xl shadow-xl p-4 space-y-3"
      style={{
        top: clampedTop,
        left: clampedLeft,
        background: 'var(--bg-elevated)',
        border: '1px solid var(--border-strong)',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-baseline gap-2 flex-wrap min-w-0">
          <span className="font-serif-reading text-base font-bold leading-snug break-words">
            {result?.word || word}
          </span>
          {result?.phonetic && (
            <span className="text-xs font-mono-ui" style={{ color: 'var(--text-muted)' }}>
              {result.phonetic}
            </span>
          )}
          {result?.pos && (
            <span
              className="text-[10px] px-1.5 py-0.5 rounded font-medium"
              style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
            >
              {result.pos}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={speakWord}
            className="p-1.5 rounded-lg cursor-pointer"
            style={{ background: 'var(--bg-subtle)', color: 'var(--accent)' }}
            title="朗读发音"
          >
            <Volume2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-8 text-xs" style={{ color: 'var(--text-muted)' }}>
          <Loader2 className="w-4 h-4 animate-spin mr-2" />
          {isPhrase ? '正在结合当前语境解析词组搭配…' : '正在结合当前语境查词…'}
        </div>
      ) : error ? (
        <div className="text-xs" style={{ color: 'var(--danger)' }}>
          {error}
        </div>
      ) : result ? (
        <div className="space-y-2.5 text-xs">
          <div
            className="p-2.5 rounded-lg leading-relaxed"
            style={{ background: 'var(--accent-soft)', color: 'var(--text-primary)' }}
          >
            <div className="text-[10px] font-semibold mb-0.5" style={{ color: 'var(--accent)' }}>
              {isPhrase ? '当前原句词组释义' : '当前原句精准释义'}
            </div>
            {result.meaning_context}
          </div>

          {result.meaning_general && result.meaning_general !== result.meaning_context && (
            <div style={{ color: 'var(--text-secondary)' }} className="leading-relaxed">
              <span className="font-semibold" style={{ color: 'var(--text-muted)' }}>
                {isPhrase ? '常见搭配与用法：' : '常见义项：'}
              </span>
              {result.meaning_general}
            </div>
          )}

          {result.memory_tip && (
            <div
              className="p-2.5 rounded-lg flex items-start gap-1.5 leading-relaxed"
              style={{ background: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--warn)' }} />
              <span>{result.memory_tip}</span>
            </div>
          )}

          <div className="flex items-center justify-between pt-1 gap-2">
            <span className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
              {isPhrase ? `搭配：${result.lemma}` : `原型：${result.lemma}`}
            </span>
            <button
              type="button"
              disabled={saving || saved}
              onClick={handleSave}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-75"
              style={{
                background: saved ? 'var(--success-soft)' : 'var(--accent)',
                color: saved ? 'var(--success)' : 'var(--accent-text)',
              }}
            >
              {saved ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {saved ? '已在生词本' : '加入生词本'}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
