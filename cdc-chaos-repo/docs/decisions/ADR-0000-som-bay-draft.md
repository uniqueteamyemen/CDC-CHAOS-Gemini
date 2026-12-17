# ADR-0000 (Archived Draft) — Pre-Registered Specification for V0: SOM-BAY (CHIRPS 10-day -> FEWS NET)

> **Governance Renumbering Notice:** This V0 SOM-BAY draft was previously saved under `ADR-0001.md` prior to the econometric promotion of the first empirical Stage 4 bridge (`ENSO -> Palm_oil`). It is archived here as `ADR-0000-som-bay-draft.md` so **`ADR-0001` uniquely refers to `docs/decisions/ADR-0001-enso-palm-oil-bridge.md` (`ENSO -> Palm_oil`)**. Empirical execution of SOM-BAY (`ACT-04A..ACT-04D`) remains **not yet executed** (synthetic contract checks only: `synthetic_contract_verified`).

- **Original Draft ID:** `ADR-0000` (formerly `ADR-0001.md` draft slot)
- **Status:** `superseded_out_of_scope` (Formally superseded by `ADR-0004-som-bay-superseded-and-live-forward-d3.md`; synthetic contracts retained for `ROLE-01/02` regression tests only)
- **Date:** `2026-12-01` (superseded `2026-12-17`)
- **Linked Goal:** `GOAL-004`
- **Linked Activities:** `ACT-04A`, `ACT-04B`, `ACT-04C`, `ACT-04D` (`synthetic_contract_verified`)
- **Governing Rules:** `AGENTS.md` (Rules 1–9), `IDEA-01..04`, `ART-01..04`

## 1. Decision Context
All Stage 3 deterministic contracts (`ACT-03A..ACT-03F`) are verified (`7/7` gate tests, `6/6` behavioral fixtures). The agent pipeline (`ROLE-01` and `ROLE-02`) has passed synthetic boundary contract tests (`4/4` in `tests/agents_v0_contract.test.mjs`), while real empirical `SOM-BAY` archive replay has not yet run.

## 2. Scope of V0 (`SOM-BAY`)
- **Geography:** Bay Region, Somalia (`SOM-BAY`, bounding box verified in `EPSG:4326`).
- **Upstream Signal Archive (`ROLE-01`):** `CHIRPS` 10-day rainfall archives (frozen with `raw_sha256`, `vintage_id`, separating preliminary vs final snapshots).
- **Consequential Assimilation Target:** `FEWS NET` IPC Phase 2 -> Phase 3+ transitions (3-month horizon).
- **Mandatory Non-Imputation:** `is_imputed === false` strictly enforced; interpolated/modeled gap-fills are quarantined and logged in `blind_spots`.

## 3. Baseline & Relative Acceptance / Kill Criteria (`ROLE-02`)
- **Baselines:** `Persistence` + `FEWS NET ML1` projection.
- **Validation Protocol:** Leakage-free `Rolling-Origin` (`train_end <= eval_start < eval_end`), `adr_id !== run_id`.
- **Hard Kill Gate (`KILL_PERMANENTLY`):** Triggered automatically if `actual_transitions < 5` OR `mean_bss <= 0` (`BSS = 1 - BS_candidate / BS_baseline`).
- **Relative Practical Thresholds:**
  - `0 < mean_bss <= 0.05`: Cautious signal (`CAUTIOUS_SIGNAL_REQUIRES_THIRD_ROOT` — requires independent third non-CHIRPS root).
  - `mean_bss > 0.10` with `>= 5` transitions: Practical empirical support justifying evaluation of a second bridge.

## 4. Shared Data Trap Disclosure
`FEWS NET` food security classifications incorporate rainfall inputs including `CHIRPS`. Therefore `CHIRPS` and `FEWS-NET` share `upstream_root_ids` (`CHIRPS-RAW-SAT-GAUGE`) and MUST be collapsed by `ROLE-02` (`ACT-03B`) into a single evidence cluster unless an independent third root is introduced.
