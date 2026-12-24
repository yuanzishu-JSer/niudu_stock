# Repository guidance — apps/web

## Commands

- Install with `npm ci` in `apps/web`. The Vite version in `package-lock.json` requires Node `^20.19.0 || >=22.12.0`.
- `npm run dev` binds to `127.0.0.1`. `npm run preview` serves the built app on the same host.
- `npm run build` runs `vue-tsc -b` before Vite. For typechecking alone, use `npx vue-tsc -b`. There are no lint or formatter scripts/configs.
- `npm test` runs Vitest once. Focus a file with `npm test -- src/domain/market.test.ts`, or a case with `npm test -- src/domain/market.test.ts -t '体感差'`.
- Tests currently run in Node and cover calculations and mock-history consistency. They do not exercise rendered Vue components.
- `dist/` and `*.tsbuildinfo` are generated and ignored.

## App wiring

- This is a client-side Vue app with hash routes `/` (`Dashboard.vue`) and `/funds` (`Funds.vue`). `App.vue` owns shared top-level navigation, the help dialog, and router outlet.
- Section IDs live in `Dashboard.vue` and its children; the index page has no section jump bar. Top-level navigation between `/` and `/funds` is owned by `App.vue`.
- Element Plus components are imported locally, and their theme CSS is explicitly imported in `src/main.ts`. Add the corresponding CSS when introducing another component.
- `Distribution.vue` and `IndexComparison.vue` register ECharts modules and `SVGRenderer` locally. Add new chart types and components to `use(...)`.
- Funds charts register modules in `FundsTrend.vue`. Funds calculations and validation live in `src/domain/funds.ts`, with deterministic preview data in `src/mock/funds.ts`.

## Funds data

- `python ../../scripts/collect_funds.py` (run from repo root) reads `TUSHARE_TOKEN` and generates `apps/web/public/data/funds.json` using the 2000-point API plan. It needs Python 3.10+ standard library only. Run before the production build to bundle the snapshot. See `docs/funds-data.md` for field units and update timing.
- The funds page uses demo data when the optional snapshot is absent. Malformed JSON or invalid records produce an error instead of a silent demo fallback. Never put the Token in Vite environment variables or browser code.
- The funds ETF module is an all-market listed-ETF ranking snapshot (`etfRanking`: `date`, `total`, `covered`, `rows` with `code`, `name`, `type`, `nav`, `navChangePct`, `scale`). Default sort is `scale` descending, top 20; `change` sorts by `navChangePct` descending. Missing sort values are excluded from ranking, not zero-filled. Main net inflow and ETF turnover are not available under the 2000-point plan: keep those UI columns and buttons disabled/blank. Shares convert from ten-thousand shares to 100 million shares; scale is shares in 100 million units times same-day unit NAV in CNY. Live snapshots from the older 12-fund/history schema are incompatible and must be regenerated.
- Relative turnover uses the preceding 20 trading days excluding the current day. Margin dates may lag turnover. Preserve per-module dates, missing values, and the distinction between financing instruments and pure A-share stocks.

## Market-data contracts

- `src/mock/market.ts` owns the snapshot date, quotes, distribution, and earnings cohorts. `src/mock/history.ts` derives deterministic synthetic history from those quotes. Keep the UI's simulated-data disclosures accurate.
- Returns follow `periods` in `src/domain/market.ts`. `0.82` means `0.82%`. Keep `returns[5]` for the trailing 250 days even though the table hides it. History uses it to set the one-year return.
- When adding an index, supply `valuations[code]` in `src/mock/market.ts` and update the separate code groups in `IndexComparison.vue` to include it in the picker.
- UI direction colors follow the Chinese market convention of red for gains and green for losses. Reuse `signed` and `tone` from `src/domain/market.ts`.
- `summarizeReturns` excludes missing values and counts flat returns in the denominator. The perception gap is the dividend-inclusive benchmark minus the filtered cohort median in percentage points. The table uses price returns and breadth uses a broader sample.
- Preserve cross-period consistency when editing mocks. `comparisonSeries` starts at zero, ends at the matching quote return, and preserves the recent five-day return across windows. `historyFor` rebases to 100, preserves the annual return, and uses 250 synthetic observations per year. Tests currently hard-code the snapshot date, so update them alongside deliberate date changes.
- `docs/superpowers/specs/2026-12-23-market-breadth-design.md` explains metric definitions and proposed scope. It is a design review draft that extends beyond the implemented UI. Verify current behavior in code before treating a proposed feature as implemented.
- The market-sentiment page is designed in `docs/superpowers/specs/2026-12-24-market-sentiment-design.md`: future snapshot at `public/data/sentiment.json` produced by `apps/api` (Tushare offline pipeline, SQLite cache). The page itself is not implemented yet; keep mock disclosures accurate until it reads live data.
