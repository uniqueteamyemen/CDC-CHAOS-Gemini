# ADR-0004 — Formal Supersession of V0 SOM-BAY (CHIRPS -> FEWS NET) & Live Forward D3 Maturation Standard

- **Status:** `accepted`
- **Date:** `2026-12-17`
- **Supersedes Scope of:** `ADR-0000-som-bay-draft.md` (`ACT-04A`, `ACT-04B`, `ACT-04C`, `ACT-04D`)
- **Linked Goal:** `GOAL-004`
- **Governing Charter Rules:** `AGENTS.md` (ART-01..04), `IDEA-01..04`

## 1. Decision Context
During Stage 3 transition planning, `ADR-0000` reserved `V0: SOM-BAY (CHIRPS 10-day -> FEWS NET IPC)` as an initial Somalia empirical testbed (`ACT-04A..ACT-04D`), passing synthetic boundary contract checks (`tests/agents_v0_contract.test.mjs`).

Subsequently, empirical Stage 4 execution in `CDC-CHAOS-Gemini` established:
1. **Verified Global Physical Commodity Bridges (`D3` Out-of-Sample Proven):**
   - `ENSO_Rel34 -> WB Palm_oil` (`ADR-0001`): `9/9` non-overlapping folds positive, `MaxStat p=0.001`, `mean_bss=+0.1372`.
   - `WB_UREA -> Wheat, US HRW (L=9)` (`ADR-0003`): Pivotal CW+DM NW-HAC `p_pool=0.001 / 0.023`, `+14.8%/+14.4% MedAE_skill`, `4/4` decades positive.
2. **Empirical Screening of Local Food Markets (`Pool W` in `ADR-0003`):**
   - `0/518` observed WFP commodity-country local bridges (including Somalia markets) survived Pivotal CW/DM NW-HAC MaxStat (`REJECTED_FOR_PROMOTION`).
3. **Production Live Ingestion Scope:**
   - The system operates strictly across 6 live pure-stdlib feeds (`noaa_cpc`, `wb_pink_sheet`, `fred`, `federal_register`, `gdelt` [advisory/KILL-14], `nasa_power` [physical witness only]) feeding `Stage A -> Stage B` (`run_break_to_forecast.py`) and the immutable append-only `runs/stage4/forward_predictions_log.jsonl`.
   - External `CHIRPS` GeoTIFF + `FEWS NET` polygon IPC archives are not part of the live platform registry and share a documented `Shared Data Trap` (`CHIRPS` ∈ `FEWS NET`).

## 2. Formal Governance Decision
1. **Leave `SOM-BAY` Unexecuted & Superseded (`SUPERSEDED_OUT_OF_SCOPE`):** `ACT-04A..ACT-04D` remain `synthetic_contract_verified` in code history as verified `ROLE-01/ROLE-02` boundary contracts, and are **formally closed out of the active Stage 4 execution backlog** without fabricating or running redundant Somalia archive pulls.
2. **Updated Empirical `D3` Closing Track for `GOAL-004`:**
   - Continuous isolated live platform ingestion (`live-ingestion-cron.yml`) with automated daily persistence of passing `LAST_GOOD` vintages and `forward_predictions_log.jsonl` onto `main` (`[skip ci]`).
   - Reproducible pure-stdlib execution of Stage 4 engines via `src/engines/run_stage4_experiment.py` inside `stage4-heavy-experiments.yml`.
   - Honest forward empirical maturation scoring via `src/engines/score_forward_predictions.py` (`runs/stage4/d3_forward_scorecard.json`): forecasts remain `AWAITING_MATURATION` until their target horizon (`2027-06`, `2027-09`, etc.) appears in non-imputed `wb_pink_sheet` releases, at which point realized directional, MAE/baseline, Brier, and `P10..P90` calibration scores determine `D3` attainment without lookahead or fabrication.
