import {test,expect} from 'vitest'
import {dateOf,dayOf} from '../src/store'
import {turnover,etfRows} from '../src/funds'

test('DATE boundaries and invalid dates',()=>{
  expect(dayOf(dateOf('20261224'))).toBe('20261224')
  expect(()=>dateOf('20260229')).toThrow()
})
test('daily fallback uses A shares and converts thousand yuan to yi',()=>{
  expect(turnover(['600001.SH','688001.SH','300001.SZ','200001.SZ','920001.BJ'].map(ts_code=>({ts_code,amount:100000,trade_date:'20261224'})),'20261224')).toEqual([2,1])
})
test('ETF metrics use same-day billions of 100M shares and previous trading NAV only',()=>{
  const rows=etfRows('20261224','20261223',['510300.SH'],new Map([['20261224:510300.SH',2]]),new Map([['20261224:510300.SH',1.5],['20261223:510300.SH',1]]))
  expect(rows[0]).toMatchObject({scale:3,navChangePct:50})
})
