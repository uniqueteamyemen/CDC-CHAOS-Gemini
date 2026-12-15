# CDC-CHAOS Stage 4 — Policy & News Empirical Evaluation (Federal Register & GDELT)
Generated: 2026-12-14T13:11:27Z (`is_imputed=false`, zero post-hoc peak selection, zero weekly price disaggregation)

## 1. Federal Register (1994–2026) — Official API Field Cohorts
- `Telegraphed_Proposed (PRORULE)`: 361 docs
- `Immediate_Action (PRESDOCU + RULE eff <= pub+7d)`: 1724 docs
- `Unmatched_Final (residual RULE)`: 551 docs
- Inspected docs with `effective_on = null / unknown` (never fabricated): **2016 / 3274** (RULE=322, PRESDOCU=723, PRORULE=971)
- Promoted under Pivotal CW+DM HAC: **0/24**

| Cohort | Target | Window | L | n_oos | OOS Skill | MedAE | Dir Lift | CW t (p) | DM t (p) | P10 Tail |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Telegraphed_Proposed | Palm_oil | full_1998_2026 | 3 | 344 | -0.0137 | +0.0635 | -0.0349 | +0.607 (0.2719) | -0.484 (0.6858) | -14.4% |
| Telegraphed_Proposed | Palm_oil | full_1998_2026 | 6 | 341 | -0.0289 | -0.0180 | -0.0381 | +0.133 (0.4470) | -0.857 (0.8042) | -19.9% |
| Telegraphed_Proposed | Palm_oil | post2015_biofuel_regime | 3 | 140 | -0.0251 | -0.0853 | -0.0357 | -1.428 (0.9234) | -1.869 (0.9692) | -12.5% |
| Telegraphed_Proposed | Palm_oil | post2015_biofuel_regime | 6 | 137 | -0.0749 | +0.0069 | -0.0146 | -1.653 (0.9509) | -2.219 (0.9868) | -15.1% |
| Telegraphed_Proposed | Wheat_US_HRW | full_1998_2026 | 3 | 344 | -0.0294 | -0.0696 | -0.0145 | -0.621 (0.7328) | -1.963 (0.9752) | -13.1% |
| Telegraphed_Proposed | Wheat_US_HRW | full_1998_2026 | 6 | 341 | -0.0417 | -0.1483 | -0.0205 | -1.230 (0.8907) | -2.541 (0.9945) | -18.1% |
| Telegraphed_Proposed | Urea | full_1998_2026 | 3 | 344 | -0.0482 | +0.0714 | -0.0203 | -0.144 (0.5572) | -1.583 (0.9433) | -19.2% |
| Telegraphed_Proposed | Urea | full_1998_2026 | 6 | 341 | -0.0692 | -0.0340 | +0.0029 | +0.134 (0.4465) | -1.418 (0.9219) | -23.9% |
| Immediate_Action | Palm_oil | full_1998_2026 | 3 | 344 | -0.0138 | -0.1773 | -0.0262 | +0.346 (0.3647) | -0.631 (0.7361) | -14.4% |
| Immediate_Action | Palm_oil | full_1998_2026 | 6 | 341 | -0.0150 | +0.0586 | -0.0088 | +0.011 (0.4955) | -0.744 (0.7716) | -19.9% |
| Immediate_Action | Palm_oil | post2015_biofuel_regime | 3 | 140 | -0.0301 | -0.2918 | -0.0500 | -0.115 (0.5459) | -0.633 (0.7368) | -12.5% |
| Immediate_Action | Palm_oil | post2015_biofuel_regime | 6 | 137 | -0.0262 | -0.0547 | -0.0073 | -0.075 (0.5301) | -0.502 (0.6921) | -15.1% |
| Immediate_Action | Wheat_US_HRW | full_1998_2026 | 3 | 344 | -0.0237 | -0.1205 | -0.0145 | +0.741 (0.2292) | -0.719 (0.7640) | -13.1% |
| Immediate_Action | Wheat_US_HRW | full_1998_2026 | 6 | 341 | -0.0301 | +0.0065 | -0.0264 | -0.240 (0.5948) | -1.204 (0.8857) | -18.1% |
| Immediate_Action | Urea | full_1998_2026 | 3 | 344 | -0.0425 | -0.0592 | -0.0116 | -1.936 (0.9736) | -2.404 (0.9919) | -19.2% |
| Immediate_Action | Urea | full_1998_2026 | 6 | 341 | -0.0311 | -0.0851 | +0.0059 | -0.655 (0.7439) | -1.260 (0.8961) | -23.9% |
| Unmatched_Final | Palm_oil | full_1998_2026 | 3 | 344 | -0.0171 | -0.0988 | -0.0145 | +0.044 (0.4825) | -0.899 (0.8156) | -14.4% |
| Unmatched_Final | Palm_oil | full_1998_2026 | 6 | 341 | -0.0257 | -0.0401 | -0.0411 | -0.644 (0.7403) | -1.269 (0.8978) | -19.9% |
| Unmatched_Final | Palm_oil | post2015_biofuel_regime | 3 | 140 | -0.0165 | -0.3681 | -0.0429 | +0.243 (0.4039) | -0.562 (0.7129) | -12.5% |
| Unmatched_Final | Palm_oil | post2015_biofuel_regime | 6 | 137 | -0.0590 | -0.4034 | -0.0438 | -0.943 (0.8272) | -1.336 (0.9093) | -15.1% |
| Unmatched_Final | Wheat_US_HRW | full_1998_2026 | 3 | 344 | -0.0479 | -0.0941 | -0.0291 | -0.173 (0.5688) | -2.197 (0.9860) | -13.1% |
| Unmatched_Final | Wheat_US_HRW | full_1998_2026 | 6 | 341 | -0.0328 | -0.1074 | -0.0293 | -1.275 (0.8989) | -2.042 (0.9794) | -18.1% |
| Unmatched_Final | Urea | full_1998_2026 | 3 | 344 | -0.0485 | +0.0405 | -0.0087 | -0.614 (0.7304) | -1.456 (0.9273) | -19.2% |
| Unmatched_Final | Urea | full_1998_2026 | 6 | 341 | -0.0598 | -0.0273 | -0.0293 | -1.023 (0.8469) | -1.581 (0.9431) | -23.9% |

## 2. GDELT (2017–2026) — Monthly Exhaustion Reversal & Weekly source_derived_weekly FRED
- Missing GDELT weeks (non-imputed): `1` / `519` | Missing FRED wef weeks: `1`

### Monthly Matched to WB Pink Sheet (L in {1, 3, 6})
| Target | L | n_oos | Exhaustion OOS Skill | Exhaustion MedAE | Dir Lift | CW t (p) | DM t (p) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Palm_oil | 1 | 94 | -0.0130 | +0.0113 | +0.0000 | +0.014 (0.4946) | -0.670 (0.7485) |
| Palm_oil | 3 | 92 | -0.0123 | -0.1133 | +0.0000 | +0.075 (0.4702) | -1.055 (0.8543) |
| Palm_oil | 6 | 89 | -0.0062 | -0.3385 | +0.0112 | -1.240 (0.8925) | -1.242 (0.8929) |
| Wheat_US_HRW | 1 | 94 | -0.0057 | -0.0133 | -0.0106 | -0.169 (0.5669) | -0.825 (0.7954) |
| Wheat_US_HRW | 3 | 92 | -0.0635 | -0.0263 | -0.0109 | -1.182 (0.8814) | -1.353 (0.9120) |
| Wheat_US_HRW | 6 | 89 | -0.0326 | -0.0317 | +0.0000 | -1.116 (0.8677) | -1.174 (0.8798) |
| Urea | 1 | 94 | +0.0029 | +0.0892 | +0.0213 | +0.824 (0.2049) | +0.329 (0.3709) |
| Urea | 3 | 92 | -0.0154 | -0.0448 | +0.0000 | -0.057 (0.5227) | -0.484 (0.6859) |
| Urea | 6 | 89 | -0.0083 | +0.2556 | +0.0337 | +0.084 (0.4664) | -0.325 (0.6272) |
| Maize | 1 | 94 | -0.0352 | -0.0858 | -0.0213 | -1.550 (0.9394) | -1.538 (0.9380) |
| Maize | 3 | 92 | -0.0391 | -0.2687 | +0.0000 | -1.077 (0.8593) | -1.335 (0.9090) |
| Maize | 6 | 89 | -0.0556 | -0.0092 | +0.0000 | -1.406 (0.9201) | -1.432 (0.9240) |

### Weekly Matched to FRED API Weekly (`source_derived_weekly`, wef + avg)
| Target | Cadence Origin | Lead (w) | n_oos weeks | OOS Skill | CW t (p) | DM t (p) | Verdict |
|---|---|---:|---:|---:|---:|---:|---|
| brent | source_derived_weekly | 1 | 460 | +0.00054 | +1.685 (0.0460) | +0.040 (0.4842) | Killed |
| brent | source_derived_weekly | 2 | 459 | +0.00675 | +2.309 (0.0105) | +0.513 (0.3039) | Killed |
| brent | source_derived_weekly | 4 | 457 | +0.00045 | +1.159 (0.1233) | +0.061 (0.4755) | Killed |
| hh_gas | source_derived_weekly | 1 | 460 | -0.00652 | +1.041 (0.1489) | -0.799 (0.7878) | Killed |
| hh_gas | source_derived_weekly | 2 | 459 | -0.00892 | -1.600 (0.9452) | -2.230 (0.9871) | Killed |
| hh_gas | source_derived_weekly | 4 | 457 | -0.00178 | -0.831 (0.7971) | -1.214 (0.8875) | Killed |
| breadth | native_weekly_engine_v11 | 1 | 460 | -0.01091 | -0.732 (0.7678) | -1.458 (0.9276) | Killed |
| breadth | native_weekly_engine_v11 | 2 | 459 | -0.01227 | -2.678 (0.9963) | -2.786 (0.9973) | Killed |
| breadth | native_weekly_engine_v11 | 4 | 457 | -0.00192 | +0.542 (0.2939) | -0.198 (0.5786) | Killed |
