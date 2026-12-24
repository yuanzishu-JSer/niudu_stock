import { expect, it } from 'vitest'
import { activity, financing, parseFundsData, rankEtfs, type EtfRankRow } from './funds'
import { demoFunds } from '../mock/funds'

it('成交均值只使用前20日，缺失记录不补零', () => {
  const rows = Array.from({ length: 21 }, (_, i) => ({ date: String(i), sh: i === 20 ? 200 : 50, sz: 50 }))
  expect(activity(rows, 20, 'all')).toMatchObject({ amount: 250, average: 100, relative: 2.5 })
  expect(activity(rows, 19, 'all').average).toBeNull()
  expect(activity([{ date: 'a', sh: null, sz: 50 }], 0, 'all').amount).toBeNull()
})

it('模拟融资余额变化与买入减偿还一致', () => {
  for (let i=1;i<demoFunds.margin.length;i++) {
    const current=financing(demoFunds.margin[i],'all'), previous=financing(demoFunds.margin[i-1],'all')
    expect(current.balance!-previous.balance!).toBeCloseTo(current.net!,7)
  }
})

it('融资净买入由买入减偿还得到，缺失保留', () => {
  expect(financing({ date: 'a', sh: { balance: 100, buy: 20, repay: 12 }, sz: { balance: 80, buy: 10, repay: 14 } }, 'all')).toEqual({ balance: 180, net: 4, buy: 30, repay: 26 })
  expect(financing({ date: 'a', sh: null, sz: null }, 'all').net).toBeNull()
})

const rows: EtfRankRow[] = [
  { code: '510001.SH', name: '规模大', type: '股票型', nav: 2, navChangePct: 0.5, scale: 100 },
  { code: '159001.SZ', name: '涨幅高', type: '债券型', nav: 1, navChangePct: 2.5, scale: 20 },
  { code: '510002.SH', name: '缺规模', type: '股票型', nav: 3, navChangePct: -1, scale: null },
  { code: '511001.SH', name: '全缺', type: '货币市场型', nav: null, navChangePct: null, scale: null },
]

it('排行按规模降序，缺少规模的记录不进入榜单', () => {
  expect(rankEtfs(rows, 'scale', 20).map(row => row.code)).toEqual(['510001.SH', '159001.SZ'])
  expect(rankEtfs(rows, 'scale', 1).map(row => row.code)).toEqual(['510001.SH'])
})

it('按涨跌降序，缺少净值涨跌的记录不进入榜单', () => {
  expect(rankEtfs(rows, 'change', 20).map(row => row.code)).toEqual(['159001.SZ', '510001.SH', '510002.SH'])
  expect(rankEtfs([], 'scale', 20)).toEqual([])
})

it('模拟排行覆盖全市场多种类型，默认可排出前20只', () => {
  expect(demoFunds.etfRanking.total).toBeGreaterThan(20)
  expect(demoFunds.etfRanking.covered).toBeGreaterThan(20)
  expect(new Set(demoFunds.etfRanking.rows.map(row => row.type))).toEqual(new Set(['股票型', '债券型', '货币市场型']))
  const top = rankEtfs(demoFunds.etfRanking.rows, 'scale', 20)
  expect(top).toHaveLength(20)
  expect(top.every((row, i) => i === 0 || top[i - 1].scale! >= row.scale!)).toBe(true)
  expect(demoFunds.etfRanking.rows.some(row => row.navChangePct !== null && row.navChangePct < 0)).toBe(true)
})

it('校验 API 分页排行，拒绝无效规模、重复代码和不一致的覆盖数', () => {
  const live = demoFunds
  expect(() => parseFundsData(live)).not.toThrow()
  const page={...live,etfRanking:{...live.etfRanking,rows:live.etfRanking.rows.slice(0,10)}}
  expect(parseFundsData(page).etfRanking.rows).toHaveLength(10)
  expect(activity([{date:'a',sh:20,sz:30,average:25}],0,'all').relative).toBe(2)
  expect(() => parseFundsData({ ...live, activity: [{ date: '2026-12-22', sh: '100', sz: 50 }] })).toThrow()
  expect(() => parseFundsData({ ...live, dates: ['2026-12-22', '2026-12-22'] })).toThrow()
  expect(() => parseFundsData({ ...live, etfRanking: { ...live.etfRanking, total: live.etfRanking.total - 1 } })).toThrow()
  expect(() => parseFundsData({ ...live, etfRanking: { ...live.etfRanking, covered: live.etfRanking.covered + 1 } })).toThrow()
  expect(() => parseFundsData({ ...live, etfRanking: { ...live.etfRanking, rows: live.etfRanking.rows.map((row, i) => i === 0 ? { ...row, scale: -1 } : row) } })).toThrow()
  expect(() => parseFundsData({ ...live, etfRanking: { ...live.etfRanking, rows: live.etfRanking.rows.map((row, i) => i === 1 ? { ...row, code: live.etfRanking.rows[0].code } : row) } })).toThrow()
  expect(() => parseFundsData({ ...live, etfRanking: { ...live.etfRanking, rows: live.etfRanking.rows.map((row, i) => i === 0 ? { ...row, type: '' } : row) } })).toThrow()
})
