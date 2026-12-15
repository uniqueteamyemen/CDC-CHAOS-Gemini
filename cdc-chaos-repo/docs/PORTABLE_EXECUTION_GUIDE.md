# Portable Execution Guide (Any Environment / Any AI Model)

This guide enables **any developer, CI runner, or AI coding agent** (Claude, Gemini, GPT, local CLI agents) to clone, verify, and run `CDC-CHAOS-Gemini` identically across Linux, macOS, Windows/WSL, Docker containers, or GitHub Actions — **without requiring a specific IDE, UI host, or third-party Python package**.

---

## 1. Environment Prerequisites

- **Python ≥ 3.10** (tested on `3.11` and `3.12`): **Standard Library (`stdlib`) ONLY.** Do **not** install `pandas`, `numpy`, `scipy`, `statsmodels`, or `openpyxl`. All XLSX parsing, Pivotal HAC statistics, CUSUM/Page-Hinkley break detection, and live JSON pipelines run natively in stdlib.
- **Node.js ≥ 20**: Runs `node:test` suites and Stage 3 gate enforcement (`src/stage3/stage3_gate_engine.mjs`).
- **Optional npm packages** (`ajv`, `ajv-formats`): Required only if running `node scripts/validate-activities.mjs` JSON Schema validation (`npm install --no-save ajv ajv-formats`).

---

## 2. Offline Verification Checklist (Zero Network Needed)

Run from the root of the cloned `CDC-CHAOS-Gemini` repository:

```bash
# Step 1: Run all 25 deterministic unit & governance contract tests
node --test tests/*.test.mjs

# Step 2: Re-compute Stage A (Break/Anomaly + local v1.1) -> Stage B (Conditional Forecasts)
# Uses stored live vintage snapshots without network writes
python3 src/engines/run_break_to_forecast.py

# Step 3: Verify CLSD-01 conditional distributions (Mode A/B/C/D) & D3 ablation
python3 src/bridges/clsd_01/run_clsd_01.py

# Step 4: Verify Pivotal CW/DM HAC structural pool summary & dashboard invariants
python3 src/bridges/structural_pool/verify_and_build_dashboard.py

# Step 5: Optional — validate formal activity matrix & D1+D2 gates
npm install --no-save ajv ajv-formats
node scripts/validate-activities.mjs
```

Expected key invariants after Step 1–2:
- `25/25` unit tests pass (`tests/*.test.mjs`).
- `runs/stage4/live_break_to_forecast.json` emits `schema_version = "cdc-chaos-live-break-to-forecast-v2"`, `is_imputed = false`, and `co_fracture_overrides_forecast_tails = false`.
- `stage3_gate_engine.mjs` defaults to `{ mode: 'live' }` (enforcing `ingested_at <= decision_time`) while explicitly supporting `{ mode: 'historical_replay' }` (`published_at <= decision_time`).

---

## 3. Live Platform Ingestion (Isolated & Non-Destructive)

When refreshing external feeds (`noaa_cpc`, `wb_pink_sheet`, `fred`, `federal_register`, `gdelt`, `nasa_power`), always run per-platform isolated ingestion so one upstream outage (`429` / timeout) never corrupts healthy platforms or overwrites last-good observations with imputations:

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

## 4. Non-Negotiable Rules for Any AI Model Working on This Repo

1. **Zero Imputation (`ART-01`):** Reject any `is_imputed: true` series as ground truth. Never interpolate or fill missing monthly/weekly prices.
2. **Tail-Gate Discipline:** Only **Reverse-Miner `v1.1`** (`WATCH` or `ALARM`, `0.419–0.422 FA/year`) is permitted to toggle Stage B conditional tail regimes (`tail_gate_active`). Do **not** wire `Co-Fracture`, `C6` (`9.619 episodes/year`), or `Composite Router v3` (`35 FA`) into Stage B forecast tails without formal out-of-sample verification.
3. **Separate `EXP1 C2` vs Causal Point Forecast:** In `CLSD-01 Mode C`, `D1_BASELINE_QUIET` (`-15.77%` L6, `-20.01%` L9) and `EXP1 C2` (`-21.36%` L6, `-23.85%` L9, Watchlist `p_DM = 0.201–0.216`) are historical sample-mean distribution benchmarks (`EXP1_D1_HISTORICAL_SAMPLE_MEAN`), kept distinct from live causal point forecasts (`+17.58%` L6, `+25.20%` L9).
4. **Physical Witness Isolation:** `NASA POWER` (`PALM_BELT_WITNESS`) has `in_ols_equation = false` (`role: PHYSICAL_WITNESS_ONLY`) and must remain outside OLS estimation.
5. **Lineage / Non-Double-Counting:** `FRED` feeds local `Reverse-Miner v1.1`; never treat upstream `CHAOS-Reverse-Miner` outputs and local `FRED` series as two independent confirmations (`EvidenceDependencyGraph`).
6. **Keep `BAA10Y` Separate from `BAMLH0A0HYM2` and `^GSPC` Separate from `FRED SP500`:** Never splice series with different histories or methodologies (`raw_sha256` tracked separately).
7. **Do Not Recycle Killed Hypotheses:** `Mode B / D3` naive intersection (`6/8 -> 4/8`), `WFP` cascades (`-11.9%` skill), `0/518` `Pool W` local pairs, `DAP`, `Federal Register` (`0/24`), and `GDELT` Breadth/HH Gas (`0/24`) are permanently logged in the killed/rejected record unless a formal new `ADR` proves out-of-sample reversal.
8. **GitHub Actions CI Parity:** `.github/workflows/stage3-gates-ci.yml` runs `node --test tests/*.test.mjs` and `python3 src/engines/run_break_to_forecast.py` on every push/PR; remember `Workflow Pass != Empirical Numerical Success`.
