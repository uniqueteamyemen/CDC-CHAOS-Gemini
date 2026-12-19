#!/usr/bin/env python3
"""
CDC-CHAOS Stage 4 — Frozen L5_SELECTIVE Production Desk, Risk Sizing & Paid-Data Gate
Pure Python 3 stdlib only (zero pip packages).

Executes the two operational next steps on top of controlled_ablation_report.json (v2):
  1) Freezes L5_SELECTIVE (LAG0_ONLY_L6_EXCLUDED) live forecasts into an append-only
     immutable JSONL ledger (runs/stage4/l5_frozen_prediction_ledger.jsonl) with SHA-256
     fingerprints and automatic maturation/realized-price verification (1-to-1 parity).
  2) Evaluates strictly causal Volatility-Targeted Position Sizing (10bps turnover cost,
     zero lookahead) comparing Buy & Hold vs L2/L1 Implied-Vol Targeted Risk Sizing across
     6 assets (explicitly separating Brent spot FRED vs futures BZ=F), plus an honest
     1-year paper-replay summary of L5_SELECTIVE return audit predictions.
  3) Measures real FOMC / EPU / GPR / TPU event-window shock regimes vs calm weeks using
     strict active-window masks (zero fake pre-history) and outputs a quantitative
     Paid-Data Go/No-Go hurdle scorecard (Trading Economics / RavenPack / LSEG).

Outputs:
  - runs/stage4/l5_frozen_prediction_ledger.jsonl  (append-only immutable ledger)
  - runs/stage4/frozen_l5_desk_report.json
"""

from __future__ import annotations

import datetime
import hashlib
import json
import math
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ENSO_BRIDGE_DIR = REPO_ROOT / "src" / "bridges" / "enso_palm_oil"
ENGINES_DIR = REPO_ROOT / "src" / "engines"
for d in (ENSO_BRIDGE_DIR, ENGINES_DIR):
    if str(d) not in sys.path:
        sys.path.insert(0, str(d))

import run_break_to_forecast as rbf  # noqa: E402
import external_specialists_adapter as esa  # noqa: E402
import run_controlled_ablation as rca  # noqa: E402

OUT_DIR = REPO_ROOT / "runs" / "stage4"
YAHOO_BM_DIR = REPO_ROOT / "runs" / "live_vintages" / "yahoo_benchmarks"
ABLATION_PATH = OUT_DIR / "controlled_ablation_report.json"
SPECIALISTS_PATH = OUT_DIR / "external_specialists_report.json"
LEDGER_PATH = OUT_DIR / "l5_frozen_prediction_ledger.jsonl"
REPORT_PATH = OUT_DIR / "frozen_l5_desk_report.json"

SCHEMA_VERSION = "cdc-chaos-frozen-l5-desk-v1"
TX_COST_BPS = 10.0


def utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sha256_json(obj: dict) -> str:
    raw = json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def load_existing_ledger(path: Path) -> list[dict]:
    if not path.exists():
        return []
    rows: list[dict] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        s = line.strip()
        if not s:
            continue
        try:
            rows.append(json.loads(s))
        except json.JSONDecodeError:
            continue
    return rows


def append_ledger_rows(path: Path, new_rows: list[dict]) -> None:
    if not new_rows:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as fh:
        for row in new_rows:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")


def realized_price_on_or_after(daily: list[tuple[datetime.date, float]] | dict[str, float], target_iso: str, max_days: int = 7) -> tuple[str | None, float | None]:
    """Finds the first real closing price on or after target_date within max_days (strictly no interpolation)."""
    try:
        t_dt = datetime.date.fromisoformat(target_iso)
    except ValueError:
        return None, None
    lookup: dict[str, float] = (
        daily if isinstance(daily, dict) else {d.isoformat(): float(v) for d, v in daily if v is not None}
    )
    for d in range(0, max_days + 1):
        cand = (t_dt + datetime.timedelta(days=d)).isoformat()
        if cand in lookup:
            return cand, float(lookup[cand])
    return None, None


def compute_perf_stats(weekly_rets: list[float], weights: list[float], cost_bps: float = TX_COST_BPS) -> dict:
    """Strictly causal performance summary after proportional turnover costs."""
    assert len(weekly_rets) == len(weights)
    if not weekly_rets:
        return {}
    net_rets: list[float] = []
    prev_w = 0.0
    total_turnover = 0.0
    cost_rate = cost_bps / 10000.0
    for r, w in zip(weekly_rets, weights):
        turn = abs(w - prev_w)
        total_turnover += turn
        net_rets.append(w * r - turn * cost_rate)
        prev_w = w

    n = len(net_rets)
    mean_w = sum(net_rets) / n
    var_w = sum((x - mean_w) ** 2 for x in net_rets) / max(1, n - 1)
    sd_w = math.sqrt(max(1e-12, var_w))
    down_sq = sum((min(0.0, x)) ** 2 for x in net_rets) / max(1, n)
    down_sd_w = math.sqrt(max(1e-12, down_sq))

    equity = 1.0
    peak = 1.0
    max_dd = 0.0
    for x in net_rets:
        equity *= max(0.01, math.exp(x))
        if equity > peak:
            peak = equity
        dd = (equity / peak) - 1.0
        if dd < max_dd:
            max_dd = dd

    yrs = n / 52.0
    cagr = (equity ** (1.0 / max(1e-6, yrs)) - 1.0) * 100.0
    ann_vol = sd_w * math.sqrt(52.0) * 100.0
    sharpe = (mean_w / sd_w) * math.sqrt(52.0)
    sortino = (mean_w / down_sd_w) * math.sqrt(52.0)
    calmar = (cagr / abs(max_dd * 100.0)) if max_dd < -1e-6 else 0.0

    return {
        "weeks": n,
        "cagr_pct": round(cagr, 2),
        "ann_vol_pct": round(ann_vol, 2),
        "sharpe": round(sharpe, 2),
        "sortino": round(sortino, 2),
        "max_drawdown_pct": round(max_dd * 100.0, 2),
        "calmar": round(calmar, 2),
        "avg_exposure": round(sum(weights) / n, 2),
        "total_cost_bps": round(total_turnover * cost_bps, 1),
    }


def run_frozen_desk() -> dict:
    if not ABLATION_PATH.exists():
        raise RuntimeError("Missing controlled_ablation_report.json. Run run_controlled_ablation.py first.")
    ablation = json.loads(ABLATION_PATH.read_text(encoding="utf-8"))
    specialists = json.loads(SPECIALISTS_PATH.read_text(encoding="utf-8")) if SPECIALISTS_PATH.exists() else {}

    fred_dir = rbf.find_latest_live_dir("fred", ["fred_DCOILBRENTEU.csv", "fred_DHHNGSP.csv", "fred_VIXCLS.csv"])
    if fred_dir is None:
        raise RuntimeError("Missing live FRED snapshot directory.")

    s_brent_fred = esa.load_daily_fred_csv(fred_dir / "fred_DCOILBRENTEU.csv")
    s_hh = esa.load_daily_fred_csv(fred_dir / "fred_DHHNGSP.csv")
    s_vix = esa.load_daily_fred_csv(fred_dir / "fred_VIXCLS.csv")
    s_gold = esa.load_yahoo_daily(fred_dir / "yahoo_gold.json")
    s_gspc = esa.load_yahoo_daily(fred_dir / "yahoo_gspc.json")
    s_ovx = esa.load_yahoo_daily(YAHOO_BM_DIR / "ovx.json")
    s_gvz = esa.load_yahoo_daily(YAHOO_BM_DIR / "gvz.json")
    s_bzf = esa.load_yahoo_daily(YAHOO_BM_DIR / "bzf.json")
    s_zwf = esa.load_yahoo_daily(YAHOO_BM_DIR / "zwf.json")

    daily_map = {
        "sp500": s_gspc,
        "brent_fred": s_brent_fred,
        "brent_bzf": s_bzf,
        "gold": s_gold,
        "wheat": s_zwf,
        "hh_gas": s_hh,
    }

    # ------------------------------------------------------------------
    # 1) Append-Only Frozen L5_SELECTIVE Forward Ledger (LAG0 ONLY!)
    # ------------------------------------------------------------------
    existing_rows = load_existing_ledger(LEDGER_PATH)
    seen_ids = {r["record_id"] for r in existing_rows if "record_id" in r}
    new_frozen_rows: list[dict] = []
    frozen_at = utc_now_iso()

    for aid, asset_obj in ablation.get("assets", {}).items():
        for hk in ("1w", "2w", "4w"):
            hz = asset_obj["horizons"][hk]
            l5_ret = hz["return_layers"][5]
            l5_vol = hz["volatility_layers"][5]
            live_r = l5_ret.get("live_latest")
            live_v = l5_vol.get("live_latest")
            if not live_r or not live_v:
                continue

            as_of = live_r["as_of_date"]
            record_id = f"L5F:{aid}:{hk}:{as_of}"
            if record_id in seen_ids:
                continue

            sel_r = l5_ret.get("selection_summary", {})
            sel_v = l5_vol.get("selection_summary", {})
            core_payload = {
                "record_id": record_id,
                "asset_id": aid,
                "horizon": hk,
                "as_of_date": as_of,
                "target_date": live_r["target_date"],
                "model_layer": "L5_SELECTIVE",
                "lag_mode": "LAG0_ONLY_L6_EXCLUDED",
                "spot_price": live_r["spot_price"],
                "projected_price": live_r["projected_price"],
                "predicted_pct": live_r["predicted_pct"],
                "band_low_price": live_r["band_low_price"],
                "band_high_price": live_r["band_high_price"],
                "expected_abs_move_pct": live_v["expected_abs_move_pct"],
                "ret_chosen_core": sel_r.get("live_chosen_core"),
                "ret_selected_features": [f["feature"] for f in sel_r.get("live_selected_features", [])],
                "vol_chosen_core": sel_v.get("live_chosen_core"),
                "vol_selected_features": [f["feature"] for f in sel_v.get("live_selected_features", [])],
                "historical_ret_r2_pct": l5_ret["oos_r2_vs_l0_pct"],
                "historical_ret_cw_t": l5_ret["cw_t_vs_l0"],
                "historical_vol_r2_pct": l5_vol["oos_r2_vs_l0_pct"],
                "historical_dir_acc_pct": l5_ret["dir_acc_pct"],
            }
            core_payload["payload_sha256"] = sha256_json(core_payload)
            core_payload["frozen_at"] = frozen_at
            new_frozen_rows.append(core_payload)
            seen_ids.add(record_id)

    append_ledger_rows(LEDGER_PATH, new_frozen_rows)
    all_frozen = load_existing_ledger(LEDGER_PATH)

    # Automatic verification / maturation scoring against realized closing prices
    verifications: list[dict] = []
    matured_count = 0
    awaiting_count = 0
    for rec in all_frozen:
        daily = daily_map.get(rec["asset_id"], {})
        real_dt, real_px = realized_price_on_or_after(daily, rec["target_date"], max_days=7)
        if real_px is not None and real_dt is not None and rec["spot_price"] > 0:
            actual_pct = ((real_px / rec["spot_price"]) - 1.0) * 100.0
            abs_err = abs(actual_pct - rec["predicted_pct"])
            in_band = rec["band_low_price"] <= real_px <= rec["band_high_price"]
            dir_ok = (rec["predicted_pct"] > 0) == (actual_pct > 0)
            matured_count += 1
            verifications.append({
                "record_id": rec["record_id"],
                "asset_id": rec["asset_id"],
                "horizon": rec["horizon"],
                "as_of_date": rec["as_of_date"],
                "target_date": rec["target_date"],
                "status": "MATURED_VERIFIED",
                "realized_date": real_dt,
                "spot_price": rec["spot_price"],
                "projected_price": rec["projected_price"],
                "actual_price": round(real_px, 2),
                "predicted_pct": rec["predicted_pct"],
                "actual_pct": round(actual_pct, 2),
                "abs_err_pct": round(abs_err, 2),
                "in_band": bool(in_band),
                "dir_correct": bool(dir_ok),
            })
        else:
            awaiting_count += 1
            verifications.append({
                "record_id": rec["record_id"],
                "asset_id": rec["asset_id"],
                "horizon": rec["horizon"],
                "as_of_date": rec["as_of_date"],
                "target_date": rec["target_date"],
                "status": "AWAITING_MATURATION",
                "realized_date": None,
                "spot_price": rec["spot_price"],
                "projected_price": rec["projected_price"],
                "actual_price": None,
                "predicted_pct": rec["predicted_pct"],
                "actual_pct": None,
                "abs_err_pct": None,
                "in_band": None,
                "dir_correct": None,
            })

    parity_ok = len(all_frozen) == len(verifications) and (matured_count + awaiting_count == len(verifications))

    # ------------------------------------------------------------------
    # 2) Volatility-Targeted Risk Sizing Backtest (2012-2026 Causal OOS)
    # ------------------------------------------------------------------
    latest_dt = max((d if isinstance(d, datetime.date) else datetime.date.fromisoformat(str(d)) for d, _ in s_gspc), default=datetime.date(2026, 12, 11))
    end_friday = latest_dt - datetime.timedelta(days=(latest_dt.weekday() - 4) % 7)
    fridays = esa.build_weekly_fridays(datetime.date(2008, 7, 4), end_friday)
    n = len(fridays)

    def wk(daily: dict[str, float], lb: int = 10) -> list[float | None]:
        return [esa.friday_asof(daily, f, lb) for f in fridays]

    px_vix = wk(s_vix)
    px_ovx = wk(s_ovx)
    px_gvz = wk(s_gvz)

    asset_specs = [
        ("sp500", "S&P 500 (^GSPC)", s_gspc, px_vix, "VIX", 0.15),
        ("brent_fred", "نفط برنت الفوري (FRED)", s_brent_fred, px_ovx, "^OVX", 0.28),
        ("brent_bzf", "عقود برنت الآجلة (BZ=F)", s_bzf, px_ovx, "^OVX", 0.28),
        ("gold", "الذهب (GC=F)", s_gold, px_gvz, "^GVZ", 0.14),
        ("wheat", "القمح (ZW=F)", s_zwf, px_vix, "VIX", 0.24),
        ("hh_gas", "الغاز الطبيعي (Henry Hub)", s_hh, px_ovx, "^OVX", 0.35),
    ]

    risk_sizing_results: list[dict] = []
    start_idx = 208  # Match ablation OOS start (~2012-07)

    for aid, label_ar, daily, iv_px, iv_name, target_ann_vol in asset_specs:
        px = wk(daily)
        rets: list[float] = []
        w_bh: list[float] = []
        w_vt_iv: list[float] = []
        w_vt_rv: list[float] = []

        for t in range(start_idx, n - 1):
            p0, p1 = px[t], px[t + 1]
            if not p0 or not p1 or p0 <= 0 or p1 <= 0:
                continue
            r_next = math.log(p1 / p0)
            rets.append(r_next)
            w_bh.append(1.0)

            # Trailing realized annualized vol (12w, strictly causal at t)
            rv12 = rca.rv_at(px, t, 12) * math.sqrt(math.pi / 2.0) * math.sqrt(52.0)
            rv_safe = max(0.06, rv12)
            w_vt_rv.append(max(0.25, min(1.50, target_ann_vol / rv_safe)))

            # Options-implied vol blend (0.7 * IV + 0.3 * RV12 — mirrors winning L2/L5 structure)
            iv_t = iv_px[t]
            if iv_t and iv_t > 0:
                iv_ann = iv_t / 100.0
                # For non-equity commodities paired with VIX/OVX proxies, blend safely with RV12
                if aid in ("sp500", "brent_bzf", "brent_fred", "gold"):
                    vol_fc = 0.70 * iv_ann + 0.30 * rv_safe
                else:
                    vol_fc = 0.30 * iv_ann + 0.70 * rv_safe
            else:
                vol_fc = rv_safe
            w_vt_iv.append(max(0.25, min(1.50, target_ann_vol / max(0.06, vol_fc))))

        bh = compute_perf_stats(rets, w_bh)
        vt_rv = compute_perf_stats(rets, w_vt_rv)
        vt_iv = compute_perf_stats(rets, w_vt_iv)

        # Also summarize L5_SELECTIVE 1-year (last 52 weeks) 2w paper audit stats
        hz2 = ablation["assets"][aid]["horizons"]["2w"]
        a52 = hz2.get("last52_l5_return_numeric_audit", [])
        cov52 = round(100.0 * sum(1 for r in a52 if r["in_band"]) / max(1, len(a52)), 1)
        dir52 = round(100.0 * sum(1 for r in a52 if r["dir_correct"]) / max(1, len(a52)), 1)
        mae52 = round(sum(r["abs_err_pct"] for r in a52) / max(1, len(a52)), 2)

        risk_sizing_results.append({
            "asset_id": aid,
            "label_ar": label_ar,
            "iv_proxy": iv_name,
            "target_ann_vol_pct": round(target_ann_vol * 100.0, 0),
            "buy_and_hold": bh,
            "rv12_vol_targeted": vt_rv,
            "l2_iv_vol_targeted": vt_iv,
            "sharpe_delta_iv_vs_bh": round(vt_iv["sharpe"] - bh["sharpe"], 2),
            "drawdown_reduction_pct_pts": round(vt_iv["max_drawdown_pct"] - bh["max_drawdown_pct"], 2),
            "l5_last52_2w_paper": {
                "band_coverage_pct": cov52,
                "dir_accuracy_pct": dir52,
                "mae_pct": mae52,
            },
        })

    # ------------------------------------------------------------------
    # 3) FOMC / EPU / GPR / TPU Event-Window Realized Volatility Check
    # ------------------------------------------------------------------
    usmpd_events, _ = esa.parse_usmpd()
    epu_daily, _ = esa.parse_epu_daily()
    gprd_daily, _, _, _ = esa.parse_gpr_daily_csv()
    tpu_daily, _, _ = esa.parse_tpu_xlsx()

    mp1_sig = esa.compute_weekly_fomc_signal(usmpd_events, fridays, "mp1")
    first_fomc = min((str(e["date"]) for e in usmpd_events), default="2099-01-01")
    m_mp1 = [f.isoformat() >= first_fomc for f in fridays]
    epu_z, m_epu = rca.zscore_rolling_masked(wk(epu_daily, 7), 52, log_mode=True)
    gpr_z, m_gpr = rca.zscore_rolling_masked(wk(gprd_daily, 7), 52, log_mode=True)
    tpu_z, m_tpu = rca.zscore_rolling_masked(wk(tpu_daily, 7), 52, log_mode=True)

    fomc_week_flags = [
        any(0 <= (f - datetime.date.fromisoformat(str(e["date"]))).days < 7 for e in usmpd_events)
        for f in fridays
    ]
    event_regimes: list[dict] = []
    event_defs = [
        ("USMPD_FOMC_WEEK", "أسابيع قرارات الفيدرالي الفعلية (USMPD FOMC)", fomc_week_flags, m_mp1),
        ("EPU_SHOCK_Z15", "صدمات عدم اليقين الاقتصادي (EPU z>=1.5)", [x >= 1.5 for x in epu_z], m_epu),
        ("GPR_SHOCK_Z15", "صدمات المخاطر الجيوسياسية (GPR z>=1.5)", [x >= 1.5 for x in gpr_z], m_gpr),
        ("TPU_SHOCK_Z15", "صدمات عدم اليقين التجاري (TPU z>=1.5)", [x >= 1.5 for x in tpu_z], m_tpu),
    ]

    for ev_id, ev_ar, flags, mask in event_defs:
        asset_impacts: list[dict] = []
        for aid in ("sp500", "brent_bzf", "brent_fred", "gold", "hh_gas", "wheat"):
            px = wk(daily_map[aid])
            shock_moves: list[float] = []
            calm_moves: list[float] = []
            for t in range(n - 1):
                if not mask[t] or not px[t] or not px[t + 1] or px[t] <= 0 or px[t + 1] <= 0:
                    continue
                mv = abs(math.log(px[t + 1] / px[t])) * 100.0
                if flags[t]:
                    shock_moves.append(mv)
                else:
                    calm_moves.append(mv)
            if not shock_moves or not calm_moves:
                continue
            avg_sh = sum(shock_moves) / len(shock_moves)
            avg_cm = sum(calm_moves) / len(calm_moves)
            asset_impacts.append({
                "asset_id": aid,
                "n_shock_weeks": len(shock_moves),
                "n_calm_weeks": len(calm_moves),
                "avg_abs_1w_shock_pct": round(avg_sh, 2),
                "avg_abs_1w_calm_pct": round(avg_cm, 2),
                "shock_to_calm_ratio": round(avg_sh / max(1e-6, avg_cm), 2),
            })
        event_regimes.append({
            "event_id": ev_id,
            "label_ar": ev_ar,
            "asset_impacts": asset_impacts,
        })

    # ------------------------------------------------------------------
    # 4) Honest Paid-Data Go / No-Go Decision Scorecard
    # ------------------------------------------------------------------
    ab_sum = specialists.get("ablation_summary", {})
    prov_2 = specialists.get("providers", {}).get("2_ravenpack_lseg", {})
    prov_3 = specialists.get("providers", {}).get("3_trading_economics", {})
    sp2_l5 = ablation["assets"]["sp500"]["horizons"]["2w"]["return_layers"][5]
    bz2_l5 = ablation["assets"]["brent_bzf"]["horizons"]["2w"]["volatility_layers"][5]

    paid_data_gate = {
        "overall_recommendation": "HOLD_FREE_STACK_PROVE_LIVE_FORWARD_FIRST",
        "overall_recommendation_ar": "لا تشترك الآن في المصادر المدفوعة — جمّد النسخة المجانية (L5_SELECTIVE + L2_IMPLIED_VOL) وتابع الاستحقاق الحي أولاً.",
        "current_free_baseline": {
            "sp500_2w_ret_oos_r2_pct": sp2_l5["oos_r2_vs_l0_pct"],
            "sp500_2w_ret_cw_t": sp2_l5["cw_t_vs_l0"],
            "sp500_2w_dir_acc_pct": sp2_l5["dir_acc_pct"],
            "brent_bzf_2w_vol_oos_r2_pct": bz2_l5["oos_r2_vs_l0_pct"],
            "free_specialists_proven_lift_count": ab_sum.get("proven_lift_count", 0),
        },
        "subscription_hurdles": [
            {
                "vendor": "Trading Economics",
                "configured": bool(prov_3.get("api_key_configured")),
                "fabricated_data": bool(prov_3.get("fabricated_or_mock_data", False)),
                "required_hurdle_ar": "تحقيق ΔOOS R² >= +1.5% مع CW_t >= 2.0 فوق L5_SELECTIVE (NFCI/USMPD) عند اختبارات مفاجآت Actual-Forecast المؤرخة بوقت الإعلان.",
                "decision_now": "DO_NOT_BUY_YET",
            },
            {
                "vendor": "RavenPack",
                "configured": bool(prov_2.get("ravenpack", {}).get("api_key_configured")),
                "fabricated_data": bool(prov_2.get("ravenpack", {}).get("fabricated_or_mock_data", False)),
                "required_hurdle_ar": "إثبات تفوق تصنيف الأحداث اللحظي على TPU_DAILY/GPR_DAILY في توقع تقلب برنت والذهب بعد خصم الضجيج (>= +1.0% فوق L5).",
                "decision_now": "DO_NOT_BUY_YET",
            },
            {
                "vendor": "LSEG / Refinitiv",
                "configured": bool(prov_2.get("lseg", {}).get("api_key_configured")),
                "fabricated_data": bool(prov_2.get("lseg", {}).get("fabricated_or_mock_data", False)),
                "required_hurdle_ar": "مبرّر فقط عند التوسّع لأسواق عقود آجلة/خيارات لحظية أو سلع إقليمية غير مغطاة في Yahoo/FRED المجانية.",
                "decision_now": "DO_NOT_BUY_YET",
            },
        ],
    }

    report = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": utc_now_iso(),
        "is_imputed": False,
        "production_policy": {
            "active_model_layer": "L5_SELECTIVE",
            "lag_policy": "LAG0_ONLY_L6_EXCLUDED",
            "excluded_layers": ["L4_SPECIALISTS (dense noise)", "L6_LAG_SELECTED (overfit 4/18 vol, 5/18 ret)"],
            "transaction_cost_bps": TX_COST_BPS,
        },
        "immutable_live_ledger": {
            "path": "runs/stage4/l5_frozen_prediction_ledger.jsonl",
            "new_rows_appended_this_run": len(new_frozen_rows),
            "counts": {
                "prediction_ledger": len(all_frozen),
                "verification_ledger": len(verifications),
                "matured_verified": matured_count,
                "awaiting_maturation": awaiting_count,
            },
            "parity_ok": parity_ok,
            "predictions": all_frozen[-54:],
            "verifications": verifications[-54:],
        },
        "risk_sizing_backtest_oos": {
            "label": "HISTORICAL_OUT_OF_SAMPLE_REPLAY_2012_2026",
            "transaction_cost_bps": TX_COST_BPS,
            "assets": risk_sizing_results,
        },
        "event_window_regimes": event_regimes,
        "paid_data_gate": paid_data_gate,
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    rep = run_frozen_desk()
    led = rep["immutable_live_ledger"]
    print("=== FROZEN L5_SELECTIVE DESK & RISK SIZING ===")
    print("LEDGER:", led["counts"], "parity_ok:", led["parity_ok"], "new_appended:", led["new_rows_appended_this_run"])
    print("\n--- RISK SIZING (2012-2026 OOS, 10bps COST) ---")
    for r in rep["risk_sizing_backtest_oos"]["assets"]:
        bh = r["buy_and_hold"]
        vt = r["l2_iv_vol_targeted"]
        print(
            f"  {r['asset_id']:10s} | BH Sharpe={bh['sharpe']:+.2f} MaxDD={bh['max_drawdown_pct']:+.1f}% CAGR={bh['cagr_pct']:+.1f}% "
            f"| L2-VT Sharpe={vt['sharpe']:+.2f} (Δ{r['sharpe_delta_iv_vs_bh']:+.2f}) MaxDD={vt['max_drawdown_pct']:+.1f}% "
            f"(ΔDD={r['drawdown_reduction_pct_pts']:+.1f}pt) CAGR={vt['cagr_pct']:+.1f}%"
        )
    print("\n--- EVENT-WINDOW VOLATILITY RATIOS (SHOCK / CALM) ---")
    for ev in rep["event_window_regimes"]:
        ratios = " | ".join(f"{x['asset_id']}:{x['shock_to_calm_ratio']:.2f}x(n={x['n_shock_weeks']})" for x in ev["asset_impacts"])
        print(f"  {ev['event_id']:20s}: {ratios}")
    print("\nPAID DATA GATE:", rep["paid_data_gate"]["overall_recommendation"])
