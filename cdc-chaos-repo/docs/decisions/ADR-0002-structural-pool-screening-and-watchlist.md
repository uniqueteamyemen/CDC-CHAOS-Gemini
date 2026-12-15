# ADR-0002-structural-pool-screening-and-watchlist — Unbiased Blind Structural Pool Kill Gate (`Pool G` + `Pool W` + Two-Step Cascade)

- **ADR ID:** `ADR-0002` (separated from run artifacts `runs/stage4/structural_pool_summary.json` and `runs/stage4/live_dashboard.json`)
- **Status:** `SUPERSEDED_BY_ADR_0003` (Historically `accepted_gate_decision`; gate rules superseded on 2026-12-13 by `ADR-0003` Pivotal CW/DM Newey-West HAC + MedAE_skill > 0 + 4-decade stability)
- **Superseded By:** `ADR-0003` (`docs/decisions/ADR-0003-pivotal-hac-promotion-and-regime-gating.md`)
- **Date:** `2026-12-12`
- **Linked Goal & Activity:** `GOAL-004` / `ACT-04`
- **Frozen Archive Vintage:** `VINTAGE-ENSO-PALM-2026-11` (`data/archives/enso_palm_oil_2026_11/`) + HDX WFP Observed `actual`-only archive (`lag_pub <= 3`, audited out-of-repo in `/tmp/chaos_batch_sweep/`)

## 1. Pre-Registered Blind Structural Filtering Rules (Zero Post-Selection Bias)
To eliminate post-hoc multiple-testing bias over the `7,971`-bridge exploratory sweep, candidate pools were filtered **ex-ante** strictly on physical/economic input matching and sample length **before** reading any OOS scores:
1. **Physical / Input Match ONLY:**
   - Global Fertilizers (`Pool G`): `WB_UREA / WB_DAP -> Wheat, US HRW / Maize`.
   - WFP Local Food Markets (`Pool W`): `WB_PALM -> OIL`, `WB_RICE -> RICE`, `WB_WHEAT -> WHEAT`, `WB_MAIZE -> MAIZE`, `WB_SUGAR -> SUGAR`, and `WB_UREA / WB_DAP -> {RICE, WHEAT, MAIZE}`. Unmatched pairs (e.g., `Brent -> Sugar`, direct `ENSO -> WFP`) are excluded ex-ante.
2. **Minimum Sample & As-Of Discipline:** `n_oos >= 120` months (10+ net OOS years), `lag_pub <= 3` months, `priceflag == "actual"` only, `pure_future` target (`ln(P[D+L]) - ln(P[D])`) exclusively, at horizons `L in {3, 6}` (plus `L = 9` for `WB_UREA -> Wheat / Rice`).
3. **Baseline & Randomization:** Causal `Seasonal AR + Own/Local Momentum (1m, 3m, 6m, 12m)` with `1000` seasonal-phase-preserving circular shifts (`12*k`, `|k| >= 2`, `seed = 20260828`).
4. **Deterministic Promotion Kill Gate (All 3 Required Jointly):**
   - `p_pool_structural < 0.05` AND `Half1 > 0 & Half2 > 0` AND `Non-Overlap = 100%`.

## 2. Empirical Screening Outcomes

### A. Pool G — Global Fertilizers -> Global Grain (`4` bridges, `9` cells; `null_p95 = 0.0459`, `null_p99 = 0.1030`)
- **`WB_UREA -> Wheat, US HRW`** (`n_oos = 494..500`, `1985–2026`):
  - `L = 9`: `oos_skill = +0.0830`, `lift = +0.0709`, `half1 = +0.1330`, `half2 = +0.0569`, `p_bridge = 0.0150`, **`p_pool_structural = 0.0150 < 0.05`**, **BUT `Non-Overlap = 7/9 (77.8%)`** — folds `offset=6` (`-0.0215`, `lift=-0.0182`) and `offset=7` (`-0.0067`) fall slightly below baseline.
  - `L = 6`: `oos_skill = +0.0806`, `lift = +0.0624`, `half1 = +0.1182`, `half2 = +0.0590`, **`p_pool_structural = 0.0150 < 0.05`**, **BUT `Non-Overlap = 5/6 (83.3%)`** — fold `offset=2` (`Feb/Aug` entries, `-0.0084`) is negative.
  - `L = 3`: `Non-Overlap = 3/3 (100%)` (`skill = +0.0379`), **BUT** does not beat `null_p95 = 0.0459` (`p_pool_structural = 0.0859 >= 0.05`).
- **`WB_DAP -> Maize`** (`L = 6`, `n = 497`): `oos_skill = +0.0510`, `half1/2 = +0.0562/+0.0471`, **`p_pool_structural = 0.0240 < 0.05`**, **BUT `Non-Overlap = 5/6`** (`offset=3` = `-0.0032`).
- **`WB_UREA -> Maize`** (`L = 6`, `n = 497`): `oos_skill = +0.0486`, `half1/2 = +0.0495/+0.0479`, **`p_pool_structural = 0.0240 < 0.05`**, **BUT `Non-Overlap = 4/6`** (`offsets 2,3` = `-0.0057, -0.0053`).
- **`WB_DAP -> Wheat, US HRW`** (`L = 6`, `n = 497`): `oos_skill = +0.0378`, `p_pool_structural = 0.0859 >= 0.05`, `Non-Overlap = 5/6`.
- **Gate Ruling (`Pool G`):** Because no lag achieves `p_pool_structural < 0.05` AND `Non-Overlap = 100%` jointly, all 3 `p_pool < 0.05` candidates are recorded strictly as **`WATCHLIST_BLOCKED_BY_NON_OVERLAP`** (`promoted_to_production: false`, operational forecasts suppressed in `runs/stage4/live_dashboard.json`).

### B. Pool W — WFP Local Markets (`788` bridges = `394 usdprice + 394 local`, `1,682` cells; `null_p95 = 0.7441`)
- Subpool `null_p95` thresholds: `USD_ONLY = 0.3892` (`394` bridges), `LOCAL_ONLY = 0.7441` (`394` bridges), `PASSTHROUGH_ONLY = 0.4162` (`272` bridges), `FERT_ONLY = 0.7441` (`516` bridges).
- **`0 / 788` bridges pass `p_pool_structural < 0.05`.** Strongest `n_oos >= 120` local pass-throughs (`WB_RICE -> SEN|Rice (imported) local L=6`: `sk=+0.3770`, `p_br=0.0010`, `p_pool_W=0.5724`; `WB_PALM -> JOR|Oil (vegetable) 1.8L L=6`: `sk=+0.3206 local / +0.3078 usdprice`, `p_br=0.0010`, `p_pool_W=0.6464/0.6553`, `p_mode_usd=0.1209`) fail multiple-testing control across the blind structural pool and remain **`REJECTED_FOR_PROMOTION`**.

### C. Two-Step Cascade Test (`ENSO_NINO34 -> WB Palm_oil (L=9) -> JOR|Oil (vegetable)|1.8 L|Retail|JOD (L=6)`)
- **Decision: `REJECTED_NEGATIVE_CASCADE_SKILL`.**
- While Link 1 (`ADR-0001`: `sk = +0.1648`, `p_pool_A = 0.0230`) and Link 2 (`WB_PALM -> JOR L=6`: `sk = +0.3078 usd / +0.3206 JOD`, `6/6`, `p_cell = 0.0010`, `p_pool_W = 0.6553`) hold individually at bridge level, chaining causal OOS `ENSO -> Palm_oil` predictions into `JOR Oil` (`2016-02..2026-02`, `n = 121`) yields **`oos_skill = -0.1190` (`usdprice`) and `-0.1153` (`JOD`)**, `Non-Overlap = 0/6`, `p_cell = 0.6054`. Realized Link 1 (`-0.1684 / -0.1836`) and direct `ENSO -> JOR` (`-0.0736` to `-0.1638`) likewise fail below baseline.

## 3. Production Freezing Verdict
Only **`ADR-0001` (`ENSO_NINO34 -> WB Palm_oil`, `L = 9`)** remains approved and frozen for live operational signals in `runs/stage4/live_dashboard.json`.
