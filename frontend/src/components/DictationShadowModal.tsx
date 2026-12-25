import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Headphones,
  Mic,
  Pause,
  Play,
  Repeat1,
  RotateCcw,
  Square,
  Volume2,
  X,
} from 'lucide-react'
import { api } from '../lib/api'
import { computeWordDiff, type DictationDiffResult } from '../lib/diff'
import type { SentenceItem } from '../types'

interface DictationShadowModalProps {
  sentence: SentenceItem
  initialMode: 'dictation' | 'shadowing'
  voice: string
  rate: number
  onClose: () => void
  onInspectAnalysis?: () => void
}

export function DictationShadowModal({
  sentence,
  initialMode,
  voice,
  rate,
  onClose,
  onInspectAnalysis,
}: DictationShadowModalProps) {
  const [mode, setMode] = useState<'dictation' | 'shadowing'>(initialMode)
  const [localRate, setLocalRate] = useState(rate)
  const [loopNative, setLoopNative] = useState(true)
  const [playingNative, setPlayingNative] = useState(false)

  // Dictation state
  const [userInput, setUserInput] = useState('')
  const [diffResult, setDiffResult] = useState<DictationDiffResult | null>(null)
  const [peekOriginal, setPeekOriginal] = useState(false)

  // Shadowing (MediaRecorder in-memory) state
  const [hideShadowText, setHideShadowText] = useState(false)
  const [isRecording, setIsRecording] = useState(false)
  const [recordSeconds, setRecordSeconds] = useState(0)
  const [recordError, setRecordError] = useState('')
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null)
  const [playingMine, setPlayingMine] = useState(false)
  const [comparingAB, setComparingAB] = useState(false)

  const nativeAudioRef = useRef<HTMLAudioElement | null>(null)
  const myAudioRef = useRef<HTMLAudioElement | null>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const timerRef = useRef<number | null>(null)

  const audioUrl = api.sentenceAudioUrl(sentence.id, voice)

  useEffect(() => {
    if (nativeAudioRef.current) {
      nativeAudioRef.current.playbackRate = localRate
    }
  }, [localRate])

  // Cleanup MediaRecorder & object URLs on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current)
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop()
      }
      if (recordedUrl) URL.revokeObjectURL(recordedUrl)
    }
  }, [recordedUrl])

  const toggleNativePlay = async () => {
    const el = nativeAudioRef.current
    if (!el) return
    if (playingNative) {
      el.pause()
      setPlayingNative(false)
    } else {
      el.playbackRate = localRate
      try {
        await el.play()
        setPlayingNative(true)
      } catch {
        setPlayingNative(false)
      }
    }
  }

  const handleSubmitDictation = () => {
    const result = computeWordDiff(sentence.text, userInput)
    setDiffResult(result)
    setLoopNative(false)
    nativeAudioRef.current?.pause()
    setPlayingNative(false)
  }

  const startRecording = async () => {
    setRecordError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      chunksRef.current = []
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop())
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        if (recordedUrl) URL.revokeObjectURL(recordedUrl)
        const nextUrl = URL.createObjectURL(blob)
        setRecordedUrl(nextUrl)
      }
      mediaRecorderRef.current = recorder
      recorder.start()
      setIsRecording(true)
      setRecordSeconds(0)
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1)
      }, 1000)
    } catch (err: unknown) {
      setRecordError(
        err instanceof Error
          ? `无法访问麦克风：${err.message}（请确认浏览器已授予麦克风权限）`
          : '无法访问麦克风，请检查浏览器权限。',
      )
    }
  }

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    }
    setIsRecording(false)
  }

  const playMyRecording = async () => {
    const el = myAudioRef.current
    if (!el || !recordedUrl) return
    nativeAudioRef.current?.pause()
    setPlayingNative(false)
    el.currentTime = 0
    await el.play()
    setPlayingMine(true)
  }

  const playAlternatingAB = async () => {
    const nativeEl = nativeAudioRef.current
    const myEl = myAudioRef.current
    if (!nativeEl || !myEl || !recordedUrl) return

    setComparingAB(true)
    setLoopNative(false)
    nativeEl.pause()
    myEl.pause()
    nativeEl.currentTime = 0
    nativeEl.playbackRate = localRate

    await new Promise<void>((resolve) => {
      const onEnd = () => {
        nativeEl.removeEventListener('ended', onEnd)
        resolve()
      }
      nativeEl.addEventListener('ended', onEnd)
      nativeEl.play().then(() => setPlayingNative(true)).catch(() => resolve())
    })
    setPlayingNative(false)

    await new Promise((r) => setTimeout(r, 380))

    myEl.currentTime = 0
    await new Promise<void>((resolve) => {
      const onEnd = () => {
        myEl.removeEventListener('ended', onEnd)
        resolve()
      }
      myEl.addEventListener('ended', onEnd)
      myEl.play().then(() => setPlayingMine(true)).catch(() => resolve())
    })
    setPlayingMine(false)
    setComparingAB(false)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
      <div
        className="w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
      >
        <audio
          ref={nativeAudioRef}
          src={audioUrl}
          onEnded={() => {
            if (loopNative && !comparingAB) {
              if (nativeAudioRef.current) {
                nativeAudioRef.current.currentTime = 0
                nativeAudioRef.current.play().catch(() => setPlayingNative(false))
              }
            } else {
              setPlayingNative(false)
            }
          }}
        />
        {recordedUrl && (
          <audio
            ref={myAudioRef}
            src={recordedUrl}
            onEnded={() => setPlayingMine(false)}
          />
        )}

        {/* Header */}
        <div
          className="px-5 py-3.5 flex items-center justify-between gap-3"
          style={{ borderBottom: '1px solid var(--border-color)' }}
        >
          <div
            className="inline-flex p-0.5 rounded-lg"
            style={{ background: 'var(--bg-subtle)' }}
          >
            <button
              type="button"
              onClick={() => setMode('dictation')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer"
              style={{
                background: mode === 'dictation' ? 'var(--bg-elevated)' : 'transparent',
                color: mode === 'dictation' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <Headphones className="w-3.5 h-3.5" />
              盲听听写（Dictation）
            </button>
            <button
              type="button"
              onClick={() => setMode('shadowing')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer"
              style={{
                background: mode === 'shadowing' ? 'var(--bg-elevated)' : 'transparent',
                color: mode === 'shadowing' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <Mic className="w-3.5 h-3.5" />
              原声跟读对比（Shadowing）
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {/* Shared Native Audio Control Strip */}
          <div
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl"
            style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
          >
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleNativePlay}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer"
                style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                {playingNative ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {playingNative ? '暂停原声' : '播放母语原声'}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (nativeAudioRef.current) {
                    nativeAudioRef.current.currentTime = 0
                    nativeAudioRef.current.playbackRate = localRate
                    nativeAudioRef.current.play().then(() => setPlayingNative(true))
                  }
                }}
                className="p-2 rounded-lg cursor-pointer"
                style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
                title="从头重播"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setLoopNative((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                style={{
                  background: loopNative ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                  color: loopNative ? 'var(--accent)' : 'var(--text-secondary)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <Repeat1 className="w-3.5 h-3.5" />
                循环播放
              </button>
            </div>

            <div className="flex items-center gap-1">
              {[0.6, 0.75, 0.9, 1.0, 1.25].map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setLocalRate(sp)}
                  className="px-2 py-1 rounded text-[11px] font-mono-ui cursor-pointer"
                  style={{
                    background: localRate === sp ? 'var(--accent)' : 'var(--bg-elevated)',
                    color: localRate === sp ? 'var(--accent-text)' : 'var(--text-secondary)',
                  }}
                >
                  {sp}x
                </button>
              ))}
            </div>
          </div>

          {/* MODE 1: Blind Dictation */}
          {mode === 'dictation' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
                <span>专治连读、弱读与吞音：盲听第 {sentence.sentence_index + 1} 句并默写你听到的英文</span>
                <button
                  type="button"
                  onClick={() => setPeekOriginal((v) => !v)}
                  className="inline-flex items-center gap-1 cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  {peekOriginal ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {peekOriginal ? '隐藏原文' : '偷看原文'}
                </button>
              </div>

              {peekOriginal && (
                <div
                  className="p-3 rounded-lg font-serif-reading text-sm leading-relaxed"
                  style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                >
                  {sentence.text}
                </div>
              )}

              <textarea
                rows={4}
                value={userInput}
                onChange={(e) => setUserInput(e.target.value)}
                placeholder="点击上方「播放母语原声」，把你听到的英文敲在这里（不必纠结标点符号）…"
                className="w-full p-3.5 rounded-xl font-serif-reading text-base leading-relaxed outline-none"
                style={{
                  background: 'var(--bg-page)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />

              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    setUserInput('')
                    setDiffResult(null)
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs cursor-pointer"
                  style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                >
                  清空重写
                </button>
                <button
                  type="button"
                  disabled={!userInput.trim()}
                  onClick={handleSubmitDictation}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-45"
                  style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  提交并逐词 Diff 核对
                </button>
              </div>

              {diffResult && (
                <div
                  className="rounded-xl p-4 space-y-3.5"
                  style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <span
                        className="text-lg font-bold font-mono-ui"
                        style={{
                          color:
                            diffResult.accuracy >= 85
                              ? 'var(--success)'
                              : diffResult.accuracy >= 60
                              ? 'var(--warn)'
                              : 'var(--danger)',
                        }}
                      >
                        准确率 {diffResult.accuracy}%
                      </span>
                      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        正确 {diffResult.matched}/{diffResult.totalExpected} · 漏词 {diffResult.missing} · 多写/拼错 {diffResult.extra}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-[11px]">
                      <span style={{ color: 'var(--success)' }}>■ 正确</span>
                      <span style={{ color: 'var(--danger)' }}>■ 多写/拼错</span>
                      <span style={{ color: 'var(--warn)' }}>■ 漏词</span>
                    </div>
                  </div>

                  {/* Word-by-word visual Diff */}
                  <div
                    className="p-3.5 rounded-lg font-serif-reading text-[15px] leading-loose flex flex-wrap gap-x-1.5 gap-y-1"
                    style={{ background: 'var(--bg-page)', border: '1px solid var(--border-color)' }}
                  >
                    {diffResult.tokens.map((tok, idx) => {
                      if (tok.kind === 'correct') {
                        return (
                          <span
                            key={idx}
                            className="px-1 rounded"
                            style={{ background: 'var(--success-soft)', color: 'var(--success)' }}
                          >
                            {tok.word}
                          </span>
                        )
                      }
                      if (tok.kind === 'extra') {
                        return (
                          <span
                            key={idx}
                            className="px-1 rounded line-through"
                            style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
                          >
                            {tok.word}
                          </span>
                        )
                      }
                      return (
                        <span
                          key={idx}
                          className="px-1 rounded underline decoration-2 underline-offset-4"
                          style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }}
                        >
                          {tok.word}
                        </span>
                      )
                    })}
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      完整原句：{sentence.text}
                    </div>
                    {onInspectAnalysis && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose()
                          onInspectAnalysis()
                        }}
                        className="shrink-0 ml-3 text-xs font-medium underline cursor-pointer"
                        style={{ color: 'var(--accent)' }}
                      >
                        去看句法深拆
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* MODE 2: Native vs My Shadowing Comparison */}
          {mode === 'shadowing' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
                <span>先听原声模仿重音和语调，再录下你的跟读（纯浏览器内存回放，不占硬盘空间）</span>
                <button
                  type="button"
                  onClick={() => setHideShadowText((v) => !v)}
                  className="inline-flex items-center gap-1 cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  {hideShadowText ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  {hideShadowText ? '显示文本' : '盲跟模式'}
                </button>
              </div>

              {!hideShadowText && (
                <div
                  className="p-4 rounded-xl font-serif-reading text-base leading-relaxed"
                  style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
                >
                  {sentence.text}
                </div>
              )}

              {recordError && (
                <div
                  className="px-3.5 py-2.5 rounded-lg text-xs"
                  style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
                >
                  {recordError}
                </div>
              )}

              <div
                className="rounded-xl p-6 flex flex-col items-center justify-center gap-4 text-center"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
              >
                {!isRecording ? (
                  <button
                    type="button"
                    onClick={startRecording}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-full text-sm font-medium cursor-pointer transition-transform active:scale-95"
                    style={{ background: 'var(--danger)', color: '#ffffff' }}
                  >
                    <Mic className="w-4 h-4" />
                    {recordedUrl ? '重新录制我的跟读' : '开始录制我的跟读'}
                  </button>
                ) : (
                  <div className="flex flex-col items-center gap-3">
                    <div className="flex items-center gap-2 text-xs font-mono-ui" style={{ color: 'var(--danger)' }}>
                      <span className="w-2.5 h-2.5 rounded-full animate-ping" style={{ background: 'var(--danger)' }} />
                      正在录音… {String(Math.floor(recordSeconds / 60)).padStart(2, '0')}:
                      {String(recordSeconds % 60).padStart(2, '0')}
                    </div>
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-xs font-medium cursor-pointer"
                      style={{ background: 'var(--text-primary)', color: 'var(--bg-page)' }}
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      停止录音
                    </button>
                  </div>
                )}

                {recordedUrl && !isRecording && (
                  <div className="w-full pt-3 space-y-3" style={{ borderTop: '1px solid var(--border-color)' }}>
                    <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      录音已就绪（纯内存缓存）· 一键听出重音与连读差距：
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={toggleNativePlay}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer"
                        style={{
                          background: 'var(--bg-elevated)',
                          border: '1px solid var(--border-strong)',
                        }}
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        母语原声
                      </button>

                      <button
                        type="button"
                        onClick={playMyRecording}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer"
                        style={{
                          background: playingMine ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                          border: '1px solid var(--border-strong)',
                          color: playingMine ? 'var(--accent)' : 'var(--text-primary)',
                        }}
                      >
                        <Play className="w-3.5 h-3.5" />
                        {playingMine ? '播放我的跟读中…' : '我的跟读录音'}
                      </button>

                      <button
                        type="button"
                        disabled={comparingAB}
                        onClick={playAlternatingAB}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-60"
                        style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        {comparingAB ? '正在交替对比播放…' : '交替对比：原声 → 我的跟读'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
