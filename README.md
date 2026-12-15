# CDC-CHAOS-Gemini

**Repository:** https://github.com/uniqueteamyemen/CDC-CHAOS-Gemini  
**Core Engine & Tests (`standalone`):** [`cdc-chaos-repo/`](./cdc-chaos-repo/README.md)  
**Portable Runbook (Any Environment / Any AI Model):** [`cdc-chaos-repo/docs/PORTABLE_EXECUTION_GUIDE.md`](./cdc-chaos-repo/docs/PORTABLE_EXECUTION_GUIDE.md)

`CDC-CHAOS-Gemini` contains the complete, verified **CDC-CHAOS** causal governance and cross-domain shock-to-forecast core (`cdc-chaos-repo/`, pure Python 3 stdlib + Node.js >= 20) together with the interactive **Unified Observatory** web dashboard (`src/`, `server.ts`) and read-only historical reference caches (`data/dossier_cache/`).

---

## Repository Layout

- **`cdc-chaos-repo/`** — Self-contained core repository (runs independently with zero `pip` dependencies):
  - `src/stage3/stage3_gate_engine.mjs` & `data/registry/`: 7-timestamp As-Of causality & anti-imputation gate (`mode: 'live'` enforcing `ingested_at <= decision_time`, and explicit `mode: 'historical_replay'`), `EvidenceDependencyGraph`, and `ADR`/`RUN` kill-gate controls.
  - `src/engines/`: Stage A (`break_anomaly_engine.py`, pure stdlib local `Reverse-Miner v1.1` tail gate + decoupled `Co-Fracture` early telemetry) → Stage B (`run_break_to_forecast.py`, conditional forecasts for `ENSO -> Palm oil` and `Urea -> Wheat US HRW`).
  - `src/bridges/`: Audited Stage 4 bridges (`enso_palm_oil`, `structural_pool` Pivotal CW/DM HAC, `clsd_01` Mode A/B/C/D, `policy_and_news` Federal Register + GDELT).
  - `src/live_ingestion/`: Isolated per-platform live vintage ingestion (`NOAA CPC`, `WB Pink Sheet`, `FRED`, `Federal Register`, `GDELT`, `NASA POWER`).
  - `tests/`: 25 deterministic unit & contract tests (`node --test tests/*.test.mjs`).
- **`src/` & `server.ts`** — React + Express observatory displaying live Stage A/B outputs, Stage 1–4 verification ledgers, killed-hypothesis register, and ZIP analyst dossier export (`/api/export/analyst-dossier.zip`).
- **`data/dossier_cache/`** — Read-only reference snapshots from `CHAOS-Reverse-Miner` (`v1.1`, `C6`, `Composite Router`), `Obama-juncture`, and `Batch Sweep` (`Pool W` rejected baseline).

---

## Running Anywhere

### A. Standalone Engine & Tests (Python 3 stdlib + Node.js >= 20 only)

```bash
cd cdc-chaos-repo
node --test tests/*.test.mjs
python3 src/engines/run_break_to_forecast.py
node scripts/validate-activities.mjs
```

### B. Full Web Observatory (Port 3000)

```bash
npm install
npm run lint
npm run build
npm run dev
```

For full epistemic rules, non-imputation contracts, and multi-model / multi-environment instructions, read [`cdc-chaos-repo/docs/PORTABLE_EXECUTION_GUIDE.md`](./cdc-chaos-repo/docs/PORTABLE_EXECUTION_GUIDE.md).
