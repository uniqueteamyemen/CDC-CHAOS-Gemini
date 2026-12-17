# Experiment 2 — Policy & News Shock Magnitude / Volatility Diagnostic
Generated: 2026-12-17T16:26:20Z (`is_imputed=false`, Baseline = Causal Trailing/Seasonal Volatility AR <= t_D - 1)

## 1. Component Summary Recommendations
- **Federal Register — `Telegraphed_Proposed` (16 evals)**: `PROMOTE=0`, `WATCHLIST=1` (`Palm_oil post2015 L=3 RV`: `oos=+0.00892`, `medae=+0.0489`, `CW p=0.0349`, `DM p=0.0542`), `REJECT=15` -> **WATCHLIST (narrow post-2015 biofuel RV only)**
- **Federal Register — `Immediate_Action` (16 evals)**: `PROMOTE=0`, `WATCHLIST=0`, `REJECT=16` (`0/16` positive OOS skill) -> **REJECT**
- **Federal Register — `Unmatched_Final` (16 evals)**: `PROMOTE=0`, `WATCHLIST=0`, `REJECT=16` (`0/16` positive OOS skill) -> **REJECT**
- **GDELT Monthly Exhaustion (24 evals; causal triggers=11)**: `PROMOTE=0`, `WATCHLIST=1` (`Maize L=6 abs_log_return`: `ev=8/89`, `oos=+0.01796`, `CW p=0.0140`, `DM p=0.2519`), `REJECT=23` -> **WATCHLIST (small sample `ev=8`, unpromoted)**
- **GDELT Monthly Raw Attention Level (24 evals)**: `PROMOTE=0`, `WATCHLIST=0`, `REJECT=24` -> **REJECT**
- **GDELT Weekly vs FRED `source_derived_weekly` (36 evals)**: `PROMOTE=0`, `WATCHLIST=1` (`brent lw=2 weekly_exhaustion abs_log_return`: `ev=29/450`, `oos=+0.01561`, `CW p=0.0308`, `DM p=0.1724`), `REJECT=35` -> **WATCHLIST (low-frequency Brent abs-return only)**

## 2. Top Federal Register Shock Magnitude & Volatility Results
| Cohort | Target (Window) | L | Target Variable | n_oos (Events) | OOS Skill | MedAE | CW p | DM p | Verdict |
|---|---|---:|---|---:|---:|---:|---:|---:|---|
| Telegraphed_Proposed | Palm_oil (post2015_biofuel_regime) | 3 | forward_realized_vol | 140 (87) | +0.00892 | +0.04890 | 0.0349 | 0.0542 | WATCHLIST |
| Telegraphed_Proposed | Palm_oil (post2015_biofuel_regime) | 3 | abs_log_return | 140 (87) | +0.00508 | +0.00656 | 0.1234 | 0.1882 | REJECT |
| Unmatched_Final | Urea (full_1998_2026) | 6 | abs_log_return | 341 (183) | -0.00481 | -0.19245 | 0.1039 | 0.5391 | REJECT |
| Telegraphed_Proposed | Palm_oil (post2015_biofuel_regime) | 6 | abs_log_return | 137 (86) | -0.00617 | -0.04787 | 0.6948 | 0.8159 | REJECT |
| Telegraphed_Proposed | Wheat_US_HRW (full_1998_2026) | 3 | abs_log_return | 344 (196) | -0.00742 | +0.13518 | 0.0113 | 0.5550 | REJECT |
| Telegraphed_Proposed | Wheat_US_HRW (full_1998_2026) | 3 | forward_realized_vol | 344 (196) | -0.00819 | -0.17146 | 0.0088 | 0.5536 | REJECT |
| Telegraphed_Proposed | Palm_oil (post2015_biofuel_regime) | 6 | forward_realized_vol | 137 (86) | -0.00952 | +0.08578 | 0.8196 | 0.8811 | REJECT |
| Unmatched_Final | Palm_oil (post2015_biofuel_regime) | 3 | abs_log_return | 140 (102) | -0.01038 | -0.01496 | 0.3217 | 0.6125 | REJECT |
| Immediate_Action | Urea (full_1998_2026) | 3 | abs_log_return | 344 (330) | -0.01125 | -0.03575 | 0.3321 | 0.7370 | REJECT |
| Immediate_Action | Palm_oil (full_1998_2026) | 6 | forward_realized_vol | 341 (327) | -0.01427 | -0.09448 | 0.2113 | 0.6549 | REJECT |

## 3. Top GDELT Monthly & Weekly Shock Results
| Scope | Target | Lead | Signal | Target Variable | n_oos (Events) | OOS Skill | MedAE | CW p | DM p | Verdict |
|---|---|---:|---|---|---:|---:|---:|---:|---:|---|
| Monthly | Maize | 6m | exhaustion_reversal | abs_log_return | 89 (8) | +0.01796 | +0.09091 | 0.0140 | 0.2519 | WATCHLIST |
| Monthly | Wheat_US_HRW | 6m | exhaustion_reversal | abs_log_return | 89 (8) | +0.01423 | -0.08019 | 0.0993 | 0.2352 | REJECT |
| Monthly | Wheat_US_HRW | 1m | exhaustion_reversal | abs_log_return | 94 (10) | +0.01167 | -0.03838 | 0.1178 | 0.1773 | REJECT |
| Monthly | Wheat_US_HRW | 1m | exhaustion_reversal | forward_realized_vol | 94 (10) | +0.01167 | -0.03838 | 0.1178 | 0.1773 | REJECT |
| Monthly | Maize | 6m | exhaustion_reversal | forward_realized_vol | 89 (8) | +0.00839 | -0.02712 | 0.1743 | 0.3928 | REJECT |
| Monthly | Wheat_US_HRW | 3m | exhaustion_reversal | forward_realized_vol | 92 (10) | +0.00361 | -0.17543 | 0.1535 | 0.4582 | REJECT |
| Weekly (source_derived_weekly) | brent | 2w | weekly_exhaustion | abs_log_return | 450 (29) | +0.01561 | +0.07486 | 0.0308 | 0.1724 | WATCHLIST |
| Weekly (source_derived_weekly) | brent | 1w | weekly_exhaustion | abs_log_return | 451 (29) | +0.01340 | +0.01963 | 0.0582 | 0.3524 | REJECT |
| Weekly (source_derived_weekly) | brent | 1w | weekly_exhaustion | forward_realized_vol | 451 (29) | +0.01340 | +0.01963 | 0.0582 | 0.3524 | REJECT |
| Weekly (source_derived_weekly) | brent | 4w | attention_shock_mag | abs_log_return | 448 (447) | +0.00836 | -0.00833 | 0.1540 | 0.2146 | REJECT |
| Weekly (source_derived_weekly) | brent | 2w | weekly_exhaustion | forward_realized_vol | 450 (29) | +0.00743 | -0.02771 | 0.1019 | 0.3727 | REJECT |
| Weekly (source_derived_weekly) | hh_gas | 4w | weekly_exhaustion | abs_log_return | 448 (29) | +0.00734 | +0.00578 | 0.1760 | 0.2526 | REJECT |
