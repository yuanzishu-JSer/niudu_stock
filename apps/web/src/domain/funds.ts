export type Market = 'all' | 'sh' | 'sz'
export type ActivityDay = { date: string; sh: number | null; sz: number | null; average?: number | null }
export type Margin = { balance: number; buy: number; repay: number }
export type MarginDay = { date: string; sh: Margin | null; sz: Margin | null }
export type EtfRankRow = { code: string; name: string; type: string; nav: number | null; navChangePct: number | null; scale: number | null }
export type EtfSort = 'scale' | 'change'
export type EtfRanking = { date: string; total: number; covered: number; rows: EtfRankRow[] }
export type FundsData = { updatedAt: string; dates: string[]; activity: ActivityDay[]; margin: MarginDay[]; etfRanking: EtfRanking }

export function activity(rows: ActivityDay[], index: number, market: Market) {
  const amountAt = (row: ActivityDay) => market === 'all' ? row.sh === null || row.sz === null ? null : row.sh + row.sz : row[market]
  const amount = rows[index] ? amountAt(rows[index]) : null
  const previous = rows.slice(Math.max(0, index - 20), index).map(amountAt)
  const average = market==='all' && rows[index]?.average!==undefined ? rows[index].average : previous.length === 20 && previous.every(n => n !== null) ? previous.reduce<number>((s, n) => s + n!, 0) / 20 : null
  return { amount, average, relative: amount !== null && average ? amount / average : null }
}

export function financing(row: MarginDay | undefined, market: Market) {
  const parts = !row ? [] : market === 'all' ? [row.sh, row.sz] : [row[market]]
  if (!parts.length || parts.some(p => p === null)) return { balance: null, net: null, buy: null, repay: null }
  const total = parts.reduce<Margin>((sum, p) => ({ balance: sum.balance + p!.balance, buy: sum.buy + p!.buy, repay: sum.repay + p!.repay }), { balance: 0, buy: 0, repay: 0 })
  return { ...total, net: total.buy - total.repay }
}

export function rankEtfs(rows: EtfRankRow[], sort: EtfSort, limit = 20) {
  const value = (row: EtfRankRow) => sort === 'scale' ? row.scale : row.navChangePct
  return rows
    .filter(row => value(row) !== null)
    .sort((a, b) => value(b)! - value(a)! || a.code.localeCompare(b.code))
    .slice(0, limit)
}

export function number(value: number | null | undefined, digits = 2) {
  return value == null ? '—' : value.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

export function parseFundsData(input: unknown): FundsData {
  const fail = (): never => { throw new Error('资金数据格式不完整或包含无效记录') }
  const object = (value: unknown): Record<string, any> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : fail()
  const root = object(input)
  const finite = (n: unknown) => typeof n === 'number' && Number.isFinite(n)
  const nullable = (n: unknown) => n === null || finite(n)
  const orderedDates = (rows: unknown, getDate: (r: any) => unknown): any[] => {
    if (!Array.isArray(rows)) return fail()
    let previous = ''
    for (const row of rows) {
      const date = getDate(row)
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date <= previous) fail()
      previous = date as string
    }
    return rows
  }
  if (typeof root.updatedAt !== 'string') fail()
  const dates = orderedDates(root.dates, d => d)
  if (!dates.length) fail()
  const validDate = (date: string) => dates.includes(date)
  for (const row of orderedDates(root.activity, r => object(r).date)) {
    if (!validDate(row.date) || !nullable(row.sh) || !nullable(row.sz) || (row.average!==undefined&&!nullable(row.average))) fail()
  }
  for (const row of orderedDates(root.margin, r => object(r).date)) {
    if (!validDate(row.date)) fail()
    for (const market of [row.sh, row.sz]) if (market !== null) {
      const part = object(market)
      if (![part.balance, part.buy, part.repay].every(finite)) fail()
    }
  }
  const ranking = object(root.etfRanking)
  if (typeof ranking.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(ranking.date) || !Number.isInteger(ranking.total) || ranking.total < 0 || !Number.isInteger(ranking.covered) || ranking.covered < 0 || ranking.covered > ranking.total) fail()
  if (!Array.isArray(ranking.rows) || ranking.rows.length > ranking.total) fail()
  const codes = new Set<string>()
  let covered = 0
  for (const value of ranking.rows) {
    const row = object(value)
    if (typeof row.code !== 'string' || !/^\d{6}\.(SH|SZ)$/.test(row.code) || codes.has(row.code) || typeof row.name !== 'string' || !row.name.trim() || typeof row.type !== 'string' || !row.type.trim()) fail()
    codes.add(row.code)
    if (!nullable(row.nav) || (row.nav !== null && row.nav <= 0) || !nullable(row.navChangePct) || !nullable(row.scale) || (row.scale !== null && row.scale < 0)) fail()
    if (row.scale !== null) {
      if (row.nav === null) fail()
      covered++
    }
    if (row.navChangePct !== null && row.nav === null) fail()
  }
  if (covered > ranking.covered || ranking.covered-covered > ranking.total-ranking.rows.length) fail()
  return root as FundsData
}
