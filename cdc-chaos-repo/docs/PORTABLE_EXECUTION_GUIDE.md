# Portable Execution Guide (Any Environment / Any AI Model)

This guide enables **any developer, CI runner, or AI coding agent** (Claude, Gemini, GPT, local CLI agents) to clone, verify, and run **`CDC-CHAOS-Gemini`** identically across Linux, macOS, Windows/WSL, Docker containers, or GitHub Actions — **without requiring a specific IDE, UI host, or third-party Python package**.

---

## 1. Environment Prerequisites

- **Python ≥ 3.10** (tested on `3.11` and `3.12`): **Standard Library (`stdlib`) ONLY.** Do **not** install `pandas`, `numpy`, `scipy`, `statsmodels`, or `openpyxl`. All XLSX parsing, Pivotal HAC statistics, CUSUM/Page-Hinkley break detection, Stage 3 live As-Of validation, and live JSON pipelines run natively in stdlib.
- **Node.js ≥ 20**: Runs `node:test` governance suites (`cdc-chaos-repo/tests/*.test.mjs`), Stage 3 gate enforcement (`cdc-chaos-repo/src/stage3/stage3_gate_engine.mjs`), and the unified Web UI + Express API server (`server.ts`, Vite + React + TypeScript).
- **Optional npm packages (`ajv`, `ajv-formats`)** inside `cdc-chaos-repo/`: Required only if running `node scripts/validate-activities.mjs` JSON Schema validation (`npm install --no-save ajv ajv-formats`).

---

## 2. Web App & API Verification (Outer Repository Root)

Run from the root of the cloned `CDC-CHAOS-Gemini` repository:

```bash
# Install Node dependencies for the unified web observatory & Express server
npm ci

# TypeScript typecheck + Vite production build
npx tsc --noEmit
npm run build

# Start unified web dashboard + backend API server (default port 3000)
npm run dev
```

---

## 3. Offline Engine & Governance Verification (Zero Network Needed)

Run inside `cdc-chaos-repo/` (using `working-directory: cdc-chaos-repo`, matching root `.github/workflows/*.yml`):

```bash
# Step 1: Run all deterministic unit, Stage 3 parity, WATCH/ALARM, & governance contract tests
node --test tests/*.test.mjs

# Step 2: Re-compute Stage A (Break/Anomaly + local v1.1) -> Stage B (Conditional Forecasts + Stage 3 gate)
# Uses stored live vintage snapshots without network writes
python3 src/engines/run_break_to_forecast.py

# Step 3: Verify CLSD-01 conditional distributions (Mode A/B/C/D) & D3 ablation
python3 src/bridges/clsd_01/run_clsd_01.py

# Step 4: Run Diagnostic Experiments 1..4 (Mode C Palm/Wheat & Co-Fracture OOS Benchmark)
python3 src/bridges/clsd_01/run_mode_c_repair_diagnostic.py
python3 src/engines/run_exp3_cofracture_benchmark.py
python3 src/bridges/clsd_01/run_exp4_wheat_mode_c.py

# Step 5: Verify Pivotal CW/DM HAC structural pool summary & dashboard invariants
python3 src/bridges/structural_pool/verify_and_build_dashboard.py

# Step 6: Optional — validate formal activity matrix & D1+D2 gates
npm install --no-save ajv ajv-formats
node scripts/validate-activities.mjs
```

Expected key invariants after Step 1–4:
- All governance & Stage 3/Stage 4 tests pass (`node --test tests/*.test.mjs`).
- `runs/stage4/live_break_to_forecast.json` emits `schema_version = "cdc-chaos-live-break-to-forecast-v3"`, `is_imputed = false`, `stage3_gate_audit.passed = true` (or explicit `DEGRADED_ARCHIVE_FALLBACK` / `BLOCKED_STAGE3_GATE` status downgrade on missing/failing live vintages), and `co_fracture_overrides_forecast_tails = false`.
- `runs/stage4/forward_predictions_log.jsonl` appends clean immutable forward predictions idempotently (keyed on `(decision_window, input_vintages_sha256)`) ONLY when Stage 3 passes with `LAST_GOOD` core sources (`noaa_cpc`, `wb_pink_sheet`, `fred`) and without `ARCHIVE_FALLBACK`, `STALE` fallback, or imputation.
- `runs/stage4/diagnostics/exp3_cofracture_oos_benchmark.json` proves `CF_LOCAL_TENSION` (`cf>=1 or tension>=2`), `CF_HARD_BREAK_GE1`, and `CF_MODERATE_GE2` return `REJECT_AS_TAIL_GATE`.
- `runs/stage4/diagnostics/exp4_wheat_mode_c.json` proves `Urea -> Wheat_US_HRW` preserves `L6 Watchlist` / `L9 Approved` and keeps `D1` unconditional tails optimal over `C2`.
- `stage3_gate_engine.mjs` defaults to `{ mode: 'live' }` (enforcing `ingested_at <= decision_time`) while explicitly supporting `{ mode: 'historical_replay' }` (`published_at <= decision_time`).

---

## 4. Live Platform Ingestion (Isolated & Non-Destructive)

When refreshing external feeds (`noaa_cpc`, `wb_pink_sheet`, `fred`, `federal_register`, `gdelt`, `nasa_power`), always run per-platform isolated ingestion inside `cdc-chaos-repo/` so one upstream outage (`429` / timeout) never corrupts healthy platforms or overwrites prior immutable `<YYYY-MM-DD>__<sha8>` vintages:

```bash
# Refresh a single platform (safe non-destructive fallback to LAST_GOOD on error)
python3 src/live_ingestion/ingest_platforms.py --platform fred
python3 src/live_ingestion/ingest_platforms.py --platform noaa_cpc
python3 src/live_ingestion/ingest_platforms.py --platform wb_pink_sheet

# Or refresh all isolated platforms for today's UTC snapshot date
python3 src/live_ingestion/ingest_platforms.py --platform all

# Then re-run Stage A -> Stage B live discovery and forecast output
python3 src/engines/run_break_to_forecast.py
```

Live bridges refresh flags (optional):
- `python3 src/bridges/enso_palm_oil/run_bridge.py --fetch`
- `python3 src/bridges/policy_and_news/run_policy_news_eval.py --fetch`
- `python3 src/bridges/structural_pool/verify_and_build_dashboard.py --write`

---

## 5. Non-Negotiable Rules for Any AI Model Working on This Repo

1. **Zero Imputation (`ART-01`):** Reject any `is_imputed: true` series as ground truth. Never interpolate or fill missing monthly/weekly prices.
2. **Tail-Gate Discipline (`D1` Operational vs `C2` Shadow):** Only **Reverse-Miner `v1.1`** (`WATCH` or `ALARM`, `0.419–0.422 FA/year`) toggles `tail_gate_active`, while verified **`D1`** (`-15.77%` L6 / `-20.01%` L9) remains the active operational tail reference (`EXP1` winner over legacy `Mode C`). `C2` (`-21.36%` L6 / `-23.85%` L9) stays strictly in non-operational shadow fields (`watchlist_c2_stress_p10_pct`). Do **not** wire `Co-Fracture`, `C6` (`9.619 episodes/year`), or `Composite Router v3` (`35 FA`) into Stage B forecast tails without formal out-of-sample verification.
3. **Separate Tail Quantile Benchmarks vs Causal Point Forecasts:** `D1_BASELINE_QUIET` / `D1_OPERATIONAL_V11_STRESS_WATCH` and shadow `EXP1 C2` are historical sample-mean conditional distribution benchmarks, kept distinct from live causal point forecasts (`+17.58%` L6, `+25.20%` L9).
4. **Physical Witness Isolation:** `NASA POWER` (`PALM_BELT_WITNESS`) has `in_ols_equation = false` (`role: PHYSICAL_WITNESS_ONLY`) and must remain outside OLS estimation.
5. **Lineage / Non-Double-Counting:** `FRED` feeds local `Reverse-Miner v1.1`; never treat upstream `CHAOS-Reverse-Miner` outputs and local `FRED` series as two independent confirmations (`EvidenceDependencyGraph`).
6. **Keep `BAA10Y` Separate from `BAMLH0A0HYM2` and `^GSPC` Separate from `FRED SP500`:** Never splice series with different histories or methodologies (`raw_sha256` tracked separately).
7. **Do Not Recycle Killed Hypotheses:** `Mode B / D3` naive intersection (`6/8 -> 4/8`), `WFP` cascades (`-11.9%` skill), `0/518` `Pool W` local pairs, `DAP`, `Federal Register` (`0/24`), and `GDELT` Breadth/HH Gas (`0/24`) are permanently logged in the killed/rejected record unless a formal new `ADR` proves out-of-sample reversal.
8. **GitHub Actions CI Parity:** Root `.github/workflows/stage3-gates-ci.yml` verifies both the root TypeScript/Vite build and `cdc-chaos-repo` `node --test tests/*.test.mjs` + `python3 src/engines/run_break_to_forecast.py` on every push/PR; remember `Workflow Pass != Empirical Numerical Success`.
