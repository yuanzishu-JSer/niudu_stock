"""Collect a Tushare daily snapshot. Requires only Python 3.10+ standard library."""
import argparse
import datetime as dt
import json
import math
import os
from pathlib import Path
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
RANKING_WINDOW = 4
SHARE_BATCH_SIZE = 60


def iso(value):
    return f"{value[:4]}-{value[4:6]}-{value[6:8]}"


def compact(value):
    return value.replace('-', '')


def is_etf(code, name):
    """Identify listed SH/SZ ETFs without the 5000-point etf_basic endpoint."""
    number, _, exchange = str(code).upper().partition('.')
    if len(number) != 6 or not number.isdigit() or exchange not in ('SH', 'SZ'):
        return False
    if 'ETF' in str(name or '').upper():
        return True
    if exchange == 'SZ':
        return number.startswith('159')
    return number.startswith(tuple(f'51{i}' for i in range(9))) or number[:2] in ('52', '56', '58')


def normalize_type(value):
    text = str(value or '').strip()
    if not text:
        return '其他'
    if '货币' in text:
        return '货币市场型'
    if text in ('股票型', '债券型', '混合型'):
        return text
    return text


def build_ranking(universe, dates, shares, navs):
    """Build the latest sufficiently covered daily ranking from aligned shares and NAVs."""
    if not dates:
        raise RuntimeError('No trading dates available for ETF ranking.')
    covered_by_day = []
    for day in dates:
        count = 0
        for fund in universe:
            share = shares.get((fund['code'], day))
            nav = navs.get((fund['code'], day))
            if share is not None and math.isfinite(share) and share >= 0 and nav is not None and math.isfinite(nav) and nav > 0:
                count += 1
        covered_by_day.append(count)
    maximum = max(covered_by_day, default=0)
    if maximum == 0:
        raise RuntimeError('No aligned ETF share and NAV records found for ranking.')
    threshold = max(1, int(maximum * 0.8))
    rank_index = max(index for index, count in enumerate(covered_by_day) if count >= threshold)
    rank_date = dates[rank_index]
    previous_date = dates[rank_index - 1] if rank_index > 0 else None
    rows = []
    covered = 0
    for fund in universe:
        code = fund['code']
        share = shares.get((code, rank_date))
        nav = navs.get((code, rank_date))
        valid_share = share is not None and math.isfinite(share) and share >= 0
        valid_nav = nav is not None and math.isfinite(nav) and nav > 0
        scale = share / 10000 * nav if valid_share and valid_nav else None
        if scale is not None:
            covered += 1
        previous_nav = navs.get((code, previous_date)) if previous_date else None
        nav_change = (nav / previous_nav - 1) * 100 if valid_nav and previous_nav is not None and math.isfinite(previous_nav) and previous_nav > 0 else None
        rows.append({
            'code': code,
            'name': fund['name'],
            'type': fund['type'],
            'nav': nav if valid_nav else None,
            'navChangePct': nav_change,
            'scale': scale,
        })
    rows.sort(key=lambda row: row['code'])
    return {'date': rank_date, 'total': len(rows), 'covered': covered, 'rows': rows}


def collect_turnover(api, dates):
    activity = {day: {'date': day, 'sh': None, 'sz': None} for day in dates}
    period = {'start_date': compact(dates[0]), 'end_date': compact(dates[-1])}
    for code, market in [('SH_A', 'sh'), ('SZ_A', 'sz')]:
        rows = api('daily_info', {**period, 'ts_code': code, 'exchange': code[:2]},
                   ['trade_date', 'ts_code', 'amount'], max_rows=4000)
        for row in rows:
            if row.get('ts_code') != code or row.get('amount') is None:
                continue
            day = iso(row['trade_date'])
            if day in activity:
                amount = float(row['amount'])
                if math.isfinite(amount) and amount > 0:
                    activity[day][market] = amount
        valid = sum(a[market] is not None for a in activity.values())
        print(f'daily_info {code}: {len(rows)} rows, {valid}/{len(dates)} valid days', flush=True)

    missing = [d for d in dates if activity[d]['sh'] is None or activity[d]['sz'] is None]
    for i, day in enumerate(reversed(missing), 1):
        if i == 1 or i % 20 == 0 or i == len(missing):
            print(f'daily turnover fallback: {i}/{len(missing)} ({day})', flush=True)
        rows = api('daily', {'trade_date': compact(day)}, ['trade_date', 'ts_code', 'amount'], max_rows=6000)
        totals = {'sh': [], 'sz': []}
        seen = set()
        for row in rows:
            code = row['ts_code']
            if code.endswith('.SH') and code.startswith(('60', '68')):
                market = 'sh'
            elif code.endswith('.SZ') and code.startswith(('00', '30')):
                market = 'sz'
            else:
                continue
            if code in seen or row['trade_date'] != compact(day):
                raise RuntimeError(f'daily: duplicate or mismatched quote {code} on {day}')
            seen.add(code)
            amount = row.get('amount')
            if amount is None or not math.isfinite(float(amount)) or float(amount) < 0:
                raise RuntimeError(f'daily: invalid amount {code} on {day}')
            totals[market].append(float(amount))
        if totals['sh'] and totals['sz']:
            activity[day].update({k: math.fsum(v) / 100000 for k, v in totals.items()})
        else:
            activity[day].update(sh=None, sz=None)
    if not any(a['sh'] is not None and a['sz'] is not None for a in activity.values()):
        raise RuntimeError(f'daily_info and daily: no complete SH/SZ turnover for {dates[0]}..{dates[-1]}. Existing snapshot preserved.')
    return activity


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--end', default=dt.date.today().strftime('%Y%m%d'))
    parser.add_argument('--start', help='YYYYMMDD, defaults to 450 calendar days before end')
    parser.add_argument('--interval', type=float, default=1.0, help='Seconds between API requests')
    args = parser.parse_args()
    end = dt.datetime.strptime(args.end, '%Y%m%d').date()
    start = args.start or (end - dt.timedelta(days=450)).strftime('%Y%m%d')
    token = os.environ.get('TUSHARE_TOKEN')
    if not token:
        raise SystemExit('Set TUSHARE_TOKEN in the collection environment first.')

    def api(name, params, fields, max_rows=2000):
        time.sleep(max(0, args.interval))
        body = json.dumps({'api_name': name, 'token': token, 'params': params, 'fields': ','.join(fields)}).encode()
        request = urllib.request.Request('https://api.tushare.pro', body, {'Content-Type': 'application/json'})
        with urllib.request.urlopen(request, timeout=90) as response:
            payload = json.load(response)
        if payload.get('code') != 0:
            raise RuntimeError(f'{name}: API error {payload.get("code")}')
        data = payload.get('data') or {}
        items = data.get('items') or []
        # Avoid silently accepting a capped response. Query smaller windows when a cap applies.
        if max_rows is not None and len(items) >= max_rows:
            raise RuntimeError(f'{name}: possible truncation. Shorten --start/--end range or query fewer codes.')
        return [dict(zip(data['fields'], row)) for row in items]

    params = {'start_date': start, 'end_date': args.end}
    calendar = api('trade_cal', {**params, 'exchange': 'SSE', 'is_open': '1'}, ['cal_date'])
    dates = sorted({iso(row['cal_date']) for row in calendar})
    if not dates:
        raise RuntimeError('Trading calendar returned no dates.')
    activity = collect_turnover(api, dates)
    published = [day for day in dates if activity[day]['sh'] is not None and activity[day]['sz'] is not None]
    dates = [day for day in dates if day <= published[-1]]
    margin = {day: {'date': day, 'sh': None, 'sz': None} for day in dates}
    for exchange, market in [('SSE', 'sh'), ('SZSE', 'sz')]:
        for row in api('margin', {**params, 'exchange_id': exchange}, ['trade_date', 'rzye', 'rzmre', 'rzche']):
            day = iso(row['trade_date'])
            if day in margin and all(row.get(k) is not None for k in ['rzye', 'rzmre', 'rzche']):
                margin[day][market] = dict(zip(['balance', 'buy', 'repay'], [row[k] / 1e8 for k in ['rzye', 'rzmre', 'rzche']]))
    # Keep interior gaps, but trim unpublished trailing dates so the UI reports actual dates.
    available_margin = [d for d in dates if margin[d]['sh'] is not None and margin[d]['sz'] is not None]
    margin_rows = [margin[d] for d in dates if available_margin and d <= available_margin[-1]]

    basic = api('fund_basic', {'market': 'E', 'status': 'L'},
                ['ts_code', 'name', 'fund_type', 'invest_type', 'type', 'list_date', 'delist_date'], max_rows=15000)
    universe = []
    seen = set()
    for row in basic:
        code = row.get('ts_code')
        if not code or code in seen or not is_etf(code, row.get('name')):
            continue
        seen.add(code)
        universe.append({'code': code, 'name': str(row.get('name') or code), 'type': normalize_type(row.get('fund_type'))})
    if not universe:
        raise RuntimeError('No listed ETFs found in fund_basic. Existing snapshot preserved.')
    universe.sort(key=lambda fund: fund['code'])

    window = dates[-(RANKING_WINDOW + 1):]
    shares = {}
    for offset in range(0, len(universe), SHARE_BATCH_SIZE):
        batch = universe[offset:offset + SHARE_BATCH_SIZE]
        rows = api('fund_share', {'ts_code': ','.join(fund['code'] for fund in batch), 'start_date': compact(window[0]), 'end_date': compact(window[-1])},
                   ['ts_code', 'trade_date', 'fd_share'])
        for row in rows:
            day = iso(row['trade_date'])
            if day in window and row.get('fd_share') is not None:
                shares[(row['ts_code'], day)] = row['fd_share']  # Ten-thousand shares.
    if not shares:
        raise RuntimeError('fund_share returned no ETF records. Existing snapshot preserved.')

    navs = {}
    for day in window:
        rows = api('fund_nav', {'nav_date': compact(day), 'market': 'E'}, ['ts_code', 'nav_date', 'unit_nav'], max_rows=None)
        for row in rows:
            if row.get('unit_nav') is not None:
                navs[(row['ts_code'], day)] = row['unit_nav']
    try:
        provisional = build_ranking(universe, window, shares, navs)
    except RuntimeError:
        provisional = None
    if provisional:
        rank_date = provisional['date']
        rank_index = window.index(rank_date)
        previous_date = window[rank_index - 1] if rank_index > 0 else None
        missing_nav_codes = sorted({
            fund['code'] for fund in universe
            if shares.get((fund['code'], rank_date)) is not None
            and (navs.get((fund['code'], rank_date)) is None or (previous_date is not None and navs.get((fund['code'], previous_date)) is None))
        })
        # The all-market daily NAV call can hit an API row cap. Fill only missing codes individually.
        for code in missing_nav_codes:
            rows = api('fund_nav', {'ts_code': code, 'start_date': compact(window[0]), 'end_date': compact(window[-1])},
                       ['ts_code', 'nav_date', 'unit_nav'])
            for row in rows:
                day = iso(row['nav_date'])
                if day in window and row.get('unit_nav') is not None:
                    navs[(code, day)] = row['unit_nav']
    ranking = build_ranking(universe, window, shares, navs)
    print(f"ETF ranking: {ranking['date']}, {ranking['covered']}/{ranking['total']} covered, {len(universe)} listed ETFs")

    snapshot = {'mode': 'live', 'updatedAt': dt.datetime.now(dt.timezone.utc).isoformat(), 'dates': dates,
                'activity': [activity[d] for d in dates], 'margin': margin_rows, 'etfRanking': ranking}
    # Reject non-finite JSON and replace the old snapshot only after the full collection succeeds.
    output = ROOT / '.cache/funds.json'
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = output.with_suffix('.json.tmp')
    temporary.write_text(json.dumps(snapshot, ensure_ascii=False, allow_nan=False), encoding='utf-8')
    temporary.replace(output)
    print(f'Wrote {output}, through {dates[-1]}')


if __name__ == '__main__':
    main()
