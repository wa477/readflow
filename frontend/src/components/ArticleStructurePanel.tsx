import { useState } from 'react'
import {
  CheckCircle2,
  Compass,
  Crosshair,
  Flame,
  HelpCircle,
  Loader2,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react'
import type { ArticleOutline, ArticleQuiz } from '../types'

interface ArticleStructurePanelProps {
  outline: ArticleOutline | null
  quiz: ArticleQuiz | null
  loadingOutline: boolean
  loadingQuiz: boolean
  onGenerateOutline: (force?: boolean) => void
  onGenerateQuiz: (force?: boolean, count?: number) => void
  onJumpToParagraph: (paragraphIndex: number) => void
  onJumpToSentenceIndex: (sentenceIndex: number, openAnalysis?: boolean) => void
}

export function ArticleStructurePanel({
  outline,
  quiz,
  loadingOutline,
  loadingQuiz,
  onGenerateOutline,
  onGenerateQuiz,
  onJumpToParagraph,
  onJumpToSentenceIndex,
}: ArticleStructurePanelProps) {
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({})
  const [submitted, setSubmitted] = useState(false)
  const [quizCount, setQuizCount] = useState<3 | 5>(3)

  const handleSelectOption = (qIdx: number, optIdx: number) => {
    if (submitted) return
    setSelectedAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))
  }

  const score =
    quiz && submitted
      ? quiz.questions.reduce(
          (acc, q, idx) => acc + (selectedAnswers[idx] === q.correct_index ? 1 : 0),
          0,
        )
      : 0

  return (
    <div className="space-y-6">
      {/* Section 1: Article Logic Outline + Top Hard Sentences */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            文章逻辑大纲（四六级/考研视角）
          </h3>
          {outline && (
            <button
              type="button"
              disabled={loadingOutline}
              onClick={() => onGenerateOutline(true)}
              className="inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded cursor-pointer"
              style={{ background: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
            >
              <RefreshCw className={`w-3 h-3 ${loadingOutline ? 'animate-spin' : ''}`} />
              重新生成
            </button>
          )}
        </div>

        {!outline ? (
          <div
            className="rounded-xl p-5 text-center space-y-3"
            style={{ background: 'var(--bg-elevated)', border: '1px dashed var(--border-strong)' }}
          >
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              一键拆解全文主旨、作者立场态度、段间逻辑关系，并自动锁定全文最值得精读的长难句 Top 5。
            </p>
            <button
              type="button"
              disabled={loadingOutline}
              onClick={() => onGenerateOutline(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              {loadingOutline ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              生成文章逻辑大纲
            </button>
          </div>
        ) : (
          <div
            className="rounded-xl p-4 space-y-4"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
          >
            <div className="space-y-1">
              <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                全文主旨
              </div>
              <p className="text-xs leading-relaxed">{outline.main_idea}</p>
            </div>

            <div
              className="p-3 rounded-lg space-y-1"
              style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  作者态度与立场
                </span>
                <span
                  className="text-[11px] font-medium px-2 py-0.5 rounded"
                  style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  {outline.author_attitude}
                </span>
              </div>
              {outline.attitude_evidence && (
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {outline.attitude_evidence}
                </p>
              )}
              {outline.structure_type && (
                <div className="text-[11px] pt-1" style={{ color: 'var(--text-muted)' }}>
                  谋篇结构：{outline.structure_type}
                </div>
              )}
            </div>

            {/* Paragraph-by-paragraph with logic connectors */}
            <div className="space-y-2">
              <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                逐段核心论点与段间逻辑（点击定位）
              </div>
              {outline.paragraphs.map((p, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onJumpToParagraph(p.paragraph_index)}
                  className="w-full text-left p-2.5 rounded-lg transition-colors cursor-pointer"
                  style={{
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2 mb-1 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="text-[10px] font-mono-ui px-1.5 py-0.5 rounded"
                        style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                      >
                        P{idx + 1}
                      </span>
                      <span className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                        {p.role}
                      </span>
                    </div>
                    {p.logic_connector && (
                      <span
                        className="text-[10px] px-1.5 py-0.5 rounded"
                        style={{ background: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
                      >
                        {p.logic_connector}
                      </span>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {p.summary}
                  </p>
                </button>
              ))}
            </div>

            {/* V2 Top Hard Sentences Checklist */}
            {outline.hard_sentences && outline.hard_sentences.length > 0 && (
              <div className="space-y-2 pt-2" style={{ borderTop: '1px dashed var(--border-color)' }}>
                <div className="text-[11px] font-semibold flex items-center gap-1" style={{ color: 'var(--warn)' }}>
                  <Flame className="w-3.5 h-3.5" />
                  全文核心长难句清单（点击直达精拆）
                </div>
                {outline.hard_sentences.map((hs, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onJumpToSentenceIndex(hs.sentence_index, true)}
                    className="w-full text-left p-2.5 rounded-lg transition-colors cursor-pointer space-y-1"
                    style={{ background: 'var(--warn-soft)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                        第 {hs.sentence_index + 1} 句
                      </span>
                      <span
                        className="text-[10px] px-1.5 py-0.5 rounded font-medium"
                        style={{ background: 'var(--bg-elevated)', color: 'var(--warn)' }}
                      >
                        {hs.difficulty_tag}
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {hs.reason}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Section 2: 3 or 5 Exam-Style Reading Comprehension Questions with Evidence Jump */}
      <section className="space-y-3 pt-2" style={{ borderTop: '1px solid var(--border-color)' }}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-xs font-semibold flex items-center gap-1.5">
            <HelpCircle className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            阅读理解模拟自测
          </h3>
          <div className="flex items-center gap-1.5">
            <div
              className="inline-flex p-0.5 rounded-md text-[11px]"
              style={{ background: 'var(--bg-subtle)' }}
            >
              {([3, 5] as const).map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => setQuizCount(cnt)}
                  className="px-2 py-0.5 rounded cursor-pointer font-medium"
                  style={{
                    background: quizCount === cnt ? 'var(--bg-elevated)' : 'transparent',
                    color: quizCount === cnt ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  {cnt} 题
                </button>
              ))}
            </div>
            {quiz && (
              <button
                type="button"
                disabled={loadingQuiz}
                onClick={() => {
                  setSelectedAnswers({})
                  setSubmitted(false)
                  onGenerateQuiz(true, quizCount)
                }}
                className="inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded cursor-pointer"
                style={{ background: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
              >
                <RefreshCw className={`w-3 h-3 ${loadingQuiz ? 'animate-spin' : ''}`} />
                重新出题
              </button>
            )}
          </div>
        </div>

        {!quiz ? (
          <div
            className="rounded-xl p-5 text-center space-y-3"
            style={{ background: 'var(--bg-elevated)', border: '1px dashed var(--border-strong)' }}
          >
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              基于本文生成 {quizCount} 道四六级 / 考研风格阅读理解选择题，提交后支持逐项解析与一键回文定位证据句。
            </p>
            <button
              type="button"
              disabled={loadingQuiz}
              onClick={() => onGenerateQuiz(false, quizCount)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              {loadingQuiz ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              生成 {quizCount} 道阅读理解题
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {submitted && (
              <div
                className="px-3.5 py-2.5 rounded-lg flex items-center justify-between text-xs font-medium"
                style={{
                  background: score === quiz.questions.length ? 'var(--success-soft)' : 'var(--accent-soft)',
                  color: score === quiz.questions.length ? 'var(--success)' : 'var(--accent)',
                }}
              >
                <span>
                  本次自测得分：{score} / {quiz.questions.length}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAnswers({})
                    setSubmitted(false)
                  }}
                  className="underline cursor-pointer"
                >
                  重做
                </button>
              </div>
            )}

            {quiz.questions.map((q, qIdx) => {
              const userChoice = selectedAnswers[qIdx]
              return (
                <div
                  key={qIdx}
                  className="rounded-xl p-4 space-y-3"
                  style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold leading-relaxed font-serif-reading">
                      {qIdx + 1}. {q.question}
                    </span>
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded shrink-0"
                      style={{ background: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
                    >
                      {q.question_type}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {q.options.map((opt, optIdx) => {
                      const isPicked = userChoice === optIdx
                      const isCorrect = q.correct_index === optIdx
                      let bg = 'var(--bg-surface)'
                      let border = 'var(--border-color)'
                      if (submitted) {
                        if (isCorrect) {
                          bg = 'var(--success-soft)'
                          border = 'var(--success)'
                        } else if (isPicked && !isCorrect) {
                          bg = 'var(--danger-soft)'
                          border = 'var(--danger)'
                        }
                      } else if (isPicked) {
                        bg = 'var(--accent-soft)'
                        border = 'var(--accent)'
                      }

                      return (
                        <button
                          key={optIdx}
                          type="button"
                          onClick={() => handleSelectOption(qIdx, optIdx)}
                          className="w-full text-left px-3 py-2 rounded-lg text-xs leading-relaxed flex items-start justify-between gap-2 cursor-pointer transition-colors"
                          style={{ background: bg, border: `1px solid ${border}` }}
                        >
                          <span>{opt}</span>
                          {submitted && isCorrect && (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--success)' }} />
                          )}
                          {submitted && isPicked && !isCorrect && (
                            <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--danger)' }} />
                          )}
                        </button>
                      )
                    })}
                  </div>

                  {submitted && (
                    <div
                      className="p-3 rounded-lg space-y-2 text-[11px] leading-relaxed"
                      style={{ background: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
                    >
                      {q.explanations.length > 0 && (
                        <div className="space-y-1">
                          <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                            逐项解析：
                          </div>
                          {q.explanations.map((exp, eIdx) => (
                            <div key={eIdx}>{exp}</div>
                          ))}
                        </div>
                      )}

                      {q.evidence_sentence_index !== undefined && q.evidence_sentence_index !== null && (
                        <div className="pt-1.5" style={{ borderTop: '1px dashed var(--border-color)' }}>
                          <button
                            type="button"
                            onClick={() => onJumpToSentenceIndex(q.evidence_sentence_index!, false)}
                            className="inline-flex items-center gap-1.5 font-medium cursor-pointer hover:underline"
                            style={{ color: 'var(--accent)' }}
                          >
                            <Crosshair className="w-3.5 h-3.5" />
                            回文定位原文证据句（第 {q.evidence_sentence_index + 1} 句）
                          </button>
                          {q.evidence_quote && (
                            <div className="font-serif-reading italic mt-1 opacity-80">
                              “{q.evidence_quote}”
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}

            {!submitted && (
              <button
                type="button"
                disabled={Object.keys(selectedAnswers).length < quiz.questions.length}
                onClick={() => setSubmitted(true)}
                className="w-full py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-45"
                style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                提交答卷并查看解析（已选 {Object.keys(selectedAnswers).length}/{quiz.questions.length}）
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
