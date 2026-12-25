export type DiffKind = 'correct' | 'missing' | 'extra'

export interface DiffToken {
  word: string
  kind: DiffKind
}

export interface DictationDiffResult {
  tokens: DiffToken[]
  matched: number
  totalExpected: number
  missing: number
  extra: number
  accuracy: number
}

function tokenizeWords(text: string): string[] {
  return (text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).filter(Boolean)
}

function normalizeToken(tok: string): string {
  return tok.toLowerCase().replace(/’/g, "'")
}

/**
 * Compute LCS-based word-by-word diff between original English sentence and user's blind dictation.
 * - correct: green
 * - extra: red strikethrough (extra or misspelled word typed by user)
 * - missing: yellow underline (word in original missed by user)
 */
export function computeWordDiff(originalText: string, userInput: string): DictationDiffResult {
  const expected = tokenizeWords(originalText)
  const actual = tokenizeWords(userInput)

  const m = expected.length
  const n = actual.length

  const expNorm = expected.map(normalizeToken)
  const actNorm = actual.map(normalizeToken)

  // DP table for LCS length
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (expNorm[i] === actNorm[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1])
      }
    }
  }

  const tokens: DiffToken[] = []
  let i = 0
  let j = 0
  let matched = 0
  let missing = 0
  let extra = 0

  while (i < m && j < n) {
    if (expNorm[i] === actNorm[j]) {
      tokens.push({ word: expected[i], kind: 'correct' })
      matched++
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      tokens.push({ word: expected[i], kind: 'missing' })
      missing++
      i++
    } else {
      tokens.push({ word: actual[j], kind: 'extra' })
      extra++
      j++
    }
  }

  while (i < m) {
    tokens.push({ word: expected[i], kind: 'missing' })
    missing++
    i++
  }

  while (j < n) {
    tokens.push({ word: actual[j], kind: 'extra' })
    extra++
    j++
  }

  // Penalize extra noise gently while anchored to expected word count
  const denominator = Math.max(1, m + Math.floor(extra * 0.5))
  const accuracy = m === 0 ? 100 : Math.max(0, Math.min(100, Math.round((matched / denominator) * 100)))

  return {
    tokens,
    matched,
    totalExpected: m,
    missing,
    extra,
    accuracy,
  }
}
