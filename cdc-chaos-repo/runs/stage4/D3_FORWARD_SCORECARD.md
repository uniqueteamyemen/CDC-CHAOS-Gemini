# CDC-CHAOS Stage 4 — D3 Forward Prediction Maturation Scorecard
- **Generated At**: `2027-01-01T15:04:36Z` | **Governance**: `ADR-0004` | **is_imputed**: `false`
- **D3 Status**: **AWAITING_FORWARD_MATURATION** | **Latest Non-Imputed WB Actual Month**: `2026-11` (`VINTAGE-WB-PINK-2026M11-d7a0549513`)
- **Clean Logged Entries**: `19` | **Quarantined**: `0`

## Approved Horizons Summary (`Palm oil L6/L9` + `Wheat, US HRW L9`)
- **Evaluations**: `57` (`matured=0`, `pending=57`)
- **Next Maturation Month**: `2027-06`
- **Mean MAE (Causal vs Baseline)**: `None` vs `None` | **MAE Skill**: `None%`
- **Directional Accuracy**: `None%` | **Mean Brier (prob_up)**: `None` | **D1 P10..P90 Coverage**: `None%`

## Immediate 24-Month Causal Walk-Forward Replay (`2024-12..2026-11`)
- **Approved Matured Evaluations**: `72` | **Mean MAE (Causal vs Baseline)**: `13.64%` vs `12.73%` | **MAE Skill**: `-7.18%`
- **Directional Accuracy**: `63.89%` | **D1 P10..P90 Coverage**: `94.44%`

## Watchlist Horizon Summary (`Wheat, US HRW L6`)
- **Evaluations**: `19` (`matured=0`, `pending=19`)
- **Next Maturation Month**: `2027-06` | **MAE Skill**: `None%`

## Bridge / Horizon Matrix
| Bridge @ Horizon | Tier | Window -> Target | Spot | Causal % | Baseline % | Status | Actual % | Beat Base | In P10..P90 |
|---|---|---|---|---|---|---|---|---|---|
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L6` | `Approved` | `2026-12 -> 2027-06` | `1086.0` | `17.58%` | `-0.36%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Palm oil L9` | `Approved` | `2026-12 -> 2027-09` | `1086.0` | `25.2%` | `-4.18%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L9` | `Approved` | `2026-12 -> 2027-09` | `281.0` | `-4.47%` | `-2.12%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
| `Wheat, US HRW L6` | `Watchlist` | `2026-12 -> 2027-06` | `281.0` | `-4.45%` | `-2.72%` | `AWAITING_MATURATION` | `AWAITING` | `—` | `—` |
