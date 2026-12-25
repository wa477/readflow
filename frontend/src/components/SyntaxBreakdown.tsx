import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  BookMarked,
  Check,
  GitBranch,
  GraduationCap,
  Headphones,
  Layers,
  Loader2,
  MessageCircleQuestion,
  PenTool,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react'
import { api } from '../lib/api'
import type { KeyExpression, SentenceAnalysis, SentenceQAItem, SyntaxRole } from '../types'

const ROLE_STYLES: Record<SyntaxRole, { className: string; dot: string; label: string }> = {
  subject: { className: 'syntax-subject', dot: '#2b6cb0', label: '主语' },
  predicate: { className: 'syntax-predicate', dot: '#c05621', label: '谓语' },
  object: { className: 'syntax-object', dot: '#2f855a', label: '宾语' },
  attributive: { className: 'syntax-attributive', dot: '#b7791f', label: '定语/从句' },
  adverbial: { className: 'syntax-adverbial', dot: '#0d9488', label: '状语/从句' },
  parenthetical: { className: 'syntax-parenthetical', dot: '#718096', label: '插入语' },
  complement: { className: 'syntax-complement', dot: '#9b2c2c', label: '表语/补语' },
  connector: { className: 'syntax-connector', dot: '#4a5568', label: '连接词' },
  other: { className: '', dot: '#8a8a83', label: '其他' },
}

const QUICK_QA_CHIPS = [
  '为什么这里用这个时态或分词？',
  '把这句话改写成最简单的日常英文',
  '这句话听的时候最容易漏听哪几处？',
]

interface SyntaxBreakdownProps {
  sentenceId: number
  voice: string
  analysis: SentenceAnalysis
  cached: boolean
  loading: boolean
  onReanalyze: () => void
  onUpgradeDeep?: () => void
  onSaveExpression?: (expr: KeyExpression) => Promise<void>
}

export function SyntaxBreakdown({
  sentenceId,
  voice,
  analysis,
  cached,
  loading,
  onReanalyze,
  onUpgradeDeep,
  onSaveExpression,
}: SyntaxBreakdownProps) {
  const [activeChunkIdx, setActiveChunkIdx] = useState<number | null>(null)
  const [savedPhrases, setSavedPhrases] = useState<Record<string, boolean>>({})

  // Interactive follow-up Q&A state
  const [qaList, setQaList] = useState<SentenceQAItem[]>([])
  const [qaInput, setQaInput] = useState('')
  const [askingQA, setAskingQA] = useState(false)
  const [qaError, setQaError] = useState('')

  useEffect(() => {
    let active = true
    setQaError('')
    api
      .listSentenceQA(sentenceId)
      .then((res) => {
        if (active) setQaList(res.items)
      })
      .catch(() => {
        if (active) setQaList([])
      })
    return () => {
      active = false
    }
  }, [sentenceId])

  const handleSave = async (expr: KeyExpression) => {
    if (!onSaveExpression) return
    await onSaveExpression(expr)
    setSavedPhrases((prev) => ({ ...prev, [expr.phrase]: true }))
  }

  const handleAskQuestion = async (questionText?: string) => {
    const q = (questionText ?? qaInput).trim()
    if (!q || askingQA) return
    setAskingQA(true)
    setQaError('')
    try {
      const res = await api.askSentenceQA(sentenceId, q)
      setQaList((prev) => [...prev, res.item])
      if (!questionText) setQaInput('')
    } catch (err: unknown) {
      setQaError(err instanceof Error ? err.message : '追问失败')
    } finally {
      setAskingQA(false)
    }
  }

  const handleDeleteQA = async (qaId: number) => {
    await api.deleteSentenceQA(qaId).catch(() => {})
    setQaList((prev) => prev.filter((item) => item.id !== qaId))
  }

  const speakPhrase = (text: string) => {
    if (!text) return
    new Audio(api.textAudioUrl(text, voice)).play().catch(() => {})
  }

  const presentRoles = Array.from(new Set(analysis.syntax_chunks.map((c) => c.role)))
  const isCompact =
    !analysis.listening_guide &&
    !analysis.sentence_pattern &&
    !(analysis.modifier_layers && analysis.modifier_layers.length > 0)

  return (
    <div className="space-y-4">
      {/* Top Meta Bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Sparkles className="w-3 h-3" />
            {cached ? '本地缓存秒开' : 'AI 刚刚精解'}
          </span>
          {isCompact && (
            <span
              className="text-[11px] px-2 py-0.5 rounded font-medium"
              style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
            >
              轻量速读
            </span>
          )}
          {analysis.is_mock && (
            <Link
              to="/settings"
              className="text-[11px] px-2 py-0.5 rounded hover:underline"
              style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }}
            >
              演示模式 · 点此去配 API Key
            </Link>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {isCompact && onUpgradeDeep && (
            <button
              type="button"
              disabled={loading}
              onClick={onUpgradeDeep}
              className="inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded font-medium cursor-pointer disabled:opacity-50"
              style={{ color: 'var(--accent)', background: 'var(--accent-soft)' }}
              title="仅将本句升级为完整 8 板块深度拆解（含修饰树、避坑、连读与仿写）"
            >
              <Sparkles className="w-3 h-3" />
              升级完整深拆
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={onReanalyze}
            className="inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded cursor-pointer disabled:opacity-50"
            style={{ color: 'var(--text-muted)', background: 'var(--bg-subtle)' }}
            title="按当前精解模式重新拆解本句"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            {isCompact ? '重析' : '深度重析'}
          </button>
        </div>
      </div>

      {/* 1. Translations + Core Backbone Stripping + B1 Simple Paraphrase */}
      <section
        className="rounded-xl p-4 space-y-3"
        style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
      >
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>
            地道中文意译
          </div>
          <p className="text-sm leading-relaxed font-medium">{analysis.idiomatic_translation}</p>
        </div>

        {analysis.literal_translation && (
          <div className="pt-2.5" style={{ borderTop: '1px dashed var(--border-color)' }}>
            <div className="text-[11px] font-semibold uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>
              英文语序顺译对照
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {analysis.literal_translation}
            </p>
          </div>
        )}

        {(analysis.core_backbone_en || analysis.simple_paraphrase) && (
          <div className="pt-2.5 space-y-2" style={{ borderTop: '1px dashed var(--border-color)' }}>
            {analysis.core_backbone_en && (
              <div
                className="p-3 rounded-lg space-y-1"
                style={{ background: 'var(--accent-soft)' }}
              >
                <div className="text-[11px] font-semibold" style={{ color: 'var(--accent)' }}>
                  剥离修饰后的极简骨架（先看懂这几个词）
                </div>
                <div className="font-serif-reading text-sm font-bold">{analysis.core_backbone_en}</div>
                {analysis.core_backbone_zh && (
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {analysis.core_backbone_zh}
                  </div>
                )}
              </div>
            )}

            {analysis.simple_paraphrase && (
              <div
                className="p-2.5 rounded-lg text-xs leading-relaxed"
                style={{ background: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
              >
                <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                  大白话简单英文改写：
                </span>
                <span className="font-serif-reading">{analysis.simple_paraphrase}</span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. Visual Syntax Backbone Breakdown + Modifier Tree */}
      <section
        className="rounded-xl p-4 space-y-3.5"
        style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
      >
        <h3 className="text-xs font-semibold flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
          可视化句法主干与修饰层级
        </h3>

        <div className="flex flex-wrap gap-1.5">
          {presentRoles.map((role) => {
            const st = ROLE_STYLES[role] || ROLE_STYLES.other
            return (
              <span
                key={role}
                className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded"
                style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
              >
                <span className="w-2 h-2 rounded-full" style={{ background: st.dot }} />
                {st.label}
              </span>
            )
          })}
        </div>

        <div
          className="p-3 rounded-lg font-serif-reading text-[14px] leading-loose"
          style={{ background: 'var(--bg-page)', border: '1px solid var(--border-color)' }}
        >
          {analysis.syntax_chunks.map((chunk, idx) => {
            const st = ROLE_STYLES[chunk.role] || ROLE_STYLES.other
            const isActive = activeChunkIdx === idx
            return (
              <span
                key={idx}
                onClick={() => setActiveChunkIdx(isActive ? null : idx)}
                className={`inline rounded px-1 py-0.5 mr-1 cursor-pointer transition-all ${st.className}`}
                style={{ outline: isActive ? `1.5px solid ${st.dot}` : 'none' }}
                title={`${chunk.role_label}：${chunk.explanation}`}
              >
                {chunk.text}
                <sup
                  className="ml-0.5 text-[10px] font-sans font-semibold select-none"
                  style={{ color: st.dot }}
                >
                  {chunk.role_label}
                </sup>
              </span>
            )
          })}
        </div>

        {analysis.backbone_summary && (
          <div
            className="px-3 py-2 rounded-lg text-xs leading-relaxed"
            style={{ background: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
          >
            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
              主干组装思路：
            </span>
            {analysis.backbone_summary}
          </div>
        )}

        {/* Modifier Assembly Layers (V2) */}
        {analysis.modifier_layers && analysis.modifier_layers.length > 0 && (
          <div className="space-y-2 pt-1">
            <div className="text-[11px] font-semibold flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
              <GitBranch className="w-3 h-3" />
              逐层修饰挂件拆解（谁修饰谁）
            </div>
            {analysis.modifier_layers.map((layer, idx) => (
              <div
                key={idx}
                className="p-2.5 rounded-lg text-xs space-y-1"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-semibold" style={{ color: 'var(--accent)' }}>
                    {layer.layer_type} → 修饰「{layer.modifies}」
                  </span>
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded"
                    style={{
                      background: layer.removable ? 'var(--success-soft)' : 'var(--warn-soft)',
                      color: layer.removable ? 'var(--success)' : 'var(--warn)',
                    }}
                  >
                    {layer.removable ? '去掉主干仍完整' : '核心必要成分'}
                  </span>
                </div>
                <div className="font-serif-reading text-[11px] italic" style={{ color: 'var(--text-muted)' }}>
                  “{layer.fragment}”
                </div>
                <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {layer.explanation}
                </p>
              </div>
            ))}
          </div>
        )}

        {/* Chunk-by-chunk details */}
        <div className="space-y-1.5">
          {analysis.syntax_chunks.map((chunk, idx) => {
            const st = ROLE_STYLES[chunk.role] || ROLE_STYLES.other
            const highlighted = activeChunkIdx === idx
            return (
              <div
                key={idx}
                onClick={() => setActiveChunkIdx(highlighted ? null : idx)}
                className="px-2.5 py-2 rounded-lg text-xs cursor-pointer transition-colors"
                style={{
                  background: highlighted ? 'var(--bg-hover)' : 'var(--bg-surface)',
                  borderLeft: `3px solid ${st.dot}`,
                }}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold" style={{ color: st.dot }}>
                    {chunk.role_label}
                  </span>
                  <span className="font-serif-reading text-[11px] truncate max-w-[65%]" style={{ color: 'var(--text-muted)' }}>
                    “{chunk.text}”
                  </span>
                </div>
                {chunk.explanation && (
                  <p className="mt-1 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {chunk.explanation}
                  </p>
                )}
              </div>
            )
          })}
        </div>
      </section>

      {/* 3. V2 Pitfalls (Pronoun Resolution, Familiar Words w/ Special Meanings, Omissions) */}
      {analysis.pitfalls && analysis.pitfalls.length > 0 && (
        <section
          className="rounded-xl p-4 space-y-2.5"
          style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
        >
          <h3 className="text-xs font-semibold flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" style={{ color: 'var(--warn)' }} />
            避坑指南 · 指代还原 / 熟词僻义 / 省略补全
          </h3>
          <div className="space-y-2">
            {analysis.pitfalls.map((pf, idx) => (
              <div
                key={idx}
                className="p-3 rounded-lg text-xs space-y-1"
                style={{ background: 'var(--warn-soft)' }}
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
                    style={{ background: 'var(--bg-elevated)', color: 'var(--warn)' }}
                  >
                    {pf.category}
                  </span>
                  <span className="font-semibold font-serif-reading" style={{ color: 'var(--text-primary)' }}>
                    {pf.target}
                  </span>
                </div>
                <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {pf.explanation}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 4. V2 Listening Guide (Breath Groups, Stress, Linking/Weak Forms) */}
      {analysis.listening_guide && analysis.listening_guide.breath_groups && (
        <section
          className="rounded-xl p-4 space-y-2.5"
          style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
        >
          <h3 className="text-xs font-semibold flex items-center gap-1.5">
            <Headphones className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            精听断句与连读弱读指南
          </h3>
          <div
            className="p-3 rounded-lg font-serif-reading text-xs leading-loose"
            style={{ background: 'var(--bg-page)', border: '1px solid var(--border-color)' }}
          >
            {analysis.listening_guide.breath_groups}
          </div>
          {analysis.listening_guide.stressed_words?.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                核心重读词：
              </span>
              {analysis.listening_guide.stressed_words.map((w, idx) => (
                <span
                  key={idx}
                  className="text-[11px] font-mono-ui px-1.5 py-0.5 rounded font-medium"
                  style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  {w}
                </span>
              ))}
            </div>
          )}
          {analysis.listening_guide.linking_tips?.length > 0 && (
            <ul className="space-y-1 text-xs pl-4 list-disc" style={{ color: 'var(--text-secondary)' }}>
              {analysis.listening_guide.linking_tips.map((tip, idx) => (
                <li key={idx} className="leading-relaxed">
                  {tip}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 5. V2 Golden Sentence Pattern & Spoken/Exam Imitations */}
      {analysis.sentence_pattern && analysis.sentence_pattern.formula && (
        <section
          className="rounded-xl p-4 space-y-3"
          style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
        >
          <h3 className="text-xs font-semibold flex items-center gap-1.5">
            <PenTool className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            黄金句型公式与仿写迁移
          </h3>
          <div
            className="p-2.5 rounded-lg text-xs font-mono-ui font-semibold"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            {analysis.sentence_pattern.formula}
          </div>
          {analysis.sentence_pattern.usage_tip && (
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {analysis.sentence_pattern.usage_tip}
            </p>
          )}
          <div className="space-y-2">
            {analysis.sentence_pattern.spoken_imitation_en && (
              <div
                className="p-3 rounded-lg space-y-1 text-xs"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold" style={{ color: 'var(--success)' }}>
                    日常口语仿写
                  </span>
                  <button
                    type="button"
                    onClick={() => speakPhrase(analysis.sentence_pattern!.spoken_imitation_en)}
                    className="p-1 rounded cursor-pointer"
                    style={{ color: 'var(--accent)' }}
                    title="朗读口语仿写"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="font-serif-reading leading-relaxed">
                  {analysis.sentence_pattern.spoken_imitation_en}
                </div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  {analysis.sentence_pattern.spoken_imitation_zh}
                </div>
              </div>
            )}
            {analysis.sentence_pattern.exam_imitation_en && (
              <div
                className="p-3 rounded-lg space-y-1 text-xs"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold" style={{ color: 'var(--warn)' }}>
                    四六级 / 考研高分书面仿写
                  </span>
                  <button
                    type="button"
                    onClick={() => speakPhrase(analysis.sentence_pattern!.exam_imitation_en)}
                    className="p-1 rounded cursor-pointer"
                    style={{ color: 'var(--accent)' }}
                    title="朗读书面仿写"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="font-serif-reading leading-relaxed">
                  {analysis.sentence_pattern.exam_imitation_en}
                </div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  {analysis.sentence_pattern.exam_imitation_zh}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 6. Grammar & Exam Points */}
      {analysis.grammar_points.length > 0 && (
        <section
          className="rounded-xl p-4 space-y-3"
          style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
        >
          <h3 className="text-xs font-semibold flex items-center gap-1.5">
            <GraduationCap className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            语法与考试高频考点
          </h3>
          <div className="space-y-2.5">
            {analysis.grammar_points.map((gp, idx) => (
              <div
                key={idx}
                className="p-3 rounded-lg space-y-1"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">{gp.title}</span>
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0"
                    style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }}
                  >
                    {gp.exam_tag}
                  </span>
                </div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {gp.explanation}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 7. Core Chunks & Idiomatic Expressions */}
      {analysis.key_expressions.length > 0 && (
        <section
          className="rounded-xl p-4 space-y-3"
          style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
        >
          <h3 className="text-xs font-semibold flex items-center gap-1.5">
            <BookMarked className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            核心词块与地道表达
          </h3>
          <div className="space-y-2.5">
            {analysis.key_expressions.map((expr, idx) => {
              const saved = savedPhrases[expr.phrase]
              return (
                <div
                  key={idx}
                  className="p-3 rounded-lg space-y-1.5"
                  style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-semibold font-serif-reading">{expr.phrase}</span>
                      {expr.phonetic && (
                        <span className="text-xs font-mono-ui" style={{ color: 'var(--text-muted)' }}>
                          {expr.phonetic}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => speakPhrase(expr.phrase)}
                        className="p-0.5 rounded cursor-pointer"
                        style={{ color: 'var(--accent)' }}
                        title="朗读词块"
                      >
                        <Volume2 className="w-3 h-3" />
                      </button>
                    </div>
                    {onSaveExpression && (
                      <button
                        type="button"
                        disabled={saved}
                        onClick={() => handleSave(expr)}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer disabled:opacity-70"
                        style={{
                          background: saved ? 'var(--success-soft)' : 'var(--accent-soft)',
                          color: saved ? 'var(--success)' : 'var(--accent)',
                        }}
                      >
                        {saved ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                        {saved ? '已入库' : '生词本'}
                      </button>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                    {expr.meaning}
                  </p>
                  {expr.example && (
                    <div
                      className="text-[11px] pt-1.5 space-y-0.5"
                      style={{ borderTop: '1px dashed var(--border-color)', color: 'var(--text-secondary)' }}
                    >
                      <div className="font-serif-reading italic">{expr.example}</div>
                      {expr.example_translation && <div>{expr.example_translation}</div>}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* 8. V2 Interactive Follow-up AI Q&A Thread */}
      <section
        className="rounded-xl p-4 space-y-3"
        style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
      >
        <h3 className="text-xs font-semibold flex items-center gap-1.5">
          <MessageCircleQuestion className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
          对本句继续追问 AI 老师（自动保存在本地）
        </h3>

        {/* Quick Chips */}
        <div className="flex flex-wrap gap-1.5">
          {QUICK_QA_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={askingQA}
              onClick={() => handleAskQuestion(chip)}
              className="text-[11px] px-2.5 py-1 rounded-full cursor-pointer transition-colors disabled:opacity-50"
              style={{
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-secondary)',
              }}
            >
              {chip}
            </button>
          ))}
        </div>

        {/* Thread History */}
        {qaList.length > 0 && (
          <div className="space-y-2.5">
            {qaList.map((item) => (
              <div
                key={item.id}
                className="p-3 rounded-lg space-y-1.5 text-xs"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold" style={{ color: 'var(--accent)' }}>
                    问：{item.question}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteQA(item.id)}
                    className="p-0.5 rounded cursor-pointer shrink-0"
                    style={{ color: 'var(--text-muted)' }}
                    title="删除此条追问"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
                <div className="leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--text-primary)' }}>
                  {item.answer}
                </div>
              </div>
            ))}
          </div>
        )}

        {qaError && (
          <div className="text-xs" style={{ color: 'var(--danger)' }}>
            {qaError}
          </div>
        )}

        {/* Input Row */}
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={qaInput}
            onChange={(e) => setQaInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleAskQuestion()
              }
            }}
            placeholder="哪里还没懂？直接问（如：这里 that 能不能省略？）"
            className="flex-1 px-3 py-1.5 rounded-lg text-xs outline-none"
            style={{
              background: 'var(--bg-page)',
              border: '1px solid var(--border-color)',
              color: 'var(--text-primary)',
            }}
          />
          <button
            type="button"
            disabled={askingQA || !qaInput.trim()}
            onClick={() => handleAskQuestion()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-45 shrink-0"
            style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            {askingQA ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            追问
          </button>
        </div>
      </section>
    </div>
  )
}
