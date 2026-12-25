import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  BookOpen,
  Clock,
  Flame,
  GraduationCap,
  Loader2,
  Plus,
  Sparkles,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api } from '../lib/api'
import type { DashboardAnalytics } from '../types'

function getHeatmapCellColor(score: number): string {
  if (score <= 0) return 'var(--bg-subtle)'
  if (score < 12) return 'color-mix(in srgb, var(--accent) 26%, var(--bg-subtle))'
  if (score < 30) return 'color-mix(in srgb, var(--accent) 52%, var(--bg-subtle))'
  if (score < 60) return 'color-mix(in srgb, var(--accent) 78%, var(--bg-subtle))'
  return 'var(--accent)'
}

export function DashboardPage() {
  const navigate = useNavigate()
  const [data, setData] = useState<DashboardAnalytics | null>(null)
  const [loading, setLoading] = useState(true)
  const [hoveredDay, setHoveredDay] = useState<DashboardAnalytics['heatmap'][number] | null>(null)

  useEffect(() => {
    api
      .getDashboardAnalytics()
      .then(setData)
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [])

  if (loading || !data) {
    return (
      <div className="flex items-center justify-center py-28" style={{ color: 'var(--text-muted)' }}>
        <Loader2 className="w-5 h-5 animate-spin mr-2" />
        加载成长看板…
      </div>
    )
  }

  // Group 90-day heatmap into columns of 7 days (GitHub-style weeks)
  const weeks: DashboardAnalytics['heatmap'][] = []
  for (let i = 0; i < data.heatmap.length; i += 7) {
    weeks.push(data.heatmap.slice(i, i + 7))
  }

  return (
    <div className="space-y-8">
      {/* Top Actionable Welcome Band */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Today's Review CTA */}
        <div
          className="lg:col-span-7 rounded-2xl p-6 flex flex-col justify-between gap-5"
          style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
        >
          <div className="space-y-2">
            <div className="text-xs font-medium uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              ReadFlow · 单线程英语精读工作台
            </div>
            <h1 className="text-2xl sm:text-[26px] font-semibold tracking-tight leading-snug">
              慢读一篇真实外刊，远胜刷完一百条碎片信息。
            </h1>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {data.due_vocab_count > 0
                ? `今日有 ${data.due_vocab_count} 个到期生词等待语境巩固，建议先花 3 分钟清空记忆卡片，再沉浸精读。`
                : '今日到期生词已清空，状态极佳！挑一篇难度适中的外刊进入心流精读吧。'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/vocab?mode=review')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium cursor-pointer"
              style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              <Sparkles className="w-4 h-4" />
              {data.due_vocab_count > 0
                ? `立即开始今日复习 (${data.due_vocab_count})`
                : '进入生词复习模式'}
            </button>

            <button
              type="button"
              onClick={() => navigate('/library')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-medium cursor-pointer"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Plus className="w-4 h-4" />
              导入外刊 / 刷 RSS
            </button>
          </div>
        </div>

        {/* Right: Quick Continue Reading Card */}
        <div
          className="lg:col-span-5 rounded-2xl p-6 flex flex-col justify-between gap-4"
          style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
        >
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            继续精读
          </div>
          {data.recent_article ? (
            <>
              <div className="space-y-2">
                <div className="text-xs font-medium" style={{ color: 'var(--accent)' }}>
                  {data.recent_article.source_name} · {data.recent_article.word_count} 词
                </div>
                <h2 className="font-serif-reading text-lg font-bold leading-snug line-clamp-2">
                  {data.recent_article.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => navigate(`/read/${data.recent_article!.id}`)}
                className="inline-flex items-center justify-between w-full px-4 py-2.5 rounded-xl text-xs font-medium cursor-pointer transition-colors"
                style={{
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <span>打开沉浸式精读工作台</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </>
          ) : (
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
              书库暂无文章，点击左侧「导入外刊」开始你的第一篇精读。
            </div>
          )}
        </div>
      </section>

      {/* 4 Core KPI Metric Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: '连续学习天数',
            value: `${data.streak_days} 天`,
            sub: '每天拆 1 句或复习 1 词即点亮',
            icon: Flame,
          },
          {
            label: '累计精读与词数',
            value: `${data.finished_articles} / ${data.total_articles} 篇`,
            sub: `累计精读 ${data.total_words_read.toLocaleString()} 词`,
            icon: BookOpen,
          },
          {
            label: '累计专注时长',
            value: `${data.total_focus_minutes} 分钟`,
            sub: `已深度拆解 ${data.total_sentences_analyzed} 个长难句`,
            icon: Clock,
          },
          {
            label: '生词本掌握率',
            value: `${data.vocab_mastery_rate}%`,
            sub: `已掌握 ${data.vocab_mastered} / 共 ${data.vocab_total} 词`,
            icon: GraduationCap,
          },
        ].map(({ label, value, sub, icon: Icon }) => (
          <div
            key={label}
            className="rounded-xl p-5 space-y-2"
            style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                {label}
              </span>
              <Icon className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            </div>
            <div className="text-2xl font-semibold tracking-tight font-mono-ui">{value}</div>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {sub}
            </div>
          </div>
        ))}
      </section>

      {/* GitHub-Style 90-Day Activity Heatmap & 14-Day Recharts Trend */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* 90-Day Heatmap */}
        <div
          className="lg:col-span-6 rounded-2xl p-6 space-y-4"
          style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">近 90 天每日学习活跃热力图</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                综合记录专注分钟、拆句数量与生词复习强度
              </p>
            </div>
            <div className="flex items-center gap-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
              <span>浅</span>
              {[0, 8, 20, 45, 70].map((v) => (
                <span
                  key={v}
                  className="w-2.5 h-2.5 rounded-[2px]"
                  style={{ background: getHeatmapCellColor(v) }}
                />
              ))}
              <span>深</span>
            </div>
          </div>

          <div className="overflow-x-auto pb-1">
            <div className="inline-flex gap-1.5">
              {weeks.map((week, wIdx) => (
                <div key={wIdx} className="flex flex-col gap-1.5">
                  {week.map((day) => (
                    <div
                      key={day.date}
                      onMouseEnter={() => setHoveredDay(day)}
                      onMouseLeave={() => setHoveredDay(null)}
                      className="w-4 h-4 rounded-[3px] transition-transform hover:scale-115 cursor-default"
                      style={{
                        background: getHeatmapCellColor(day.score),
                        border: '1px solid var(--border-color)',
                      }}
                      title={`${day.date}：专注 ${day.focus_minutes} 分钟 · 拆句 ${day.sentences_analyzed} · 复习 ${day.vocab_reviewed}`}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>

          <div
            className="text-xs px-3 py-2 rounded-lg min-h-[34px] flex items-center"
            style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
          >
            {hoveredDay ? (
              <span>
                <strong className="font-mono-ui">{hoveredDay.date}</strong>：专注{' '}
                {hoveredDay.focus_minutes} 分钟 · 精解 {hoveredDay.sentences_analyzed} 句 · 复习{' '}
                {hoveredDay.vocab_reviewed} 词 · 读完 {hoveredDay.words_read} 词
              </span>
            ) : (
              <span style={{ color: 'var(--text-muted)' }}>悬停上方任意日期方块，查看当日详细学习记录。</span>
            )}
          </div>
        </div>

        {/* 14-Day Recharts Trend */}
        <div
          className="lg:col-span-6 rounded-2xl p-6 space-y-4"
          style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
        >
          <div>
            <h2 className="text-sm font-semibold">近 14 天专注与精读成长曲线</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              专注时长（分钟）与每日生词复习量变化趋势
            </p>
          </div>

          <div className="h-[195px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.trend} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="focusFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--accent)" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="var(--accent)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-strong)',
                    borderRadius: 10,
                    fontSize: 12,
                    color: 'var(--text-primary)',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="focus_minutes"
                  name="专注分钟"
                  stroke="var(--accent)"
                  strokeWidth={2}
                  fill="url(#focusFill)"
                />
                <Area
                  type="monotone"
                  dataKey="vocab_reviewed"
                  name="复习生词"
                  stroke="#c0802e"
                  strokeWidth={1.8}
                  fill="transparent"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>
    </div>
  )
}
