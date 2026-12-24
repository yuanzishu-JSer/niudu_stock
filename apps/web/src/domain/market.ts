// Returns are expressed in percent; differences in percentage points.
export function summarizeReturns(values: (number | null)[]) {
  const sorted = values.filter((n): n is number => n !== null && Number.isFinite(n)).sort((a,b) => a-b)
  const count = sorted.length
  const positive = sorted.filter(n => n > 0).length
  const mid = Math.floor(count / 2)
  return {
    count, positive,
    positiveRatio: count ? positive / count * 100 : null,
    median: count ? (sorted[mid] + sorted[Math.floor((count-1)/2)]) / 2 : null,
    mean: count ? sorted.reduce((s,v) => s+v, 0) / count : null,
  }
}

export function perceptionGap(index: number, median: number | null) {
  return median === null ? null : index - median
}

export function formatMarketCap(valueInYi: number | null, suffix = '') {
  return valueInYi == null ? '—' : (valueInYi / 10000).toFixed(2) + suffix
}

export function signed(value: number | null, unit = '%') {
  if (value === null) return '—'
  const rounded = Number(value.toFixed(2))
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(2)}${unit}`
}

export function tone(value: number | null) {
  return !value || Math.abs(value) < 0.005 ? '' : value > 0 ? 'up' : 'down'
}

export const periods = ['今日','近5日','近20日','近60日','年初至今','近250日'] as const
