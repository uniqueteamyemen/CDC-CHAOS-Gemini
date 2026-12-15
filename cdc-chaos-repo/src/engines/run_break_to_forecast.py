#!/usr/bin/env python3
"""
CDC-CHAOS Unified Stage B — Break/Anomaly-Driven Live Forecast Pipeline
Pure Python 3 stdlib only (no external Python packages).

Connects Stage A (live NOAA/WB/FRED/NASA vintages + Co-Fracture + v1.1 breadth)
directly to Stage B (the approved physical forecast bridges + CLSD-01 conditional
downside/upside quantiles):
  1. Causal Relative Nino 3.4 (|anom| >= 0.5C Regime-Gated) -> WB Palm Oil (L=6, L=9)
  2. WB Urea -> Wheat, US HRW (L=9 Approved, L=6 Watchlist preserved explicitly)
  3. Conditional Risk Tail Overlay (CLSD-01 Mode C + C2 Watchlist shadow) triggered
     when Stage A detects active financial stress or co-fracture tension.

Outputs:
  - runs/stage4/live_break_to_forecast.json
  - runs/stage4/LIVE_BREAK_TO_FORECAST.md
"""

from __future__ import annotations

import datetime
import json
import re
import shutil
import sys
import tempfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ENSO_BRIDGE_DIR = REPO_ROOT / "src" / "bridges" / "enso_palm_oil"
POOL_DIR = REPO_ROOT / "src" / "bridges" / "structural_pool"
CLSD_DIR = REPO_ROOT / "src" / "bridges" / "clsd_01"
ENGINES_DIR = REPO_ROOT / "src" / "engines"
OUT_DIR = REPO_ROOT / "runs" / "stage4"

for d in (ENSO_BRIDGE_DIR, POOL_DIR, CLSD_DIR, ENGINES_DIR):
    sys.path.insert(0, str(d))

import run_bridge as rb  # noqa: E402
import verify_and_build_dashboard as vb  # noqa: E402
import break_anomaly_engine as ba  # noqa: E402

ARCHIVE_FALLBACK = REPO_ROOT / "data" / "archives" / "enso_palm_oil_2026_11"


def utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def find_latest_live_dir(platform: str, required_files: list[str]) -> Path | None:
    base = REPO_ROOT / "runs" / "live_vintages" / platform
    if not base.exists():
        return None
    dirs = sorted(
        [d for d in base.iterdir() if d.is_dir() and re.match(r"^\d{4}-\d{2}-\d{2}$", d.name)],
        reverse=True,
    )
    for d in dirs:
        if all((d / name).exists() for name in required_files):
            return d
    return None


def load_live_pink_series_map(xlsx_path: Path, n_grid: int) -> dict[str, list[float | None]]:
    rows = rb.read_xlsx_sheet(xlsx_path, 1)
    hdr = [h.strip() for h in rows[4]]
    want = ["Palm oil", "Wheat, US HRW", "Maize", "Urea", "DAP"]
    col_idx = {name: hdr.index(name) for name in want}
    prices: dict[str, list[float | None]] = {name: [None] * n_grid for name in want}
    pat = re.compile(r"^(\d{4})M(\d{2})$")
    for r in rows:
        if not r:
            continue
        m = pat.match(str(r[0]).strip())
        if not m:
            continue
        idx = rb.ym_to_idx(int(m.group(1)), int(m.group(2)))
        if 0 <= idx < n_grid:
            for name, ci in col_idx.items():
                val = str(r[ci]).strip() if ci < len(r) else ""
                if val and val not in ("...", "nan", "NaN"):
                    try:
                        prices[name][idx] = float(val)
                    except ValueError:
                        pass
    return prices


def main() -> int:
    # Run Stage A freshly on the latest live snapshot
    ba.main()
    break_path = OUT_DIR / "break_anomaly_live.json"
    break_state = json.loads(break_path.read_text(encoding="utf-8"))

    noaa_dir = find_latest_live_dir("noaa_cpc", ["detrend.nino34.ascii.txt", "oni.ascii.txt", "RONI.ascii.txt"])
    wb_dir = find_latest_live_dir("wb_pink_sheet", ["CMO-Historical-Data-Monthly.xlsx"])

    noaa_used = str(noaa_dir.relative_to(REPO_ROOT)) if noaa_dir else str(ARCHIVE_FALLBACK.relative_to(REPO_ROOT))
    wb_used = str(wb_dir.relative_to(REPO_ROOT)) if wb_dir else str(ARCHIVE_FALLBACK.relative_to(REPO_ROOT))

    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        for name in ("detrend.nino34.ascii.txt", "oni.ascii.txt", "RONI.ascii.txt"):
            src = (noaa_dir / name) if noaa_dir else (ARCHIVE_FALLBACK / name)
            shutil.copy2(src, tmp_dir / name)
        xlsx_src = (wb_dir / "CMO-Historical-Data-Monthly.xlsx") if wb_dir else (ARCHIVE_FALLBACK / "CMO-Historical-Data-Monthly.xlsx")
        shutil.copy2(xlsx_src, tmp_dir / "CMO-Historical-Data-Monthly.xlsx")

        pink, n_grid = rb.load_pink_sheet(tmp_dir)
        oni_map = rb.load_oni_roni(tmp_dir, "oni.ascii.txt")
        roni_map = rb.load_oni_roni(tmp_dir, "RONI.ascii.txt")
        enso_rel, enso_exp, nino_total = rb.load_causal_relative_nino34(tmp_dir, n_grid, oni_map, roni_map)
        prices_map = load_live_pink_series_map(tmp_dir / "CMO-Historical-Data-Monthly.xlsx", n_grid)

        latest_idx = n_grid - 1
        y_asof, m_asof = rb.idx_to_ym(latest_idx)
        as_of_ym = f"{y_asof}-{m_asof:02d}"
        entry_y, entry_m = rb.idx_to_ym(latest_idx + 1)
        decision_ym = f"{entry_y}-{entry_m:02d}"

        rel_now = enso_rel[latest_idx][0]
        exp_now = enso_exp[latest_idx][0]
        tot_now = nino_total.get((y_asof, m_asof))
        climate_gate_active = rel_now is not None and abs(rel_now) >= 0.5

        palm_fc_l6 = rb.live_forecast(pink["Palm_oil"], enso_rel, latest_idx, 6, 0.5)
        palm_fc_l9 = rb.live_forecast(pink["Palm_oil"], enso_rel, latest_idx, 9, 0.5)

        wheat_fc_l6 = vb.live_forecast_fert(prices_map, n_grid, "Urea", "Wheat, US HRW", 6)
        wheat_fc_l9 = vb.live_forecast_fert(prices_map, n_grid, "Urea", "Wheat, US HRW", 9)

        palm_spot = pink["Palm_oil"][latest_idx]
        wheat_spot = prices_map["Wheat, US HRW"][latest_idx]
        urea_spot = prices_map["Urea"][latest_idx]

    cf = break_state.get("financial_co_fracture", {})
    v11 = break_state.get("financial_v11_breadth", {})
    trig = break_state.get("unified_trigger_summary", {})
    quiet_tel = break_state.get("co_fracture_quiet_telemetry", {})

    # Operational tail overlay is gated EXCLUSIVELY by backtested v1.1 (WATCH/ALARM)
    v11_state = str(v11.get("state") or "QUIET")
    v11_stress_active = v11_state in ("WATCH", "ALARM")
    rec_mode = (
        "CLSD_STRESS_TAIL_AND_CLIMATE_FORECAST"
        if (v11_stress_active and climate_gate_active)
        else "CLIMATE_BREAK_FORECAST_ACTIVE"
        if climate_gate_active
        else "FINANCIAL_STRESS_WATCH"
        if v11_stress_active
        else "BASELINE_CALM"
    )

    exp1_path = OUT_DIR / "diagnostics" / "exp1_clsd01_mode_c_repair.json"
    exp1 = json.loads(exp1_path.read_text(encoding="utf-8")) if exp1_path.exists() else {}
    exp1_horizons = exp1.get("horizons", {})

    def r2(v):
        return round(v, 2) if isinstance(v, (int, float)) else None

    def build_tail_spec(lag_key: str) -> dict:
        h = exp1_horizons.get(lag_key, {})
        models = h.get("models", {})
        d1 = models.get("D1", {})
        c2 = models.get("C2", {})
        if v11_stress_active:
            return {
                "conditional_tail_regime": "C2_V11_STRESS_WATCHLIST_OVERLAY",
                "tail_basis": "EXP1_C2_STRESS_HISTORICAL_SAMPLE_MEAN",
                "conditional_p10_pct": r2(c2.get("p10_stress_pct")),
                "conditional_p90_pct": r2(c2.get("mean_p90_pct")),
                "watchlist_c2_stress_p10_pct": r2(c2.get("p10_stress_pct")),
                "d1_baseline_p10_pct": r2(d1.get("mean_p10_pct")),
                "d1_baseline_p90_pct": r2(d1.get("mean_p90_pct")),
            }
        return {
            "conditional_tail_regime": "D1_BASELINE_QUIET",
            "tail_basis": "EXP1_D1_HISTORICAL_SAMPLE_MEAN",
            "conditional_p10_pct": r2(d1.get("mean_p10_pct")),
            "conditional_p90_pct": r2(d1.get("mean_p90_pct")),
            "watchlist_c2_stress_p10_pct": r2(c2.get("p10_stress_pct")),
            "d1_baseline_p10_pct": r2(d1.get("mean_p10_pct")),
            "d1_baseline_p90_pct": r2(d1.get("mean_p90_pct")),
        }

    tail_l6 = build_tail_spec("L6")
    tail_l9 = build_tail_spec("L9")

    payload = {
        "schema_version": "cdc-chaos-live-break-to-forecast-v2",
        "generated_at": utc_now_iso(),
        "is_imputed": False,
        "live_sources_used": {
            "noaa_cpc": noaa_used,
            "wb_pink_sheet": wb_used,
            "fred_yahoo": break_state.get("fred_snapshot_dir"),
        },
        "as_of_reference_period": as_of_ym,
        "decision_window": decision_ym,
        "stage1_break_and_anomaly_discovery": {
            "financial_co_fracture_as_of": cf.get("as_of"),
            "co_fracture_now": cf.get("co_fracture_now"),
            "tension_now": cf.get("tension_now"),
            "co_fracture_regime": cf.get("regime"),
            "co_fracture_telemetry_status": trig.get("co_fracture_telemetry_status", "UNBACKTESTED_LOCAL_TENSION"),
            "co_fracture_overrides_forecast_tails": False,
            "co_fracture_telemetry_vs_v11_quiet": quiet_tel,
            "tension_columns": cf.get("tension_columns", []),
            "active_break_columns": cf.get("active_break_columns", []),
            "v11_as_of": v11.get("as_of"),
            "v11_state": v11_state,
            "v11_breadth": v11.get("breadth"),
            "tail_gate_active": v11_stress_active,
            "climate_rel_nino34_C": round(rel_now, 4) if rel_now is not None else None,
            "climate_raw_exp_anom_C": round(exp_now, 4) if exp_now is not None else None,
            "climate_nino34_total_C": round(tot_now, 2) if tot_now is not None else None,
            "climate_break_gate_active": climate_gate_active,
            "trigger_mode": rec_mode,
        },
        "stage2_conditional_forecasts": [
            {
                "bridge_id": "ENSO_NINO34_TO_WB_PALM_OIL",
                "target": "Palm oil",
                "spot_usd_mt": palm_spot,
                "status": "APPROVED_ACTIVE" if climate_gate_active else "APPROVED_BASELINE_HOLD",
                "gate_trigger": f"Causal Rel Nino 3.4 = {rel_now:+.3f}C (|anom| >= 0.5C)" if rel_now is not None else "inactive",
                "L6": {
                    "target_month": palm_fc_l6.get("target_month"),
                    "baseline_pct": r2(palm_fc_l6.get("baseline_seasonal_ar_mom", {}).get("pct_change")),
                    "causal_linear_pct": r2(palm_fc_l6.get("causal_linear_forecast", {}).get("pct_change")),
                    "prob_up": r2(palm_fc_l6.get("causal_linear_forecast", {}).get("prob_up")),
                    "analog_median_pct": r2(palm_fc_l6.get("empirical_analog_band", {}).get("median_pct")),
                    "analog_iqr_p25_pct": r2(palm_fc_l6.get("empirical_analog_band", {}).get("iqr_p25_pct")),
                    "analog_iqr_p75_pct": r2(palm_fc_l6.get("empirical_analog_band", {}).get("iqr_p75_pct")),
                    **tail_l6,
                },
                "L9": {
                    "target_month": palm_fc_l9.get("target_month"),
                    "baseline_pct": r2(palm_fc_l9.get("baseline_seasonal_ar_mom", {}).get("pct_change")),
                    "causal_linear_pct": r2(palm_fc_l9.get("causal_linear_forecast", {}).get("pct_change")),
                    "prob_up": r2(palm_fc_l9.get("causal_linear_forecast", {}).get("prob_up")),
                    "analog_median_pct": r2(palm_fc_l9.get("empirical_analog_band", {}).get("median_pct")),
                    "analog_iqr_p25_pct": r2(palm_fc_l9.get("empirical_analog_band", {}).get("iqr_p25_pct")),
                    "analog_iqr_p75_pct": r2(palm_fc_l9.get("empirical_analog_band", {}).get("iqr_p75_pct")),
                    **tail_l9,
                },
            },
            {
                "bridge_id": "WB_UREA_TO_WB_WHEAT_US_HRW",
                "target": "Wheat, US HRW",
                "driver_spot_usd_mt": urea_spot,
                "spot_usd_mt": wheat_spot,
                "L9_status": "Approved",
                "L6_status": "Watchlist",
                "L6": {
                    "target_month": wheat_fc_l6.get("target_month"),
                    "governance_note": "L6 Watchlist on common post-2001 CLSD window (no promotion without L9 confirmation)",
                    "baseline_pct": r2(wheat_fc_l6.get("baseline_seasonal_ar_mom", {}).get("pct_change")),
                    "causal_linear_pct": r2(wheat_fc_l6.get("causal_linear_forecast", {}).get("pct_change")),
                    "prob_up": r2(wheat_fc_l6.get("causal_linear_forecast", {}).get("prob_up")),
                },
                "L9": {
                    "target_month": wheat_fc_l9.get("target_month"),
                    "governance_note": "L9 Approved under Pivotal CW+DM HAC and CLSD-01 Mode C",
                    "baseline_pct": r2(wheat_fc_l9.get("baseline_seasonal_ar_mom", {}).get("pct_change")),
                    "causal_linear_pct": r2(wheat_fc_l9.get("causal_linear_forecast", {}).get("pct_change")),
                    "prob_up": r2(wheat_fc_l9.get("causal_linear_forecast", {}).get("prob_up")),
                    "analog_median_pct": r2(wheat_fc_l9.get("empirical_analog_band", {}).get("median_pct")),
                },
            },
        ],
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "live_break_to_forecast.json").write_text(
        json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )

    palm_b = payload["stage2_conditional_forecasts"][0]
    wheat_b = payload["stage2_conditional_forecasts"][1]
    md = "\n".join(
        [
            "# CDC-CHAOS Live Break-to-Forecast Pipeline",
            f"Generated: {payload['generated_at']} · As-Of: `{as_of_ym}` · Entry: `{decision_ym}` (`is_imputed=false`)",
            f"- Stage 1 Financial Breadth v1.1 (Operational Tail Gate): **{v11_state}** (`{v11.get('breadth')}/8`, `tail_gate_active={v11_stress_active}`)",
            f"- Stage 1 Financial Co-Fracture Telemetry (`{trig.get('co_fracture_telemetry_status')}` — non-gating): **{cf.get('regime')}** (`cf={cf.get('co_fracture_now')}`, `tension={cf.get('tension_now')}`; during v1.1 QUIET: `{quiet_tel.get('co_fracture_or_tension_pct_of_quiet_days')}%` days / `{quiet_tel.get('co_fracture_or_tension_episodes_per_quiet_year')} ep/quiet-yr`)",
            f"- Stage 1 Climate Break: Causal Rel Niño 3.4 = `{payload['stage1_break_and_anomaly_discovery']['climate_rel_nino34_C']}°C` (`gate={climate_gate_active}` · mode=`{rec_mode}`)",
            f"- Stage 2 `Palm_oil` (`${palm_spot}/mt`): L6 `{palm_b['L6']['causal_linear_pct']}%` (baseline `{palm_b['L6']['baseline_pct']}%`, IQR `[{palm_b['L6']['analog_iqr_p25_pct']}..{palm_b['L6']['analog_iqr_p75_pct']}%]`, tail `{palm_b['L6']['conditional_tail_regime']}` hist-mean P10 `{palm_b['L6']['conditional_p10_pct']}%` / C2 Watchlist `{palm_b['L6']['watchlist_c2_stress_p10_pct']}%`) | L9 `{palm_b['L9']['causal_linear_pct']}%` (`{palm_b['L9']['conditional_tail_regime']}` hist-mean P10 `{palm_b['L9']['conditional_p10_pct']}%`)",
            f"- Stage 2 `Wheat, US HRW` (`${wheat_spot}/mt`, Urea `${urea_spot}/mt`): L9 (Approved) `{wheat_b['L9']['causal_linear_pct']}%` vs baseline `{wheat_b['L9']['baseline_pct']}%` | L6 (Watchlist) `{wheat_b['L6']['causal_linear_pct']}%`",
        ]
    )
    (OUT_DIR / "LIVE_BREAK_TO_FORECAST.md").write_text(md + "\n", encoding="utf-8")
    print(f"[break_to_forecast] as_of={as_of_ym} mode={rec_mode} palm_L6={palm_b['L6']['causal_linear_pct']}% ({palm_b['L6']['conditional_tail_regime']} P10={palm_b['L6']['conditional_p10_pct']}%) palm_L9={palm_b['L9']['causal_linear_pct']}% (P10={palm_b['L9']['conditional_p10_pct']}%) wheat_L9={wheat_b['L9']['causal_linear_pct']}%")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
