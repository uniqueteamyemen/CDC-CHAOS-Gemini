# AGENTS.md — CDC-CHAOS

Repository: https://github.com/uniqueteamyemen/CDC-CHAOS-Gemini

## Operational Rules (Non-Negotiable)
1. **Strict Lifecycle Sequence**: Never jump to Stage 4 (engine implementation or dataset probing) before Stage 1 (Integrated Idea), Stage 2 (Literature & Charter), and Stage 3 (Unambiguous Activities & Gates) are formally closed.
2. **Zero Fabrication / No Imputed Ground Truth**: Never invent, estimate, interpolate, or simulate data, results, or metrics. Model-imputed series are disqualified as ground truth unless raw non-imputed observations are isolated.
3. **7-Timestamp As-Of Discipline (No Lookahead)**: Every record must separate `event_time`, `reference_period`, `published_at`, `first_seen_at`, `ingested_at`, `revised_at`, and `decision_time`. Never inject post-hoc revisions into historical replay.
4. **Immutable Archives & Provenance**: Store external outputs unmodified with `vintage_id`, `source_uri`, `raw_sha256`, and `ingest_run_id`.
5. **Evidence Dependency Hygiene**: Never treat overlapping outputs sharing common upstream inputs as independent confirmations. Distinguish `No Evidence`, `Evidence of Absence`, and `Evidence of Suppression`.
6. **Decision vs. Result Separation**: Keep Architectural Decision Records (`ADRs`) separate from execution run logs; never modify historical outcomes or recycle closed hypotheses silently.
7. **Epistemic Tagging**: Label every claim `[Verified]`, `[Hypothesis]`, `[Deferred]`, or `[Rejected]`.
8. **GitHub Actions CI & Heavy Experiments Mandate**: All test suites (`tests/stage3_gates.test.mjs`), activity matrix push validations (`.github/workflows/validate-activities.yml`), and all large-scale historical archive backtests or rolling-origin experiments MUST execute exclusively inside **GitHub Actions** (`.github/workflows/stage3-gates-ci.yml`, `.github/workflows/validate-activities.yml`, and `.github/workflows/stage4-heavy-experiments.yml`) with actor, timestamp, `github.run_id`, and `adr_id` provenance — never as untracked ad-hoc runs.
9. **Workflow Success != Numerical Results Success**: A green GitHub Actions workflow run confirms only that validation checks ran without technical failure; it NEVER proves empirical or numerical KPI success. Activity completion percentage (`completionPercent`) remains empty/locked until its workflow succeeds, and thereafter reflects verified KPI attainment independently of CI exit code.
