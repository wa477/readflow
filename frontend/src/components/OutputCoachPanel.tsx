import { useState } from 'react'
import {
  Check,
  Loader2,
  MessageCircle,
  Plus,
  Send,
  Sparkles,
  Volume2,
} from 'lucide-react'
import { api } from '../lib/api'
import type { OutputPractice, OutputPromptItem, StealableExpression } from '../types'

interface OutputCoachPanelProps {
  articleId: number
  voice: string
  rate: number
  practices: OutputPractice[]
  onPracticeAdded: (practice: OutputPractice) => void
  onSaveStealable: (expr: StealableExpression, contextSentence: string) => Promise<void>
}

export function OutputCoachPanel({
  articleId,
  voice,
  rate,
  practices,
  onPracticeAdded,
  onSaveStealable,
}: OutputCoachPanelProps) {
  const [prompts, setPrompts] = useState<OutputPromptItem[]>([])
  const [loadingPrompts, setLoadingPrompts] = useState(false)
  const [selectedPrompt, setSelectedPrompt] = useState<OutputPromptItem | null>(null)
  const [userAnswer, setUserAnswer] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [savedKeys, setSavedKeys] = useState<Record<string, boolean>>({})
  const [speakingText, setSpeakingText] = useState<string | null>(null)

  const handleGeneratePrompts = async () => {
    setError('')
    setLoadingPrompts(true)
    try {
      const res = await api.generateOutputPrompts(articleId)
      setPrompts(res.prompts)
      if (res.prompts.length > 0) {
        setSelectedPrompt(res.prompts[0])
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '生成讨论题失败')
    } finally {
      setLoadingPrompts(false)
    }
  }

  const handleSubmitAnswer = async () => {
    if (!selectedPrompt || !userAnswer.trim()) return
    setError('')
    setSubmitting(true)
    try {
      const res = await api.submitOutputPractice(articleId, {
        question: selectedPrompt.question,
        difficulty: selectedPrompt.difficulty,
        user_answer: userAnswer.trim(),
      })
      onPracticeAdded(res.practice)
      setUserAnswer('')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '提交评估失败')
    } finally {
      setSubmitting(false)
    }
  }

  const speakUpgrade = async (text: string) => {
    setSpeakingText(text)
    try {
      const url = api.textAudioUrl(text, voice)
      const audio = new Audio(url)
      audio.playbackRate = rate
      audio.onended = () => setSpeakingText(null)
      audio.onerror = () => setSpeakingText(null)
      await audio.play()
    } catch {
      setSpeakingText(null)
    }
  }

  const handleSaveExpr = async (expr: StealableExpression, ctx: string) => {
    await onSaveStealable(expr, ctx)
    setSavedKeys((prev) => ({ ...prev, [expr.phrase]: true }))
  }

  return (
    <section
      className="mt-14 pt-10 space-y-6"
      style={{ borderTop: '1px solid var(--border-color)' }}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <MessageCircle className="w-5 h-5" style={{ color: 'var(--accent)' }} />
            用英语聊一聊（学完即输出）
          </h2>
          <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
            用自己目前的英文写 2–5 句真实想法（想不起的词可以直接用中文括号代替，例如 <code className="font-mono-ui">(取代)</code>），AI 教练为你提供温和纠错与双版本地道升级。
          </p>
        </div>

        <button
          type="button"
          disabled={loadingPrompts}
          onClick={handleGeneratePrompts}
          className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
          style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
        >
          {loadingPrompts ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          {prompts.length > 0 ? '换 3 道讨论题' : '生成 3 道实战讨论题'}
        </button>
      </div>

      {error && (
        <div
          className="px-3.5 py-2.5 rounded-lg text-xs"
          style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
        >
          {error}
        </div>
      )}

      {/* 3 Progressive Prompts */}
      {prompts.length > 0 && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {prompts.map((p, idx) => {
              const active = selectedPrompt?.question === p.question
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSelectedPrompt(p)}
                  className="text-left p-4 rounded-xl space-y-2 transition-all cursor-pointer"
                  style={{
                    background: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    border: `1px solid ${active ? 'var(--accent)' : 'var(--border-color)'}`,
                  }}
                >
                  <span
                    className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded"
                    style={{
                      background: active ? 'var(--accent)' : 'var(--bg-subtle)',
                      color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                    }}
                  >
                    {p.difficulty_label}
                  </span>
                  <p className="font-serif-reading text-xs leading-relaxed font-medium">{p.question}</p>
                  {p.hint && (
                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                      思路：{p.hint}
                    </p>
                  )}
                </button>
              )
            })}
          </div>

          {selectedPrompt && (
            <div
              className="rounded-xl p-4 space-y-3"
              style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
            >
              <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                正在回应：{selectedPrompt.question}
              </div>
              <textarea
                rows={4}
                value={userAnswer}
                onChange={(e) => setUserAnswer(e.target.value)}
                placeholder="Write 2–5 sentences in English... 实在想不起来的词可以写成 (持续专注) 等中文括号，AI 会自然帮你衔接升级。"
                className="w-full p-3 rounded-lg font-serif-reading text-sm leading-relaxed outline-none"
                style={{
                  background: 'var(--bg-page)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={submitting || userAnswer.trim().length < 2}
                  onClick={handleSubmitAnswer}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-45"
                  style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
                >
                  {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  提交给母语教练批改与升级
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Saved Feedback & History */}
      {practices.length > 0 && (
        <div className="space-y-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            本篇输出练习与母语升级档案（{practices.length}）
          </h3>

          {practices.map((pr) => {
            const fb = pr.ai_feedback
            return (
              <div
                key={pr.id}
                className="rounded-2xl p-5 space-y-4"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
              >
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold font-serif-reading">{pr.question}</div>
                  <div
                    className="p-3 rounded-lg text-xs leading-relaxed"
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
                  >
                    <span className="font-semibold mr-1.5" style={{ color: 'var(--text-muted)' }}>
                      我的原表达：
                    </span>
                    {pr.user_answer}
                  </div>
                </div>

                {fb && (
                  <div className="space-y-4">
                    {/* Encouragement */}
                    <div
                      className="px-3.5 py-2.5 rounded-lg text-xs leading-relaxed"
                      style={{ background: 'var(--success-soft)', color: 'var(--success)' }}
                    >
                      {fb.encouragement}
                    </div>

                    {/* Gentle Corrections */}
                    {fb.corrections.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-semibold">温和纠错与地道点拨</div>
                        {fb.corrections.map((c, cIdx) => (
                          <div
                            key={cIdx}
                            className="p-3 rounded-lg text-xs space-y-1"
                            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="line-through opacity-75" style={{ color: 'var(--danger)' }}>
                                {c.original}
                              </span>
                              <span>→</span>
                              <span className="font-semibold" style={{ color: 'var(--success)' }}>
                                {c.corrected}
                              </span>
                            </div>
                            <p style={{ color: 'var(--text-secondary)' }}>{c.reason}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Dual Native Upgrades */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div
                        className="p-4 rounded-xl space-y-2"
                        style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                            日常自然口语版（Native Spoken）
                          </span>
                          <button
                            type="button"
                            onClick={() => speakUpgrade(fb.natural_spoken_upgrade)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] cursor-pointer"
                            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                          >
                            <Volume2 className="w-3 h-3" />
                            {speakingText === fb.natural_spoken_upgrade ? '朗读中…' : '朗读'}
                          </button>
                        </div>
                        <p className="font-serif-reading text-xs leading-relaxed">
                          {fb.natural_spoken_upgrade}
                        </p>
                      </div>

                      <div
                        className="p-4 rounded-xl space-y-2"
                        style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold" style={{ color: 'var(--warn)' }}>
                            正式考试/书面版（Formal Essay）
                          </span>
                          <button
                            type="button"
                            onClick={() => speakUpgrade(fb.formal_written_upgrade)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] cursor-pointer"
                            style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }}
                          >
                            <Volume2 className="w-3 h-3" />
                            {speakingText === fb.formal_written_upgrade ? '朗读中…' : '朗读'}
                          </button>
                        </div>
                        <p className="font-serif-reading text-xs leading-relaxed">
                          {fb.formal_written_upgrade}
                        </p>
                      </div>
                    </div>

                    {/* Stealable Native Expressions */}
                    {fb.stealable_expressions.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-semibold">最值得偷师的地道表达</div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          {fb.stealable_expressions.map((expr, eIdx) => {
                            const saved = savedKeys[expr.phrase]
                            return (
                              <div
                                key={eIdx}
                                className="p-3 rounded-lg space-y-1.5 flex flex-col justify-between"
                                style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
                              >
                                <div className="space-y-1">
                                  <div className="flex items-start justify-between gap-1">
                                    <span className="font-serif-reading text-xs font-bold">{expr.phrase}</span>
                                    <button
                                      type="button"
                                      disabled={saved}
                                      onClick={() => handleSaveExpr(expr, fb.natural_spoken_upgrade)}
                                      className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer"
                                      style={{
                                        background: saved ? 'var(--success-soft)' : 'var(--accent-soft)',
                                        color: saved ? 'var(--success)' : 'var(--accent)',
                                      }}
                                    >
                                      {saved ? <Check className="w-2.5 h-2.5" /> : <Plus className="w-2.5 h-2.5" />}
                                      {saved ? '已藏' : '生词'}
                                    </button>
                                  </div>
                                  {expr.phonetic && (
                                    <div className="text-[10px] font-mono-ui" style={{ color: 'var(--text-muted)' }}>
                                      {expr.phonetic}
                                    </div>
                                  )}
                                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                    {expr.meaning}
                                  </div>
                                </div>
                                {expr.example && (
                                  <div className="text-[10px] italic font-serif-reading pt-1" style={{ color: 'var(--text-muted)' }}>
                                    {expr.example}
                                  </div>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
