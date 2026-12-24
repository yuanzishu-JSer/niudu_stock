"""Verify Tushare permissions and historical coverage for the market sentiment page.

Requires Python 3.10+ and the TUSHARE_TOKEN environment variable. Standard library only.
The default sample mode checks permissions, ST identity, indexes and sampled trading days.
Use --mode full to inspect every trading day in the required 2059-day window.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import os
import re
import sqlite3
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CACHE = ROOT / '.cache' / 'sentiment-verify.sqlite3'
SCHEMA_VERSION = 'sentiment-verify-v1'

OPEN_DAYS_PER_YEAR = 250
LOOKBACK_DAYS = 750
BUFFER_DAYS = 59
# 5-year display (1250) + rolling history (750) + suspension/margin (59).
REQUIRED_DAYS = 5 * OPEN_DAYS_PER_YEAR + LOOKBACK_DAYS + BUFFER_DAYS
STK_LIMIT_CAP = 5800
DAILY_CAP = 6000
SUSPEND_CAP = 5000
NAMECHANGE_SPLIT_THRESHOLD = 1500

TRADE_CAL_FIELDS = ['cal_date', 'exchange', 'is_open', 'pretrade_date']
STOCK_BASIC_FIELDS = ['ts_code', 'symbol', 'name', 'area', 'industry', 'market', 'exchange', 'list_date', 'delist_date']
DAILY_FIELDS = ['ts_code', 'trade_date', 'open', 'high', 'low', 'close', 'pre_close', 'pct_chg', 'vol', 'amount']
ADJ_FIELDS = ['ts_code', 'trade_date', 'adj_factor']
LIMIT_FIELDS = ['ts_code', 'trade_date', 'pre_close', 'up_limit', 'down_limit', 'asset_type', 'exchange']
SUSPEND_FIELDS = ['ts_code', 'trade_date', 'suspend_type', 'suspend_timing']
NAMECHANGE_FIELDS = ['ts_code', 'name', 'start_date', 'end_date', 'ann_date', 'change_reason']
INDEX_FIELDS = ['ts_code', 'trade_date', 'close', 'open', 'high', 'low', 'pre_close', 'pct_chg']

INDEXES = [
    ('000985.CSI', '中证全指'),
    ('000001.SH', '上证指数'),
    ('000300.SH', '沪深300'),
    ('000905.SH', '中证500'),
    ('000852.SH', '中证1000'),
    ('932000.CSI', '中证2000'),
]

ST_NAME_RE = re.compile(r'^S?\*?ST')


def compact(value: str) -> str:
    return str(value or '').replace('-', '').strip()


def is_compact_date(value: str) -> bool:
    if len(value) != 8 or not value.isdigit():
        return False
    try:
        dt.datetime.strptime(value, '%Y%m%d')
        return True
    except ValueError:
        return False


def is_a_share(code: str) -> bool:
    number, _, exchange = str(code or '').upper().partition('.')
    if len(number) != 6 or not number.isdigit():
        return False
    if exchange == 'SH':
        return number.startswith(('60', '68'))
    if exchange == 'SZ':
        return number.startswith(('00', '30'))
    return False


def board_of(code: str) -> str:
    number = str(code or '').partition('.')[0]
    if number.startswith(('688', '689')):
        return '科创板'
    if number.startswith(('300', '301', '302')):
        return '创业板'
    if number.startswith(('60', '00')):
        return '主板'
    return '其他'


def is_st_name(name: str) -> bool:
    return bool(ST_NAME_RE.match(str(name or '').strip().upper()))


def active_on(stock: dict, day: str) -> bool:
    list_date = compact(stock.get('list_date'))
    delist_date = compact(stock.get('delist_date'))
    if not list_date or list_date > day:
        return False
    return not delist_date or delist_date > day


def expected_codes(a_stocks: list[dict], day: str) -> set[str]:
    return {stock['ts_code'] for stock in a_stocks if active_on(stock, day)}


def chunks(values: list, size: int):
    for offset in range(0, len(values), size):
        yield values[offset:offset + size]


def mean(values: list[float]) -> float | None:
    return sum(values) / len(values) if values else None


def finite_positive(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value > 0


def price_issues(row: dict) -> list[str]:
    issues = []
    for field in ('open', 'high', 'low', 'close', 'pre_close'):
        if not finite_positive(row.get(field)):
            issues.append(field)
    if issues:
        return issues
    open_, high, low, close = row['open'], row['high'], row['low'], row['close']
    if high < low or high < max(open_, close) - 1e-9 or low > min(open_, close) + 1e-9:
        issues.append('ohlc')
    pct = row.get('pct_chg')
    if isinstance(pct, (int, float)) and not isinstance(pct, bool) and math.isfinite(pct):
        calculated = (close / row['pre_close'] - 1) * 100
        if abs(calculated - pct) > 0.051:
            issues.append('pct_chg')
    return issues


def limit_issues(row: dict) -> list[str]:
    issues = []
    up = row.get('up_limit')
    down = row.get('down_limit')
    if not finite_positive(up):
        issues.append('up_limit')
    if not finite_positive(down):
        issues.append('down_limit')
    if not issues and down > up + 1e-9:
        issues.append('range')
    return issues


class ApiError(RuntimeError):
    def __init__(self, api_name: str, code, message: str):
        self.api_name = api_name
        self.code = code
        self.msg = message
        super().__init__(f'{api_name}: [{code}] {message}')


def is_rate_limit(message: str, code) -> bool:
    text = f'{message} {code}'.lower()
    return any(key in text for key in ('频率', '每分钟', '流控', '上限', 'too many', 'rate limit'))


class TushareClient:
    def __init__(self, token: str, interval: float = 0.35, timeout: float = 90, retries: int = 2, rate_wait: float = 65.0):
        self.token = token
        self.interval = max(0.0, interval)
        self.timeout = timeout
        self.retries = max(0, retries)
        self.rate_wait = rate_wait
        self.last_call = 0.0
        self.request_count = 0

    def query(self, api_name: str, params: dict | None = None, fields: list[str] | None = None):
        params = params or {}
        body = {'api_name': api_name, 'token': self.token, 'params': params}
        if fields:
            body['fields'] = ','.join(fields)
        payload_bytes = json.dumps(body).encode('utf-8')
        attempt = 0
        while True:
            wait = self.interval - (time.monotonic() - self.last_call)
            if wait > 0:
                time.sleep(wait)
            self.last_call = time.monotonic()
            self.request_count += 1
            request = urllib.request.Request('https://api.tushare.pro', payload_bytes, {'Content-Type': 'application/json'})
            try:
                with urllib.request.urlopen(request, timeout=self.timeout) as response:
                    payload = json.load(response)
            except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
                if attempt < self.retries:
                    time.sleep(min(30.0, 2.0 ** (attempt + 1)))
                    attempt += 1
                    continue
                raise ApiError(api_name, 'network', str(exc)) from exc
            if payload.get('code') == 0:
                data = payload.get('data') or {}
                return list(data.get('fields') or []), list(data.get('items') or [])
            code = payload.get('code')
            message = str(payload.get('msg') or '')
            if attempt < self.retries and is_rate_limit(message, code):
                time.sleep(self.rate_wait)
                attempt += 1
                continue
            raise ApiError(api_name, code, message)


class Cache:
    def __init__(self, path=None):
        self.connection = None
        if path is None:
            return
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        self.connection = sqlite3.connect(str(path))
        self.connection.execute('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
        self.connection.execute('CREATE TABLE IF NOT EXISTS day_check (day TEXT PRIMARY KEY, value TEXT NOT NULL)')
        if self.get_kv('schema') != SCHEMA_VERSION:
            self.connection.execute('DELETE FROM kv')
            self.connection.execute('DELETE FROM day_check')
            self.set_kv('schema', SCHEMA_VERSION)

    def get_kv(self, key: str):
        if self.connection is None:
            return None
        row = self.connection.execute('SELECT value FROM kv WHERE key = ?', (key,)).fetchone()
        return json.loads(row[0]) if row else None

    def set_kv(self, key: str, value) -> None:
        if self.connection is None:
            return
        self.connection.execute('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', (key, json.dumps(value, ensure_ascii=False)))
        self.connection.commit()

    def get_day(self, day: str):
        if self.connection is None:
            return None
        row = self.connection.execute('SELECT value FROM day_check WHERE day = ?', (day,)).fetchone()
        return json.loads(row[0]) if row else None

    def set_day(self, day: str, value) -> None:
        if self.connection is None:
            return
        self.connection.execute('INSERT OR REPLACE INTO day_check (day, value) VALUES (?, ?)', (day, json.dumps(value, ensure_ascii=False)))
        self.connection.commit()


def rows_as_dicts(fields: list[str], items: list[list]) -> list[dict]:
    return [dict(zip(fields, item)) for item in items]


def fetch_trade_calendar(client: TushareClient, end: str) -> list[str]:
    open_days = set()
    for year in range(1990, int(end[:4]) + 1, 5):
        chunk_start = f'{year}0101'
        chunk_end = min(end, f'{min(year + 4, int(end[:4]))}1231')
        if chunk_start > end:
            break
        fields, items = client.query(
            'trade_cal',
            {'exchange': 'SSE', 'start_date': chunk_start, 'end_date': chunk_end, 'is_open': '1'},
            TRADE_CAL_FIELDS,
        )
        for row in rows_as_dicts(fields, items):
            day = compact(row.get('cal_date'))
            if is_compact_date(day):
                open_days.add(day)
    return sorted(open_days)


def fetch_stock_basic(client: TushareClient):
    rows = []
    warnings = []
    for exchange in ('SSE', 'SZSE', 'BSE'):
        for status in ('L', 'D', 'P'):
            try:
                fields, items = client.query(
                    'stock_basic',
                    {'exchange': exchange, 'list_status': status},
                    STOCK_BASIC_FIELDS,
                )
            except ApiError as exc:
                warnings.append(f'{exchange}/{status}: {exc}')
                continue
            for row in rows_as_dicts(fields, items):
                row['_query_status'] = status
                row['_query_exchange'] = exchange
                rows.append(row)
    return rows, warnings


def fetch_namechange(client: TushareClient, start: str, end: str):
    rows = []
    capped_leaves = 0

    def fetch_window(window_start: str, window_end: str):
        nonlocal capped_leaves
        fields, items = client.query(
            'namechange',
            {'start_date': window_start, 'end_date': window_end},
            NAMECHANGE_FIELDS,
        )
        if len(items) >= NAMECHANGE_SPLIT_THRESHOLD and window_start < window_end:
            left_date = dt.datetime.strptime(window_start, '%Y%m%d').date()
            right_date = dt.datetime.strptime(window_end, '%Y%m%d').date()
            midpoint = left_date + dt.timedelta(days=(right_date - left_date).days // 2)
            left = fetch_window(window_start, midpoint.strftime('%Y%m%d'))
            right = fetch_window((midpoint + dt.timedelta(days=1)).strftime('%Y%m%d'), window_end)
            return left + right
        if len(items) >= NAMECHANGE_SPLIT_THRESHOLD:
            capped_leaves += 1
        return rows_as_dicts(fields, items)

    for year in range(int(start[:4]), int(end[:4]) + 1):
        window_start = max(start, f'{year}0101')
        window_end = min(end, f'{year}1231')
        if window_start > window_end:
            continue
        rows.extend(fetch_window(window_start, window_end))
    return rows, capped_leaves


def fetch_index_daily(client: TushareClient, code: str, start: str, end: str) -> list[dict]:
    rows = []
    cursor = dt.datetime.strptime(start, '%Y%m%d').date()
    end_date = dt.datetime.strptime(end, '%Y%m%d').date()
    while cursor <= end_date:
        chunk_end = min(end_date, dt.date(cursor.year + 1, 12, 31))
        fields, items = client.query(
            'index_daily',
            {'ts_code': code, 'start_date': cursor.strftime('%Y%m%d'), 'end_date': chunk_end.strftime('%Y%m%d')},
            INDEX_FIELDS,
        )
        rows.extend(rows_as_dicts(fields, items))
        cursor = chunk_end + dt.timedelta(days=1)
    return rows


def dedupe_keep_last(rows: list[dict], key: str) -> tuple[list[dict], int]:
    mapping = {}
    duplicates = 0
    for row in rows:
        value = row.get(key)
        if value in mapping:
            duplicates += 1
        mapping[value] = row
    return list(mapping.values()), duplicates


def sample_dates(window: list[str], sample_count: int, recent_count: int) -> list[str]:
    if sample_count >= len(window):
        return list(window)
    chosen = set()
    if sample_count <= 1:
        chosen.add(window[-1])
    else:
        for index in range(sample_count):
            position = round(index * (len(window) - 1) / (sample_count - 1))
            chosen.add(window[position])
    chosen.update(window[-max(1, recent_count):])
    return sorted(chosen)


class Verifier:
    def __init__(self, client: TushareClient, cache: Cache, args):
        self.client = client
        self.cache = cache
        self.args = args
        self.end = args.end
        self.permissions: list[dict] = []
        self.permission_map: dict[str, dict] = {}
        self.multi_code_support: dict[str, bool] = {}
        self.window: list[str] = []
        self.a_stocks: list[dict] = []
        self.stock_basic_rows: list[dict] = []
        self.stock_basic_warnings: list[str] = []

    def allowed(self, api_name: str) -> bool:
        entry = self.permission_map.get(api_name)
        return bool(entry and entry['ok'])

    def probe(self, api_name: str, purpose: str, call) -> dict:
        try:
            fields, items = call()
            detail = f'{len(items)} 行'
            if fields:
                detail += f'；字段: {",".join(fields[:6])}'
            entry = {'api': api_name, 'purpose': purpose, 'ok': True, 'detail': detail, 'code': 0, 'message': ''}
        except ApiError as exc:
            entry = {'api': api_name, 'purpose': purpose, 'ok': False, 'detail': '', 'code': exc.code, 'message': exc.msg}
        self.permissions.append(entry)
        self.permission_map[api_name] = entry
        return entry

    def cached(self, key: str, producer):
        cached = self.cache.get_kv(key)
        if cached is not None:
            return cached
        value = producer()
        self.cache.set_kv(key, value)
        return value

    def supplement_by_codes(self, api_name: str, day: str, codes: list[str], fields: list[str], known_present: set[str]):
        """Fetch capped rows by code batches. Returns (rows, complete_flag)."""
        if not codes:
            return [], True
        if api_name not in self.multi_code_support:
            probe_codes = sorted(known_present)[:3]
            if len(probe_codes) < 2:
                self.multi_code_support[api_name] = False
            else:
                try:
                    _, items = self.client.query(api_name, {'trade_date': day, 'ts_code': ','.join(probe_codes)}, fields)
                    returned = {str(item[0]) for item in items}
                    self.multi_code_support[api_name] = len(returned & set(probe_codes)) >= 2
                except ApiError:
                    self.multi_code_support[api_name] = False
        rows = []
        if self.multi_code_support[api_name]:
            for batch in chunks(codes, 500):
                batch_fields, items = self.client.query(
                    api_name, {'trade_date': day, 'ts_code': ','.join(batch)}, fields,
                )
                rows.extend(rows_as_dicts(batch_fields, items))
            return rows, True
        # Some endpoints may not accept comma-separated codes. Only fetch a small missing set one by one.
        if len(codes) > 300:
            return [], False
        for code in codes:
            batch_fields, items = self.client.query(api_name, {'trade_date': day, 'ts_code': code}, fields)
            rows.extend(rows_as_dicts(batch_fields, items))
        return rows, True

    def check_day(self, day: str) -> dict:
        cached = self.cache.get_day(day)
        if cached is not None:
            return cached
        expected = expected_codes(self.a_stocks, day)
        summary: dict = {'date': day, 'expected': len(expected)}
        daily_present: set[str] = set()

        if self.allowed('daily'):
            fields, items = self.client.query('daily', {'trade_date': day}, DAILY_FIELDS)
            rows = rows_as_dicts(fields, items)
            by_code = {}
            duplicates = 0
            non_a = 0
            invalid_count = 0
            invalid_samples = []
            for row in rows:
                code = str(row.get('ts_code') or '')
                if not is_a_share(code):
                    non_a += 1
                    continue
                if code in by_code:
                    duplicates += 1
                by_code[code] = row
                issues = price_issues(row)
                if issues:
                    invalid_count += 1
                    if len(invalid_samples) < 5:
                        invalid_samples.append({'code': code, 'issues': issues})
            capped = len(items) >= DAILY_CAP
            supplement_complete = True
            if capped and expected - set(by_code):
                extra_rows, supplement_complete = self.supplement_by_codes(
                    'daily', day, sorted(expected - set(by_code)), DAILY_FIELDS, set(by_code),
                )
                for row in extra_rows:
                    code = str(row.get('ts_code') or '')
                    if not is_a_share(code) or code in by_code:
                        continue
                    by_code[code] = row
                    issues = price_issues(row)
                    if issues:
                        invalid_count += 1
                        if len(invalid_samples) < 5:
                            invalid_samples.append({'code': code, 'issues': issues})
            present = set(by_code)
            daily_present = present
            missing = expected - present
            extra = present - expected
            coverage = round(len(present) / len(expected) * 100, 3) if expected else None
            summary['daily'] = {
                'rows': len(items),
                'a_rows': len(present),
                'non_a_rows': non_a,
                'coveragePct': coverage,
                'missing': len(missing),
                'missingSample': sorted(missing)[:10],
                'extra': len(extra),
                'extraSample': sorted(extra)[:10],
                'duplicates': duplicates,
                'invalid': invalid_count,
                'invalidSample': invalid_samples,
                'capped': capped,
                'supplementComplete': supplement_complete,
            }

        if self.allowed('adj_factor'):
            fields, items = self.client.query('adj_factor', {'trade_date': day}, ADJ_FIELDS)
            rows = rows_as_dicts(fields, items)
            by_code = {}
            duplicates = 0
            invalid_count = 0
            invalid_samples = []
            for row in rows:
                code = str(row.get('ts_code') or '')
                if not is_a_share(code):
                    continue
                if code in by_code:
                    duplicates += 1
                by_code[code] = row
                factor = row.get('adj_factor')
                if not finite_positive(factor):
                    invalid_count += 1
                    if len(invalid_samples) < 5:
                        invalid_samples.append(code)
            reference = daily_present if 'daily' in summary else expected
            capped = len(items) >= DAILY_CAP
            supplement_complete = True
            missing_reference = reference - set(by_code)
            if capped and missing_reference:
                extra_rows, supplement_complete = self.supplement_by_codes(
                    'adj_factor', day, sorted(missing_reference), ADJ_FIELDS, set(by_code),
                )
                for row in extra_rows:
                    code = str(row.get('ts_code') or '')
                    if not is_a_share(code) or code in by_code:
                        continue
                    by_code[code] = row
                    factor = row.get('adj_factor')
                    if not finite_positive(factor):
                        invalid_count += 1
                        if len(invalid_samples) < 5:
                            invalid_samples.append(code)
            present = set(by_code)
            missing_ref = reference - present
            missing_expected = expected - present
            coverage_ref = round(len(reference & present) / len(reference) * 100, 3) if reference else None
            summary['adj'] = {
                'rows': len(items),
                'a_rows': len(present),
                'coverageRefPct': coverage_ref,
                'missingDaily': len(missing_ref),
                'missingDailySample': sorted(missing_ref)[:10],
                'missingExpected': len(missing_expected),
                'duplicates': duplicates,
                'invalid': invalid_count,
                'invalidSample': invalid_samples,
                'capped': capped,
                'supplementComplete': supplement_complete,
                'reference': 'daily' if 'daily' in summary else 'expected',
            }

        if self.allowed('stk_limit'):
            fields, items = self.client.query('stk_limit', {'trade_date': day}, LIMIT_FIELDS)
            rows = rows_as_dicts(fields, items)
            a_rows = {}
            non_a_categories: dict[str, int] = {}
            non_a_samples = []
            duplicates = 0
            for row in rows:
                code = str(row.get('ts_code') or '')
                if not is_a_share(code):
                    number, _, exchange = code.upper().partition('.')
                    if exchange == 'BJ':
                        category = '北交所'
                    elif code.upper().endswith(('.SH', '.SZ')) and number.startswith(('900', '200')):
                        category = 'B股'
                    elif code.upper().endswith(('.SH', '.SZ')):
                        category = '基金/其他'
                    else:
                        category = '其他'
                    non_a_categories[category] = non_a_categories.get(category, 0) + 1
                    if len(non_a_samples) < 5:
                        non_a_samples.append(code)
                    continue
                if code in a_rows:
                    duplicates += 1
                a_rows[code] = row
            capped = len(items) >= STK_LIMIT_CAP
            reference = daily_present if 'daily' in summary else expected
            supplement_complete = True
            missing_reference = reference - set(a_rows)
            if capped and missing_reference:
                extra_rows, supplement_complete = self.supplement_by_codes(
                    'stk_limit', day, sorted(missing_reference), LIMIT_FIELDS, set(a_rows) or reference,
                )
                for row in extra_rows:
                    code = str(row.get('ts_code') or '')
                    if not is_a_share(code) or code in a_rows:
                        continue
                    a_rows[code] = row
            present = set(a_rows)
            invalid_count = 0
            invalid_samples = []
            for code, row in a_rows.items():
                issues = limit_issues(row)
                if issues:
                    invalid_count += 1
                    if len(invalid_samples) < 5:
                        invalid_samples.append({'code': code, 'issues': issues})
            missing_ref = reference - present
            missing_expected = expected - present
            coverage_ref = round(len(reference & present) / len(reference) * 100, 3) if reference else None
            summary['limit'] = {
                'rows': len(items),
                'a_rows': len(present),
                'non_a_rows': sum(non_a_categories.values()),
                'non_a_categories': non_a_categories,
                'non_a_sample': non_a_samples,
                'capped': capped,
                'supplementComplete': supplement_complete,
                'coverageRefPct': coverage_ref,
                'missingDaily': len(missing_ref),
                'missingDailySample': sorted(missing_ref)[:10],
                'missingExpected': len(missing_expected),
                'duplicates': duplicates,
                'invalid': invalid_count,
                'invalidSample': invalid_samples,
                'reference': 'daily' if 'daily' in summary else 'expected',
            }

        if self.allowed('suspend_d') and 'daily' in summary:
            fields, items = self.client.query(
                'suspend_d', {'trade_date': day, 'suspend_type': 'S'}, SUSPEND_FIELDS,
            )
            rows = rows_as_dicts(fields, items)
            suspended = {
                str(row.get('ts_code') or '') for row in rows
                if str(row.get('suspend_type') or 'S') == 'S' and is_a_share(str(row.get('ts_code') or ''))
            }
            missing_expected = expected - daily_present
            unexplained = missing_expected - suspended
            summary['suspend'] = {
                'rows': len(items),
                'capped': len(items) >= SUSPEND_CAP,
                'confirmed': len(suspended & expected),
                'coveredMissing': len(suspended & missing_expected),
                'unexplainedMissing': len(unexplained),
                'unexplainedSample': sorted(unexplained)[:10],
                'suspendedButPresent': len(suspended & daily_present),
            }

        self.cache.set_day(day, summary)
        return summary

    def analyze_stock_basic(self, rows: list[dict], warnings: list[str], latest_open: str) -> dict:
        by_code = {}
        duplicates = 0
        for row in rows:
            code = str(row.get('ts_code') or '')
            if not code:
                continue
            if code in by_code:
                duplicates += 1
            by_code[code] = row
        unique = list(by_code.values())
        a_stocks = [row for row in unique if is_a_share(row.get('ts_code'))]
        by_status = {}
        by_board = {}
        for row in a_stocks:
            status = row.get('_query_status') or '未知'
            by_status[status] = by_status.get(status, 0) + 1
            board = board_of(row.get('ts_code'))
            by_board[board] = by_board.get(board, 0) + 1
        missing_list_date = sum(1 for row in a_stocks if not compact(row.get('list_date')))
        bad_delist = sum(
            1 for row in a_stocks
            if compact(row.get('delist_date')) and compact(row.get('list_date')) and compact(row.get('delist_date')) <= compact(row.get('list_date'))
        )
        delisted = [row for row in a_stocks if compact(row.get('delist_date'))]
        list_dates = [compact(row.get('list_date')) for row in a_stocks if is_compact_date(compact(row.get('list_date')))]
        delist_dates = [compact(row.get('delist_date')) for row in delisted if is_compact_date(compact(row.get('delist_date')))]
        active = [row for row in a_stocks if active_on(row, latest_open)]
        return {
            'rows': len(rows),
            'uniqueCodes': len(unique),
            'duplicates': duplicates,
            'aShareCodes': len(a_stocks),
            'nonAShareCodes': len(unique) - len(a_stocks),
            'byStatus': by_status,
            'byBoard': by_board,
            'missingListDate': missing_list_date,
            'badDelistRange': bad_delist,
            'delistedWithDate': len(delisted),
            'earliestListDate': min(list_dates) if list_dates else None,
            'latestDelistDate': max(delist_dates) if delist_dates else None,
            'activeOnLatestOpen': len(active),
            'warnings': warnings,
            '_a_stocks': a_stocks,
        }

    def analyze_namechange(self, raw_rows: list[dict], capped_leaves: int, a_stocks: list[dict], latest_open: str) -> dict:
        malformed = 0
        missing_start = 0
        bad_range = 0
        seen = set()
        records = []
        for row in raw_rows:
            code = str(row.get('ts_code') or '').strip()
            name = str(row.get('name') or '').strip()
            start = compact(row.get('start_date'))
            end_raw = compact(row.get('end_date'))
            end = end_raw or None
            if not code or not name:
                malformed += 1
                continue
            if not start:
                missing_start += 1
                continue
            if not is_compact_date(start) or (end is not None and not is_compact_date(end)):
                malformed += 1
                continue
            if end is not None and end < start:
                bad_range += 1
                continue
            ann_date = compact(row.get('ann_date'))
            key = (code, name, start, end, ann_date, str(row.get('change_reason') or ''))
            if key in seen:
                continue
            seen.add(key)
            records.append({'ts_code': code, 'name': name, 'start_date': start, 'end_date': end, 'ann_date': ann_date})
        a_stock_codes = {stock['ts_code'] for stock in a_stocks}
        a_records = [record for record in records if record['ts_code'] in a_stock_codes]
        by_code: dict[str, list[dict]] = {}
        for record in a_records:
            by_code.setdefault(record['ts_code'], []).append(record)
        for intervals in by_code.values():
            intervals.sort(key=lambda item: item['start_date'])
        codes_with_records = set(by_code)

        stock_by_code = {stock['ts_code']: stock for stock in a_stocks}

        def st_codes_on(day: str, target_codes: set[str] | None = None) -> set[str]:
            target = target_codes if target_codes is not None else set(by_code)
            result = set()
            for code in target:
                for interval in by_code.get(code, []):
                    if interval['start_date'] <= day and (interval['end_date'] is None or day <= interval['end_date']):
                        if is_st_name(interval['name']):
                            result.add(code)
                        break
            return result

        active_latest = {stock['ts_code'] for stock in a_stocks if active_on(stock, latest_open)}
        truth_latest = {
            stock['ts_code'] for stock in a_stocks
            if stock['ts_code'] in active_latest and is_st_name(stock.get('name'))
        }
        derived_latest = st_codes_on(latest_open, active_latest)
        missing_st = truth_latest - derived_latest
        extra_st = derived_latest - truth_latest
        stale_samples = []
        stale_count = 0
        for code in active_latest:
            intervals = by_code.get(code)
            if not intervals:
                continue
            covering = [
                item for item in intervals
                if item['start_date'] <= latest_open and (item['end_date'] is None or latest_open <= item['end_date'])
            ]
            if not covering:
                continue
            latest_interval = max(covering, key=lambda item: item['start_date'])
            stock = stock_by_code.get(code)
            if stock and str(stock.get('name') or '').strip() != latest_interval['name']:
                stale_count += 1
                if len(stale_samples) < 5:
                    stale_samples.append({'code': code, 'stockBasic': stock.get('name'), 'namechange': latest_interval['name']})
        st_record_count = sum(1 for record in a_records if is_st_name(record['name']))
        earliest_start = min((record['start_date'] for record in a_records), default=None)
        latest_ann = max((record['ann_date'] for record in a_records if is_compact_date(record['ann_date'])), default=None)
        # Year-end sample of derived ST counts in the required window.
        history_samples = []
        by_year = {}
        for day in self.window:
            by_year[day[:4]] = day
        for year in sorted(by_year):
            day = by_year[year]
            active_codes = {stock['ts_code'] for stock in a_stocks if active_on(stock, day)}
            history_samples.append({'date': day, 'stCount': len(st_codes_on(day, active_codes))})
        return {
            'ok': True,
            'rawRows': len(raw_rows),
            'records': len(records),
            'aShareRecords': len(a_records),
            'distinctACodes': len(codes_with_records),
            'aShareCodes': len(a_stock_codes),
            'coveragePct': round(len(codes_with_records) / len(a_stock_codes) * 100, 2) if a_stock_codes else None,
            'stRecordCount': st_record_count,
            'earliestStart': earliest_start,
            'latestAnnDate': latest_ann,
            'malformed': malformed + missing_start,
            'missingStart': missing_start,
            'badRange': bad_range,
            'cappedLeaves': capped_leaves,
            'latest': {
                'date': latest_open,
                'truthStCount': len(truth_latest),
                'derivedStCount': len(derived_latest),
                'missingCount': len(missing_st),
                'missingSample': sorted(missing_st)[:20],
                'extraCount': len(extra_st),
                'extraSample': sorted(extra_st)[:20],
                'mismatchCount': len(missing_st) + len(extra_st),
                'staleNameCount': stale_count,
                'staleSample': stale_samples,
            },
            'historySamples': history_samples,
        }

    @staticmethod
    def analyze_index(code: str, name: str, rows: list[dict], window: list[str], error: str | None = None) -> dict:
        if error is not None:
            return {'code': code, 'name': name, 'ok': False, 'error': error}
        by_date = {}
        duplicates = 0
        for row in rows:
            day = compact(row.get('trade_date'))
            if day in by_date:
                duplicates += 1
            by_date[day] = row
        valid = {}
        invalid_close = 0
        for day, row in by_date.items():
            close = row.get('close')
            if finite_positive(close):
                valid[day] = close
            else:
                invalid_close += 1
        present = [day for day in window if day in valid]
        missing = [day for day in window if day not in valid]

        def missing_tail(count: int) -> int:
            tail = window[-count:]
            return sum(1 for day in tail if day not in valid)

        return {
            'code': code,
            'name': name,
            'ok': True,
            'rows': len(rows),
            'duplicates': duplicates,
            'invalidClose': invalid_close,
            'earliestInWindow': present[0] if present else None,
            'latestInWindow': present[-1] if present else None,
            'missingInWindow': len(missing),
            'missingSample': missing[:10],
            'coveragePct': round(len(present) / len(window) * 100, 3) if window else 0.0,
            'missingLast250': missing_tail(250),
            'missingLast750': missing_tail(750),
            'missingLast1250': missing_tail(1250),
            'completeWindow': len(missing) == 0,
        }

    def run(self) -> dict:
        report: dict = {
            'generatedAt': dt.datetime.now(dt.timezone.utc).isoformat(),
            'end': self.end,
            'requestedMode': self.args.mode,
            'requiredWindowDays': REQUIRED_DAYS,
            'permissions': self.permissions,
            'notes': [],
        }

        # 1. Calendar permission, then full calendar (cached).
        self.probe(
            'trade_cal', '交易日历与历史窗口',
            lambda: self.client.query(
                'trade_cal',
                {'exchange': 'SSE', 'start_date': (dt.datetime.strptime(self.end, '%Y%m%d').date() - dt.timedelta(days=14)).strftime('%Y%m%d'),
                 'end_date': self.end, 'is_open': '1'},
                TRADE_CAL_FIELDS,
            ),
        )
        if not self.allowed('trade_cal'):
            report['fatal'] = f"trade_cal 不可用: {self.permission_map['trade_cal']['message']}"
            return report
        open_days = self.cached(f'calendar:{self.end}', lambda: fetch_trade_calendar(self.client, self.end))
        open_days = [day for day in open_days if day <= self.end]
        if not open_days:
            report['fatal'] = '交易日历为空，无法继续。'
            return report
        latest_open = open_days[-1]
        window = open_days[-REQUIRED_DAYS:]
        self.window = window
        report['calendar'] = {
            'firstOpen': open_days[0],
            'lastOpen': latest_open,
            'totalOpenDays': len(open_days),
            'windowDays': len(window),
            'windowStart': window[0],
            'windowEnd': window[-1],
            'shortfallDays': max(0, REQUIRED_DAYS - len(window)),
            'duplicateCount': len(open_days) - len(set(open_days)),
        }
        report['requiredWindow'] = {
            'days': REQUIRED_DAYS,
            'actualDays': len(window),
            'start': window[0],
            'end': window[-1],
            'displayYears': 5,
            'lookbackDays': LOOKBACK_DAYS,
            'bufferDays': BUFFER_DAYS,
        }
        probe_day = window[-6] if len(window) >= 6 else latest_open

        # 2. Stock universe.
        self.probe(
            'stock_basic', '历史上市/退市样本',
            lambda: self.client.query('stock_basic', {'exchange': 'SSE', 'list_status': 'L'}, STOCK_BASIC_FIELDS),
        )
        stock_basic_ok = self.allowed('stock_basic')
        if stock_basic_ok:
            cached_basic = self.cached('stock_basic', lambda: self._fetch_stock_basic_payload())
            basic_rows = cached_basic['rows']
            warnings = cached_basic.get('warnings') or []
            self.stock_basic_rows = basic_rows
            basic_summary = self.analyze_stock_basic(basic_rows, warnings, latest_open)
            self.a_stocks = basic_summary.pop('_a_stocks')
            report['stockBasic'] = basic_summary
        else:
            report['stockBasic'] = {'ok': False, 'error': self.permission_map['stock_basic']['message']}

        # 3. Remaining permissions.
        self.probe(
            'daily', '未复权日线行情',
            lambda: self.client.query('daily', {'trade_date': probe_day}, DAILY_FIELDS),
        )
        self.probe(
            'adj_factor', '复权因子',
            lambda: self.client.query('adj_factor', {'trade_date': probe_day}, ADJ_FIELDS),
        )
        self.probe(
            'stk_limit', '每日涨跌停价格',
            lambda: self.client.query('stk_limit', {'trade_date': probe_day}, LIMIT_FIELDS),
        )
        self.probe(
            'namechange', '历史名称变更 / ST 身份还原',
            lambda: self.client.query(
                'namechange',
                {'start_date': probe_day, 'end_date': probe_day},
                NAMECHANGE_FIELDS,
            ),
        )
        self.probe(
            'stock_st', 'ST 股票列表（官方要求 3000 积分）',
            lambda: self.client.query('stock_st', {'trade_date': probe_day}, ['ts_code', 'name', 'trade_date', 'type', 'type_name']),
        )
        self.probe(
            'suspend_d', '每日停复牌信息（辅助区分停牌与采集断档）',
            lambda: self.client.query('suspend_d', {'trade_date': probe_day, 'suspend_type': 'S'}, SUSPEND_FIELDS),
        )
        self.probe(
            'index_daily', '对比指数日线行情',
            lambda: self.client.query(
                'index_daily',
                {'ts_code': INDEXES[0][0], 'start_date': (dt.datetime.strptime(probe_day, '%Y%m%d').date() - dt.timedelta(days=20)).strftime('%Y%m%d'), 'end_date': probe_day},
                INDEX_FIELDS,
            ),
        )

        # 4. Namechange full coverage / latest ST reconciliation.
        namechange_entry = self.permission_map['namechange']
        if namechange_entry['ok'] and stock_basic_ok:
            payload = self.cached(
                f'namechange:{window[0]}:{self.end}',
                lambda: self._fetch_namechange_payload(),
            )
            raw_rows = payload['rows']
            capped_leaves = payload.get('cappedLeaves', 0)
            report['namechange'] = self.analyze_namechange(raw_rows, capped_leaves, self.a_stocks, latest_open)
        else:
            report['namechange'] = {
                'ok': False,
                'error': namechange_entry.get('message') if not namechange_entry['ok'] else 'stock_basic 不可用',
            }

        # 5. Index coverage.
        index_results = []
        index_allowed = self.permission_map['index_daily']['ok']
        for code, name in INDEXES:
            if not index_allowed:
                index_results.append(self.analyze_index(code, name, [], window, error=self.permission_map['index_daily']['message']))
                continue
            try:
                rows = self.cached(
                    f'index:{code}:{window[0]}:{window[-1]}',
                    lambda code=code: fetch_index_daily(self.client, code, window[0], window[-1]),
                )
                index_results.append(self.analyze_index(code, name, rows, window))
            except ApiError as exc:
                index_results.append(self.analyze_index(code, name, [], window, error=str(exc)))
        report['indexes'] = index_results

        # 6. Day-level checks.
        if stock_basic_ok:
            if self.args.mode == 'full':
                dates = list(window)
            else:
                dates = sample_dates(window, self.args.samples, self.args.recent)
            day_results = []
            audited_flag = 'audit-day-check'
            for index, day in enumerate(dates, start=1):
                if self.args.progress and (index == 1 or index == len(dates) or index % self.args.progress == 0):
                    print(f'[... {index}/{len(dates)} {day}]', flush=True)
                day_results.append(self.check_day(day))
            report['history'] = self.build_history_report(day_results, dates, window, audited_flag)
        else:
            report['history'] = {'mode': self.args.mode, 'checkedDays': 0, 'windowDays': len(window), 'error': 'stock_basic 不可用，未检查逐日覆盖'}

        report['requestCount'] = self.client.request_count
        report['verdict'] = self.build_verdict(report)
        report['permissions'] = self.permissions
        return report

    def _fetch_stock_basic_payload(self):
        rows, warnings = fetch_stock_basic(self.client)
        if not rows:
            raise ApiError('stock_basic', 'empty', 'No stock_basic rows returned; check permissions and params.')
        return {'rows': rows, 'warnings': warnings}

    def _fetch_namechange_payload(self):
        rows, capped_leaves = fetch_namechange(self.client, '19900101', self.end)
        return {'rows': rows, 'cappedLeaves': capped_leaves}

    def build_history_report(self, day_results: list[dict], dates: list[str], window: list[str], _flag: str) -> dict:
        mode = self.args.mode
        report: dict = {
            'mode': mode,
            'checkedDays': len(day_results),
            'windowDays': len(window),
            'dates': dates if mode == 'sample' else [window[0], window[-1]],
            'isSample': mode == 'sample',
        }
        daily_results = [item['daily'] for item in day_results if 'daily' in item]
        adj_results = [item['adj'] for item in day_results if 'adj' in item]
        limit_results = [item['limit'] for item in day_results if 'limit' in item]
        suspend_results = [item['suspend'] for item in day_results if 'suspend' in item]
        aggregate: dict = {}
        if daily_results:
            coverages = [item['coveragePct'] for item in daily_results if item['coveragePct'] is not None]
            aggregate['daily'] = {
                'days': len(daily_results),
                'minCoveragePct': min(coverages) if coverages else None,
                'avgCoveragePct': round(mean(coverages), 3) if coverages else None,
                'daysBelow100': sum(1 for item in daily_results if item['missing'] > 0),
                'daysWithZeroRows': sum(1 for item in daily_results if item['a_rows'] == 0),
                'totalMissing': sum(item['missing'] for item in daily_results),
                'maxMissing': max((item['missing'] for item in daily_results), default=0),
                'cappedDays': sum(1 for item in daily_results if item['capped']),
                'supplementIncompleteDays': sum(1 for item in daily_results if not item['supplementComplete']),
                'totalExtra': sum(item['extra'] for item in daily_results),
                'totalInvalid': sum(item['invalid'] for item in daily_results),
                'totalDuplicates': sum(item['duplicates'] for item in daily_results),
            }
        if adj_results:
            coverages = [item['coverageRefPct'] for item in adj_results if item['coverageRefPct'] is not None]
            aggregate['adj'] = {
                'days': len(adj_results),
                'minCoveragePct': min(coverages) if coverages else None,
                'avgCoveragePct': round(mean(coverages), 3) if coverages else None,
                'daysMissing': sum(1 for item in adj_results if item['missingDaily'] > 0),
                'totalMissing': sum(item['missingDaily'] for item in adj_results),
                'cappedDays': sum(1 for item in adj_results if item['capped']),
                'supplementIncompleteDays': sum(1 for item in adj_results if not item['supplementComplete']),
                'totalInvalid': sum(item['invalid'] for item in adj_results),
                'totalDuplicates': sum(item['duplicates'] for item in adj_results),
                'reference': 'daily' if daily_results else 'expected',
            }
        if limit_results:
            coverages = [item['coverageRefPct'] for item in limit_results if item['coverageRefPct'] is not None]
            categories: dict[str, int] = {}
            for item in limit_results:
                for key, value in (item.get('non_a_categories') or {}).items():
                    categories[key] = categories.get(key, 0) + value
            aggregate['limit'] = {
                'days': len(limit_results),
                'minCoveragePct': min(coverages) if coverages else None,
                'avgCoveragePct': round(mean(coverages), 3) if coverages else None,
                'cappedDays': sum(1 for item in limit_results if item['capped']),
                'supplementIncompleteDays': sum(1 for item in limit_results if not item['supplementComplete']),
                'daysMissing': sum(1 for item in limit_results if item['missingDaily'] > 0),
                'totalMissing': sum(item['missingDaily'] for item in limit_results),
                'totalMissingExpected': sum(item['missingExpected'] for item in limit_results),
                'totalInvalid': sum(item['invalid'] for item in limit_results),
                'totalDuplicates': sum(item['duplicates'] for item in limit_results),
                'nonACategories': categories,
                'nonASample': next((item['non_a_sample'] for item in reversed(limit_results) if item.get('non_a_sample')), []),
                'reference': 'daily' if daily_results else 'expected',
            }
        if suspend_results:
            aggregate['suspend'] = {
                'days': len(suspend_results),
                'confirmedSuspended': sum(item['confirmed'] for item in suspend_results),
                'coveredMissing': sum(item['coveredMissing'] for item in suspend_results),
                'unexplainedMissing': sum(item['unexplainedMissing'] for item in suspend_results),
                'daysWithUnexplained': sum(1 for item in suspend_results if item['unexplainedMissing'] > 0),
                'cappedDays': sum(1 for item in suspend_results if item['capped']),
                'suspendedButPresent': sum(item['suspendedButPresent'] for item in suspend_results),
            }

        problems = []
        for result in day_results:
            daily = result.get('daily') or {}
            adj = result.get('adj') or {}
            limit = result.get('limit') or {}
            suspend = result.get('suspend') or {}
            unexplained = suspend.get('unexplainedMissing', 0) if suspend else 0
            severity = (
                unexplained * 10000
                + (limit.get('missingDaily', 0) + adj.get('missingDaily', 0)) * 1000
                + (daily.get('invalid', 0) + adj.get('invalid', 0) + limit.get('invalid', 0)) * 500
                + daily.get('missing', 0) * 10
                + (100 if daily.get('capped') or adj.get('capped') or limit.get('capped') else 0)
            )
            has_issue = (
                unexplained > 0
                or daily.get('missing', 0) > 0
                or daily.get('extra', 0) > 0
                or daily.get('invalid', 0) > 0
                or daily.get('capped')
                or daily.get('a_rows', 1) == 0
                or adj.get('missingDaily', 0) > 0
                or adj.get('invalid', 0) > 0
                or adj.get('capped')
                or limit.get('missingDaily', 0) > 0
                or limit.get('invalid', 0) > 0
                or limit.get('capped')
                or not adj.get('supplementComplete', True)
                or not limit.get('supplementComplete', True)
            )
            if has_issue:
                problems.append((severity, result))
        problems.sort(key=lambda item: (-item[0], item[1]['date']))
        problem_rows = []
        for _, item in problems[:30]:
            daily = item.get('daily') or {}
            adj = item.get('adj') or {}
            limit = item.get('limit') or {}
            suspend = item.get('suspend') or {}
            problem_rows.append({
                'date': item['date'],
                'expected': item.get('expected'),
                'dailyRows': daily.get('a_rows'),
                'dailyMissing': daily.get('missing'),
                'dailyExtra': daily.get('extra'),
                'dailyInvalid': daily.get('invalid'),
                'dailyCapped': daily.get('capped'),
                'adjMissing': adj.get('missingDaily'),
                'adjInvalid': adj.get('invalid'),
                'limitMissing': limit.get('missingDaily'),
                'limitInvalid': limit.get('invalid'),
                'limitCapped': limit.get('capped'),
                'limitMissingExpected': limit.get('missingExpected'),
                'unexplainedMissing': suspend.get('unexplainedMissing') if suspend else None,
                'missingSample': daily.get('missingSample', []),
            })
        report['aggregate'] = aggregate
        report['problemDays'] = len(problems)
        report['problems'] = problem_rows
        report['sampledDates'] = dates if mode == 'sample' else None
        return report

    def build_verdict(self, report: dict) -> list[str]:
        notes = []
        by_api = {item['api']: item for item in self.permissions}
        required = ['trade_cal', 'stock_basic', 'daily', 'adj_factor', 'stk_limit', 'index_daily', 'namechange']
        for api in required:
            entry = by_api.get(api)
            if entry and not entry['ok']:
                notes.append(f'接口 {api} 不可用（code={entry["code"]}）：{entry["message"]}')
        st_entry = by_api.get('stock_st')
        if st_entry and not st_entry['ok']:
            notes.append('stock_st 不可用（文档要求 3000 积分）；按设计文档使用 namechange 还原历史 ST 身份。')
        suspend_entry = by_api.get('suspend_d')
        if suspend_entry and not suspend_entry['ok']:
            notes.append('suspend_d 不可用，无法仅凭接口区分确认停牌与采集缺漏，逐日缺失需保守解读。')
        basic = report.get('stockBasic') or {}
        if basic.get('ok', True) and basic.get('aShareCodes'):
            if basic.get('delistedWithDate', 0) == 0:
                notes.append('stock_basic 未发现带退市日期的 A 股记录，无法按历史上市范围保留退市股票。')
            if basic.get('missingListDate', 0) or basic.get('badDelistRange', 0):
                notes.append(f"stock_basic 日期字段异常：缺少上市日期 {basic.get('missingListDate', 0)} 条，退市日期不晚于上市日期 {basic.get('badDelistRange', 0)} 条。")
        namechange = report.get('namechange') or {}
        if namechange.get('ok'):
            latest = namechange['latest']
            if latest['mismatchCount'] > 0:
                notes.append(f"namechange 在最新交易日 {latest['date']} 的 ST 名单与 stock_basic 当前名称不一致：漏 {latest['missingCount']} 家、多 {latest['extraCount']} 家；历史 ST 还原不可靠，受影响短线统计应按设计停用。")
            else:
                notes.append(f"namechange 在最新交易日 {latest['date']} 的 ST 名单与 stock_basic 当前名称一致（{latest['truthStCount']} 家）；历史区间仍建议抽查。")
            if latest.get('staleNameCount', 0):
                notes.append(f"namechange 最新覆盖名称与 stock_basic 名称不一致 {latest['staleNameCount']} 家，可能存在更新滞后。")
            if namechange.get('coveragePct', 0) < 99:
                notes.append(f"namechange 仅覆盖 {namechange['coveragePct']}% 的 A 股代码（{namechange['distinctACodes']}/{namechange['aShareCodes']}），未改名股票可能没有记录。")
            if namechange.get('cappedLeaves'):
                notes.append('namechange 存在单日窗口仍可能被截断的分片，覆盖可能不完整。')
        index_results = report.get('indexes') or []
        default_index = next((item for item in index_results if item['code'] == '000985.CSI'), None)
        if default_index and default_index.get('ok') and default_index.get('missingInWindow', 0) > 0:
            notes.append(f"默认指数中证全指在所需窗口缺 {default_index['missingInWindow']} 个交易日。")
        for item in index_results:
            if item.get('ok') and item.get('completeWindow'):
                continue
            if item.get('ok'):
                notes.append(f"指数 {item['name']}({item['code']}) 在窗口内缺 {item['missingInWindow']} 日（近 1250 日缺 {item['missingLast1250']} 日），不满足完整数据选项要求。")
            else:
                notes.append(f"指数 {item['name']}({item['code']}) 不可用：{item.get('error')}")
        history = report.get('history') or {}
        if history.get('error'):
            notes.append(f"逐日覆盖未执行：{history['error']}")
        elif history.get('mode') == 'sample':
            notes.append(f"历史覆盖为抽样模式：检查 {history.get('checkedDays')} 天 / 窗口 {history.get('windowDays')} 天；请用 --mode full 做逐日完整验证。")
        else:
            aggregate = history.get('aggregate') or {}
            daily_agg = aggregate.get('daily') or {}
            adj_agg = aggregate.get('adj') or {}
            limit_agg = aggregate.get('limit') or {}
            suspend_agg = aggregate.get('suspend')
            if daily_agg.get('days') == history.get('windowDays') and history.get('windowDays', 0) >= REQUIRED_DAYS:
                if daily_agg.get('daysWithZeroRows'):
                    notes.append(f"全量窗口内有 {daily_agg['daysWithZeroRows']} 个交易日 daily 无任何 A 股记录。")
                if daily_agg.get('cappedDays') or adj_agg.get('cappedDays') or limit_agg.get('cappedDays'):
                    notes.append('全量检查存在触发单次上限的日期，详见问题日期表及 supplementIncompleteDays。')
                if suspend_agg:
                    if suspend_agg.get('unexplainedMissing', 0) == 0 and adj_agg.get('totalMissing', 0) == 0 and limit_agg.get('totalMissing', 0) == 0 and daily_agg.get('totalInvalid', 0) + adj_agg.get('totalInvalid', 0) + limit_agg.get('totalInvalid', 0) == 0 and daily_agg.get('totalExtra', 0) == 0:
                        notes.append(f"全量窗口 {history['windowDays']} 天逐日检查通过：剔除确认停牌后无日线缺漏，复权因子与涨跌停价对有效交易日覆盖完整，价格字段无异常。")
                    else:
                        notes.append(f"全量窗口发现待处理项：未解释日线缺失 {suspend_agg.get('unexplainedMissing', 0)} 条，复权缺失 {adj_agg.get('totalMissing', 0)} 条，涨跌停价缺失 {limit_agg.get('totalMissing', 0)} 条，无效价格 {daily_agg.get('totalInvalid', 0) + adj_agg.get('totalInvalid', 0) + limit_agg.get('totalInvalid', 0)} 条。")
                else:
                    notes.append(f"全量窗口已检查 {history['checkedDays']} 天；suspend_d 不可用，日线缺失家数含停牌可能，需人工确认停牌口径后再判定无采集断档。")
            else:
                notes.append(f"窗口交易日不足或未全部检查：{history.get('checkedDays')} / {REQUIRED_DAYS}。")
        return notes


def status_text(ok: bool) -> str:
    return '可用' if ok else '不可用'


def pct(value) -> str:
    return '—' if value is None else f'{value:.2f}%'


def render_markdown(report: dict) -> str:
    lines = []
    lines.append('# Tushare 市场情绪接口与历史数据验证报告')
    lines.append('')
    lines.append(f"- 生成时间: {report.get('generatedAt')}")
    lines.append(f"- 结束日期: {report.get('end')}")
    cal = report.get('calendar')
    if cal:
        lines.append(f"- 交易日历: {cal['firstOpen']} 至 {cal['lastOpen']}，共 {cal['totalOpenDays']} 个开市日")
        req = report.get('requiredWindow') or {}
        lines.append(
            f"- 5 年温度所需窗口: {req.get('days')} 个交易日 "
            f"({req.get('start')} 至 {req.get('end')})，实际可用 {req.get('actualDays')} 天，"
            f"构成=1250 展示 + {req.get('lookbackDays')} 回看 + {req.get('bufferDays')} 停牌余量；"
            f"不足 {cal.get('shortfallDays')} 天"
        )
    if report.get('fatal'):
        lines.append('')
        lines.append(f"**致命错误**: {report['fatal']}")
        lines.append('')
        lines.append('## 接口权限')
        lines.append('| 接口 | 用途 | 状态 | 返回 / 错误 |')
        lines.append('| --- | --- | --- | --- |')
        for item in report.get('permissions', []):
            detail = item.get('detail') or f"code={item.get('code')}; {item.get('message')}"
            lines.append(f"| {item['api']} | {item['purpose']} | {status_text(item['ok'])} | {detail} |")
        return '\n'.join(lines) + '\n'

    lines.append('')
    lines.append('## 接口权限')
    lines.append('| 接口 | 用途 | 状态 | 返回 / 错误 |')
    lines.append('| --- | --- | --- | --- |')
    for item in report.get('permissions', []):
        detail = item.get('detail') or f"code={item.get('code')}; {item.get('message')}"
        detail = str(detail).replace('|', '/')
        lines.append(f"| {item['api']} | {item['purpose']} | {status_text(item['ok'])} | {detail} |")

    basic = report.get('stockBasic') or {}
    lines.append('')
    lines.append('## 样本范围 (stock_basic)')
    if basic.get('ok', True) and 'aShareCodes' in basic:
        statuses = ', '.join(f'{key}={value}' for key, value in sorted(basic.get('byStatus', {}).items()))
        boards = ', '.join(f'{key}={value}' for key, value in sorted(basic.get('byBoard', {}).items()))
        lines.append(f"- 记录 {basic.get('uniqueCodes')} 家（重复 {basic.get('duplicates')}），A 股 {basic.get('aShareCodes')} 家，非 A 股 {basic.get('nonAShareCodes')} 家")
        lines.append(f"- 按查询状态: {statuses}；按板块: {boards}")
        lines.append(f"- 含退市日期记录: {basic.get('delistedWithDate')} 家，最晚退市日期 {basic.get('latestDelistDate')}，最早上市日期 {basic.get('earliestListDate')}")
        lines.append(f"- 最新交易日 {cal['lastOpen'] if cal else ''} 仍上市 A 股: {basic.get('activeOnLatestOpen')} 家")
        lines.append(f"- 缺失上市日期 {basic.get('missingListDate')} 家，退市日不晚于上市日 {basic.get('badDelistRange')} 家")
        for warning in basic.get('warnings') or []:
            lines.append(f"- 查询警告: {warning}")
    else:
        lines.append(f"- 不可用: {basic.get('error')}")

    namechange = report.get('namechange') or {}
    lines.append('')
    lines.append('## ST 身份历史还原 (namechange)')
    if namechange.get('ok'):
        latest = namechange['latest']
        lines.append(
            f"- 返回 {namechange.get('rawRows')} 行，去重后 {namechange.get('records')} 条，A 股 {namechange.get('aShareRecords')} 条，"
            f"覆盖 A 股代码 {namechange.get('distinctACodes')}/{namechange.get('aShareCodes')} ({namechange.get('coveragePct')}%)"
        )
        lines.append(
            f"- 含 ST 记录 {namechange.get('stRecordCount')} 条；最早实施日 {namechange.get('earliestStart')}，最晚公告日 {namechange.get('latestAnnDate')}；"
            f"异常记录 {namechange.get('malformed')} 条，起止倒置 {namechange.get('badRange')} 条，潜在截断分片 {namechange.get('cappedLeaves')} 个"
        )
        lines.append(
            f"- 最新交易日 {latest['date']} ST 对照: stock_basic 当前名称 {latest['truthStCount']} 家，namechange 还原 {latest['derivedStCount']} 家；"
            f"漏 {latest['missingCount']} 家，多 {latest['extraCount']} 家，名称滞后 {latest.get('staleNameCount')} 家"
        )
        if latest.get('mismatchCount') or latest.get('staleNameCount'):
            if latest.get('missingSample'):
                lines.append(f"- 漏判样例: {', '.join(latest['missingSample'])}")
            if latest.get('extraSample'):
                lines.append(f"- 多判样例: {', '.join(latest['extraSample'])}")
            if latest.get('staleSample'):
                lines.append(f"- 名称滞后样例: {latest['staleSample']}")
        hist = namechange.get('historySamples') or []
        if hist:
            lines.append('- 窗口各年末还原 ST 家数: ' + ', '.join(f"{item['date'][:4]}={item['stCount']}" for item in hist))
    else:
        lines.append(f"- 不可用: {namechange.get('error')}")

    lines.append('')
    lines.append('## 对比指数覆盖 (index_daily)')
    lines.append('| 指数 | 代码 | 状态 | 窗口内最早 | 窗口缺失 | 近1250日缺 | 近750日缺 | 近250日缺 | 5年完整 |')
    lines.append('| --- | --- | --- | --- | --- | --- | --- | --- | --- |')
    for item in report.get('indexes') or []:
        if item.get('ok'):
            lines.append(
                f"| {item['name']} | {item['code']} | 可用 | {item.get('earliestInWindow') or '—'} | {item.get('missingInWindow')} | "
                f"{item.get('missingLast1250')} | {item.get('missingLast750')} | {item.get('missingLast250')} | "
                f"{'是' if item.get('completeWindow') else '否'} |"
            )
        else:
            lines.append(f"| {item['name']} | {item['code']} | 不可用 | — | — | — | — | — | — |")
            lines.append('')
            lines.append(f"- {item['code']} 错误: {item.get('error')}")

    history = report.get('history') or {}
    lines.append('')
    lines.append('## 逐日行情覆盖')
    if history.get('error'):
        lines.append(f"- 未执行: {history['error']}")
    else:
        lines.append(
            f"- 模式: {'抽样' if history.get('isSample') else '全量'}；检查 {history.get('checkedDays')} 天 / 所需窗口 {history.get('windowDays')} 天"
        )
        if history.get('isSample'):
            lines.append(f"- 抽样日期: {', '.join(history.get('sampledDates') or [])}")
        agg = history.get('aggregate') or {}
        daily = agg.get('daily')
        if daily:
            lines.append(
                f"- daily: 覆盖率最低 {pct(daily.get('minCoveragePct'))}，平均 {pct(daily.get('avgCoveragePct'))}；"
                f"非满覆盖 {daily.get('daysBelow100')} 天，零行 {daily.get('daysWithZeroRows')} 天，总缺失 {daily.get('totalMissing')} 条（单日最多 {daily.get('maxMissing')}）；"
                f"触顶 {daily.get('cappedDays')} 天，补采不完整 {daily.get('supplementIncompleteDays')} 天；额外代码 {daily.get('totalExtra')} 条，无效价格 {daily.get('totalInvalid')} 条"
            )
        adj = agg.get('adj')
        if adj:
            ref = 'daily 有效样本' if adj.get('reference') == 'daily' else '上市样本'
            lines.append(
                f"- adj_factor（对比{ref}）: 覆盖率最低 {pct(adj.get('minCoveragePct'))}，平均 {pct(adj.get('avgCoveragePct'))}；"
                f"有缺失 {adj.get('daysMissing')} 天 / 共 {adj.get('totalMissing')} 条；触顶 {adj.get('cappedDays')} 天；无效因子 {adj.get('totalInvalid')} 条"
            )
        limit = agg.get('limit')
        if limit:
            ref = 'daily 有效样本' if limit.get('reference') == 'daily' else '上市样本'
            cats = ', '.join(f'{key}={value}' for key, value in sorted((limit.get('nonACategories') or {}).items()))
            lines.append(
                f"- stk_limit（对比{ref}）: 覆盖率最低 {pct(limit.get('minCoveragePct'))}，平均 {pct(limit.get('avgCoveragePct'))}；"
                f"有缺失 {limit.get('daysMissing')} 天 / 共 {limit.get('totalMissing')} 条（相对上市样本缺失 {limit.get('totalMissingExpected')} 条）；"
                f"触顶 {limit.get('cappedDays')} 天，补采不完整 {limit.get('supplementIncompleteDays')} 天；无效限价 {limit.get('totalInvalid')} 条"
            )
            lines.append(
                f"- stk_limit 含非 A 股: {cats or '未观察到'}；样例 {', '.join(limit.get('nonASample') or []) or '—'}"
            )
        suspend = agg.get('suspend')
        if suspend:
            lines.append(
                f"- suspend_d: 确认停牌 {suspend.get('confirmedSuspended')} 条，覆盖日线缺失 {suspend.get('coveredMissing')} 条；"
                f"未解释缺失 {suspend.get('unexplainedMissing')} 条（{suspend.get('daysWithUnexplained')} 天）；停牌但仍出现行情 {suspend.get('suspendedButPresent')} 条；触顶 {suspend.get('cappedDays')} 天"
            )
        else:
            lines.append('- suspend_d: 本次检查不可用或未执行，无法区分确认停牌与采集缺漏。')
        lines.append(f"- 问题日期: {history.get('problemDays')} 天（下表最多展示 30 天）")
        problems = history.get('problems') or []
        if problems:
            lines.append('')
            lines.append('| 日期 | 上市样本 | daily 行 | daily 缺 | 额外 | 无效价 | daily 触顶 | adj 缺 | limit 缺 | limit 触顶 | 未解释缺 |')
            lines.append('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |')
            for item in problems:
                unexplained = '—' if item.get('unexplainedMissing') is None else item['unexplainedMissing']
                lines.append(
                    f"| {item['date']} | {item['expected']} | {item['dailyRows']} | {item['dailyMissing']} | {item['dailyExtra']} | {item['dailyInvalid']} | "
                    f"{'是' if item['dailyCapped'] else '否'} | {item['adjMissing']} | {item['limitMissing']} | {'是' if item['limitCapped'] else '否'} | {unexplained} |"
                )

    lines.append('')
    lines.append('## 结论要点')
    for note in report.get('verdict') or []:
        lines.append(f'- {note}')
    lines.append('')
    lines.append(f"- 本次真实网络请求次数: {report.get('requestCount', '未统计')}")
    return '\n'.join(lines) + '\n'


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--end', default=dt.date.today().strftime('%Y%m%d'), help='YYYYMMDD, defaults to today')
    parser.add_argument('--mode', choices=('sample', 'full'), default='sample', help='sample checks selected days; full checks every day in the 2059-day window')
    parser.add_argument('--samples', type=int, default=12, help='evenly spaced days in sample mode')
    parser.add_argument('--recent', type=int, default=5, help='most recent consecutive days in sample mode')
    parser.add_argument('--interval', type=float, default=0.35, help='minimum seconds between API requests')
    parser.add_argument('--timeout', type=float, default=90)
    parser.add_argument('--retries', type=int, default=2, help='retries for network and rate-limit errors')
    parser.add_argument('--rate-wait', type=float, default=65.0, help='seconds to wait before retrying a rate-limit error')
    parser.add_argument('--cache', default=str(DEFAULT_CACHE), help='SQLite cache path')
    parser.add_argument('--no-cache', action='store_true', help='disable the SQLite cache')
    parser.add_argument('--progress', type=int, default=100, help='print progress every N sampled days; 0 disables')
    parser.add_argument('--json-report', help='write structured JSON report to this path')
    args = parser.parse_args(argv)
    args.end = compact(args.end)
    if not is_compact_date(args.end):
        parser.error('--end must be YYYYMMDD')
    if args.samples < 1 or args.recent < 1:
        parser.error('--samples and --recent must be positive')
    return args


def main(argv=None) -> int:
    args = parse_args(argv)
    token = os.environ.get('TUSHARE_TOKEN')
    if not token:
        raise SystemExit('Set TUSHARE_TOKEN in the collection environment first.')
    client = TushareClient(token, interval=args.interval, timeout=args.timeout, retries=args.retries, rate_wait=args.rate_wait)
    cache = Cache(None if args.no_cache else args.cache)
    verifier = Verifier(client, cache, args)
    try:
        report = verifier.run()
    except ApiError as exc:
        print(f'API 调用失败，已保留缓存进度，可稍后重跑: {exc}', flush=True)
        return 2
    finally:
        if cache.connection is not None:
            cache.connection.close()
    text = render_markdown(report)
    print(text)
    if args.json_report:
        path = Path(args.json_report)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
        print(f'Wrote JSON report to {path}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
