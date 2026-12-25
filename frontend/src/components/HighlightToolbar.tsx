import { useState } from 'react'
import { Check, MessageSquarePlus, Search, X } from 'lucide-react'
import type { HighlightColor } from '../types'

const COLOR_SWATCHES: { id: HighlightColor; label: string; bg: string }[] = [
  { id: 'yellow', label: '琥珀黄', bg: '#f5d25c' },
  { id: 'green', label: '薄荷绿', bg: '#7bd39c' },
  { id: 'blue', label: '晴空蓝', bg: '#7cbef5' },
  { id: 'pink', label: '柔和粉', bg: '#f29cb5' },
]

interface HighlightToolbarProps {
  top: number
  left: number
  selectedText: string
  onSave: (color: HighlightColor, note: string) => Promise<void>
  onLookupPhrase?: () => void
  onClose: () => void
}

export function HighlightToolbar({
  top,
  left,
  selectedText,
  onSave,
  onLookupPhrase,
  onClose,
}: HighlightToolbarProps) {
  const [color, setColor] = useState<HighlightColor>('yellow')
  const [showNoteInput, setShowNoteInput] = useState(false)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const isPhrase = selectedText.trim().includes(' ')

  const handleQuickSave = async (chosenColor: HighlightColor) => {
    setColor(chosenColor)
    if (!showNoteInput) {
      setSaving(true)
      try {
        await onSave(chosenColor, '')
      } finally {
        setSaving(false)
      }
    }
  }

  const handleSubmitNote = async () => {
    setSaving(true)
    try {
      await onSave(color, note)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed z-50 rounded-xl shadow-lg p-2.5 space-y-2.5"
      style={{
        top: Math.max(12, top),
        left: Math.min(Math.max(12, left), window.innerWidth - 310),
        width: showNoteInput ? 290 : 'auto',
        background: 'var(--bg-elevated)',
        border: '1px solid var(--border-strong)',
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1.5">
          {COLOR_SWATCHES.map((swatch) => (
            <button
              key={swatch.id}
              type="button"
              disabled={saving}
              onClick={() => handleQuickSave(swatch.id)}
              title={`高亮：${swatch.label}`}
              className="w-5 h-5 rounded-full cursor-pointer transition-transform hover:scale-110"
              style={{
                background: swatch.bg,
                outline: color === swatch.id ? '2px solid var(--text-primary)' : 'none',
                outlineOffset: 1,
              }}
            />
          ))}
        </div>

        <span className="h-4 w-px" style={{ background: 'var(--border-color)' }} />

        {onLookupPhrase && (
          <button
            type="button"
            onClick={onLookupPhrase}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium cursor-pointer"
            style={{
              background: 'var(--accent-soft)',
              color: 'var(--accent)',
            }}
            title="结合当前原句查释义并一键加入生词本"
          >
            <Search className="w-3.5 h-3.5" />
            {isPhrase ? '查词组' : '查词'}
          </button>
        )}

        <button
          type="button"
          onClick={() => setShowNoteInput((s) => !s)}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium cursor-pointer"
          style={{
            background: showNoteInput ? 'var(--accent-soft)' : 'var(--bg-subtle)',
            color: showNoteInput ? 'var(--accent)' : 'var(--text-secondary)',
          }}
        >
          <MessageSquarePlus className="w-3.5 h-3.5" />
          批注
        </button>

        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded cursor-pointer"
          style={{ color: 'var(--text-muted)' }}
          aria-label="关闭"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {showNoteInput && (
        <div className="space-y-2">
          <div
            className="text-[11px] italic px-2 py-1 rounded truncate font-serif-reading"
            style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
          >
            “{selectedText}”
          </div>
          <textarea
            rows={2}
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="写下你的随手理解或语法笔记…"
            className="w-full px-2.5 py-1.5 rounded-lg text-xs outline-none resize-none"
            style={{
              background: 'var(--bg-page)',
              border: '1px solid var(--border-color)',
              color: 'var(--text-primary)',
            }}
          />
          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={handleSubmitNote}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-md text-xs font-medium cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              <Check className="w-3.5 h-3.5" />
              保存高亮与笔记
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
