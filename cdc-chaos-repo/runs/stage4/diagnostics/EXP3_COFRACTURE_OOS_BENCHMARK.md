# Experiment 3 — Co-Fracture Out-of-Sample Benchmark vs Reverse-Miner v1.1 & CLSD-01 Tails
Generated: 2026-12-15T21:35:23Z (`is_imputed=false`, strictly causal `<= t_D - 1`)

## Part A — Crisis Anchor Detection Benchmark (2005–2026 Post-Calibration Span, 30d Lead / 5d Grace / 42d Cooldown)
| Rule | Active Days (%) | Episodes (/yr) | Catches (Early>=1d) | False Alarms (FA/yr) | Episode Precision |
|---|---:|---:|---:|---:|---:|
| CF_LOCAL_TENSION | 2243 (39.17%) | 21 (0.96/yr) | 7/8 (6) | 15 (0.683/yr) | 28.6% |
| CF_STRICT_TENSION | 1161 (20.27%) | 45 (2.05/yr) | 7/8 (5) | 39 (1.777/yr) | 13.3% |
| CF_HARD_BREAK_GE1 | 342 (5.97%) | 41 (1.87/yr) | 5/8 (4) | 36 (1.64/yr) | 12.2% |
| CF_MODERATE_GE2 | 78 (1.36%) | 13 (0.59/yr) | 0/8 (0) | 13 (0.592/yr) | 0.0% |
| V11_WATCH_OR_ALARM | 610 (10.65%) | 31 (1.41/yr) | 6/8 (3) | 25 (1.139/yr) | 19.4% |
| V11_ALARM_ONLY | 280 (4.89%) | 16 (0.73/yr) | 6/8 (3) | 10 (0.456/yr) | 37.5% |

## Part B — CLSD-01 Causal Tail Overlay Benchmark (Pinball Loss vs Unconditional D1 & v1.1 C2)
| Rule | Palm L6 Pinball Skill (DM p) | Palm L9 Pinball Skill (DM p) | Wheat L6 Pinball Skill (DM p) | Wheat L9 Pinball Skill (DM p) | Verdict |
|---|---|---|---|---|---|
| CF_LOCAL_TENSION | -0.00024 (p=0.5123) | -0.00370 (p=0.8119) | -0.00025 (p=0.9348) | -0.00199 (p=0.8964) | **REJECT_AS_TAIL_GATE** |
| CF_STRICT_TENSION | +0.00488 (p=0.3552) | +0.00786 (p=0.2634) | -0.00138 (p=0.8568) | -0.00476 (p=0.8339) | **WATCHLIST** |
| CF_HARD_BREAK_GE1 | -0.00820 (p=0.6966) | -0.01891 (p=0.9766) | -0.01063 (p=1.0000) | -0.00180 (p=0.6262) | **REJECT_AS_TAIL_GATE** |
| CF_MODERATE_GE2 | +0.00272 (p=0.3903) | +0.00295 (p=0.2775) | -0.00004 (p=0.8542) | +0.00000 (p=0.5000) | **REJECT_AS_TAIL_GATE** |

**Policy Conclusion:** KEEP_QUARANTINED_AS_TELEMETRY: Co-Fracture local stress (cf>=1 or tension>=2) stays strictly non-gating (UNBACKTESTED_LOCAL_TENSION / REJECT_AS_TAIL_GATE). Operational CLSD-01 tail activation remains exclusively on Reverse-Miner v1.1 (WATCH/ALARM).
