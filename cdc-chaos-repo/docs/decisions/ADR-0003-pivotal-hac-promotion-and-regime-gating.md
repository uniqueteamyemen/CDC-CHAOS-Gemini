# ADR-0003-pivotal-hac-promotion-and-regime-gating — Econometric Upgrade: Causal Relative Niño 3.4 Regime-Gating & Pivotal CW/DM HAC Promotion

- **ADR ID:** `ADR-0003` (separated from run artifacts `runs/stage4/live_dashboard.json`, `runs/stage4/structural_pool_summary.json`, `runs/stage4/enso_palm_oil/maxstat_summary.json`)
- **Status:** `accepted`
- **Date:** `2026-12-13`
- **Supersedes Gate Policy In:** `ADR-0002` (replaces brittle `100%` non-overlap veto with Pivotal Newey-West HAC MaxStat + `MedAE_skill > 0` + 4-decade stability; upgrades `ADR-0001` from raw 1950..t anomaly to Causal Relative Niño 3.4 + Regime-Gating)
- **Linked Goal & Activity:** `GOAL-004` / `ACT-04`
- **Frozen Archive Vintage:** `VINTAGE-ENSO-PALM-2026-11` (`data/archives/enso_palm_oil_2026_11/`) + HDX WFP `actual`-only panel (`264,823` monthly country-commodity medians, `lag_pub <= 3`)

## 1. Upgrade 1 — Stripping Tropical Warming Inflation + Regime-Gating (`ADR-0001` Hardening)
Raw expanding climatology (`1950..t`) conflates basin-wide tropical sea-surface warming (`+0.58°C` by `2026-11`) with ENSO dynamics (`+2.93°C` raw vs `+2.15°C` official `RONI`).
- **Causal Relative Niño 3.4:** At decision month `M`, subtract NOAA's tropical SST background offset `(ONI(M) - RONI(M))` using data strictly `<= M`, yielding `+2.349°C` for `2026-11` with zero post-`M` climatology leakage.
- **Regime-Gated Execution (`|anom| >= 0.5°C`):** Climate predictors activate ONLY when `|anom| >= 0.5°C` (~60% of months); neutral months revert strictly to `Seasonal AR + Own Momentum (1m, 3m, 6m, 12m)` so neutral noise does not dilute forecast median error or induce post-2015 decay:
  - **`L = 6` (`Gate 0.5°C`, `n = 497`):** `oos_skill = +0.0973`, **`medae_skill = +0.0689`**, `CW_t = +4.105` (`p = 0.0010`), `DM_t = +1.828` (`p = 0.0010`), **4/4 decades positive** (`+0.1372`, `+0.1470`, `+0.0895`, `+0.0101`), `6/6` non-overlapping folds positive. Sensitivity at `0.75°C`: `oos_skill = +0.0575`, `medae = +0.0302`, `4/4` decades positive; `NOAA RONI +2m rev lag`: `oos_skill = +0.1344`, `medae = +0.1380`, `4/4` decades positive.
  - **`L = 9` (`Gate 0.5°C`, `n = 494`):** `oos_skill = +0.1483`, **`medae_skill = +0.0822`** (flipped positive from `-0.0326` under always-on raw anomaly!), `CW_t = +4.130` (`p = 0.0010`), `DM_t = +1.871` (`p = 0.0010`), **4/4 decades positive** (`+0.2122`, `+0.1320`, `+0.1869`, `+0.0045`), `9/9` non-overlapping folds positive. Sensitivity at `0.75°C`: `oos_skill = +0.0953`, `medae = +0.0615`, `4/4` decades positive.

## 2. Upgrade 2 — Pivotal Clark-West & Diebold-Mariano Newey-West HAC MaxStat (`Pool G` & `Pool W`)
Because MSE `oos_skill` variance shrinks/inflates across assets and overlapping horizons induce MA(`L-1`) autocorrelation, promotion requires ALL 4 conditions simultaneously:
1. `Pivotal CW_NW_HAC(lag = L-1)` beats `pool null p95` (`p_pool_cw < 0.05`, 1000 circular seasonal shifts `12*k`, `|k| >= 2`, `seed = 20260828`), AND
2. `Pivotal DM_NW_HAC(lag = L-1)` beats `pool null p95` (`p_pool_dm < 0.05`), AND
3. `MedAE_skill > 0` (typical forecast error improves, preventing single-crash MSE leverage), AND
4. Positive OOS skill across **at least `3/4` decades** (`1985-1994`, `1995-2004`, `2005-2014`, `2015-2026`).

### Pool G (`4` global fertilizer->grain bridges, `9` cells; Null 95%: `CW_t = 2.6814`, `DM_t = 1.7396`)
- **`WB_UREA -> Wheat, US HRW` (`PROMOTED_ADR_0003` at `L = 6` and `L = 9`):**
  - `L = 9` (`n = 494`): `oos_skill = +0.0830`, **`medae_skill = +0.1484`**, **`CW_t = +4.0157` (`p_pool = 0.0010`)**, **`DM_t = +2.2503` (`p_pool = 0.0230`)**, **`4/4` decades positive** (`+0.2388`, `+0.0276`, `+0.0679`, `+0.0516`).
  - `L = 6` (`n = 497`): `oos_skill = +0.0806`, **`medae_skill = +0.1440`**, **`CW_t = +3.8407` (`p_pool = 0.0010`)**, **`DM_t = +2.3488` (`p_pool = 0.0230`)**, **`4/4` decades positive** (`+0.1459`, `+0.0849`, `+0.0786`, `+0.0340`).
  - (`L = 3`: `CW_t = +2.5258`, `p_pool = 0.0869` — fails MaxStat; `L = 3` is not promoted.)
- **`WB_UREA -> Maize` (`L = 6`) — `WATCHLIST_NEGATIVE_MEDAE_AND_DM`:** `CW_t = +2.8691` (`p_pool = 0.0230`) passes CW MaxStat, **but `medae_skill = -0.0557 < 0` and `DM_t = +1.5681` (`p_pool = 0.0869 >= 0.05`)** — suppressed from operational forecasts.
- **`WB_DAP -> Maize` (`L = 6`) — `KILLED_BY_PIVOTAL_HAC`:** `CW_t = +2.2112` (`p_pool = 0.1069`), `DM_t = +1.1706` (`p_pool = 0.1379`), negative in `2005-2014` (`-0.0039`).
- **`WB_DAP -> Wheat, US HRW` (`L = 6`) — `KILLED_BY_PIVOTAL_HAC`:** `CW_t = +1.5517` (`p_pool = 0.2787`), `DM_t = +0.6988`.

### Pool W (`518` observed long-sample WFP `actual`-only bridges, `1,132` cells; Null 95%: `ALL CW_t = 4.333`, `DM_t = 2.646`; `USD_ONLY CW_t = 4.098`, `DM_t = 2.510`)
- **`0 / 518` bridges pass `p_pool < 0.05` under Pivotal HAC MaxStat.** Top candidate `W|WB_MAIZE->PHL|Maize flour (white)|usdprice (L=6)` scores `CW_t = +3.4733`, `DM_t = +1.1421`, `medae = +0.3158` (`< 4.098` & `< 4.333` pool null 95%). All WFP local bridges and `ENSO -> Palm -> JOR` cascade (`-0.1190`) remain excluded from operational forecasts.

## 3. Approved Operational Set (`runs/stage4/live_dashboard.json`)
Exactly **2 bridges** are approved and frozen for operational `M+1` forecasts (`L = 6` and `L = 9`):
1. `ADR-0001` (`ENSO_NINO34_TO_WB_PALM_OIL`) — Causal Relative Niño 3.4 + Regime-Gated `|anom| >= 0.5°C`
2. `ADR-0003` (`WB_UREA_TO_WB_WHEAT_US_HRW`) — Global Urea -> Wheat US HRW (`L = 6` and `L = 9`)
