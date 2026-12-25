import React, { useEffect, useRef, useState } from 'react'
import {
  CheckCircle2,
  DatabaseBackup,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  Loader2,
  Play,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  AlertCircle,
} from 'lucide-react'
import { api } from '../lib/api'
import type { AnalysisStyle, SettingsData, StorageStats, VoiceOption } from '../types'

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

const LLM_PRESETS = [
  {
    name: 'Gemini (OpenAI 兼容)',
    base_url: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    model: 'gemini-2.5-flash',
    note: '速度快、免费额度友好',
  },
  {
    name: 'OpenAI',
    base_url: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    note: '稳定均衡、JSON 规范度高',
  },
  {
    name: 'DeepSeek',
    base_url: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    note: '中文语感极佳、性价比高',
  },
  {
    name: 'Ollama (本地模型)',
    base_url: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
    note: '完全离线、零 API 费用',
  },
]

const RATE_OPTIONS = ['0.6', '0.75', '0.9', '1.0', '1.25', '1.5']

export function SettingsPage() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [settings, setSettings] = useState<SettingsData | null>(null)
  const [voices, setVoices] = useState<VoiceOption[]>([])

  const [baseUrl, setBaseUrl] = useState('')
  const [apiKeyInput, setApiKeyInput] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [model, setModel] = useState('')
  const [ttsVoice, setTtsVoice] = useState('en-US-AriaNeural')
  const [ttsRate, setTtsRate] = useState('1.0')
  const [mockMode, setMockMode] = useState(true)
  const [analysisStyle, setAnalysisStyle] = useState<AnalysisStyle>('tutor')
  const [autoPrefetch, setAutoPrefetch] = useState(false)

  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [testingLLM, setTestingLLM] = useState(false)
  const [llmResult, setLlmResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [availableModels, setAvailableModels] = useState<string[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [testingTTS, setTestingTTS] = useState(false)
  const [ttsResult, setTtsResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [restoring, setRestoring] = useState(false)
  const [storage, setStorage] = useState<StorageStats | null>(null)
  const [cleaningAudio, setCleaningAudio] = useState(false)
  const [runningBackup, setRunningBackup] = useState(false)

  const restoreInputRef = useRef<HTMLInputElement | null>(null)

  const refreshStorage = () => {
    api.getStorageStats().then(setStorage).catch(() => {})
  }

  useEffect(() => {
    let mounted = true
    Promise.all([api.getSettings(), api.getVoices(), api.getStorageStats().catch(() => null)])
      .then(([s, v, st]) => {
        if (!mounted) return
        setSettings(s)
        setBaseUrl(s.llm_base_url)
        setApiKeyInput(s.llm_api_key_masked)
        setModel(s.llm_model)
        setTtsVoice(s.tts_voice)
        setTtsRate(s.tts_rate)
        setMockMode(s.mock_mode)
        setAnalysisStyle(s.analysis_style || 'tutor')
        setAutoPrefetch(Boolean(s.auto_prefetch))
        setVoices(v.voices)
        if (st) setStorage(st)
      })
      .catch((err) => {
        if (mounted) setToast({ type: 'err', text: String(err.message || err) })
      })
      .finally(() => {
        if (mounted) setLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [])

  const applyPreset = (preset: (typeof LLM_PRESETS)[number]) => {
    setBaseUrl(preset.base_url)
    setModel(preset.model)
    setToast({ type: 'ok', text: `已填充 ${preset.name} 模板，请补充 API Key 后保存。` })
  }

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    setSaving(true)
    setToast(null)
    try {
      const updated = await api.updateSettings({
        llm_base_url: baseUrl,
        llm_api_key: apiKeyInput,
        llm_model: model,
        tts_voice: ttsVoice,
        tts_rate: ttsRate,
        mock_mode: mockMode,
        analysis_style: analysisStyle,
        auto_prefetch: autoPrefetch,
      })
      setSettings(updated)
      setApiKeyInput(updated.llm_api_key_masked)
      setShowKey(false)
      setToast({ type: 'ok', text: '设置已安全保存到本地 SQLite 数据库。' })
    } catch (err: unknown) {
      setToast({ type: 'err', text: err instanceof Error ? err.message : '保存失败' })
    } finally {
      setSaving(false)
    }
  }

  const handleTestLLM = async () => {
    await handleSave()
    setTestingLLM(true)
    setLlmResult(null)
    try {
      const res = await api.testLLM()
      setLlmResult({ ok: res.ok, text: res.message })
    } catch (err: unknown) {
      setLlmResult({ ok: false, text: err instanceof Error ? err.message : '测试异常' })
    } finally {
      setTestingLLM(false)
    }
  }

  const handleFetchModels = async () => {
    await handleSave()
    setLoadingModels(true)
    setToast(null)
    try {
      const res = await api.listModels()
      setAvailableModels(res.models)
      if (res.models.length === 0) {
        setToast({ type: 'err', text: '该接口未返回模型列表，请手动填写模型名。' })
      } else {
        setToast({ type: 'ok', text: `已获取 ${res.models.length} 个可用模型（高速模型已排在前列），点击下方标签即可填入。` })
      }
    } catch (err: unknown) {
      setToast({ type: 'err', text: err instanceof Error ? err.message : '拉取模型列表失败' })
    } finally {
      setLoadingModels(false)
    }
  }

  const handleTestTTS = async () => {
    await handleSave()
    setTestingTTS(true)
    setTtsResult(null)
    try {
      const blob = await api.testTTS()
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      audio.playbackRate = Number(ttsRate) || 1.0
      audio.onended = () => URL.revokeObjectURL(url)
      await audio.play()
      setTtsResult({ ok: true, text: `发音正常！正在使用 ${ttsVoice}（${ttsRate}x）播放试听句。` })
    } catch (err: unknown) {
      setTtsResult({ ok: false, text: err instanceof Error ? err.message : 'TTS 测试失败' })
    } finally {
      setTestingTTS(false)
    }
  }

  const handleRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!window.confirm('恢复备份将覆盖当前本地数据库中的所有文章、生词与学习记录，确认继续？')) {
      e.target.value = ''
      return
    }
    setRestoring(true)
    setToast(null)
    try {
      const res = await api.restoreBackup(file)
      const summary = Object.entries(res.restored_counts)
        .map(([k, v]) => `${k}: ${v}`)
        .join(' · ')
      setToast({ type: 'ok', text: `数据库恢复成功！已还原：${summary}` })
      const fresh = await api.getSettings()
      setSettings(fresh)
      setBaseUrl(fresh.llm_base_url)
      setApiKeyInput(fresh.llm_api_key_masked)
      setModel(fresh.llm_model)
      setTtsVoice(fresh.tts_voice)
      setTtsRate(fresh.tts_rate)
      setMockMode(fresh.mock_mode)
      setAnalysisStyle(fresh.analysis_style || 'tutor')
      setAutoPrefetch(Boolean(fresh.auto_prefetch))
      refreshStorage()
    } catch (err: unknown) {
      setToast({ type: 'err', text: err instanceof Error ? err.message : '备份恢复失败' })
    } finally {
      setRestoring(false)
      e.target.value = ''
    }
  }

  const handleCleanupAudio = async (olderThanDays: number) => {
    if (
      olderThanDays === 0 &&
      !window.confirm('确认清空全部本地音频缓存？不会影响任何文章、生词和精解笔记，下次播放会自动重新生成。')
    ) {
      return
    }
    setCleaningAudio(true)
    setToast(null)
    try {
      const res = await api.cleanupAudioCache(olderThanDays)
      setStorage((prev) =>
        prev
          ? {
              ...prev,
              audio_file_count: res.audio_file_count,
              audio_total_bytes: res.audio_total_bytes,
              audio_old_count: res.audio_old_count,
              audio_old_bytes: res.audio_old_bytes,
            }
          : prev,
      )
      setToast({
        type: 'ok',
        text:
          res.deleted_count > 0
            ? `已清理 ${res.deleted_count} 个缓存音频，释放 ${formatBytes(res.freed_bytes)} 空间。`
            : olderThanDays > 0
            ? `没有超过 ${olderThanDays} 天未播放的旧音频缓存。`
            : '本地音频缓存已为空。',
      })
    } catch (err: unknown) {
      setToast({ type: 'err', text: err instanceof Error ? err.message : '清理音频缓存失败' })
    } finally {
      setCleaningAudio(false)
    }
  }

  const handleRunAutoBackup = async () => {
    setRunningBackup(true)
    setToast(null)
    try {
      const res = await api.runAutoBackup()
      setStorage((prev) => (prev ? { ...prev, auto_backups: res.auto_backups } : prev))
      setToast({ type: 'ok', text: `已生成最新本地快照：${res.filename}` })
    } catch (err: unknown) {
      setToast({ type: 'err', text: err instanceof Error ? err.message : '生成本地备份快照失败' })
    } finally {
      setRunningBackup(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24" style={{ color: 'var(--text-muted)' }}>
        <Loader2 className="w-5 h-5 animate-spin mr-2" />
        加载设置中…
      </div>
    )
  }

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">设置中心</h1>
        <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
          所有配置与学习记录均保存在本地 SQLite 数据库，无需手动修改任何代码文件。
        </p>
      </div>

      {toast && (
        <div
          className="flex items-center gap-2.5 px-4 py-3 rounded-lg text-sm"
          style={{
            background: toast.type === 'ok' ? 'var(--success-soft)' : 'var(--danger-soft)',
            color: toast.type === 'ok' ? 'var(--success)' : 'var(--danger)',
            border: '1px solid var(--border-color)',
          }}
        >
          {toast.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{toast.text}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* LLM Settings Card */}
        <section
          className="rounded-xl p-6 space-y-5"
          style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold flex items-center gap-2">
                <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                大模型（LLM）接口配置
              </h2>
              <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                兼容所有 OpenAI 格式接口，用于单句深拆、篇章大纲、模拟阅读题、语境查词与输出润色。
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer shrink-0 px-3 py-1.5 rounded-lg" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}>
              <input
                type="checkbox"
                checked={mockMode}
                onChange={(e) => setMockMode(e.target.checked)}
                className="accent-[var(--accent)] w-3.5 h-3.5"
              />
              <span>本地演示模式</span>
            </label>
          </div>

          {mockMode && (
            <div
              className="text-xs px-3.5 py-2.5 rounded-lg leading-relaxed"
              style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }}
            >
              当前已开启「本地演示模式」：即使尚未填写 API Key，系统也会返回高质量结构化示例解析，方便先完整体验精读、大纲、测验与输出教练。配置好真实 API Key 后取消勾选即可切换为实时 AI 解析。
            </div>
          )}

          {/* Quick presets */}
          <div>
            <span className="block text-xs font-medium mb-2" style={{ color: 'var(--text-secondary)' }}>
              快捷接口预设
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {LLM_PRESETS.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className="text-left px-3 py-2 rounded-lg transition-colors cursor-pointer"
                  style={{
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <div className="text-xs font-medium truncate">{p.name}</div>
                  <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {p.note}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                API Base URL
              </label>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="w-full px-3 py-2 rounded-lg text-sm font-mono-ui outline-none"
                style={{
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  API Key {settings?.has_api_key ? '（已安全脱敏存储）' : '（选填）'}
                </label>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKeyInput}
                    onFocus={() => {
                      if (apiKeyInput.includes('••••')) setApiKeyInput('')
                    }}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder="sk-...（输入新密钥可覆盖）"
                    className="w-full pl-3 pr-9 py-2 rounded-lg text-sm font-mono-ui outline-none"
                    style={{
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                    aria-label="切换密钥可见性"
                  >
                    {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Model Name
                  </label>
                  <button
                    type="button"
                    onClick={handleFetchModels}
                    disabled={loadingModels}
                    className="text-[11px] font-medium cursor-pointer hover:underline disabled:opacity-50"
                    style={{ color: 'var(--accent)' }}
                  >
                    {loadingModels ? '拉取中…' : '获取可用模型'}
                  </button>
                </div>
                <input
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="gpt-4o-mini / deepseek-chat / gemini-2.5-flash"
                  className="w-full px-3 py-2 rounded-lg text-sm font-mono-ui outline-none"
                  style={{
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-color)',
                    color: 'var(--text-primary)',
                  }}
                />
                {availableModels.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2 max-h-28 overflow-y-auto">
                    {availableModels.slice(0, 18).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setModel(m)}
                        className="px-2 py-0.5 rounded text-[11px] font-mono-ui cursor-pointer transition-colors"
                        style={{
                          background: model === m ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                          color: model === m ? 'var(--accent)' : 'var(--text-secondary)',
                          border: `1px solid ${model === m ? 'var(--accent)' : 'var(--border-color)'}`,
                        }}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* V2 AI Analysis Depth Style */}
          <div className="space-y-3">
            <div>
              <span className="block text-xs font-medium mb-2" style={{ color: 'var(--text-secondary)' }}>
                AI 单句精解模式（也可在阅读页顶部随时一键切换）
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {[
                  {
                    id: 'fast' as AnalysisStyle,
                    title: '轻量速读（极速省流）',
                    desc: '仅保留意译、极简主干、彩色句法、核心语法与关键词块；耗时约 2–3 秒，token 省一半以上，遇到难句可单句一键升级深拆',
                  },
                  {
                    id: 'tutor' as AnalysisStyle,
                    title: '保姆级名师精讲',
                    desc: '完整 8 板块：大白话剥离骨架、讲透指代/熟词僻义、精听断句连读与日常口语仿写，弱基础友好',
                  },
                  {
                    id: 'exam' as AnalysisStyle,
                    title: '四六级 / 考研冲刺',
                    desc: '完整 8 板块：强化长难句真题拆解套路、非谓语/倒装/虚拟考点剖析与高分书面作文句型迁移',
                  },
                ].map((opt) => {
                  const active = analysisStyle === opt.id
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAnalysisStyle(opt.id)}
                      className="text-left p-3 rounded-xl transition-colors cursor-pointer"
                      style={{
                        background: active ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                        border: `1px solid ${active ? 'var(--accent)' : 'var(--border-color)'}`,
                      }}
                    >
                      <div className="text-xs font-semibold" style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}>
                        {opt.title}
                      </div>
                      <div className="text-[11px] mt-1 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {opt.desc}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            <label
              className="flex items-start gap-2.5 p-3 rounded-xl cursor-pointer"
              style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
            >
              <input
                type="checkbox"
                checked={autoPrefetch}
                onChange={(e) => setAutoPrefetch(e.target.checked)}
                className="accent-[var(--accent)] w-4 h-4 mt-0.5 shrink-0"
              />
              <div>
                <div className="text-xs font-medium">自动后台预加载接下来 2 句</div>
                <div className="text-[11px] mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  开启后，阅读当前句精解时会自动在后台提前缓存后 2 句，点击下一句零等待；关闭时严格按你点击才解析，绝不产生多余 token 消耗。
                </div>
              </div>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleTestLLM}
              disabled={testingLLM}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              {testingLLM ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              测试 LLM 连接
            </button>
            {llmResult && (
              <span
                className="text-xs"
                style={{ color: llmResult.ok ? 'var(--success)' : 'var(--danger)' }}
              >
                {llmResult.text}
              </span>
            )}
          </div>
        </section>

        {/* TTS Settings Card */}
        <section
          className="rounded-xl p-6 space-y-5"
          style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
        >
          <div>
            <h2 className="text-base font-semibold flex items-center gap-2">
              <Volume2 className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              语音合成（edge-tts）默认偏好
            </h2>
            <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
              免费调用微软神经网络母语发音，生成后的音频自动缓存在本地 audio_cache 文件夹，断网可重复精听。
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                默认母语音色
              </label>
              <select
                value={ttsVoice}
                onChange={(e) => setTtsVoice(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-sm outline-none"
                style={{
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              >
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                默认朗读语速
              </label>
              <div className="flex items-center gap-1.5 flex-wrap">
                {RATE_OPTIONS.map((rate) => {
                  const active = ttsRate === rate
                  return (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setTtsRate(rate)}
                      className="px-2.5 py-1.5 rounded-md text-xs font-mono-ui cursor-pointer transition-colors"
                      style={{
                        background: active ? 'var(--accent)' : 'var(--bg-elevated)',
                        color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      {rate}x
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleTestTTS}
              disabled={testingTTS}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              {testingTTS ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              测试 TTS 发音
            </button>
            {ttsResult && (
              <span
                className="text-xs"
                style={{ color: ttsResult.ok ? 'var(--success)' : 'var(--danger)' }}
              >
                {ttsResult.text}
              </span>
            )}
          </div>
        </section>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-50"
            style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            保存全部配置
          </button>
        </div>
      </form>

      {/* Local Audio Cache & Rolling Auto-Backup Management */}
      <section
        className="rounded-xl p-6 space-y-5"
        style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
      >
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <HardDrive className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            本地存储与音频缓存清理
          </h2>
          <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
            音频缓存仅保存朗读 MP3 文件，清理后不影响任何文章、划线批注、AI 精解或生词本；下次播放会自动重新合成。
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div
            className="rounded-lg p-3.5 space-y-1"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
          >
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              当前音频缓存占用
            </div>
            <div className="text-lg font-semibold font-mono-ui">
              {storage ? formatBytes(storage.audio_total_bytes) : '—'}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              共 {storage?.audio_file_count ?? 0} 个 MP3 文件
            </div>
          </div>

          <div
            className="rounded-lg p-3.5 space-y-1"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
          >
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              30 天前未播放音频
            </div>
            <div className="text-lg font-semibold font-mono-ui">
              {storage ? formatBytes(storage.audio_old_bytes) : '—'}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {storage?.audio_old_count ?? 0} 个可安全回收
            </div>
          </div>

          <div
            className="rounded-lg p-3.5 space-y-1"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
          >
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              本地数据库体积
            </div>
            <div className="text-lg font-semibold font-mono-ui">
              {storage ? formatBytes(storage.db_size_bytes) : '—'}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              readflow.db（SQLite）
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={cleaningAudio || !storage || storage.audio_old_count === 0}
            onClick={() => handleCleanupAudio(30)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-45"
            style={{
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            {cleaningAudio ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            一键清理 30 天前未播放音频
          </button>

          <button
            type="button"
            disabled={cleaningAudio || !storage || storage.audio_file_count === 0}
            onClick={() => handleCleanupAudio(0)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-45"
            style={{
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-color)',
              color: 'var(--text-secondary)',
            }}
          >
            清空全部音频缓存
          </button>
        </div>
      </section>

      {/* Local Data Backup & Restore */}
      <section
        className="rounded-xl p-6 space-y-4"
        style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold flex items-center gap-2">
              <DatabaseBackup className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              本地数据安全：自动滚动备份与恢复
            </h2>
            <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
              每天首次启动会自动在本地 <code className="font-mono-ui">data/backups/</code> 留存一份整库 JSON 快照（自动保留最近 7 天），防误删更安心。
            </p>
          </div>
          <button
            type="button"
            disabled={runningBackup}
            onClick={handleRunAutoBackup}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            {runningBackup ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            立即更新今日快照
          </button>
        </div>

        {storage && storage.auto_backups.length > 0 && (
          <div
            className="rounded-lg p-3 space-y-2"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
          >
            <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
              最近自动滚动备份（{storage.auto_backups.length} / 7 份）
            </div>
            <div className="space-y-1.5">
              {storage.auto_backups.map((bk) => (
                <div
                  key={bk.filename}
                  className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-md"
                  style={{ background: 'var(--bg-surface)' }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono-ui truncate">{bk.filename}</span>
                    <span className="text-[11px] font-mono-ui shrink-0" style={{ color: 'var(--text-muted)' }}>
                      {formatBytes(bk.size_bytes)}
                    </span>
                  </div>
                  <a
                    href={api.autoBackupDownloadUrl(bk.filename)}
                    download
                    className="inline-flex items-center gap-1 text-[11px] font-medium hover:underline shrink-0"
                    style={{ color: 'var(--accent)' }}
                  >
                    <Download className="w-3 h-3" />
                    下载
                  </a>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <a
            href={api.backupUrl}
            download
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium"
            style={{
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <Download className="w-3.5 h-3.5" />
            手动导出整库 JSON 备份
          </a>

          <input
            ref={restoreInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleRestore}
            className="hidden"
          />
          <button
            type="button"
            disabled={restoring}
            onClick={() => restoreInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
            style={{
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            {restoring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            从 JSON 恢复备份
          </button>
        </div>
      </section>
    </div>
  )
}
