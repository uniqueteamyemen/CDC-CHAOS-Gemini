# ADR-0001-enso-palm-oil-bridge — Causal Contract for First Cross-Domain Bridge (`ENSO -> Palm_oil`)

- **ADR ID:** `ADR-0001` (frozen bridge spec; separated from execution `RUN-STAGE4-ENSO-PALM-*`)
- **Status:** `accepted`
- **Date:** `2026-12-11`
- **Linked Goal & Activity:** `GOAL-004` / `ACT-04`
- **Frozen Archive Vintage:** `VINTAGE-ENSO-PALM-2026-11` (`data/archives/enso_palm_oil_2026_11/`)

## 1. Causal Data & Non-Imputation Contract (`ART-01`, `ART-02`)
- **Upstream Physical Signal (`NOAA-CPC-NINO34`):** Monthly raw SST `TOTAL` (`detrend.nino34.ascii.txt`, `1949-12..2026-11`, `0` gaps), published by `<= 5th` of `M+1`. Sensitivity check against official `oni.ascii.txt` / `RONI.ascii.txt` enforces a `+2m` revision buffer (`M+3`).
- **Consequential Target (`WB-PINK-SHEET-PALM-OIL`):** Monthly World Bank Pink Sheet `Palm oil` spot/export quotes (`CMO-Historical-Data-Monthly.xlsx`, `1960M01..2026M11`, `$ / mt`, `803` continuous months, `0` gaps), published early `M+1` (e.g., `2026-12-02` for `2026M11`).
- **Strict Non-Imputation (`is_imputed: false`):** Both series are raw observed quotes/measurements with zero model imputation. Modeled/interpolated datasets without explicit `is_imputed=false` provenance (e.g., HDX RTFP) are disqualified.
- **7-Timestamp As-Of Discipline:** Every record separates `event_time`, `reference_period`, `published_at`, `first_seen_at`, `ingested_at`, `revised_at`, and `decision_time` (`published_at <= decision_time`, entry at `D = M+1`).
- **Zero Climatology Leakage & Causal Relative Niño 3.4:** Future 30-year climatology normals (`1981–2010` / `1991–2020`) are banned in historical windows. `Niño 3.4` anomalies are computed strictly causally from expanding `<= t` averages with NOAA's tropical SST background offset `(ONI(t) - RONI(t))` subtracted causally (`ADR-0003`), plus `Regime-Gating (|anom| >= 0.5°C)` across both `L = 6` and `L = 9`.

## 2. Independent Roots, Honest `ACT-03E` Abstention & Assimilation Lag (`IDEA-03`, `ART-03`)
- **Independent Source Roots:** `NOAA-CPC-NINO34` (`ROOT-NOAA-ERSSTV5-OCEAN-SST`) and `WB-PINK-SHEET-PALM-OIL` (`ROOT-WB-COMMODITY-SPOT-MARKETS`) share zero upstream inputs (`independent_cluster_count = 2`).
- **Honest `ACT-03E` Inventory Abstention (`ABSTAIN_NO_INVENTORY_EVIDENCE`):** `VINTAGE-ENSO-PALM-2026-11` contains no non-imputed physical palm-oil stock/inventory telemetry; commodity prices (`USD/mt`) are strictly forbidden from being disguised as physical `ReserveObservation` levels.
- **Direct Cross-Domain Physical Lag (`ACT-03C`):** `INSTANT_ABSORPTION` (`Lag = 0`) is rejected by `ACT-03C`. This bridge operates via verified direct cross-domain physical lag coupling (`Lag = 6, 9, 12` months post-publication from `D = M+1`, `y = ln(P[M+1+L]) - ln(P[M+1])`, peaking at `L = 9`) without claiming unmeasured physical inventory mediation.

## 3. Baselines, Out-of-Sample Protocol & Kill Gate (`ART-04`)
- **Baselines:**
  1. `Seasonal AR` (`1m, 3m, 12m` returns + 1st/2nd annual Fourier harmonics).
  2. Stronger `Seasonal AR + Momentum` (`1m, 3m, 6m, 12m` returns + harmonics).
- **Falsification Protocol:** Causal Rolling-Origin Holdout (`1985–2026`, `n_oos = 494` at `L=9`, split `1985–2005` / `2006–2026`), `9-fold non-overlapping` phase offsets (`0..8`), and `MaxStat 1000-rep` seasonal-phase-preserving circular shift (`12*k`, `|k|>=2`, `seed = 20260828`).
- **Kill Gate Criteria (`KILL_PERMANENTLY` if violated):**
  - `maxstat_p < 0.05` across the full candidate grid, AND
  - Positive `lift` & `oos_skill` in BOTH `1985–2005` and `2006–2026`, AND
  - Positive `oos_skill` across all `9/9` non-overlapping folds at `L = 9`, AND
  - `oos_skill > 0` and `p < 0.05` above `Seasonal AR + Momentum` in both halves (`1985–2005` and `2006–2026`).
- **Live Safeguard:** `live_signal.json` emits BOTH the causal linear prediction and the empirical historical analog band (`anom >= +1.5°C` distribution with `P(up)`) to bound right-tail linear extrapolation during extreme El Niño events (such as `+2.93°C` in `2026-11`).
