# Experiment 4 — WB_UREA -> Wheat_US_HRW Mode C Tail & Interaction Diagnostic (L=6 & L=9)
Generated: 2026-12-17T16:24:49Z (`is_imputed=false`, strictly causal `<= t_D - 1`)

## L6 (2003-10..2026-05, common_window_tier=Watchlist, n_eval=272/296, stress_months=52)
- C1 stress avg shrinkage: `0.2455` | C2 stress avg kappa: `1.0521` | C3 stress avg kappa: `1.0531`
- C1 incremental vs Mode A: `ΔOOS=-0.00465`, `CW p=0.9090`, `DM p=0.9288`

| Model | OOS Skill | MedAE | RMSE | P10 (%) | Pinball Loss (vs D1 / D2) | DM Pinball vs D1 (p) | Tail Cov 80% (Stress 80%) | Point CW p / DM p |
|---|---:|---:|---:|---:|---|---:|---|---|
| Mode_A | +0.00128 | +0.00244 | 0.19285 | -20.29% | 0.03651 (+0.0000 / +0.0255) | +0.000 (0.5000) | 0.849 (0.885) | 0.2416 / 0.4746 |
| D1 | +0.00128 | +0.00244 | 0.19285 | -20.29% | 0.03651 (+0.0000 / +0.0255) | +0.000 (0.5000) | 0.849 (0.885) | 0.2416 / 0.4746 |
| D2 | +0.00000 | +0.00000 | 0.19297 | -20.19% | 0.03747 (-0.0262 / +0.0000) | -1.910 (0.9719) | 0.846 (0.846) | 0.5000 / 0.5000 |
| C1 | -0.00337 | +0.00244 | 0.19330 | -20.37% | 0.03653 (-0.0004 / +0.0251) | -0.386 (0.6504) | 0.849 (0.885) | 0.3150 / 0.5671 |
| C2 | +0.00128 | +0.00244 | 0.19285 | -20.45% | 0.03675 (-0.0065 / +0.0192) | -1.759 (0.9607) | 0.849 (0.885) | 0.2416 / 0.4746 |
| C3 | -0.00337 | +0.00244 | 0.19330 | -20.54% | 0.03677 (-0.0071 / +0.0186) | -1.793 (0.9635) | 0.849 (0.885) | 0.3150 / 0.5671 |

## L9 (2004-01..2026-02, common_window_tier=Approved, n_eval=266/293, stress_months=51)
- C1 stress avg shrinkage: `0.0339` | C2 stress avg kappa: `1.0295` | C3 stress avg kappa: `1.0277`
- C1 incremental vs Mode A: `ΔOOS=+0.00166`, `CW p=0.1857`, `DM p=0.4367`

| Model | OOS Skill | MedAE | RMSE | P10 (%) | Pinball Loss (vs D1 / D2) | DM Pinball vs D1 (p) | Tail Cov 80% (Stress 80%) | Point CW p / DM p |
|---|---:|---:|---:|---:|---|---:|---|---|
| Mode_A | +0.01886 | +0.04207 | 0.24348 | -24.12% | 0.04690 (+0.0000 / +0.0089) | +0.000 (0.5000) | 0.812 (0.804) | 0.0230 / 0.1550 |
| D1 | +0.01886 | +0.04207 | 0.24348 | -24.12% | 0.04690 (+0.0000 / +0.0089) | +0.000 (0.5000) | 0.812 (0.804) | 0.0230 / 0.1550 |
| D2 | +0.00000 | +0.00000 | 0.24581 | -21.95% | 0.04733 (-0.0090 / +0.0000) | -0.450 (0.6735) | 0.786 (0.804) | 0.5000 / 0.5000 |
| C1 | +0.02052 | +0.04207 | 0.24328 | -23.87% | 0.04678 (+0.0027 / +0.0116) | +0.359 (0.3598) | 0.808 (0.804) | 0.0078 / 0.1702 |
| C2 | +0.01886 | +0.04207 | 0.24348 | -24.23% | 0.04696 (-0.0013 / +0.0076) | -1.079 (0.8598) | 0.816 (0.824) | 0.0230 / 0.1550 |
| C3 | +0.02052 | +0.04207 | 0.24328 | -23.97% | 0.04683 (+0.0015 / +0.0105) | +0.204 (0.4193) | 0.812 (0.824) | 0.0078 / 0.1702 |

## Component Recommendations
- **A / C1: Urea x v1.1 Stress Interaction**: `REJECT` -> {"component": "A / C1: Urea x v1.1 Stress Interaction", "recommendation": "REJECT", "l6_delta_oos": -0.00465, "l6_cw_vs_A_p": 0.908969, "l6_dm_vs_A_p": 0.928831, "l9_delta_oos": 0.00166, "l9_cw_vs_A_p": 0.185666, "l9_dm_vs_A_p": 0.436742}
- **B / C2: Regime-Conditional Tail Overlay**: `REJECT` -> {"component": "B / C2: Regime-Conditional Tail Overlay", "recommendation": "REJECT", "l6_pinball_vs_D1": -0.00653, "l6_pinball_dm_vs_D1_p": 0.96068, "l6_stress_cov80": 0.8846, "l9_pinball_vs_D1": -0.00131, "l9_pinball_dm_vs_D1_p": 0.859822, "l9_stress_cov80": 0.8235}
- **C / C3: Combined C1 + C2**: `REJECT` -> {"component": "C / C3: Combined C1 + C2", "recommendation": "REJECT", "l6_pinball_vs_D1": -0.00713, "l6_pinball_dm_vs_D1_p": 0.963513, "l6_stress_cov80": 0.8846, "l9_pinball_vs_D1": 0.00155, "l9_pinball_dm_vs_D1_p": 0.419273, "l9_stress_cov80": 0.8235}
