import { useEffect, useRef, useState } from 'react'
import {
  CheckCircle2,
  CloudRain,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Timer,
  Waves,
} from 'lucide-react'
import { api } from '../lib/api'
import { AmbientSoundEngine } from '../lib/ambientAudio'

type TimerPreset = 'pomodoro25' | 'deep45' | 'stopwatch'

const PRESET_SECONDS: Record<TimerPreset, number> = {
  pomodoro25: 25 * 60,
  deep45: 45 * 60,
  stopwatch: 0,
}

interface ZenControlsProps {
  articleId: number
  onExitZen: () => void
  onLoggedFocus: (minutes: number) => void
}

export function ZenControls({ articleId, onExitZen, onLoggedFocus }: ZenControlsProps) {
  const [preset, setPreset] = useState<TimerPreset>('pomodoro25')
  const [running, setRunning] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [savedNotice, setSavedNotice] = useState('')

  // Ambient Sound state
  const [brownOn, setBrownOn] = useState(false)
  const [brownVol, setBrownVol] = useState(0.55)
  const [rainOn, setRainOn] = useState(false)
  const [rainVol, setRainVol] = useState(0.45)
  const engineRef = useRef<AmbientSoundEngine | null>(null)

  const getEngine = () => {
    if (!engineRef.current) {
      engineRef.current = new AmbientSoundEngine()
    }
    return engineRef.current
  }

  useEffect(() => {
    return () => {
      engineRef.current?.dispose()
      engineRef.current = null
    }
  }, [])

  // Timer tick
  useEffect(() => {
    if (!running) return
    const interval = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 1
        const target = PRESET_SECONDS[preset]
        if (target > 0 && next >= target) {
          setRunning(false)
          const mins = Math.max(1, Math.round(target / 60))
          api.logFocusSession(mins, articleId).then(() => {
            onLoggedFocus(mins)
            setSavedNotice(`已完成 ${mins} 分钟心流专注，已自动计入学习日志！`)
          })
        }
        return next
      })
    }, 1000)
    return () => window.clearInterval(interval)
  }, [running, preset, articleId, onLoggedFocus])

  const handleToggleBrown = () => {
    const next = !brownOn
    setBrownOn(next)
    getEngine().setBrownNoise(next, brownVol)
  }

  const handleBrownVol = (vol: number) => {
    setBrownVol(vol)
    if (brownOn) getEngine().setBrownNoise(true, vol)
  }

  const handleToggleRain = () => {
    const next = !rainOn
    setRainOn(next)
    getEngine().setRainNoise(next, rainVol)
  }

  const handleRainVol = (vol: number) => {
    setRainVol(vol)
    if (rainOn) getEngine().setRainNoise(true, vol)
  }

  const handleFinishAndSave = async () => {
    setRunning(false)
    const mins = Math.max(1, Math.round(elapsedSec / 60))
    if (elapsedSec >= 30) {
      try {
        await api.logFocusSession(mins, articleId)
        onLoggedFocus(mins)
        setSavedNotice(`本次有效专注 ${mins} 分钟已写入本地学习日志`)
        setElapsedSec(0)
      } catch {
        // ignore
      }
    } else {
      setSavedNotice('专注不足 30 秒，暂未计入日志（继续保持专注吧）')
    }
  }

  const switchPreset = (next: TimerPreset) => {
    setRunning(false)
    setPreset(next)
    setElapsedSec(0)
    setSavedNotice('')
  }

  const targetSec = PRESET_SECONDS[preset]
  const displaySec = targetSec > 0 ? Math.max(0, targetSec - elapsedSec) : elapsedSec
  const mm = String(Math.floor(displaySec / 60)).padStart(2, '0')
  const ss = String(displaySec % 60).padStart(2, '0')

  return (
    <div
      className="sticky top-0 z-30 px-4 sm:px-6 py-2.5 transition-colors backdrop-blur-md"
      style={{
        background: 'color-mix(in srgb, var(--bg-surface) 92%, transparent)',
        borderBottom: '1px solid var(--border-color)',
      }}
    >
      <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
        {/* Focus Timer */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--accent)' }}>
            <Timer className="w-4 h-4" />
            <span>心流专注</span>
          </div>

          <div
            className="inline-flex p-0.5 rounded-lg text-[11px]"
            style={{ background: 'var(--bg-subtle)' }}
          >
            {(
              [
                ['pomodoro25', '25m'],
                ['deep45', '45m'],
                ['stopwatch', '正计时'],
              ] as [TimerPreset, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => switchPreset(id)}
                className="px-2 py-0.5 rounded cursor-pointer font-medium"
                style={{
                  background: preset === id ? 'var(--bg-elevated)' : 'transparent',
                  color: preset === id ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <span className="font-mono-ui text-base font-semibold px-2 tabular-nums">
            {mm}:{ss}
          </span>

          <button
            type="button"
            onClick={() => {
              setSavedNotice('')
              setRunning((r) => !r)
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer"
            style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {running ? '暂停' : '开始'}
          </button>

          <button
            type="button"
            onClick={() => {
              setRunning(false)
              setElapsedSec(0)
            }}
            className="p-1.5 rounded-md cursor-pointer"
            style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
            title="重置计时"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          {elapsedSec > 0 && (
            <button
              type="button"
              onClick={handleFinishAndSave}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer"
              style={{ background: 'var(--success-soft)', color: 'var(--success)' }}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              结算并记录
            </button>
          )}
        </div>

        {/* Pure Web Audio Ambient Noise Controls */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Brown Noise */}
          <div
            className="flex items-center gap-2 px-2.5 py-1 rounded-lg"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
          >
            <button
              type="button"
              onClick={handleToggleBrown}
              className="inline-flex items-center gap-1 text-xs font-medium cursor-pointer"
              style={{ color: brownOn ? 'var(--accent)' : 'var(--text-secondary)' }}
            >
              <Waves className="w-3.5 h-3.5" />
              布朗噪音
            </button>
            <input
              type="range"
              min={0.05}
              max={1}
              step={0.05}
              value={brownVol}
              onChange={(e) => handleBrownVol(Number(e.target.value))}
              className="w-16 accent-[var(--accent)] cursor-pointer"
              aria-label="布朗噪音音量"
            />
          </div>

          {/* Soft Rain Filter */}
          <div
            className="flex items-center gap-2 px-2.5 py-1 rounded-lg"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
          >
            <button
              type="button"
              onClick={handleToggleRain}
              className="inline-flex items-center gap-1 text-xs font-medium cursor-pointer"
              style={{ color: rainOn ? 'var(--accent)' : 'var(--text-secondary)' }}
            >
              <CloudRain className="w-3.5 h-3.5" />
              轻柔雨声
            </button>
            <input
              type="range"
              min={0.05}
              max={1}
              step={0.05}
              value={rainVol}
              onChange={(e) => handleRainVol(Number(e.target.value))}
              className="w-16 accent-[var(--accent)] cursor-pointer"
              aria-label="雨声滤镜音量"
            />
          </div>

          <button
            type="button"
            onClick={async () => {
              if (elapsedSec >= 60) {
                const mins = Math.max(1, Math.round(elapsedSec / 60))
                await api.logFocusSession(mins, articleId).catch(() => {})
                onLoggedFocus(mins)
              }
              onExitZen()
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer"
            style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
          >
            <Minimize2 className="w-3.5 h-3.5" />
            退出心流
          </button>
        </div>
      </div>

      {savedNotice && (
        <div className="max-w-5xl mx-auto mt-1.5 text-[11px] font-medium" style={{ color: 'var(--success)' }}>
          {savedNotice}
        </div>
      )}
    </div>
  )
}
