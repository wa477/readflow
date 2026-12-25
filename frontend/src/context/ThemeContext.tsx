import React, { createContext, useContext, useEffect, useState } from 'react'
import type { ThemeMode } from '../types'

interface ThemeContextValue {
  theme: ThemeMode
  setTheme: (theme: ThemeMode) => void
  fontSize: number
  setFontSize: (size: number) => void
  lineHeight: number
  setLineHeight: (lh: number) => void
  zenMode: boolean
  setZenMode: (zen: boolean) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('readflow_theme')
    if (saved === 'light' || saved === 'sepia' || saved === 'dark') return saved
    return 'light'
  })

  const [fontSize, setFontSizeState] = useState<number>(() => {
    const saved = Number(localStorage.getItem('readflow_font_size'))
    return saved >= 15 && saved <= 24 ? saved : 18
  })

  const [lineHeight, setLineHeightState] = useState<number>(() => {
    const saved = Number(localStorage.getItem('readflow_line_height'))
    return saved >= 1.5 && saved <= 2.3 ? saved : 1.85
  })

  const [zenMode, setZenMode] = useState(false)

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('readflow_theme', theme)
  }, [theme])

  const setTheme = (next: ThemeMode) => setThemeState(next)

  const setFontSize = (size: number) => {
    const clamped = Math.min(24, Math.max(15, size))
    setFontSizeState(clamped)
    localStorage.setItem('readflow_font_size', String(clamped))
  }

  const setLineHeight = (lh: number) => {
    const clamped = Math.round(Math.min(2.2, Math.max(1.55, lh)) * 100) / 100
    setLineHeightState(clamped)
    localStorage.setItem('readflow_line_height', String(clamped))
  }

  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme,
        fontSize,
        setFontSize,
        lineHeight,
        setLineHeight,
        zenMode,
        setZenMode,
      }}
    >
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider')
  return ctx
}
