import unittest
from collect_funds import collect_turnover


class TurnoverTest(unittest.TestCase):
    def test_direct(self):
        def api(name, params, fields, **kwargs):
            self.assertEqual(name, 'daily_info')
            return [{'trade_date': '20260601', 'ts_code': params['ts_code'], 'amount': 123.5}]
        self.assertEqual(collect_turnover(api, ['2026-06-01'])['2026-06-01']['sz'], 123.5)

    def test_missing_market_rebuilds_both_in_yi(self):
        def api(name, params, fields, **kwargs):
            if name == 'daily_info':
                return [{'trade_date': '20260601', 'ts_code': 'SH_A', 'amount': 999}]
            return [{'trade_date': '20260601', 'ts_code': code, 'amount': 100000}
                    for code in ['600001.SH', '688001.SH', '300001.SZ', '000001.SZ', '900001.SH', '200001.SZ', '920001.BJ']]
        self.assertEqual(collect_turnover(api, ['2026-06-01'])['2026-06-01'],
                         {'date': '2026-06-01', 'sh': 2, 'sz': 2})

    def test_no_complete_day(self):
        with self.assertRaisesRegex(RuntimeError, 'daily_info.*daily'):
            collect_turnover(lambda *a, **kw: [], ['2026-06-01'])

    def test_duplicate(self):
        def api(name, *args, **kwargs):
            return [] if name == 'daily_info' else [{'trade_date':'20260601','ts_code':'600001.SH','amount':123}]*2
        with self.assertRaisesRegex(RuntimeError, 'duplicate'):
            collect_turnover(api, ['2026-06-01'])


if __name__ == '__main__':
    unittest.main()
