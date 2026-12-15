# CLSD-01 Conditional Risk Distribution Report (Modes A / B / C / D)
Generated: 2026-12-14T13:11:29Z (`is_imputed=false`, `published_at <= t_D` strictly causal)

## 1. Cross-Layer Evaluations (Approved: Palm_oil, Wheat_US_HRW + Watchlist Follow-Up: Maize)
| Pair | Tier | L | n_oos | Mode A OOS / MedAE (CW p / DM p) | Mode B Retention / Skill (DM p) | Mode C Pinball / P10Δ Stress-Calm (vs D2 Pinball Skill) | Mode D1 Pinball | Mode D2 Pinball | Verdict |
|---|---|---:|---:|---|---|---|---|---|---|
| ENSO_Rel34_Gated_0.5C -> Palm_oil | Approved | 6 | 296 | +0.0147 / +0.0621 (p=0.0280/0.4363) | 19.4% / +0.0573 (p=0.1093) [Killed] | 0.03869 / -2.46pp (vs D2 +0.0595) [Approved] | 0.03855 | 0.04114 | Approved |
| ENSO_Rel34_Gated_0.5C -> Palm_oil | Approved | 9 | 293 | +0.0595 / +0.0034 (p=0.0146/0.3266) | 19.5% / +0.0618 (p=0.1372) [Killed] | 0.04563 / -1.22pp (vs D2 +0.1011) [Approved] | 0.04504 | 0.05076 | Approved |
| Urea -> Wheat_US_HRW | Watchlist (L=6 common 2001-2026) | 6 | 296 | -0.0037 / -0.0442 (p=0.3402/0.5803) | 18.6% / -0.0013 (p=0.5609) [Killed] | 0.03739 / -0.44pp (vs D2 +0.0021) [Watchlist] | 0.03651 | 0.03747 | Watchlist |
| Urea -> Wheat_US_HRW | Approved | 9 | 293 | +0.0154 / +0.0025 (p=0.0328/0.1919) | 18.4% / +0.0069 (p=0.1555) [Killed] | 0.04698 / -3.40pp (vs D2 +0.0074) [Approved] | 0.04690 | 0.04733 | Approved |
| Urea -> Maize (Watchlist) | Watchlist | 6 | 296 | -0.0069 / -0.0318 (p=0.7319/0.8322) | 18.6% / -0.0044 (p=0.9238) [Killed] | 0.03670 / +6.02pp (vs D2 -0.0055) [Watchlist] | 0.03762 | 0.03650 | Watchlist |
| Urea -> Maize (Watchlist) | Watchlist | 9 | 293 | -0.0008 / +0.0095 (p=0.5531/0.6290) | 18.4% / +0.0010 (p=0.1075) [Killed] | 0.04908 / +5.18pp (vs D2 -0.0002) [Watchlist] | 0.04879 | 0.04907 | Watchlist |

## 2. Ablation D3 — C6 Radar & Reverse-Miner v1.1 Intersected with Layer-1 ENSO
- `C6` non-quiet episodes standalone: **336** -> intersected: **210** (37.5% cut)
- `Reverse-Miner v1.1` crisis catches standalone: **6/8** -> intersected: **4/8** (dropped: `GFC_2008, EURO_DEBT_2011`)
- Verdict: `Killed (REJECTED_AS_GATE): Layer-1 ENSO gating drops genuine financial crisis catches (6/8 -> 4/8, dropping GFC_2008, EURO_DEBT_2011); financial crises and tropical SST regimes are orthogonal risk axes — use Mode C conditional tails, never hard intersection.`

## 3. Obama-juncture v2/v3 Independence Audit (2009–2017)
- Status: **INDEPENDENT_INSTITUTIONAL_ARCHIVE** (`forced_commodity_coupling = false`)
