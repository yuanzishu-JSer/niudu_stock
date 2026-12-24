"""Unit tests for scripts/verify_sentiment_data.py using Python's standard library."""
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent))
import verify_sentiment_data as v  # noqa: E402


class HelpersTest(unittest.TestCase):
    def test_required_window_is_2059_days(self):
        self.assertEqual(v.REQUIRED_DAYS, 2059)

    def test_a_share_universe_filters_other_instruments(self):
        for code in ('600001.SH', '601001.SH', '688001.SH', '000001.SZ', '002001.SZ', '300001.SZ', '301001.SZ'):
            self.assertTrue(v.is_a_share(code), code)
        for code in ('830001.BJ', '920001.BJ', '900901.SH', '200001.SZ', '510300.SH', '159915.SZ', '000001.SH', '600001'):
            self.assertFalse(v.is_a_share(code), code)

    def test_board_and_st_name(self):
        self.assertEqual(v.board_of('600001.SH'), '主板')
        self.assertEqual(v.board_of('300001.SZ'), '创业板')
        self.assertEqual(v.board_of('688001.SH'), '科创板')
        for name in ('ST样本', '*ST样本', 'SST样本', 'S*ST样本', 'st样本'):
            self.assertTrue(v.is_st_name(name), name)
        for name in ('正常公司', '科创公司', 'TCL科技', '*ST', ''):
            if name == '*ST':
                self.assertTrue(v.is_st_name(name))
            else:
                self.assertFalse(v.is_st_name(name), name)

    def test_active_on_keeps_historical_listing_scope(self):
        stock = {'ts_code': '600001.SH', 'list_date': '20100101', 'delist_date': '20260630'}
        self.assertFalse(v.active_on(stock, '20091231'))
        self.assertTrue(v.active_on(stock, '20100101'))
        self.assertTrue(v.active_on(stock, '20260629'))
        self.assertFalse(v.active_on(stock, '20260630'))
        self.assertFalse(v.active_on({'ts_code': '000001.SZ', 'list_date': '', 'delist_date': None}, '20260101'))

    def test_price_issues(self):
        self.assertEqual(v.price_issues({'open': 10, 'high': 10.5, 'low': 9.8, 'close': 10.2, 'pre_close': 10, 'pct_chg': 2.0}), [])
        self.assertIn('close', v.price_issues({'open': 10, 'high': 10.5, 'low': 9.8, 'close': None, 'pre_close': 10, 'pct_chg': 2.0}))
        self.assertIn('ohlc', v.price_issues({'open': 10, 'high': 9.5, 'low': 9.8, 'close': 10.2, 'pre_close': 10, 'pct_chg': 2.0}))
        self.assertIn('pct_chg', v.price_issues({'open': 10, 'high': 10.5, 'low': 9.8, 'close': 10.2, 'pre_close': 10, 'pct_chg': 5.0}))

    def test_limit_issues(self):
        self.assertEqual(v.limit_issues({'up_limit': 11, 'down_limit': 9}), [])
        self.assertIn('up_limit', v.limit_issues({'up_limit': None, 'down_limit': 9}))
        self.assertIn('range', v.limit_issues({'up_limit': 9, 'down_limit': 11}))

    def test_sample_dates_includes_boundaries_and_recent(self):
        window = [f'2026{i:04d}' for i in range(100)]
        dates = v.sample_dates(window, 5, 3)
        self.assertEqual(dates[0], window[0])
        self.assertEqual(dates[-1], window[-1])
        for day in window[-3:]:
            self.assertIn(day, dates)
        self.assertLessEqual(len(dates), 5 + 3)

    def test_analyze_index_reports_missing_and_duplicates(self):
        window = ['20260101', '20260102', '20260103', '20260104']
        rows = [
            {'trade_date': '20260101', 'close': 100},
            {'trade_date': '20260101', 'close': 101},
            {'trade_date': '20260102', 'close': 102},
            {'trade_date': '20260104', 'close': None},
        ]
        result = v.Verifier.analyze_index('000985.CSI', '中证全指', rows, window)
        self.assertTrue(result['ok'])
        self.assertEqual(result['duplicates'], 1)
        self.assertEqual(result['invalidClose'], 1)
        self.assertEqual(result['missingInWindow'], 2)
        self.assertEqual(result['missingSample'], ['20260103', '20260104'])
        self.assertFalse(result['completeWindow'])
        self.assertEqual(result['earliestInWindow'], '20260101')
        self.assertEqual(result['latestInWindow'], '20260102')


class FakeClient:
    def __init__(self, handler):
        self.handler = handler
        self.calls = []
        self.request_count = 0

    def query(self, api_name, params=None, fields=None):
        self.request_count += 1
        self.calls.append((api_name, dict(params or {}), list(fields or [])))
        return self.handler(api_name, params or {}, fields or [])


class DayCheckTest(unittest.TestCase):
    def _verifier(self, handler):
        args = SimpleNamespace(end='20261224', mode='sample', samples=1, recent=1, progress=0)
        verifier = v.Verifier(FakeClient(handler), v.Cache(None), args)
        verifier.a_stocks = [
            {'ts_code': '600001.SH', 'list_date': '20200101', 'delist_date': None},
            {'ts_code': '000001.SZ', 'list_date': '20200101', 'delist_date': None},
            {'ts_code': '300001.SZ', 'list_date': '20200101', 'delist_date': None},
            {'ts_code': '688001.SH', 'list_date': '20200101', 'delist_date': None},
        ]
        verifier.permission_map = {
            'daily': {'ok': True},
            'adj_factor': {'ok': True},
            'stk_limit': {'ok': True},
            'suspend_d': {'ok': True},
        }
        return verifier

    def test_check_day_reconciles_suspension_and_non_a_limits(self):
        def row_daily(code, close=10.0):
            return {'ts_code': code, 'trade_date': '20261224', 'open': 10.0, 'high': 10.5, 'low': 9.8,
                    'close': close, 'pre_close': 10.0, 'pct_chg': 0.0, 'vol': 100, 'amount': 1}

        def handler(api, params, fields):
            if api == 'daily':
                return v.DAILY_FIELDS, [
                    [row_daily('600001.SH')[f] for f in v.DAILY_FIELDS],
                    [row_daily('000001.SZ')[f] for f in v.DAILY_FIELDS],
                    [row_daily('688001.SH')[f] for f in v.DAILY_FIELDS],
                ]
            if api == 'adj_factor':
                return v.ADJ_FIELDS, [
                    ['600001.SH', '20261224', 1.0],
                    ['000001.SZ', '20261224', 2.0],
                    ['688001.SH', '20261224', 1.5],
                ]
            if api == 'stk_limit':
                items = []
                for code in ('600001.SH', '000001.SZ', '688001.SH'):
                    items.append([code, '20261224', 10.0, 11.0, 9.0, 'STK', 'SSE'])
                items.append(['830001.BJ', '20261224', 10.0, 11.0, 9.0, 'STK', 'BSE'])
                items.append(['510300.SH', '20261224', 4.0, 4.4, 3.6, 'FD', 'SSE'])
                return v.LIMIT_FIELDS, items
            if api == 'suspend_d':
                return v.SUSPEND_FIELDS, [['300001.SZ', '20261224', 'S', None]]
            raise AssertionError(api)

        verifier = self._verifier(handler)
        summary = verifier.check_day('20261224')
        self.assertEqual(summary['expected'], 4)
        self.assertEqual(summary['daily']['a_rows'], 3)
        self.assertEqual(summary['daily']['coveragePct'], 75.0)
        self.assertEqual(summary['daily']['missing'], 1)
        self.assertEqual(summary['daily']['missingSample'], ['300001.SZ'])
        self.assertEqual(summary['adj']['missingDaily'], 0)
        self.assertEqual(summary['limit']['missingDaily'], 0)
        self.assertEqual(summary['limit']['a_rows'], 3)
        self.assertEqual(summary['limit']['non_a_rows'], 2)
        self.assertEqual(summary['limit']['non_a_categories'], {'北交所': 1, '基金/其他': 1})
        self.assertEqual(summary['suspend']['confirmed'], 1)
        self.assertEqual(summary['suspend']['coveredMissing'], 1)
        self.assertEqual(summary['suspend']['unexplainedMissing'], 0)

    def test_capped_stk_limit_supplements_missing_a_codes(self):
        day = '20261224'
        expected = {'600001.SH', '000001.SZ', '300001.SZ'}
        field_index = {name: i for i, name in enumerate(v.LIMIT_FIELDS)}
        rows_by_code = {}
        primary_items = []

        def limit_item(code, exchange):
            row = [code, day, 10.0, 11.0, 9.0, 'STK', exchange]
            rows_by_code[code] = row
            return row

        for code in sorted(expected):
            primary_items.append(limit_item(code, 'SSE' if code.endswith('.SH') else 'SZSE'))
        # Push the primary response to the documented 5800-row cap. The missing A code is added below.
        missing_code = '300001.SZ'
        primary_items = [row for row in primary_items if row[0] != missing_code]
        for index in range(v.STK_LIMIT_CAP - len(primary_items)):
            code = f'9{index:05d}.SH'
            primary_items.append([code, day, 10.0, 11.0, 9.0, 'STK', 'SSE'])
        self.assertEqual(len(primary_items), v.STK_LIMIT_CAP)

        def handler(api, params, fields):
            self.assertEqual(api, 'stk_limit')
            if 'ts_code' in params:
                requested = params['ts_code'].split(',')
                items = [rows_by_code[code] for code in requested if code in rows_by_code]
                for code in requested:
                    if code in (missing_code,):
                        items.append([code, day, 10.0, 11.0, 9.0, 'STK', 'SZSE'])
                # Deduplicate codes that are already in rows_by_code.
                unique = {}
                for item in items:
                    unique[item[0]] = item
                return v.LIMIT_FIELDS, list(unique.values())
            return v.LIMIT_FIELDS, primary_items

        args = SimpleNamespace(end=day, mode='sample', samples=1, recent=1, progress=0)
        verifier = v.Verifier(FakeClient(handler), v.Cache(None), args)
        verifier.a_stocks = [{'ts_code': code, 'list_date': '20200101', 'delist_date': None} for code in sorted(expected)]
        verifier.permission_map = {
            'daily': {'ok': False},
            'adj_factor': {'ok': False},
            'stk_limit': {'ok': True},
        }
        summary = verifier.check_day(day)
        self.assertTrue(summary['limit']['capped'])
        self.assertTrue(summary['limit']['supplementComplete'])
        self.assertEqual(summary['limit']['missingDaily'], 0)
        self.assertEqual(summary['limit']['a_rows'], 3)
        self.assertEqual(summary['limit']['non_a_rows'], v.STK_LIMIT_CAP - 2)


class NamechangeTest(unittest.TestCase):
    def test_intervals_and_latest_st_reconciliation(self):
        args = SimpleNamespace(end='20261224', mode='sample', samples=1, recent=1, progress=0)
        verifier = v.Verifier(FakeClient(lambda *_: (_ for _ in ()).throw(AssertionError())), v.Cache(None), args)
        verifier.window = ['20241231', '20251231', '20261224']
        a_stocks = [
            {'ts_code': '600001.SH', 'name': '*ST样本', 'list_date': '20200101', 'delist_date': None},
            {'ts_code': '000001.SZ', 'name': '正常公司', 'list_date': '20200101', 'delist_date': None},
            {'ts_code': '300001.SZ', 'name': 'ST创业', 'list_date': '20200101', 'delist_date': None},
            {'ts_code': '688001.SH', 'name': '科创公司', 'list_date': '20200101', 'delist_date': None},
        ]
        raw = [
            {'ts_code': '600001.SH', 'name': '样本股份', 'start_date': '20200101', 'end_date': '20250101', 'ann_date': '20200101', 'change_reason': '上市'},
            {'ts_code': '600001.SH', 'name': '*ST样本', 'start_date': '20250102', 'end_date': None, 'ann_date': '20250101', 'change_reason': 'ST'},
            {'ts_code': '000001.SZ', 'name': '正常公司', 'start_date': '20200101', 'end_date': None, 'ann_date': '20200101', 'change_reason': '上市'},
            {'ts_code': '300001.SZ', 'name': 'ST创业', 'start_date': '20230101', 'end_date': None, 'ann_date': '20230101', 'change_reason': 'ST'},
            {'ts_code': '688001.SH', 'name': '科创公司', 'start_date': '', 'end_date': None, 'ann_date': '20200101', 'change_reason': '坏记录'},
            {'ts_code': '600001.SH', 'name': '倒置', 'start_date': '20250101', 'end_date': '20240101', 'ann_date': '20250101', 'change_reason': '坏区间'},
        ]
        result = verifier.analyze_namechange(raw, 0, a_stocks, '20261224')
        self.assertTrue(result['ok'])
        self.assertEqual(result['malformed'], 1)
        self.assertEqual(result['badRange'], 1)
        self.assertEqual(result['distinctACodes'], 3)
        self.assertEqual(result['coveragePct'], 75.0)
        latest = result['latest']
        self.assertEqual(latest['truthStCount'], 2)
        self.assertEqual(latest['derivedStCount'], 2)
        self.assertEqual(latest['mismatchCount'], 0)
        self.assertEqual(latest['staleNameCount'], 0)
        counts = {item['date'][:4]: item['stCount'] for item in result['historySamples']}
        self.assertEqual(counts, {'2024': 1, '2025': 2, '2026': 2})


class RunFlowTest(unittest.TestCase):
    def test_run_reconciles_permissions_st_and_full_window(self):
        import json
        from types import SimpleNamespace
        open_days = [f'202612{day:02d}' for day in range(1, 21)]
        stocks = [
            {'ts_code': '600001.SH', 'symbol': '600001', 'name': '*ST样本', 'area': '上海', 'industry': '测试', 'market': '主板', 'exchange': 'SSE', 'list_date': '20100101', 'delist_date': None},
            {'ts_code': '000001.SZ', 'symbol': '000001', 'name': '正常公司', 'area': '深圳', 'industry': '测试', 'market': '主板', 'exchange': 'SZSE', 'list_date': '20100101', 'delist_date': None},
            {'ts_code': '688001.SH', 'symbol': '688001', 'name': '科创公司', 'area': '上海', 'industry': '测试', 'market': '科创板', 'exchange': 'SSE', 'list_date': '20200101', 'delist_date': None},
            {'ts_code': '600002.SH', 'symbol': '600002', 'name': '退市样本', 'area': '上海', 'industry': '测试', 'market': '主板', 'exchange': 'SSE', 'list_date': '20100101', 'delist_date': '20200101'},
        ]
        name_records = [
            {'ts_code': '600001.SH', 'name': '*ST样本', 'start_date': '20200101', 'end_date': None, 'ann_date': '20200101', 'change_reason': 'ST'},
            {'ts_code': '000001.SZ', 'name': '正常公司', 'start_date': '20210101', 'end_date': None, 'ann_date': '20210101', 'change_reason': '其他'},
            {'ts_code': '688001.SH', 'name': '科创公司', 'start_date': '20220101', 'end_date': None, 'ann_date': '20220101', 'change_reason': '其他'},
        ]

        def date_in(params):
            return lambda day: params.get('start_date', '00000000') <= day <= params.get('end_date', '99999999')

        def handler(api, params, fields):
            if api == 'trade_cal':
                inside = date_in(params)
                items = [[day, 'SSE', 1, ''] for day in open_days if inside(day)]
                return v.TRADE_CAL_FIELDS, items
            if api == 'stock_basic':
                exchange, status = params.get('exchange'), params.get('list_status')
                if status == 'L':
                    chosen = [s for s in stocks if s['delist_date'] is None and s['exchange'] == exchange]
                elif status == 'D':
                    chosen = [s for s in stocks if s['delist_date'] is not None and s['exchange'] == exchange]
                else:
                    chosen = []
                return v.STOCK_BASIC_FIELDS, [[s.get(f) for f in v.STOCK_BASIC_FIELDS] for s in chosen]
            if api == 'daily':
                day = params['trade_date']
                items = []
                for code in ('600001.SH', '000001.SZ', '688001.SH'):
                    row = {'ts_code': code, 'trade_date': day, 'open': 10.0, 'high': 10.5, 'low': 9.8, 'close': 10.2, 'pre_close': 10.0, 'pct_chg': 2.0, 'vol': 100, 'amount': 1}
                    items.append([row[f] for f in v.DAILY_FIELDS])
                return v.DAILY_FIELDS, items
            if api == 'adj_factor':
                day = params['trade_date']
                return v.ADJ_FIELDS, [[code, day, 1.0] for code in ('600001.SH', '000001.SZ', '688001.SH')]
            if api == 'stk_limit':
                day = params['trade_date']
                items = [[code, day, 10.0, 11.0, 9.0, 'STK', 'SSE'] for code in ('600001.SH', '000001.SZ', '688001.SH')]
                items.append(['830001.BJ', day, 10.0, 11.0, 9.0, 'STK', 'BSE'])
                return v.LIMIT_FIELDS, items
            if api == 'suspend_d':
                return v.SUSPEND_FIELDS, []
            if api == 'namechange':
                if params.get('start_date') == params.get('end_date'):
                    return v.NAMECHANGE_FIELDS, []
                year = int(str(params.get('start_date'))[:4])
                records = []
                for index, record in enumerate(name_records):
                    if year == 2020 + index:
                        records.append([record[f] for f in v.NAMECHANGE_FIELDS])
                return v.NAMECHANGE_FIELDS, records
            if api == 'stock_st':
                raise v.ApiError('stock_st', 40203, '抱歉，您没有访问该接口的权限')
            if api == 'index_daily':
                inside = date_in(params)
                code = params['ts_code']
                items = [[code, day, 100.0, 99.0, 101.0, 98.0, 99.0, 1.0] for day in open_days if inside(day)]
                return v.INDEX_FIELDS, items
            raise AssertionError(f'Unexpected API {api}')

        old_required = v.REQUIRED_DAYS
        v.REQUIRED_DAYS = 10
        try:
            args = SimpleNamespace(end='20261220', mode='full', samples=2, recent=2, progress=0, cache=None)
            verifier = v.Verifier(FakeClient(handler), v.Cache(None), args)
            report = verifier.run()
        finally:
            v.REQUIRED_DAYS = old_required
        self.assertNotIn('fatal', report)
        self.assertEqual(report['requiredWindow']['actualDays'], 10)
        self.assertEqual(report['requiredWindow']['start'], '20261211')
        perms = {item['api']: item for item in report['permissions']}
        self.assertTrue(perms['daily']['ok'])
        self.assertFalse(perms['stock_st']['ok'])
        self.assertEqual(perms['stock_st']['code'], 40203)
        self.assertEqual(report['stockBasic']['aShareCodes'], 4)
        self.assertEqual(report['stockBasic']['delistedWithDate'], 1)
        self.assertEqual(report['namechange']['latest']['mismatchCount'], 0)
        self.assertTrue(all(item['completeWindow'] for item in report['indexes'] if item['ok']))
        self.assertEqual(report['history']['checkedDays'], 10)
        self.assertEqual(report['history']['aggregate']['daily']['totalMissing'], 0)
        self.assertEqual(report['history']['aggregate']['limit']['nonACategories'], {'北交所': 10})
        self.assertEqual(report['history']['aggregate']['suspend']['unexplainedMissing'], 0)
        self.assertTrue(any('stock_st' in note for note in report['verdict']))
        self.assertTrue(any('逐日检查通过' in note for note in report['verdict']))
        json.dumps(report, ensure_ascii=False)
        text = v.render_markdown(report)
        self.assertIn('全量', text)
        self.assertIn('stock_st', text)


class ReportTest(unittest.TestCase):
    def test_render_markdown_includes_permissions_and_sample_disclaimer(self):
        report = {
            'generatedAt': '2026-12-24T00:00:00+00:00',
            'end': '20261224',
            'calendar': {'firstOpen': '19901219', 'lastOpen': '20261224', 'totalOpenDays': 8500, 'shortfallDays': 0},
            'requiredWindow': {'days': 2059, 'actualDays': 2059, 'start': '20180401', 'end': '20261224', 'lookbackDays': 750, 'bufferDays': 59},
            'permissions': [
                {'api': 'trade_cal', 'purpose': '日历', 'ok': True, 'detail': '1 行'},
                {'api': 'stock_st', 'purpose': 'ST', 'ok': False, 'code': 40203, 'message': '没有权限', 'detail': ''},
            ],
            'stockBasic': {'ok': True, 'uniqueCodes': 10, 'duplicates': 0, 'aShareCodes': 8, 'nonAShareCodes': 2, 'byStatus': {'L': 7, 'D': 1}, 'byBoard': {'主板': 5}, 'delistedWithDate': 1, 'earliestListDate': '19900101', 'latestDelistDate': '20250101', 'activeOnLatestOpen': 7, 'missingListDate': 0, 'badDelistRange': 0, 'warnings': []},
            'namechange': {'ok': True, 'rawRows': 10, 'records': 9, 'aShareRecords': 9, 'distinctACodes': 8, 'aShareCodes': 8, 'coveragePct': 100.0, 'stRecordCount': 3, 'earliestStart': '19940101', 'latestAnnDate': '20260101', 'malformed': 0, 'badRange': 0, 'cappedLeaves': 0, 'latest': {'date': '20261224', 'truthStCount': 2, 'derivedStCount': 2, 'missingCount': 0, 'extraCount': 0, 'mismatchCount': 0, 'staleNameCount': 0}, 'historySamples': []},
            'indexes': [{'code': '000985.CSI', 'name': '中证全指', 'ok': True, 'earliestInWindow': '20180402', 'missingInWindow': 0, 'missingLast1250': 0, 'missingLast750': 0, 'missingLast250': 0, 'completeWindow': True}],
            'history': {'mode': 'sample', 'isSample': True, 'checkedDays': 3, 'windowDays': 2059, 'sampledDates': ['20180401', '20261223', '20261224'], 'aggregate': {'daily': {'minCoveragePct': 98.0, 'avgCoveragePct': 99.0, 'daysBelow100': 1, 'daysWithZeroRows': 0, 'totalMissing': 10, 'maxMissing': 10, 'cappedDays': 0, 'supplementIncompleteDays': 0, 'totalExtra': 0, 'totalInvalid': 0, 'totalDuplicates': 0}, 'adj': {'reference': 'daily', 'minCoveragePct': 100.0, 'avgCoveragePct': 100.0, 'daysMissing': 0, 'totalMissing': 0, 'cappedDays': 0, 'supplementIncompleteDays': 0, 'totalInvalid': 0}, 'limit': {'reference': 'daily', 'minCoveragePct': 100.0, 'avgCoveragePct': 100.0, 'daysMissing': 0, 'totalMissing': 0, 'totalMissingExpected': 1, 'cappedDays': 0, 'supplementIncompleteDays': 0, 'totalInvalid': 0, 'nonACategories': {'北交所': 2}, 'nonASample': ['830001.BJ']}}, 'problemDays': 1, 'problems': [{'date': '20180401', 'expected': 500, 'dailyRows': 490, 'dailyMissing': 10, 'dailyExtra': 0, 'dailyInvalid': 0, 'dailyCapped': False, 'adjMissing': 0, 'limitMissing': 0, 'limitCapped': False, 'unexplainedMissing': 0}]},
            'verdict': ['历史覆盖为抽样模式'],
            'requestCount': 12,
        }
        text = v.render_markdown(report)
        self.assertIn('Tushare 市场情绪接口与历史数据验证报告', text)
        self.assertIn('| stock_st | ST | 不可用 | code=40203; 没有权限 |', text)
        self.assertIn('抽样模式', text)
        self.assertIn('stk_limit 含非 A 股', text)
        self.assertIn('中证全指', text)


if __name__ == '__main__':
    unittest.main()
