import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  FileUp,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Rss,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '../lib/api'
import type { ArticleStatus, ArticleSummary, DifficultyLevel, RssEntry, RssFeed } from '../types'

const DIFFICULTY_META: Record<DifficultyLevel, { label: string; bg: string; color: string }> = {
  beginner: { label: '入门', bg: 'var(--success-soft)', color: 'var(--success)' },
  intermediate: { label: '进阶', bg: 'var(--accent-soft)', color: 'var(--accent)' },
  challenge: { label: '挑战', bg: 'var(--warn-soft)', color: 'var(--warn)' },
}

const STATUS_META: Record<ArticleStatus, string> = {
  unread: '未读',
  reading: '精读中',
  finished: '已读完',
}

const DIFFICULTY_ORDER: Record<DifficultyLevel, number> = {
  beginner: 0,
  intermediate: 1,
  challenge: 2,
}

function formatFeedDate(raw: string): string {
  if (!raw) return ''
  const d = new Date(raw)
  if (!Number.isNaN(d.getTime())) {
    const yyyy = d.getFullYear()
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    const dd = String(d.getDate()).padStart(2, '0')
    return `${yyyy}-${mm}-${dd}`
  }
  return raw.slice(0, 16)
}

export function LibraryPage() {
  const navigate = useNavigate()
  const [activeView, setActiveView] = useState<'library' | 'feeds'>('library')

  // Library state
  const [articles, setArticles] = useState<ArticleSummary[]>([])
  const [sources, setSources] = useState<string[]>([])
  const [loadingArticles, setLoadingArticles] = useState(true)
  const [filterStatus, setFilterStatus] = useState<string>('')
  const [filterDifficulty, setFilterDifficulty] = useState<string>('')
  const [filterSource, setFilterSource] = useState<string>('')
  const [filterFav, setFilterFav] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  // Import modal state
  const [showImport, setShowImport] = useState(false)
  const [importTab, setImportTab] = useState<'url' | 'text' | 'file'>('url')
  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState('')
  const [urlInput, setUrlInput] = useState('')
  const [urlSource, setUrlSource] = useState('')
  const [textTitle, setTextTitle] = useState('')
  const [textSource, setTextSource] = useState('手动粘贴')
  const [textContent, setTextContent] = useState('')
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [fileTitle, setFileTitle] = useState('')

  // RSS Feed Hub state
  const [feeds, setFeeds] = useState<RssFeed[]>([])
  const [entries, setEntries] = useState<RssEntry[]>([])
  const [selectedFeedId, setSelectedFeedId] = useState<number | 'all'>('all')
  const [refreshingFeeds, setRefreshingFeeds] = useState(false)
  const [profilingRemaining, setProfilingRemaining] = useState(0)
  const [rssDifficultyFilter, setRssDifficultyFilter] = useState<'' | DifficultyLevel>('')
  const [rssLengthFilter, setRssLengthFilter] = useState<'all' | 'short' | 'medium' | 'long'>('all')
  const [rssSort, setRssSort] = useState<'default' | 'easy_first' | 'short_first' | 'long_first'>('default')
  const [feedNotice, setFeedNotice] = useState('')
  const [importingEntryUrl, setImportingEntryUrl] = useState<string | null>(null)
  const [newFeedName, setNewFeedName] = useState('')
  const [newFeedUrl, setNewFeedUrl] = useState('')
  const [newFeedCategory, setNewFeedCategory] = useState('综合外刊')
  const [showAddFeed, setShowAddFeed] = useState(false)
  const profileRunIdRef = useRef(0)

  const loadArticles = useCallback(async () => {
    setLoadingArticles(true)
    try {
      const res = await api.listArticles({
        status: filterStatus || undefined,
        difficulty: filterDifficulty || undefined,
        source: filterSource || undefined,
        favorite: filterFav || undefined,
        q: searchQuery.trim() || undefined,
      })
      setArticles(res.articles)
      setSources(res.sources)
    } catch (err) {
      console.error(err)
    } finally {
      setLoadingArticles(false)
    }
  }, [filterStatus, filterDifficulty, filterSource, filterFav, searchQuery])

  const loadFeeds = useCallback(async () => {
    try {
      const res = await api.listFeeds()
      setFeeds(res.feeds)
    } catch (err) {
      console.error(err)
    }
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      loadArticles()
    }, 150)
    return () => clearTimeout(timer)
  }, [loadArticles])

  useEffect(() => {
    loadFeeds()
  }, [loadFeeds])

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setImportError('')
    setImporting(true)
    try {
      let created: ArticleSummary
      if (importTab === 'url') {
        const res = await api.importUrl({
          url: urlInput.trim(),
          source_name: urlSource.trim() || undefined,
        })
        created = res.article
      } else if (importTab === 'text') {
        const res = await api.importText({
          title: textTitle.trim(),
          content: textContent.trim(),
          source_name: textSource.trim() || '手动粘贴',
        })
        created = res.article
      } else {
        if (!uploadFile) throw new Error('请选择一个 .txt 或 .md 文件')
        const res = await api.importFile(uploadFile, fileTitle.trim() || undefined, '本地文档')
        created = res.article
      }
      setShowImport(false)
      setUrlInput('')
      setUrlSource('')
      setTextTitle('')
      setTextContent('')
      setUploadFile(null)
      setFileTitle('')
      navigate(`/read/${created.id}`)
    } catch (err: unknown) {
      setImportError(err instanceof Error ? err.message : '导入失败')
    } finally {
      setImporting(false)
    }
  }

  const handleToggleFavorite = async (e: React.MouseEvent, article: ArticleSummary) => {
    e.stopPropagation()
    try {
      const res = await api.updateArticle(article.id, { is_favorite: !article.is_favorite })
      setArticles((prev) => prev.map((a) => (a.id === article.id ? res.article : a)))
    } catch (err) {
      console.error(err)
    }
  }

  const handleDeleteArticle = async (e: React.MouseEvent, id: number) => {
    e.stopPropagation()
    if (!window.confirm('确认删除这篇文章及其关联批注与句子解析？')) return
    try {
      await api.deleteArticle(id)
      setArticles((prev) => prev.filter((a) => a.id !== id))
    } catch (err) {
      console.error(err)
    }
  }

  const enrichPendingEntries = useCallback(async (fetched: RssEntry[], runId: number) => {
    const pending = fetched.filter((e) => e.profile_source === 'pending')
    if (pending.length === 0) {
      setProfilingRemaining(0)
      return
    }
    setProfilingRemaining(pending.length)
    let left = pending.length

    for (let i = 0; i < pending.length; i += 6) {
      if (profileRunIdRef.current !== runId) return
      const batch = pending.slice(i, i + 6)
      try {
        const res = await api.profileFeedEntries(
          batch.map((item) => ({
            url: item.url,
            title: item.title,
            summary: item.summary,
            source_name: item.source_name,
          })),
        )
        if (profileRunIdRef.current !== runId) return
        setEntries((prev) =>
          prev.map((entry) => {
            const prof = res.profiles[entry.url]
            return prof ? { ...entry, ...prof } : entry
          }),
        )
      } catch {
        // Ignore transient batch errors and keep remaining items responsive
      }
      left = Math.max(0, left - batch.length)
      if (profileRunIdRef.current === runId) {
        setProfilingRemaining(left)
      }
    }
  }, [])

  const handleRefreshFeeds = async (feedId?: number) => {
    const runId = ++profileRunIdRef.current
    setRefreshingFeeds(true)
    setProfilingRemaining(0)
    setFeedNotice('')
    try {
      let fetchedEntries: RssEntry[] = []
      if (feedId) {
        const res = await api.refreshFeed(feedId)
        fetchedEntries = res.entries
        setEntries(fetchedEntries)
        setSelectedFeedId(feedId)
        setFeedNotice(`已拉取「${res.feed_name}」最新 ${fetchedEntries.length} 篇文章`)
      } else {
        const res = await api.refreshAllFeeds()
        fetchedEntries = res.entries
        setEntries(fetchedEntries)
        setSelectedFeedId('all')
        const errHint = res.errors.length > 0 ? `（${res.errors.length} 个源暂不可达）` : ''
        setFeedNotice(`已刷新全部订阅，共获取 ${fetchedEntries.length} 篇外刊文章${errHint}`)
      }
      loadFeeds()
      // Progressively compute exact word count & difficulty for summary-only feeds
      enrichPendingEntries(fetchedEntries, runId)
    } catch (err: unknown) {
      setFeedNotice(err instanceof Error ? err.message : '刷新失败')
    } finally {
      setRefreshingFeeds(false)
    }
  }

  const displayedEntries = useMemo(() => {
    const filtered = entries.filter((entry) => {
      if (rssDifficultyFilter && entry.difficulty_level !== rssDifficultyFilter) {
        return false
      }
      if (rssLengthFilter !== 'all') {
        const wc = entry.word_count
        if (typeof wc !== 'number') return false
        if (rssLengthFilter === 'short' && wc >= 500) return false
        if (rssLengthFilter === 'medium' && (wc < 500 || wc > 1000)) return false
        if (rssLengthFilter === 'long' && wc <= 1000) return false
      }
      return true
    })

    if (rssSort === 'default') return filtered

    const copy = [...filtered]
    copy.sort((a, b) => {
      if (rssSort === 'easy_first') {
        const ra = a.unknown_ratio ?? (a.difficulty_level ? DIFFICULTY_ORDER[a.difficulty_level] : 99)
        const rb = b.unknown_ratio ?? (b.difficulty_level ? DIFFICULTY_ORDER[b.difficulty_level] : 99)
        return ra - rb
      }
      const wa = typeof a.word_count === 'number' ? a.word_count : rssSort === 'short_first' ? 999999 : -1
      const wb = typeof b.word_count === 'number' ? b.word_count : rssSort === 'short_first' ? 999999 : -1
      return rssSort === 'short_first' ? wa - wb : wb - wa
    })
    return copy
  }, [entries, rssDifficultyFilter, rssLengthFilter, rssSort])

  const handleAddFeed = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newFeedName.trim() || !newFeedUrl.trim()) return
    try {
      await api.createFeed({
        name: newFeedName.trim(),
        url: newFeedUrl.trim(),
        category: newFeedCategory.trim() || '综合外刊',
      })
      setNewFeedName('')
      setNewFeedUrl('')
      setShowAddFeed(false)
      loadFeeds()
    } catch (err: unknown) {
      setFeedNotice(err instanceof Error ? err.message : '添加失败')
    }
  }

  const handleDeleteFeed = async (id: number) => {
    if (!window.confirm('确认移除这个 RSS 订阅源？')) return
    try {
      await api.deleteFeed(id)
      loadFeeds()
    } catch (err) {
      console.error(err)
    }
  }

  const handleImportEntry = async (entry: RssEntry) => {
    setImportingEntryUrl(entry.url)
    try {
      const res = await api.importFeedEntry({
        title: entry.title,
        url: entry.url,
        source_name: entry.source_name,
        summary: entry.summary,
      })
      navigate(`/read/${res.article.id}`)
    } catch (err: unknown) {
      setFeedNotice(err instanceof Error ? err.message : '导入文章失败')
    } finally {
      setImportingEntryUrl(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">外刊书库与订阅中心</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
            自动完成 i+1 难度画像与精准分句，支持网页抓取、纯文本粘贴、本地文件及 RSS 订阅。
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <div
            className="inline-flex p-0.5 rounded-lg"
            style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border-color)' }}
          >
            <button
              type="button"
              onClick={() => setActiveView('library')}
              className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors"
              style={{
                background: activeView === 'library' ? 'var(--bg-elevated)' : 'transparent',
                color: activeView === 'library' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              我的书库 ({articles.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveView('feeds')}
              className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors inline-flex items-center gap-1"
              style={{
                background: activeView === 'feeds' ? 'var(--bg-elevated)' : 'transparent',
                color: activeView === 'feeds' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <Rss className="w-3.5 h-3.5" />
              RSS 订阅中心
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setImportError('')
              setShowImport(true)
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer"
            style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            <Plus className="w-4 h-4" />
            导入文章
          </button>
        </div>
      </div>

      {/* View 1: Article Library */}
      {activeView === 'library' && (
        <div className="space-y-5">
          {/* Filter Bar */}
          <div
            className="flex flex-wrap items-center gap-2.5 p-3 rounded-xl"
            style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
          >
            <div className="relative flex-1 min-w-[200px]">
              <Search
                className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索文章标题、正文关键词或来源…"
                className="w-full pl-9 pr-3 py-1.5 rounded-lg text-sm outline-none"
                style={{
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg text-xs outline-none"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="">全部状态</option>
              <option value="unread">未读</option>
              <option value="reading">精读中</option>
              <option value="finished">已读完</option>
            </select>

            <select
              value={filterDifficulty}
              onChange={(e) => setFilterDifficulty(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg text-xs outline-none"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="">全部难度</option>
              <option value="beginner">入门 (&lt;10% 生词)</option>
              <option value="intermediate">进阶 (10%–20%)</option>
              <option value="challenge">挑战 (&gt;20%)</option>
            </select>

            <select
              value={filterSource}
              onChange={(e) => setFilterSource(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg text-xs outline-none max-w-[160px]"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="">全部来源</option>
              {sources.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setFilterFav((f) => !f)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
              style={{
                background: filterFav ? 'var(--warn-soft)' : 'var(--bg-elevated)',
                color: filterFav ? 'var(--warn)' : 'var(--text-secondary)',
                border: '1px solid var(--border-color)',
              }}
            >
              <Star className={`w-3.5 h-3.5 ${filterFav ? 'fill-current' : ''}`} />
              收藏夹
            </button>
          </div>

          {/* Article List */}
          {loadingArticles ? (
            <div className="flex items-center justify-center py-20" style={{ color: 'var(--text-muted)' }}>
              <Loader2 className="w-5 h-5 animate-spin mr-2" />
              正在加载文章…
            </div>
          ) : articles.length === 0 ? (
            <div
              className="text-center py-20 rounded-xl space-y-3"
              style={{ background: 'var(--bg-surface)', border: '1px dashed var(--border-strong)' }}
            >
              <BookOpen className="w-8 h-8 mx-auto" style={{ color: 'var(--text-muted)' }} />
              <p className="text-sm font-medium">没有符合条件的文章</p>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                点击右上角「导入文章」粘贴外刊网址/英文正文，或前往「RSS 订阅中心」一键抓取。
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {articles.map((article) => {
                const diff = DIFFICULTY_META[article.difficulty_level] || DIFFICULTY_META.intermediate
                return (
                  <article
                    key={article.id}
                    onClick={() => navigate(`/read/${article.id}`)}
                    className="group rounded-xl p-5 flex flex-col justify-between gap-4 transition-all cursor-pointer hover:translate-y-[-1px]"
                    style={{
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="text-[11px] font-medium px-2 py-0.5 rounded-md truncate"
                            style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                          >
                            {article.source_name}
                          </span>
                          <span
                            className="text-[11px] font-medium px-2 py-0.5 rounded-md shrink-0"
                            style={{ background: diff.bg, color: diff.color }}
                          >
                            {diff.label} · 生词率 {Math.round(article.unknown_ratio * 100)}%
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => handleToggleFavorite(e, article)}
                            className="p-1.5 rounded-md transition-colors cursor-pointer"
                            style={{
                              color: article.is_favorite ? 'var(--warn)' : 'var(--text-muted)',
                            }}
                            title={article.is_favorite ? '取消收藏' : '加入收藏'}
                          >
                            <Star className={`w-4 h-4 ${article.is_favorite ? 'fill-current' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteArticle(e, article.id)}
                            className="p-1.5 rounded-md opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                            title="删除文章"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <h2 className="font-serif-reading text-[17px] font-bold leading-snug line-clamp-2 group-hover:underline decoration-1 underline-offset-4">
                        {article.title}
                      </h2>

                      {/* V2 Intensive Reading Sentence Progress Bar */}
                      {article.total_sentence_count > 0 && (
                        <div className="space-y-1 pt-1">
                          <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            <span>
                              精读拆句进度：{article.analyzed_sentence_count} / {article.total_sentence_count} 句
                            </span>
                            {article.last_read_at && (
                              <span>最近阅读 {article.last_read_at.slice(5, 16).replace('T', ' ')}</span>
                            )}
                          </div>
                          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--bg-subtle)' }}>
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${Math.min(
                                  100,
                                  Math.round(
                                    (article.analyzed_sentence_count / article.total_sentence_count) * 100,
                                  ),
                                )}%`,
                                background: 'var(--accent)',
                              }}
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div
                      className="flex items-center justify-between pt-3 text-xs"
                      style={{
                        borderTop: '1px solid var(--border-color)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <div className="flex items-center gap-3">
                        <span>{article.word_count} 词</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />约 {article.estimated_minutes} 分钟精读
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <span
                          className="px-2 py-0.5 rounded text-[11px] font-medium"
                          style={{
                            background:
                              article.status === 'finished'
                                ? 'var(--success-soft)'
                                : article.status === 'reading'
                                ? 'var(--accent-soft)'
                                : 'var(--bg-subtle)',
                            color:
                              article.status === 'finished'
                                ? 'var(--success)'
                                : article.status === 'reading'
                                ? 'var(--accent)'
                                : 'var(--text-secondary)',
                          }}
                        >
                          {STATUS_META[article.status]}
                        </span>
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* View 2: RSS Feed Hub */}
      {activeView === 'feeds' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Feed List */}
          <aside className="lg:col-span-4 space-y-4">
            <div
              className="rounded-xl p-4 space-y-3"
              style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">已订阅外刊源 ({feeds.length})</h2>
                <button
                  type="button"
                  onClick={() => setShowAddFeed((s) => !s)}
                  className="text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  添加源
                </button>
              </div>

              {showAddFeed && (
                <form
                  onSubmit={handleAddFeed}
                  className="p-3 rounded-lg space-y-2.5"
                  style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
                >
                  <input
                    type="text"
                    required
                    value={newFeedName}
                    onChange={(e) => setNewFeedName(e.target.value)}
                    placeholder="订阅源名称（如 The Guardian）"
                    className="w-full px-2.5 py-1.5 rounded text-xs outline-none"
                    style={{
                      background: 'var(--bg-page)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <input
                    type="url"
                    required
                    value={newFeedUrl}
                    onChange={(e) => setNewFeedUrl(e.target.value)}
                    placeholder="https://.../rss.xml"
                    className="w-full px-2.5 py-1.5 rounded text-xs font-mono-ui outline-none"
                    style={{
                      background: 'var(--bg-page)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={newFeedCategory}
                      onChange={(e) => setNewFeedCategory(e.target.value)}
                      placeholder="分类"
                      className="flex-1 px-2.5 py-1.5 rounded text-xs outline-none"
                      style={{
                        background: 'var(--bg-page)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded text-xs font-medium cursor-pointer"
                      style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
                    >
                      保存
                    </button>
                  </div>
                </form>
              )}

              <button
                type="button"
                disabled={refreshingFeeds}
                onClick={() => handleRefreshFeeds()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
                style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingFeeds ? 'animate-spin' : ''}`} />
                {refreshingFeeds ? '正在拉取最新外刊…' : '刷新全部订阅'}
              </button>

              <div className="space-y-1.5">
                {feeds.map((feed) => (
                  <div
                    key={feed.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg transition-colors"
                    style={{
                      background: selectedFeedId === feed.id ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => handleRefreshFeeds(feed.id)}
                      className="text-left flex-1 min-w-0 cursor-pointer"
                    >
                      <div className="text-xs font-medium truncate">{feed.name}</div>
                      <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                        {feed.category}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteFeed(feed.id)}
                      className="p-1 rounded cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                      title="删除订阅源"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </aside>

          {/* Right Entries */}
          <div className="lg:col-span-8 space-y-4">
            {feedNotice && (
              <div
                className="px-4 py-2.5 rounded-lg text-xs flex flex-wrap items-center justify-between gap-2"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)', color: 'var(--text-secondary)' }}
              >
                <span>{feedNotice}</span>
                {profilingRemaining > 0 && (
                  <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--accent)' }}>
                    <Loader2 className="w-3 h-3 animate-spin" />
                    正在测算剩余 {profilingRemaining} 篇词数与难度…
                  </span>
                )}
              </div>
            )}

            {entries.length > 0 && (
              <div
                className="rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: '' as const, label: '全部难度' },
                    { id: 'beginner' as const, label: '入门' },
                    { id: 'intermediate' as const, label: '进阶' },
                    { id: 'challenge' as const, label: '挑战' },
                  ].map((opt) => {
                    const active = rssDifficultyFilter === opt.id
                    return (
                      <button
                        key={opt.id || 'all'}
                        type="button"
                        onClick={() => setRssDifficultyFilter(opt.id)}
                        className="px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors"
                        style={{
                          background: active ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                          color: active ? 'var(--accent)' : 'var(--text-secondary)',
                          border: `1px solid ${active ? 'var(--accent)' : 'var(--border-color)'}`,
                        }}
                      >
                        {opt.label}
                      </button>
                    )
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={rssLengthFilter}
                    onChange={(e) => setRssLengthFilter(e.target.value as typeof rssLengthFilter)}
                    className="px-2.5 py-1 rounded-md text-xs outline-none cursor-pointer"
                    style={{
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="all">不限篇幅</option>
                    <option value="short">短篇（&lt;500 词）</option>
                    <option value="medium">中篇（500–1000 词）</option>
                    <option value="long">长篇（&gt;1000 词）</option>
                  </select>

                  <select
                    value={rssSort}
                    onChange={(e) => setRssSort(e.target.value as typeof rssSort)}
                    className="px-2.5 py-1 rounded-md text-xs outline-none cursor-pointer"
                    style={{
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="default">默认排序</option>
                    <option value="easy_first">按难度从易到难</option>
                    <option value="short_first">按词数从短到长</option>
                    <option value="long_first">按词数从长到短</option>
                  </select>

                  <span className="text-[11px] font-mono-ui" style={{ color: 'var(--text-muted)' }}>
                    {displayedEntries.length}/{entries.length} 篇
                  </span>
                </div>
              </div>
            )}

            {entries.length === 0 ? (
              <div
                className="text-center py-20 rounded-xl space-y-3"
                style={{ background: 'var(--bg-surface)', border: '1px dashed var(--border-strong)' }}
              >
                <Rss className="w-7 h-7 mx-auto" style={{ color: 'var(--text-muted)' }} />
                <p className="text-sm font-medium">点击左侧任意订阅源或「刷新全部订阅」获取今日最新外刊</p>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  自动评估每篇的精确词数、预计精读时长与 i+1 难度，挑选合适文章一键导入。
                </p>
              </div>
            ) : displayedEntries.length === 0 ? (
              <div
                className="text-center py-14 rounded-xl space-y-3"
                style={{ background: 'var(--bg-surface)', border: '1px dashed var(--border-strong)' }}
              >
                <p className="text-sm font-medium">当前筛选条件下暂无匹配文章</p>
                <button
                  type="button"
                  onClick={() => {
                    setRssDifficultyFilter('')
                    setRssLengthFilter('all')
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                  style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  重置筛选条件
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {displayedEntries.map((entry) => {
                  const isImporting = importingEntryUrl === entry.url
                  const diff = entry.difficulty_level ? DIFFICULTY_META[entry.difficulty_level] : null
                  const alreadyImportedId = entry.imported_article_id
                  const dateLabel = formatFeedDate(entry.published)

                  return (
                    <div
                      key={entry.url}
                      className="rounded-xl p-4 space-y-2.5"
                      style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            <span className="font-medium" style={{ color: 'var(--accent)' }}>
                              {entry.source_name}
                            </span>
                            {dateLabel && <span>· {dateLabel}</span>}

                            {diff && (
                              <span
                                className="px-2 py-0.5 rounded font-medium"
                                style={{ background: diff.bg, color: diff.color }}
                              >
                                {diff.label}
                                {typeof entry.unknown_ratio === 'number'
                                  ? ` · 生词率 ${Math.round(entry.unknown_ratio * 100)}%`
                                  : ''}
                              </span>
                            )}

                            {typeof entry.word_count === 'number' && entry.word_count > 0 && (
                              <span className="inline-flex items-center gap-1 font-mono-ui" style={{ color: 'var(--text-secondary)' }}>
                                <span>{entry.word_count.toLocaleString()} 词</span>
                                {typeof entry.estimated_minutes === 'number' && (
                                  <>
                                    <span>·</span>
                                    <Clock className="w-3 h-3" />
                                    <span>约 {entry.estimated_minutes} 分钟</span>
                                  </>
                                )}
                              </span>
                            )}

                            {entry.profile_source === 'pending' && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded"
                                style={{ background: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
                              >
                                <Loader2 className="w-3 h-3 animate-spin" />
                                测算词数与难度中…
                              </span>
                            )}

                            {entry.profile_source === 'summary' && (
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px]"
                                style={{ background: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
                                title="该站暂不支持预抓取全文，难度基于标题与摘要粗略估算"
                              >
                                摘要估算
                              </span>
                            )}

                            {alreadyImportedId && (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded font-medium"
                                style={{ background: 'var(--success-soft)', color: 'var(--success)' }}
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                已入书库
                              </span>
                            )}
                          </div>
                          <h3 className="font-serif-reading text-base font-bold leading-snug">
                            {entry.title}
                          </h3>
                        </div>

                        {alreadyImportedId ? (
                          <button
                            type="button"
                            onClick={() => navigate(`/read/${alreadyImportedId}`)}
                            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                            style={{
                              background: 'var(--success-soft)',
                              color: 'var(--success)',
                              border: '1px solid var(--border-color)',
                            }}
                          >
                            <BookOpen className="w-3.5 h-3.5" />
                            继续精读
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isImporting}
                            onClick={() => handleImportEntry(entry)}
                            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
                            style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
                          >
                            {isImporting ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <BookOpen className="w-3.5 h-3.5" />
                            )}
                            导入精读
                          </button>
                        )}
                      </div>

                      {entry.summary && (
                        <p className="text-xs leading-relaxed line-clamp-2" style={{ color: 'var(--text-secondary)' }}>
                          {entry.summary}
                        </p>
                      )}

                      <a
                        href={entry.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] hover:underline"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        原文链接 <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Import Modal (3 Channels) */}
      {showImport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs">
          <div
            className="w-full max-w-xl rounded-2xl p-6 space-y-5 shadow-xl"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">导入精读文章</h2>
              <button
                type="button"
                onClick={() => setShowImport(false)}
                className="p-1 rounded-md cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div
              className="grid grid-cols-3 p-1 rounded-lg"
              style={{ background: 'var(--bg-subtle)' }}
            >
              {[
                { id: 'url', label: '网页链接抓取', icon: Globe },
                { id: 'text', label: '直接粘贴正文', icon: FileText },
                { id: 'file', label: '上传 .txt / .md', icon: FileUp },
              ].map(({ id, label, icon: Icon }) => {
                const active = importTab === id
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setImportTab(id as 'url' | 'text' | 'file')
                      setImportError('')
                    }}
                    className="flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-medium cursor-pointer transition-colors"
                    style={{
                      background: active ? 'var(--bg-elevated)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {label}
                  </button>
                )
              })}
            </div>

            {importError && (
              <div
                className="px-3.5 py-2.5 rounded-lg text-xs"
                style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
              >
                {importError}
              </div>
            )}

            <form onSubmit={handleImportSubmit} className="space-y-4">
              {importTab === 'url' && (
                <>
                  <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                      英文外刊网页 URL
                    </label>
                    <input
                      type="url"
                      required
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="https://www.bbc.com/news/..."
                      className="w-full px-3 py-2 rounded-lg text-sm font-mono-ui outline-none"
                      style={{
                        background: 'var(--bg-page)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                      来源标签（选填，留空则自动识别域名）
                    </label>
                    <input
                      type="text"
                      value={urlSource}
                      onChange={(e) => setUrlSource(e.target.value)}
                      placeholder="例如：The Economist / BBC News"
                      className="w-full px-3 py-2 rounded-lg text-sm outline-none"
                      style={{
                        background: 'var(--bg-page)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                </>
              )}

              {importTab === 'text' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                        文章标题
                      </label>
                      <input
                        type="text"
                        required
                        value={textTitle}
                        onChange={(e) => setTextTitle(e.target.value)}
                        placeholder="Enter English article title"
                        className="w-full px-3 py-2 rounded-lg text-sm outline-none"
                        style={{
                          background: 'var(--bg-page)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                        来源
                      </label>
                      <input
                        type="text"
                        value={textSource}
                        onChange={(e) => setTextSource(e.target.value)}
                        placeholder="经济学人"
                        className="w-full px-3 py-2 rounded-lg text-sm outline-none"
                        style={{
                          background: 'var(--bg-page)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                      英文正文（空行分隔段落，兜底反爬/付费墙外刊）
                    </label>
                    <textarea
                      required
                      rows={8}
                      value={textContent}
                      onChange={(e) => setTextContent(e.target.value)}
                      placeholder="Paste English paragraphs here..."
                      className="w-full px-3 py-2.5 rounded-lg text-sm font-serif-reading outline-none leading-relaxed"
                      style={{
                        background: 'var(--bg-page)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                </>
              )}

              {importTab === 'file' && (
                <>
                  <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                      选择本地 .txt 或 .md 文件（UTF-8 编码）
                    </label>
                    <input
                      type="file"
                      accept=".txt,.md,.markdown"
                      required
                      onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                      className="w-full px-3 py-2 rounded-lg text-sm"
                      style={{
                        background: 'var(--bg-page)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                      自定义标题（选填，留空则取 Markdown 一级标题或文件名）
                    </label>
                    <input
                      type="text"
                      value={fileTitle}
                      onChange={(e) => setFileTitle(e.target.value)}
                      placeholder="留空自动识别"
                      className="w-full px-3 py-2 rounded-lg text-sm outline-none"
                      style={{
                        background: 'var(--bg-page)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                </>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowImport(false)}
                  className="px-4 py-2 rounded-lg text-xs font-medium cursor-pointer"
                  style={{
                    background: 'var(--bg-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={importing}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
                  style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
                >
                  {importing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  导入并评估难度
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
