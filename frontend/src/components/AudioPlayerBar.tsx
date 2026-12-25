import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Headphones,
  Loader2,
  Mic,
  Pause,
  Play,
  Repeat1,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
} from 'lucide-react'
import { api } from '../lib/api'
import type { SentenceItem, VoiceOption } from '../types'

const SPEEDS = [0.6, 0.75, 0.9, 1.0, 1.25, 1.5]

interface AudioPlayerBarProps {
  sentences: SentenceItem[]
  activeSentenceId: number | null
  voice: string
  rate: number
  voices: VoiceOption[]
  onVoiceChange: (voice: string) => void
  onRateChange: (rate: number) => void
  onActiveSentenceChange: (sentenceId: number) => void
  onPlayingStateChange: (playing: boolean) => void
  onOpenStudio: (mode: 'dictation' | 'shadowing') => void
  playTriggerToken: number
  disabledShortcuts?: boolean
}

export function AudioPlayerBar({
  sentences,
  activeSentenceId,
  voice,
  rate,
  voices,
  onVoiceChange,
  onRateChange,
  onActiveSentenceChange,
  onPlayingStateChange,
  onOpenStudio,
  playTriggerToken,
  disabledShortcuts = false,
}: AudioPlayerBarProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [loopSingle, setLoopSingle] = useState(false)
  const [continuousPlay, setContinuousPlay] = useState(true)
  const [audioError, setAudioError] = useState('')
  const [progress, setProgress] = useState(0)

  const currentIndex = sentences.findIndex((s) => s.id === activeSentenceId)
  const safeIndex = currentIndex >= 0 ? currentIndex : 0
  const currentSentence = sentences[safeIndex] || null

  const loadAndPlaySentence = useCallback(
    async (sentence: SentenceItem, autoplay = true) => {
      const audio = audioRef.current
      if (!audio) return
      setAudioError('')
      setIsLoading(true)
      const url = api.sentenceAudioUrl(sentence.id, voice)
      audio.src = url
      audio.playbackRate = rate
      audio.load()

      if (autoplay) {
        try {
          await audio.play()
          setIsPlaying(true)
          onPlayingStateChange(true)
        } catch (err: unknown) {
          setIsPlaying(false)
          onPlayingStateChange(false)
          if (err instanceof Error && err.name !== 'AbortError') {
            setAudioError('音频加载失败（请确认网络可用或该句已本地缓存）')
          }
        } finally {
          setIsLoading(false)
        }
      } else {
        setIsLoading(false)
      }

      // Pre-warm next sentence silently in background for gapless playback
      const idx = sentences.findIndex((s) => s.id === sentence.id)
      const nextSent = sentences[idx + 1]
      if (nextSent) {
        fetch(api.sentenceAudioUrl(nextSent.id, voice)).catch(() => {
          // silent pre-warm
        })
      }
    },
    [voice, rate, sentences, onPlayingStateChange],
  )

  // Keep playbackRate synced live
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = rate
    }
  }, [rate])

  // Trigger playback whenever parent explicitly asks to play the selected sentence
  const lastTriggerRef = useRef(0)
  useEffect(() => {
    if (playTriggerToken > 0 && playTriggerToken !== lastTriggerRef.current && currentSentence) {
      lastTriggerRef.current = playTriggerToken
      loadAndPlaySentence(currentSentence, true)
    }
  }, [playTriggerToken, currentSentence, loadAndPlaySentence])

  // If voice changes while playing, reload current sentence with new voice
  const prevVoiceRef = useRef(voice)
  useEffect(() => {
    if (prevVoiceRef.current !== voice) {
      prevVoiceRef.current = voice
      if (isPlaying && currentSentence) {
        loadAndPlaySentence(currentSentence, true)
      }
    }
  }, [voice, isPlaying, currentSentence, loadAndPlaySentence])

  const togglePlay = useCallback(async () => {
    const audio = audioRef.current
    if (!audio || !currentSentence) return

    if (isPlaying) {
      audio.pause()
      setIsPlaying(false)
      onPlayingStateChange(false)
      return
    }

    const expectedSrc = api.sentenceAudioUrl(currentSentence.id, voice)
    if (!audio.src || !audio.src.endsWith(expectedSrc)) {
      await loadAndPlaySentence(currentSentence, true)
    } else {
      try {
        audio.playbackRate = rate
        await audio.play()
        setIsPlaying(true)
        onPlayingStateChange(true)
      } catch {
        await loadAndPlaySentence(currentSentence, true)
      }
    }
  }, [currentSentence, isPlaying, loadAndPlaySentence, onPlayingStateChange, rate, voice])

  const goStep = useCallback(
    (delta: number, autoplay = true) => {
      if (!sentences.length) return
      const nextIdx = Math.min(sentences.length - 1, Math.max(0, safeIndex + delta))
      const nextSent = sentences[nextIdx]
      if (!nextSent) return
      onActiveSentenceChange(nextSent.id)
      if (autoplay) {
        loadAndPlaySentence(nextSent, true)
      }
    },
    [sentences, safeIndex, onActiveSentenceChange, loadAndPlaySentence],
  )

  const replayCurrent = useCallback(() => {
    if (!currentSentence) return
    const audio = audioRef.current
    if (audio && audio.src.includes(`/sentence/${currentSentence.id}`)) {
      audio.currentTime = 0
      audio.playbackRate = rate
      audio.play().then(() => {
        setIsPlaying(true)
        onPlayingStateChange(true)
      }).catch(() => {
        loadAndPlaySentence(currentSentence, true)
      })
    } else {
      loadAndPlaySentence(currentSentence, true)
    }
  }, [currentSentence, loadAndPlaySentence, onPlayingStateChange, rate])

  // Global keyboard shortcuts (Space, ArrowLeft, ArrowRight, R, L)
  useEffect(() => {
    if (disabledShortcuts) return
    const onKeyDown = (e: KeyboardEvent) => {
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

      if (e.code === 'Space') {
        e.preventDefault()
        togglePlay()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        goStep(-1, isPlaying)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        goStep(1, isPlaying)
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault()
        replayCurrent()
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault()
        setLoopSingle((v) => !v)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [disabledShortcuts, togglePlay, goStep, replayCurrent, isPlaying])

  const handleAudioEnded = () => {
    if (loopSingle && currentSentence) {
      replayCurrent()
      return
    }
    if (continuousPlay && safeIndex < sentences.length - 1) {
      goStep(1, true)
    } else {
      setIsPlaying(false)
      onPlayingStateChange(false)
    }
  }

  if (!sentences.length) return null

  return (
    <div
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-1.5rem)] max-w-4xl rounded-2xl shadow-lg px-4 py-2.5 backdrop-blur-md transition-colors"
      style={{
        background: 'color-mix(in srgb, var(--bg-elevated) 94%, transparent)',
        border: '1px solid var(--border-strong)',
      }}
    >
      <audio
        ref={audioRef}
        onEnded={handleAudioEnded}
        onTimeUpdate={(e) => {
          const el = e.currentTarget
          if (el.duration > 0) {
            setProgress((el.currentTime / el.duration) * 100)
          }
        }}
        onError={() => {
          setIsLoading(false)
          setIsPlaying(false)
          onPlayingStateChange(false)
          setAudioError('音频加载失败，请检查网络连接')
        }}
      />

      {/* Slim top progress line */}
      <div
        className="h-0.5 rounded-full overflow-hidden mb-2"
        style={{ background: 'var(--bg-subtle)' }}
      >
        <div
          className="h-full transition-all duration-150"
          style={{ width: `${progress}%`, background: 'var(--accent)' }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Left: Playback controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => goStep(-1, true)}
            disabled={safeIndex <= 0}
            className="p-1.5 rounded-lg cursor-pointer disabled:opacity-35"
            style={{ color: 'var(--text-secondary)' }}
            title="上一句 (←)"
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={togglePlay}
            className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-transform active:scale-95"
            style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
            title="播放 / 暂停 (Space)"
          >
            {isLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-4 h-4" />
            ) : (
              <Play className="w-4 h-4 ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => goStep(1, true)}
            disabled={safeIndex >= sentences.length - 1}
            className="p-1.5 rounded-lg cursor-pointer disabled:opacity-35"
            style={{ color: 'var(--text-secondary)' }}
            title="下一句 (→)"
          >
            <SkipForward className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={replayCurrent}
            className="p-1.5 rounded-lg cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
            title="重播本句 (R)"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setLoopSingle((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium cursor-pointer"
            style={{
              background: loopSingle ? 'var(--accent-soft)' : 'var(--bg-subtle)',
              color: loopSingle ? 'var(--accent)' : 'var(--text-secondary)',
            }}
            title="单句 A-B 循环精听开关 (L)"
          >
            <Repeat1 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">A-B 循环</span>
          </button>
        </div>

        {/* Center: Active sentence indicator */}
        <div className="hidden md:flex flex-col min-w-0 flex-1 px-2">
          <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <span className="font-mono-ui">
              第 {safeIndex + 1} / {sentences.length} 句
            </span>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={continuousPlay}
                onChange={(e) => setContinuousPlay(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>整篇连播</span>
            </label>
            <span className="hidden xl:inline opacity-70">Space 播停 · ←/→ 切句 · R 重播</span>
          </div>
          <p className="text-xs truncate font-serif-reading mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            {audioError ? (
              <span style={{ color: 'var(--danger)' }}>{audioError}</span>
            ) : (
              currentSentence?.text
            )}
          </p>
        </div>

        {/* Right: Speed, Voice, Dictation & Shadowing */}
        <div className="flex items-center gap-1.5">
          <select
            value={rate}
            onChange={(e) => onRateChange(Number(e.target.value))}
            className="px-2 py-1 rounded-lg text-xs font-mono-ui outline-none cursor-pointer"
            style={{
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-color)',
              color: 'var(--text-primary)',
            }}
            title="语速调节"
          >
            {SPEEDS.map((sp) => (
              <option key={sp} value={sp}>
                {sp}x
              </option>
            ))}
          </select>

          <div className="hidden sm:flex items-center">
            <Volume2 className="w-3.5 h-3.5 mr-1" style={{ color: 'var(--text-muted)' }} />
            <select
              value={voice}
              onChange={(e) => onVoiceChange(e.target.value)}
              className="px-2 py-1 rounded-lg text-xs outline-none max-w-[130px] cursor-pointer"
              style={{
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
              }}
              title="选择美音/英音主播"
            >
              {voices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label.split(' ')[0]} · {v.accent}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => {
              if (audioRef.current) {
                audioRef.current.pause()
                setIsPlaying(false)
                onPlayingStateChange(false)
              }
              onOpenStudio('dictation')
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
            style={{ background: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
            title="当前句盲听听写（逐词 Diff）"
          >
            <Headphones className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            <span className="hidden sm:inline">听写</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (audioRef.current) {
                audioRef.current.pause()
                setIsPlaying(false)
                onPlayingStateChange(false)
              }
              onOpenStudio('shadowing')
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
            style={{ background: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
            title="当前句原声跟读对比"
          >
            <Mic className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            <span className="hidden sm:inline">跟读</span>
          </button>
        </div>
      </div>
    </div>
  )
}
