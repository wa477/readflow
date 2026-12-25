import React from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import {
  BookOpen,
  LayoutDashboard,
  Library,
  Moon,
  ScrollText,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react'
import { useTheme } from '../context/ThemeContext'
import type { ThemeMode } from '../types'

const NAV_ITEMS = [
  { to: '/', label: '成长看板', icon: LayoutDashboard, end: true },
  { to: '/library', label: '外刊书库', icon: Library, end: false },
  { to: '/vocab', label: '生词复习', icon: Sparkles, end: false },
  { to: '/settings', label: '设置中心', icon: Settings, end: false },
]

const THEME_OPTIONS: { id: ThemeMode; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'light', label: '纯白', icon: Sun },
  { id: 'sepia', label: '羊皮纸', icon: ScrollText },
  { id: 'dark', label: '暗黑', icon: Moon },
]

export function Layout({ children }: { children: React.ReactNode }) {
  const { theme, setTheme, zenMode } = useTheme()
  const location = useLocation()
  const isReader = location.pathname.startsWith('/read/')

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--bg-page)', color: 'var(--text-primary)' }}>
      {!zenMode && (
        <header
          className="sticky top-0 z-30 backdrop-blur-md transition-colors"
          style={{
            background: 'color-mix(in srgb, var(--bg-page) 88%, transparent)',
            borderBottom: '1px solid var(--border-color)',
          }}
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
            <NavLink to="/" className="flex items-center gap-2.5 group shrink-0">
              <div
                className="w-7 h-7 rounded-md flex items-center justify-center transition-transform group-hover:scale-105"
                style={{ background: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                <BookOpen className="w-4 h-4" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-semibold tracking-tight text-[15px]">ReadFlow</span>
                <span className="hidden md:inline text-xs" style={{ color: 'var(--text-muted)' }}>
                  外刊精读工作台
                </span>
              </div>
            </NavLink>

            <nav className="flex items-center gap-1" aria-label="主导航">
              {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                      isActive ? '' : 'hover:opacity-90'
                    }`
                  }
                  style={({ isActive }) => ({
                    background: isActive ? 'var(--bg-subtle)' : 'transparent',
                    color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                  })}
                >
                  <Icon className="w-4 h-4" />
                  <span className="hidden sm:inline">{label}</span>
                </NavLink>
              ))}
            </nav>

            <div
              className="flex items-center p-0.5 rounded-lg shrink-0"
              style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border-color)' }}
              role="group"
              aria-label="切换阅读主题"
            >
              {THEME_OPTIONS.map(({ id, label, icon: Icon }) => {
                const active = theme === id
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTheme(id)}
                    title={label}
                    className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-all cursor-pointer"
                    style={{
                      background: active ? 'var(--bg-elevated)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                      boxShadow: active ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                    }}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span className="hidden lg:inline">{label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </header>
      )}

      <main className={`flex-1 ${isReader ? '' : 'max-w-7xl w-full mx-auto px-4 sm:px-6 py-8'}`}>
        {children}
      </main>
    </div>
  )
}
