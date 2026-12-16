# CDC-CHAOS-Gemini

**Repository:** https://github.com/uniqueteamyemen/CDC-CHAOS-Gemini  
**Upstream Foundational Charter:** https://github.com/uniqueteamyemen/CDC-CHAOS  
**Runtime Requirement:** Pure **Python 3 (`stdlib` only — zero `pip` packages)** + **Node.js ≥ 20** (`ajv`/`ajv-formats` optional for JSON Schema activity matrix validation only).

`CDC-CHAOS-Gemini` is the self-contained, verified continuation of `CDC-CHAOS`: a strict, anti-lookahead causal evidence synthesis and cross-domain shock-to-forecast engine. It couples a local, pre-2005-calibrated macro/financial stress detector (**Reverse-Miner `v1.1`**, decoupled from noisy experimental alerts) with audited physical-to-commodity transmission bridges under 7-timestamp As-Of discipline and zero imputation (`is_imputed: false`).

---

## Core Architecture (Verified & Active)

1. **Stage 1–3 — Governance, As-Of Causality & Evidence Synthesis**
   - **`src/stage3/stage3_gate_engine.mjs`** & **`data/registry/as_of_record.schema.json`**:
     Enforces `is_imputed === false`, `published_at <= decision_time`, and mode-aware `ingested_at <= decision_time` (`mode: 'live'` default; `'historical_replay'` explicit for archival replays), plus `EvidenceDependencyGraph` anti-double-counting and provenance checks (`ACT-03A..F`).
   - **Reference Docs**: `AGENTS.md`, `docs/CHARTER.md`, `docs/ARCHITECTURE_DESIGN.md`, `docs/ACTIVITIES_AND_GATES.md`, `docs/SOP_STAGE3.md`, `docs/TRACEABILITY_MATRIX.md`.

2. **Stage 4 — Audited Cross-Domain Transmission Bridges (Stdlib Python 3)**
   - **Approved Bridges (Out-of-Sample + Pivotal CW/DM Newey-West HAC + MedAE_skill > 0):**
     - `ENSO_NINO34_TO_WB_PALM_OIL` (`ADR-0001`): Causal Relative Niño 3.4 (gate `|anom| >= 0.5°C`) → World Bank Palm Oil at `L=6` and `L=9` months (`CW t=+4.088 / +3.770`, `4/4` decades positive).
     - `WB_UREA_TO_WB_WHEAT_US_HRW` (`ADR-0003`): World Bank Urea → Wheat US HRW at `L=9` (`Approved`, `p_pool_cw=0.001`, `p_pool_dm=0.023`, `MedAE_skill=+14.4%`, `4/4` decades positive).
   - **Watchlist / Diagnostic Only (Not Operational Forecast Drivers):**
     - `WB_UREA_TO_WB_WHEAT_US_HRW` at `L=6` (common post-2001 CLSD window watchlist split), `WB_UREA_TO_WB_MAIZE` (`MedAE_skill < 0`), `CLSD-01 EXP1 C2` stress-tail dispersion (`p_DM = 0.201–0.216` vs `D1` baseline), and `GDELT` Brent 2-week volatility (`1/36`).
   - **Killed / Rejected (Preserved in Ledger — Never Recycled Silently):**
     - `Mode B / D3` naive hard intersection (`Layer-1 AND v1.1/C6`: cuts catches `6/8 -> 4/8`, dropping `GFC_2008` and `EURO_DEBT_2011`).
     - `ENSO -> Palm -> WFP JOR Vegetable Oil` cascade (`oos_skill = -0.1190`).
     - `0/518` WFP local structural bridges (`Pool W`), `DAP -> Maize/Wheat`, `Federal Register` (`0/24`), `GDELT` Breadth & HH Gas (`0/24`), and `ReliefWeb` (API error/excluded).

3. **Stage A → Stage B — Live Break Discovery & Conditional Forecast Pipeline**
   - **`src/engines/break_anomaly_engine.py`** & **`src/engines/run_break_to_forecast.py`** (`cdc-chaos-live-break-to-forecast-v2`):
     - **Stage A Operational Tail Gate:** Local causal **Reverse-Miner `v1.1`** (`WATCH` or `ALARM` only) computed on isolated `FRED + Yahoo` (`BAA10Y` separate from `BAMLH0A0HYM2`; `^GSPC` separate from `FRED SP500`). During `v1.1 == QUIET`, Stage B keeps `D1_BASELINE_QUIET` historical sample-mean tails (`-15.77%` at `L=6`, `-20.01%` at `L=9`).
     - **Stage A Early Telemetry (Decoupled):** Blind Break & Co-Fracture detector (`UNBACKTESTED_LOCAL_TENSION`, `co_fracture_overrides_forecast_tails: false`) is tracked strictly as unbacktested telemetry (historically fires `cf>=1 or tension>=2` on `35.15%` of `v1.1 == QUIET` days, or `16.94` episodes/quiet-year across `2005–2026`).
     - **Stage B Physical Witness Isolation:** `NASA POWER` Palm-Belt telemetry (`role: PHYSICAL_WITNESS_ONLY`, `in_ols_equation: false`) acts strictly as an uncoupled physical check.

---

## Quick Verification (Any Environment / Any Model)

See **`docs/PORTABLE_EXECUTION_GUIDE.md`** for step-by-step instructions for human operators, CI runners, and AI models:

```bash
# 1. Run all 26 deterministic unit & contract tests (Node.js >= 20, zero npm deps required)
node --test tests/*.test.mjs

# 2. Re-run Stage A -> Stage B live pipeline on stored snapshot (Python 3 stdlib only, offline-safe)
python3 src/engines/run_break_to_forecast.py

# 3. Run real empirical OOS experiments (EXP-03 Co-Fracture vs v1.1 & EXP-04 Wheat Mode C)
python3 src/engines/run_exp3_cofracture_benchmark.py
python3 src/bridges/clsd_01/run_exp4_wheat_mode_c.py

# 4. Validate formal activity governance matrix (requires Node.js; optionally install ajv & ajv-formats)
node scripts/validate-activities.mjs
```

---

## Epistemic Discipline
Every empirical claim in this repository separates **verified out-of-sample evidence**, **watchlist diagnostics**, **killed hypotheses**, and **live forward projections** (which cannot be scored until their target horizon arrives). Workflow green exit codes verify structural and behavioral tests only (`Workflow Pass != Numerical Success`).
