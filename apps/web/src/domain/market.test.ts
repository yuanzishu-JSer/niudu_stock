import { describe, expect, it } from 'vitest'
import { summarizeReturns, perceptionGap, formatMarketCap } from './market'
import { comparisonSeries, indices } from '../mock/market'
import { historyFor, ranges } from '../mock/history'

it('指数市值从亿元换算为万亿元，卡片显示单位，表格仅显示数值',()=>{
  expect(formatMarketCap(751818.6980691212,'万亿')).toBe('75.18万亿')
  expect(formatMarketCap(238278.9982924361)).toBe('23.83')
  expect(formatMarketCap(10000)).toBe('1.00')
  expect(formatMarketCap(null,'万亿')).toBe('—')
})

it('长周期模拟走势以100为起点，切换区间后同一年的收益保持一致',()=>{
  for(const q of indices) for(const years of ranges) {
    const {labels, values} = historyFor(q,years)
    expect(labels[0]).toBe(`${2026-years}/12/22`)
    expect(labels.at(-1)).toBe('2026/12/22')
    expect(values[0]).toBeCloseTo(100)
    expect(values.at(-1)! / values[labels.indexOf('2025/12/22')]).toBeCloseTo(1+q.returns[5]/100,6)
  }
})

it('叠加走势各期从零开始，终值与表格一致，切换周期保留相同的近5日回报', () => {
  for (const q of indices) {
    for (const days of [5,20,60] as const) {
      const series = comparisonSeries(q,days)
      expect(series).toHaveLength(days+1)
      expect(series[0]).toBeCloseTo(0)
      expect(series[days]).toBeCloseTo(q.returns[{5:1,20:2,60:3}[days]])
      expect((100+series[days])/(100+series[days-5])).toBeCloseTo(1+q.returns[1]/100,6)
    }
  }
})

describe('市场指标统计口径', () => {
  it('平盘计入分母，偶数样本取中间两项的均值，缺失值不当作零', () => {
    expect(summarizeReturns([-4, 0, 2, 6, null])).toEqual({ count: 4, positive: 2, positiveRatio: 50, median: 1, mean: 1 })
    expect(summarizeReturns([])).toEqual({ count: 0, positive: 0, positiveRatio: null, median: null, mean: null })
  })
  it('体感差保留百分点方向，缺失数据不参与计算', () => {
    expect(perceptionGap(0.8, -0.4)).toBeCloseTo(1.2)
    expect(perceptionGap(2, 3.5)).toBe(-1.5)
    expect(perceptionGap(2, null)).toBeNull()
  })
})
