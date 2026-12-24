import type { EtfRankRow, FundsData } from '../domain/funds'

const dates: string[] = []
for (let time = Date.UTC(2025, 10, 1); time <= Date.UTC(2026, 11, 22); time += 86400000) {
  const day = new Date(time)
  if (day.getUTCDay() !== 0 && day.getUTCDay() !== 6) dates.push(day.toISOString().slice(0, 10))
}

type DemoType = '股票型' | '债券型' | '货币市场型'
const types: DemoType[] = ['股票型', '股票型', '债券型', '货币市场型', '股票型', '股票型']
const labels: Record<DemoType, string> = { 股票型: '宽基ETF示例', 债券型: '信用债ETF示例', 货币市场型: '货币ETF示例' }
const etfRows: EtfRankRow[] = Array.from({ length: 60 }, (_, i) => {
  const type = types[i % types.length]
  const code = i % 2 === 0 ? `51${String(1000 + i).padStart(4, '0')}.SH` : `159${String(100 + i).padStart(3, '0')}.SZ`
  const navBase = type === '股票型' ? 1.1 + (i % 9) * 0.36 : type === '债券型' ? 100 + (i % 5) * 2.4 : 100
  const nav = Number(navBase.toFixed(3))
  const navChangePct = type === '货币市场型' ? Number(((i % 3) * 0.01).toFixed(2)) : Number((Math.sin(i * 1.37 + 0.4) * 2.1).toFixed(2))
  const scale = i === 17 || i === 43 ? null : Number((70 + 1210 * Math.abs(Math.sin(i * 0.73 + 0.25))).toFixed(2))
  return { code, name: `${labels[type]}${String(i + 1).padStart(2, '0')}`, type, nav, navChangePct: i === 29 ? null : navChangePct, scale }
})
const balances = { sh: 7800, sz: 7200 }

export const demoFunds: FundsData = {
  updatedAt: '2026-12-23 09:15', dates,
  activity: dates.map((date, i) => ({ date, sh: 5700 + 800 * Math.sin(i * .13) + 400 * Math.sin(i * .63) + i * 4, sz: 6800 + 1000 * Math.sin(i * .13 + .3) + 600 * Math.cos(i * .47) + i * 5 })),
  margin: dates.slice(0, -1).map((date, i) => {
    const part = (key: 'sh'|'sz', scale: number) => { const net = (65 * Math.sin(i * .32) + 26 * Math.cos(i * .17) + 12) * scale; balances[key] += net; return { balance: balances[key], buy: (680 + 90 * Math.sin(i * .27)) * scale, repay: (680 + 90 * Math.sin(i * .27)) * scale - net } }
    return { date, sh: part('sh', 1), sz: part('sz', .92) }
  }),
  etfRanking: { date: dates.at(-1)!, total: etfRows.length, covered: etfRows.filter(row => row.scale !== null).length, rows: etfRows },
}
