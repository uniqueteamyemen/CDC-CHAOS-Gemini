import {Archive, RefreshCw} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';

interface DecadeSkillMap {
  '1985_1994'?: number;
  '1995_2004'?: number;
  '2005_2014'?: number;
  '2015_2026'?: number;
}

interface ForecastBlock {
  lag_months?: number;
  entry_month?: string;
  target_month?: string;
  n_train?: number;
  regime_gate?: {
    threshold_C?: number;
    active?: boolean;
    current_rel_anom_C?: number;
    mode?: string;
  };
  baseline_seasonal_ar_mom?: {
    log_return?: number;
    pct_change?: number;
    prob_up?: number;
  };
  causal_linear_forecast?: {
    log_return?: number;
    pct_change?: number;
    prob_up?: number;
    rmse_log?: number;
  };
  empirical_analog_band?: {
    condition?: string;
    n_analogs?: number;
    up_rate?: number;
    mean_pct?: number;
    median_pct?: number;
    iqr_p25_pct?: number;
    iqr_p75_pct?: number;
    min_pct?: number;
    max_pct?: number;
  };
}

interface ApprovedBridge {
  adr_id: string;
  bridge_id: string;
  title_ar: string;
  status: string;
  is_imputed: boolean;
  enso_state?: {
    nino34_raw_total_C?: number;
    nino34_raw_expanding_1950_anom_C?: number;
    tropical_background_offset_C?: number;
    nino34_causal_rel_anom_C?: number;
    oni_latest_SON_2026?: number;
    roni_latest_SON_2026?: number;
    regime_gate_active?: boolean;
    regime_classification?: string;
  };
  driver_state?: {
    reference_period?: string;
    price_usd_mt?: number;
    prev_month_price_usd_mt?: number;
    momentum_1m_pct?: number;
    momentum_3m_pct?: number;
    momentum_6m_pct?: number;
    momentum_12m_pct?: number;
  };
  target_state?: {
    reference_period?: string;
    price_usd_mt?: number;
    prev_month_price_usd_mt?: number;
    historical_peak_usd_mt?: number;
    momentum_1m_pct?: number;
    momentum_3m_pct?: number;
    momentum_6m_pct?: number;
    momentum_12m_pct?: number;
  };
  validation_summary?: {
    n_oos?: number;
    oos_skill_L6?: number;
    medae_skill_L6?: number;
    cw_t_L6?: number;
    dm_t_L6?: number;
    p_pool_cw_L6?: number;
    p_pool_dm_L6?: number;
    decades_L6?: DecadeSkillMap;
    oos_skill_L9?: number;
    medae_skill_L9?: number;
    cw_t_L9?: number;
    dm_t_L9?: number;
    p_pool_A_L9?: number;
    p_pool_cw_L9?: number;
    p_pool_dm_L9?: number;
    non_overlap_L6?: string;
    non_overlap_L9?: string;
    decades_L9?: DecadeSkillMap;
    regime_gate_threshold_C?: number;
  };
  forecasts?: {
    L6?: ForecastBlock;
    L9?: ForecastBlock;
  };
  tail_extrapolation_safeguard?: string;
}

interface WatchlistItem {
  adr_id: string;
  bridge_id: string;
  status: string;
  promoted_to_production: boolean;
  operational_forecast_emitted: boolean;
  lag: number;
  n_oos: number;
  oos_range?: string;
  oos_skill: number;
  medae_skill: number;
  cw_nw_hac_tstat: number;
  dm_nw_hac_tstat: number;
  p_pool_cw?: number;
  p_pool_dm?: number;
  failure_reason: string;
}

interface RejectedPoolItem {
  adr_id: string;
  pool_id: string;
  status: string;
  cw_nw_hac_tstat?: number;
  dm_nw_hac_tstat?: number;
  p_pool_cw?: number;
  bridges_evaluated?: number;
  cells_evaluated?: number;
  all_null_p95_cw_t?: number;
  all_null_p95_dm_t?: number;
  passed_pool_structural?: number;
  oos_skill_usdprice?: number;
  oos_skill_JOD?: number;
  non_overlap?: string;
  note: string;
}

interface KilledRegistryItem {
  id: string;
  layer: string;
  candidate: string;
  disposition: 'KILLED' | 'BLOCKED_WATCHLIST' | 'EXCLUDED' | 'REPLACED';
  sampleSize: string;
  keyMetrics: string;
  causeAr: string;
  causeEn: string;
}

interface PlatformEntry {
  platform?: string;
  role?: string;
  in_ols_equation?: boolean;
  status?: string;
  vintage_id?: string;
  raw_sha256?: string;
  published_at?: string;
  fetched_at?: string;
  ingested_at?: string;
  reconstructed_at?: string | null;
  is_imputed?: boolean;
  last_attempt_at?: string;
  last_error?: string | null;
  resolved_url?: string;
  reading?: Record<string, unknown>;
}

interface LivePlatformsRegistry {
  schema_version?: string;
  updated_at?: string;
  platforms?: Record<string, PlatformEntry>;
  excluded_sources?: {
    reliefweb?: {
      status?: string;
      http_status?: string;
      is_imputed?: boolean;
      reason?: string;
    };
  };
  convergence_diagnostics?: {
    convergence?: string[];
    divergence?: string[];
    blind_spots?: string[];
    transition?: string[];
  };
}

interface NasaPowerWitness {
  role?: string;
  in_ols_equation?: boolean;
  stations_included?: string[];
  station_excluded_artifact?: string;
  is_imputed?: boolean;
  ingested_at?: string;
  monthly_clean_belt_latest?: {
    reference_period?: string;
    precip_mm_day?: number;
    tmax_C?: number;
    root_wetness?: number;
    soil_deficit_z?: number;
    temp_z?: number;
  };
  daily_recent_10d?: {
    window?: string;
    latest_day?: string;
    mean_precip_mm_day?: number;
    mean_root_wetness?: number;
    mean_tmax_C?: number;
  };
}

interface ReverseMinerLiveV11 {
  engine?: string;
  calibration_window?: string;
  is_imputed?: boolean;
  weekly_fridays?: number;
  latest?: {
    date?: string;
    breadth?: number;
    state?: string;
    stressed_layers?: string[];
    z_scores?: Record<string, number>;
  };
}

interface FedRegEvalRow {
  cohort: string;
  target: string;
  window: string;
  lag_months: number;
  n_oos: number;
  oos_skill: number;
  medae_skill: number;
  dir_lift: number;
  cw_nw_hac_t: number;
  cw_p_value: number;
  dm_nw_hac_t: number;
  dm_p_value: number;
  p10_tail_pct?: number;
  classification: string;
}

interface GdeltMonthlyRow {
  target: string;
  lag_months: number;
  n_oos: number;
  exhaustion_reversal?: {
    oos_skill?: number;
    medae_skill?: number;
    dir_lift?: number;
    cw_nw_hac_t?: number;
    cw_p_value?: number;
    dm_nw_hac_t?: number;
    dm_p_value?: number;
    classification?: string;
  };
}

interface GdeltWeeklyRow {
  fred_target: string;
  cadence_origin: string;
  fred_frequency?: string;
  fred_aggregation_method?: string;
  lead_weeks: number;
  n_oos_weeks: number;
  oos_skill: number;
  cw_nw_hac_t: number;
  cw_p_value: number;
  dm_nw_hac_t: number;
  dm_p_value: number;
  classification: string;
}

interface PolicyAndNewsReport {
  generated_at?: string;
  is_imputed?: boolean;
  federal_register?: {
    metadata?: {
      span?: string;
      presdocu_classified_as_surprise_by_type_alone?: boolean;
      missing_effective_on_handling?: string;
      counts?: {
        Telegraphed_Proposed_PRORULE?: number;
        Immediate_Action_PRESDOCU?: number;
        Immediate_Action_RULE_eff_le_pub_plus_7d?: number;
        Immediate_Action_Total?: number;
        Unmatched_Final_Residual_RULE?: number;
        inspected_docs_total?: number;
        effective_on_null_total?: number;
        effective_on_null_by_type?: Record<string, number>;
      };
    };
    evaluations?: FedRegEvalRow[];
    promotable_count?: number;
    verdict?: string;
  };
  gdelt?: {
    span?: string;
    missing_gdelt_weeks_logged_non_imputed?: number;
    missing_fred_source_weeks_logged_non_imputed?: number;
    total_target_fridays_2017_2026?: number;
    weekly_fred_metadata?: {
      cadence_origin?: string;
      fred_api_params?: string;
    };
    monthly_wb_evaluations?: GdeltMonthlyRow[];
    native_weekly_fred_evaluations?: GdeltWeeklyRow[];
    promotable_monthly_count?: number;
    verdict?: string;
  };
}

interface ClsdEvaluationRow {
  pair: string;
  target_tier: string;
  lag_months: number;
  common_oos_span: string;
  n_common_oos: number;
  v11_stress_months?: number;
  v11_stress_share?: number;
  mode_A_standalone_point?: {
    oos_skill?: number;
    medae_skill?: number;
    cw_nw_hac_t?: number;
    cw_p_value?: number;
    dm_nw_hac_t?: number;
    dm_p_value?: number;
    mean_pinball_loss?: number;
    mean_p10_pct?: number;
    classification?: string;
  };
  mode_B_naive_intersection?: {
    oos_skill?: number;
    medae_skill?: number;
    dm_p_value?: number;
    signal_retention_pct?: number;
    classification?: string;
  };
  mode_C_conditional_distribution?: {
    mean_pinball_loss?: number;
    delta_p10_stress_vs_calm_pp?: number;
    stress_vs_calm_width_ratio?: number;
    pinball_skill_vs_D2_no_physical_mean?: number;
    overall?: {
      mean_p10_pct?: number;
      mean_p90_pct?: number;
    };
    during_v11_stress?: {
      mean_p10_pct?: number;
    };
    during_v11_calm?: {
      mean_p10_pct?: number;
    };
    classification?: string;
  };
  mode_D_ablations?: {
    D1_remove_v11_tail_conditioning?: {
      mean_pinball_loss?: number;
      classification?: string;
    };
    D2_remove_physical_mean_shift?: {
      mean_pinball_loss?: number;
      classification?: string;
    };
  };
}

interface Clsd01Report {
  schema_version?: string;
  generated_at?: string;
  is_imputed?: boolean;
  causal_guarantee?: string;
  evaluations?: ClsdEvaluationRow[];
  ablation_D3_c6_and_v11_layer1_intersection?: {
    c6_total_non_quiet_episodes?: number;
    c6_episodes_surviving_layer1_intersection?: number;
    c6_episode_reduction_pct?: number;
    v11_crisis_anchors_caught_standalone?: string;
    v11_crisis_anchors_caught_if_intersected?: string;
    dropped_crisis_anchors?: string[];
    classification?: string;
    conclusion?: string;
  };
  obama_juncture_independence_audit?: {
    status?: string;
    period?: string;
    forced_commodity_coupling?: boolean;
    used_in_commodity_equations?: boolean;
    audit_note?: string;
  };
}

interface BreakSeriesSnapshot {
  series?: string;
  role?: string;
  state?: string;
  level?: number;
  ph_up?: number;
  ph_down?: number;
  drawdown_norm?: number;
  trend_slope_z?: number;
  l1_slope_break?: number;
  up_pressure_ratio?: number;
  down_pressure_ratio?: number;
  days_in_break_20d?: number;
  days_tension_20d?: number;
}

interface BreakAnomalyLive {
  schema_version?: string;
  generated_at?: string;
  is_imputed?: boolean;
  fred_snapshot_dir?: string;
  financial_co_fracture?: {
    engine?: string;
    as_of?: string;
    rows_evaluated?: number;
    co_fracture_now?: number;
    tension_now?: number;
    co_fracture_20d_mean?: number;
    co_fracture_20d_change?: number;
    regime?: string;
    active_break_columns?: string[];
    tension_columns?: string[];
    snapshot?: Record<string, BreakSeriesSnapshot>;
  };
  co_fracture_quiet_telemetry?: {
    evaluation_span?: string;
    v11_quiet_days?: number;
    co_fracture_or_tension_during_quiet_days?: number;
    co_fracture_or_tension_pct_of_quiet_days?: number;
    co_fracture_or_tension_episodes_per_quiet_year?: number;
    hard_break_cf_ge_1_pct_of_quiet_days?: number;
    hard_break_cf_ge_1_episodes_per_quiet_year?: number;
  };
  financial_v11_breadth?: {
    as_of?: string;
    state?: string;
    breadth?: number;
    stressed_layers?: string[];
  };
  unified_trigger_summary?: {
    financial_break_active?: boolean;
    tail_gate_source?: string;
    co_fracture_telemetry_status?: string;
    co_fracture_overrides_forecast_tails?: boolean;
    climate_break_active?: boolean;
    co_fracture_regime?: string;
    v11_state?: string;
    recommended_mode?: string;
  };
}

interface LiveBreakToForecast {
  schema_version?: string;
  generated_at?: string;
  is_imputed?: boolean;
  as_of_reference_period?: string;
  decision_window?: string;
  stage1_break_and_anomaly_discovery?: {
    financial_co_fracture_as_of?: string;
    co_fracture_now?: number;
    tension_now?: number;
    co_fracture_regime?: string;
    co_fracture_telemetry_status?: string;
    co_fracture_overrides_forecast_tails?: boolean;
    co_fracture_telemetry_vs_v11_quiet?: {
      evaluation_span?: string;
      v11_quiet_days?: number;
      co_fracture_or_tension_during_quiet_days?: number;
      co_fracture_or_tension_pct_of_quiet_days?: number;
      co_fracture_or_tension_episodes_per_quiet_year?: number;
      hard_break_cf_ge_1_pct_of_quiet_days?: number;
      hard_break_cf_ge_1_episodes_per_quiet_year?: number;
    };
    tension_columns?: string[];
    active_break_columns?: string[];
    v11_as_of?: string;
    v11_state?: string;
    v11_breadth?: number;
    tail_gate_active?: boolean;
    climate_rel_nino34_C?: number;
    climate_raw_exp_anom_C?: number;
    climate_nino34_total_C?: number;
    climate_break_gate_active?: boolean;
    trigger_mode?: string;
  };
  stage3_gate_audit?: {
    passed?: boolean;
    status?: string;
    archive_fallback_used?: boolean;
    stale_platforms?: string[];
    failed_platforms?: string[];
    input_vintages_sha256?: string;
    per_source?: Record<
      string,
      {
        passed?: boolean;
        status?: string;
        vintage_id?: string;
        raw_sha256?: string;
        errors?: string[];
      }
    >;
  };
  forward_prediction_log?: {
    appended?: boolean;
    reason?: string;
    log_path?: string;
    entry_count?: number;
  };
  stage2_conditional_forecasts?: Array<{
    bridge_id?: string;
    target?: string;
    driver_spot_usd_mt?: number;
    spot_usd_mt?: number;
    status?: string;
    stage3_status?: string;
    gate_trigger?: string;
    L9_status?: string;
    L6_status?: string;
    L6?: {
      target_month?: string;
      governance_note?: string;
      baseline_pct?: number;
      causal_linear_pct?: number;
      prob_up?: number;
      analog_median_pct?: number;
      analog_iqr_p25_pct?: number;
      analog_iqr_p75_pct?: number;
      conditional_tail_regime?: string;
      tail_basis?: string;
      conditional_p10_pct?: number;
      conditional_p90_pct?: number;
      watchlist_c2_stress_p10_pct?: number;
      watchlist_c2_stress_p90_pct?: number;
      watchlist_c2_status?: string;
    };
    L9?: {
      target_month?: string;
      governance_note?: string;
      baseline_pct?: number;
      causal_linear_pct?: number;
      prob_up?: number;
      analog_median_pct?: number;
      analog_iqr_p25_pct?: number;
      analog_iqr_p75_pct?: number;
      conditional_tail_regime?: string;
      tail_basis?: string;
      conditional_p10_pct?: number;
      conditional_p90_pct?: number;
      watchlist_c2_stress_p10_pct?: number;
      watchlist_c2_stress_p90_pct?: number;
      watchlist_c2_status?: string;
    };
  }>;
}

interface UnifiedObservatoryState {
  generatedAt: string;
  lastExternalRefresh?: {
    refreshedAt?: string;
    succeeded?: number;
    totalSources?: number;
    noaaCheck?: {
      ok?: boolean;
      latestNino34Row?: string;
      latestRoniRow?: string;
    };
  } | null;
  livePlatforms?: LivePlatformsRegistry | null;
  breakAnomalyLive?: BreakAnomalyLive | null;
  liveBreakToForecast?: LiveBreakToForecast | null;
  forwardPredictionsLog?: Array<Record<string, unknown>>;
  layer1PhysicalBridges: {
    liveDashboard: {
      dashboard_version?: string;
      as_of_reference_period?: string;
      decision_window?: string;
      is_imputed?: boolean;
      approved_frozen_bridges?: ApprovedBridge[];
      watchlist_non_operational?: WatchlistItem[];
      rejected_pools?: RejectedPoolItem[];
    } | null;
    poolSummary: {
      pool_g_global_fert?: {
        null_p95_cw_t?: number;
        null_p99_cw_t?: number;
        null_p95_dm_t?: number;
        null_p99_dm_t?: number;
      };
      pool_w_wfp_structural?: {
        bridges_count?: number;
        cells_count?: number;
        all_null_p95_cw_t?: number;
        all_null_p95_dm_t?: number;
        passed_pool_structural_count?: number;
      };
    } | null;
    nasaPowerWitness?: NasaPowerWitness | null;
  };
  layer2ReverseMiner: {
    breadthV11: {
      engine?: string;
      live?: {
        as_of?: string;
        state?: string;
        breadth?: number;
        layers_total?: number;
        breadth_required_for_alarm?: number;
        stressed_layers?: string[];
        last_8_weeks_breadth?: number[];
      };
      evaluation?: {
        anchors_total?: number;
        catches?: number;
        early_catches?: number;
        false_alarms?: number;
        false_alarms_per_year?: number;
        verdict?: string;
        years?: number;
      };
    } | null;
    reverseMinerLiveV11?: ReverseMinerLiveV11 | null;
    c6Radar: {
      engine?: string;
      period?: string;
      live?: {
        as_of?: string;
        state?: string;
        fast_shock?: boolean;
        macro_crisis?: boolean;
      };
      combined?: {
        evaluation?: {
          catch_count?: number;
          episodes?: number;
          episodes_per_year?: number;
          mean_lead_days?: number;
          alarm_days_per_year?: number;
        };
      };
    } | null;
    compositeRouter: {
      engine?: string;
      monthly_specialist?: {
        routed_catches?: number;
        routed_false_alarms?: number;
      };
      combined?: {
        hits?: number;
        events_total?: number;
        false_alarms?: number;
      };
      c4_relay?: Record<string, {cold_hits?: number; cold_events?: number; cold_fa?: number}>;
    } | null;
  };
  layer3Institutional: {
    obamaV2: {
      presidential_documents?: number;
      obama_documents_in_tenure?: number;
      pre_2009_baseline_documents?: number;
      cold_test_detected?: number;
      cold_test_anchor_count?: number;
      cold_test_hit_rate?: number;
      cold_test_false_positive_rate?: number;
      zero_event_quiet_false_alerts?: number;
    } | null;
    obamaV3Manifest: {
      corpus_rows?: number;
      quarters_covered?: number;
      issues_count?: number;
      frozen_parameters?: {
        s_min?: number;
        theta_drop?: number;
        theta_rebound?: number;
      };
      scope_window?: {
        start_quarter?: string;
        end_quarter?: string;
      };
    } | null;
    obamaV3Issues: Array<{
      issue: string;
      split: string;
      baselineS0: number;
      onsetQuarters: string;
      resolutionQuarter: string;
    }>;
    independenceAudit?: {
      status?: string;
      period?: string;
      forced_commodity_coupling?: boolean;
    } | null;
  };
  clsd01Report?: Clsd01Report | null;
  policyAndNewsReport?: PolicyAndNewsReport | null;
  exp1RepairDiagnostic?: {
    generated_at?: string;
    target?: string;
    horizons?: Record<
      'L6' | 'L9',
      {
        span?: string;
        eval_span?: string;
        common_span?: string;
        n_eval?: number;
        n_common_full?: number;
        stress_months?: number;
        stress_eval_months?: number;
        c1_avg_shrinkage_in_stress?: number;
        c1_avg_shrinkage_when_active_stress?: number;
        c2_avg_kappa_in_stress?: number;
        models?: Record<
          string,
          {
            model?: string;
            oos_skill_eval_sample?: number;
            medae_skill?: number;
            rmse?: number;
            mean_p10_pct?: number;
            pinball_loss?: number;
            pinball_skill_vs_D1?: number;
            pinball_skill_vs_D2?: number;
            pinball_dm_vs_D1_p?: number;
            tail_coverage_p10?: number;
            tail_coverage_p90?: number;
            interval_coverage_80?: number;
            interval_coverage_80_stress?: number;
            cw_p_value?: number;
            dm_p_value?: number;
          }
        >;
      }
    >;
    recommendations?: Record<
      string,
      {
        component?: string;
        recommendation?: string;
        l6_pinball_vs_D1?: number;
        l9_pinball_vs_D1?: number;
        l6_stress_cov80?: number;
        l9_stress_cov80?: number;
        l6_delta_oos?: number;
        l9_delta_oos?: number;
      }
    >;
  } | null;
  exp2ShockDiagnostic?: {
    generated_at?: string;
    summary_recommendations?: Record<
      string,
      {
        total_evals?: number;
        promoted_count?: number;
        watchlist_count?: number;
        recommendation?: string;
      }
    >;
    federal_register?: {
      evaluations?: Array<{
        cohort: string;
        target: string;
        window: string;
        lag_months: number;
        target_kind: string;
        n_oos: number;
        n_active_events: number;
        oos_skill: number;
        medae_skill: number;
        cw_p_value: number;
        dm_p_value: number;
        recommendation: string;
      }>;
    };
    gdelt?: {
      exhaustion_fires_monthly_2017_2026?: string[];
      monthly_evaluations?: Array<{
        target: string;
        lag_months: number;
        target_kind: string;
        exhaustion_reversal?: {
          n_oos?: number;
          n_active_events?: number;
          oos_skill?: number;
          medae_skill?: number;
          cw_p_value?: number;
          dm_p_value?: number;
          recommendation?: string;
        };
      }>;
      weekly_evaluations?: Array<{
        target: string;
        cadence_origin?: string;
        lead_weeks: number;
        target_kind: string;
        signal: string;
        n_oos_weeks: number;
        n_active_events: number;
        oos_skill: number;
        medae_skill: number;
        cw_p_value: number;
        dm_p_value: number;
        recommendation: string;
      }>;
    };
  } | null;
  exp3CoFractureBenchmark?: {
    generated_at?: string;
    co_fracture_as_of?: string;
    policy_conclusion?: string;
    part_A_crisis_anchor_benchmark_post_2005?: Array<{
      rule_id: string;
      label: string;
      eval_span: string;
      n_business_days: number;
      active_days: number;
      active_days_pct: number;
      episodes_total: number;
      episodes_per_year: number;
      anchors_caught: string;
      early_catches: number;
      false_alarm_episodes: number;
      false_alarms_per_year: number;
      episode_precision_pct: number;
    }>;
    governance_verdicts?: Record<
      string,
      {
        verdict?: string;
        crisis_catches?: string;
        early_catches?: number;
        false_alarms_per_year?: number;
        episode_precision_pct?: number;
        palm_L6_pinball_vs_D1?: number;
        palm_L6_dm_p?: number;
        palm_L9_pinball_vs_D1?: number;
        palm_L9_dm_p?: number;
        wheat_L6_pinball_vs_D1?: number;
        wheat_L9_pinball_vs_D1?: number;
      }
    >;
  } | null;
  exp4WheatDiagnostic?: {
    generated_at?: string;
    target?: string;
    tail_policy_note?: string;
    preserved_governance?: Record<string, string>;
    horizons?: Record<
      'L6' | 'L9',
      {
        common_window_tier?: string;
        pool_g_1990_2026_tier?: string;
        eval_span?: string;
        n_eval?: number;
        n_common_full?: number;
        stress_eval_months?: number;
        c1_avg_shrinkage_when_stress?: number;
        c2_avg_kappa_in_stress?: number;
        models?: Record<
          string,
          {
            model?: string;
            oos_skill_eval_sample?: number;
            medae_skill?: number;
            rmse?: number;
            mean_p10_pct?: number;
            pinball_loss?: number;
            pinball_skill_vs_D1?: number;
            pinball_skill_vs_D2?: number;
            pinball_dm_vs_D1_p?: number;
            interval_coverage_80?: number;
            interval_coverage_80_stress?: number;
            cw_p_value?: number;
            dm_p_value?: number;
          }
        >;
      }
    >;
    recommendations?: Record<
      string,
      {
        component?: string;
        recommendation?: string;
        l6_delta_oos?: number;
        l9_delta_oos?: number;
        l6_pinball_vs_D1?: number;
        l6_pinball_dm_vs_D1_p?: number;
        l9_pinball_vs_D1?: number;
        l9_pinball_dm_vs_D1_p?: number;
        l6_stress_cov80?: number;
        l9_stress_cov80?: number;
      }
    >;
  } | null;
  refreshJob?: {
    status?: string;
    jobId?: string | null;
    error?: string | null;
    stalePlatforms?: string[];
    failedPlatforms?: string[];
    stage3GatePassed?: boolean | null;
    refreshMeta?: {succeeded?: number; totalSources?: number} | null;
  } | null;
  killedRegistry: KilledRegistryItem[];
}

interface UnifiedObservatoryProps {
  onNotify: (msg: string) => void;
  onOpenForecasts?: () => void;
}

function fmtSigned(val: number | undefined, digits = 2, suffix = ''): string {
  if (val === undefined || val === null || Number.isNaN(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)}${suffix}`;
}

function fmtNum(val: number | undefined, digits = 2, prefix = '', suffix = ''): string {
  if (val === undefined || val === null || Number.isNaN(val)) return '—';
  return `${prefix}${val.toFixed(digits)}${suffix}`;
}

function fmtInt(val: number | undefined, prefix = '', suffix = ''): string {
  if (val === undefined || val === null || Number.isNaN(val)) return '—';
  return `${prefix}${val.toLocaleString('en-US')}${suffix}`;
}

function fmtPct(val: number | undefined, digits = 1): string {
  if (val === undefined || val === null || Number.isNaN(val)) return '—';
  return `${(val * 100).toFixed(digits)}%`;
}

function DecadeStrip({
  label,
  decades,
}: {
  label: string;
  decades?: DecadeSkillMap;
}) {
  if (!decades) return null;
  const items: Array<{key: keyof DecadeSkillMap; period: string}> = [
    {key: '1985_1994', period: '1985–94'},
    {key: '1995_2004', period: '1995–04'},
    {key: '2005_2014', period: '2005–14'},
    {key: '2015_2026', period: '2015–26'},
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
      <span className="font-semibold text-slate-700">{label}:</span>
      {items.map((item) => {
        const val = decades[item.key];
        const isWeakLatest = item.key === '2015_2026' && val !== undefined && val < 0.02;
        return (
          <div key={item.key} className="flex items-center gap-1.5">
            <span className="text-slate-500">{item.period}</span>
            <span
              dir="ltr"
              className={`font-mono font-semibold tabular-nums ${
                val !== undefined && val <= 0
                  ? 'text-red-700'
                  : isWeakLatest
                    ? 'text-amber-700'
                    : 'text-emerald-700'
              }`}
            >
              {fmtSigned(val, 4)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function UnifiedObservatory({
  onNotify,
  onOpenForecasts,
}: UnifiedObservatoryProps) {
  const [data, setData] = useState<UnifiedObservatoryState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [killedFilter, setKilledFilter] = useState<
    'ALL' | 'KILLED' | 'BLOCKED_WATCHLIST' | 'EXCLUDED_REPLACED'
  >('ALL');
  const [diagHorizon, setDiagHorizon] = useState<'L6' | 'L9'>('L6');

  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadUnified = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/state');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as UnifiedObservatoryState;
      if (isMountedRef.current) setData(json);
    } catch {
      if (isMountedRef.current) {
        setErrorMsg('تعذر تحميل بيانات الشاشة الموحدة من الخادم.');
      }
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUnified();
  }, [loadUnified]);

  const handleRefreshLive = async () => {
    setRefreshing(true);
    try {
      const res = await fetch('/api/live/refresh', {method: 'POST'});
      const json = (await res.json()) as {
        ok?: boolean;
        status?: string;
        jobId?: string;
        state?: UnifiedObservatoryState;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        onNotify(json.error || 'تعذر بدء التحديث الحي الآن.');
        return;
      }
      if (json.state && isMountedRef.current) {
        setData(json.state);
      }
      if (res.status === 202 || json.status === 'running') {
        onNotify('بدأ التحديث المعزول للمنصات الحية في الخلفية...');
        let finishedStatus = 'running';
        let jobError: string | null = null;
        let stalePlatforms: string[] = [];
        let failedPlatforms: string[] = [];
        for (let attempt = 0; attempt < 55 && isMountedRef.current; attempt++) {
          await new Promise((r) => setTimeout(r, 1500));
          if (!isMountedRef.current) return;
          const stRes = await fetch('/api/live/refresh/status');
          if (!stRes.ok) continue;
          const stJson = (await stRes.json()) as {
            job?: {
              status?: string;
              error?: string | null;
              stalePlatforms?: string[];
              failedPlatforms?: string[];
              stage3GatePassed?: boolean | null;
              refreshMeta?: {succeeded?: number; totalSources?: number} | null;
            };
          };
          const st = stJson.job?.status ?? 'running';
          if (st !== 'running') {
            finishedStatus = st;
            jobError = stJson.job?.error ?? null;
            stalePlatforms = stJson.job?.stalePlatforms ?? [];
            failedPlatforms = stJson.job?.failedPlatforms ?? [];
            break;
          }
        }
        if (!isMountedRef.current) return;
        const freshRes = await fetch('/api/state');
        if (freshRes.ok) {
          const freshState = (await freshRes.json()) as UnifiedObservatoryState;
          if (isMountedRef.current) setData(freshState);
        }
        if (finishedStatus === 'succeeded') {
          onNotify('اكتمل التحديث الحي المعزول لكل المنصات مع حفظ لقطات الـ vintage.');
        } else if (finishedStatus === 'partial_success') {
          const affected = [...stalePlatforms, ...failedPlatforms].join(', ');
          onNotify(
            jobError ||
              `تحديث جزئي: تعذر تحديث (${affected || 'بعض المنصات'})؛ تم الإبقاء على آخر قراءة سليمة LAST_GOOD ومُنع التسجيل الحي إذا فشل التحقق.`,
          );
        } else if (finishedStatus === 'failed') {
          onNotify(jobError || 'فشل التحديث الحي في أحد المصادر أو البوابة.');
        } else {
          onNotify('لا يزال التحديث قيد التنفيذ في الخلفية.');
        }
        return;
      }
      onNotify('تم تحديث الحالة الحية.');
    } catch {
      onNotify('تعذر الاتصال بخادم التحديث الحي.');
    } finally {
      if (isMountedRef.current) setRefreshing(false);
    }
  };

  const filteredKilled = useMemo(() => {
    const list = data?.killedRegistry ?? [];
    if (killedFilter === 'ALL') return list;
    if (killedFilter === 'EXCLUDED_REPLACED') {
      return list.filter(
        (i) => i.disposition === 'EXCLUDED' || i.disposition === 'REPLACED',
      );
    }
    return list.filter((i) => i.disposition === killedFilter);
  }, [data?.killedRegistry, killedFilter]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="h-6 w-72 animate-pulse rounded bg-slate-200" />
          <div className="mt-3 h-4 w-full max-w-2xl animate-pulse rounded bg-slate-100" />
          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-4">
            {[1, 2, 3, 4].map((idx) => (
              <div key={idx} className="h-16 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        </div>
        <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (errorMsg || !data) {
    return (
      <div className="rounded-xl border border-red-200 bg-white p-6 text-sm text-red-800">
        <p>{errorMsg || 'تعذر تحميل الحالة الموحدة.'}</p>
        <button
          type="button"
          onClick={() => void loadUnified()}
          className="mt-3 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  const dash = data.layer1PhysicalBridges.liveDashboard;
  const approved = dash?.approved_frozen_bridges ?? [];
  const ensoPalm = approved.find((b) => b.bridge_id === 'ENSO_NINO34_TO_WB_PALM_OIL');
  const ureaWheat = approved.find((b) => b.bridge_id === 'WB_UREA_TO_WB_WHEAT_US_HRW');
  const watchlist = dash?.watchlist_non_operational ?? [];
  const rejectedPools = dash?.rejected_pools ?? [];
  const poolGNull = data.layer1PhysicalBridges.poolSummary?.pool_g_global_fert;
  const poolWNull = data.layer1PhysicalBridges.poolSummary?.pool_w_wfp_structural;

  const breadth = data.layer2ReverseMiner.breadthV11;
  const rmLive = data.layer2ReverseMiner.reverseMinerLiveV11;
  const radar = data.layer2ReverseMiner.c6Radar;
  const router = data.layer2ReverseMiner.compositeRouter;
  const obamaV2 = data.layer3Institutional.obamaV2;
  const obamaV3 = data.layer3Institutional.obamaV3Manifest;
  const obamaIssues = data.layer3Institutional.obamaV3Issues ?? [];
  const nasaWitness = data.layer1PhysicalBridges.nasaPowerWitness;
  const liveReg = data.livePlatforms;
  const clsd = data.clsd01Report;
  const pnr = data.policyAndNewsReport;
  const exp1 = data.exp1RepairDiagnostic;
  const exp2 = data.exp2ShockDiagnostic;
  const exp3 = data.exp3CoFractureBenchmark;
  const exp4 = data.exp4WheatDiagnostic;
  const breakLive = data.breakAnomalyLive;
  const breakForecast = data.liveBreakToForecast;
  const breakCf = breakLive?.financial_co_fracture;
  const btfStage1 = breakForecast?.stage1_break_and_anomaly_discovery;
  const btfPalm = breakForecast?.stage2_conditional_forecasts?.[0];
  const btfWheat = breakForecast?.stage2_conditional_forecasts?.[1];
  const breakSeriesKeys = ['S_01', 'S_02', 'S_03', 'S_04', 'S_05', 'S_06', 'S_07', 'S_08'] as const;

  const palmForecastL6 = ensoPalm?.forecasts?.L6;
  const palmForecastL9 = ensoPalm?.forecasts?.L9;
  const ureaForecastL6 = ureaWheat?.forecasts?.L6;
  const ureaForecastL9 = ureaWheat?.forecasts?.L9;

  const platformOrder = ['noaa_cpc', 'wb_pink_sheet', 'fred', 'federal_register', 'gdelt', 'nasa_power'] as const;

  const stage3Audit = breakForecast?.stage3_gate_audit;
  const fwdLogMeta = breakForecast?.forward_prediction_log;
  const fwdEntriesCount = data.forwardPredictionsLog?.length ?? fwdLogMeta?.entry_count ?? 0;

  return (
    <div className="space-y-8">
      {(data.refreshJob?.status === 'partial_success' || data.refreshJob?.status === 'failed') && (
        <div
          className={`rounded-xl border px-5 py-3.5 text-xs ${
            data.refreshJob.status === 'failed'
              ? 'border-red-300 bg-red-50/70 text-red-900'
              : 'border-amber-300 bg-amber-50/70 text-amber-900'
          }`}
        >
          <div className="font-bold">
            {data.refreshJob.status === 'failed'
              ? 'تنبيه تشغيل حي: فشل آخر تحديث في الخلفية'
              : 'تنبيه تحديث جزئي: بعض المصادر في حالة STALE أو غير محدثة بالكامل'}
          </div>
          <div className="mt-1 font-mono" dir="ltr">
            status={data.refreshJob.status}
            {data.refreshJob.stalePlatforms && data.refreshJob.stalePlatforms.length > 0
              ? ` · stale=[${data.refreshJob.stalePlatforms.join(', ')}]`
              : ''}
            {data.refreshJob.failedPlatforms && data.refreshJob.failedPlatforms.length > 0
              ? ` · failed=[${data.refreshJob.failedPlatforms.join(', ')}]`
              : ''}
            {data.refreshJob.error ? ` · ${data.refreshJob.error}` : ''}
          </div>
        </div>
      )}

      {/* Unified Header & Primary Controls */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-3xl space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>الشاشة الموحدة للرصد الحي والتدقيق الإحصائي</span>
              <span aria-hidden="true">·</span>
              <span dir="ltr" className="font-mono tabular-nums text-slate-700">
                As-Of: {dash?.as_of_reference_period ?? breakForecast?.as_of_reference_period ?? '—'}
              </span>
              <span aria-hidden="true">·</span>
              <span dir="ltr" className="font-mono tabular-nums text-slate-700">
                Entry: {dash?.decision_window ?? breakForecast?.decision_window ?? '—'}
              </span>
              <span aria-hidden="true">·</span>
              <span>قيم مرصودة بلا استكمال (is_imputed=false)</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl [text-wrap:balance]">
              منظومة القياس الثلاثية وجسور المرحلة الرابعة المعتمدة
            </h1>
            <p className="text-sm leading-relaxed text-slate-600">
              قراءة تشغيلية موحدة تفصل بوضوح بين المسارات التي اجتازت فحص Pivotal CW/DM Newey-West HAC
              والخطأ الوسيط، وبين المسارات المجمّدة أو المقتولة إحصائياً، مع ربط مباشر بملف التدقيق الكامل.
            </p>
            {data.lastExternalRefresh?.refreshedAt && (
              <p className="text-xs text-slate-500 tabular-nums">
                آخر مزامنة خارجية (GitHub + NOAA):{' '}
                <span dir="ltr" className="font-mono text-slate-700">
                  {new Date(data.lastExternalRefresh.refreshedAt).toLocaleString('en-GB')}
                </span>{' '}
                ({data.lastExternalRefresh.succeeded ?? 0}/{data.lastExternalRefresh.totalSources ?? 0} مصادر)
                {data.lastExternalRefresh.noaaCheck?.latestRoniRow && (
                  <>
                    {' '}· NOAA RONI:{' '}
                    <span dir="ltr" className="font-mono text-slate-700">
                      {data.lastExternalRefresh.noaaCheck.latestRoniRow}
                    </span>
                  </>
                )}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void handleRefreshLive()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'جارٍ التحديث...' : 'تحديث البيانات الحية'}</span>
            </button>

            <a
              href="/api/export/analyst-dossier.zip"
              download="chaos_full_analyst_dossier_v2.zip"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() =>
                onNotify('بدأ تنزيل الحزمة الكاملة لمحلل البيانات (chaos_full_analyst_dossier_v2.zip).')
              }
              className="inline-flex items-center gap-2 rounded-lg bg-blue-900 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Archive className="h-3.5 w-3.5" />
              <span>تنزيل الحزمة الكاملة لمحلل البيانات (.zip)</span>
            </a>
          </div>
        </div>

        {/* Clean 4-column executive summary bar with hairline dividers */}
        <div className="mt-6 grid grid-cols-1 divide-y divide-slate-200 border-t border-slate-200 pt-5 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x lg:divide-x-reverse">
          <div className="py-2 sm:px-4 first:pr-0">
            <div className="text-xs text-slate-500">الطبقة 1 — الجسور الفيزيائية (6–9 أشهر)</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-lg font-bold text-emerald-700 tabular-nums">
                {approved.length}
              </span>
              <span className="text-xs font-semibold text-emerald-700">جسران معتمدان للتشغيل</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">ENSO→Palm (L6/L9) + Urea→Wheat (L6/L9)</div>
          </div>

          <div className="py-2 sm:px-4">
            <div className="text-xs text-slate-500">المسارات المعلّقة والمرفوضة (ADR-0003)</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-lg font-bold text-amber-700 tabular-nums">
                {watchlist.length}
              </span>
              <span className="text-xs font-semibold text-amber-700">مراقبة</span>
              <span aria-hidden="true" className="text-slate-300">/</span>
              <span className="font-mono text-lg font-bold text-red-700 tabular-nums">
                {poolWNull?.bridges_count !== undefined ? poolWNull.bridges_count : '—'}
              </span>
              <span className="text-xs font-semibold text-red-700">
                WFP ({poolWNull?.passed_pool_structural_count ?? '—'} ناجح)
              </span>
            </div>
            <div className="mt-1 text-xs text-slate-500">صفر توقعات تشغيلية للمعلق والمرفوض</div>
          </div>

          <div className="py-2 sm:px-4">
            <div className="text-xs text-slate-500">الطبقة 2 — الرادار المالي السريع</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-sm font-bold text-amber-700 tabular-nums">
                v1.1 {breadth?.live?.state ?? '—'} ({breadth?.live?.breadth ?? '—'}/{breadth?.live?.layers_total ?? '—'})
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="font-mono text-sm font-bold text-slate-800 tabular-nums">
                C6 {radar?.live?.state ?? '—'}
              </span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {breadth?.evaluation?.catches ?? '—'}/{breadth?.evaluation?.anchors_total ?? '—'} التقاط (
              {breadth?.evaluation?.false_alarms_per_year ?? '—'} FA/yr)
            </div>
          </div>

          <div className="py-2 sm:px-4 last:pl-0">
            <div className="text-xs text-slate-500">الطبقة 3 — الخطاب والتخلّي المؤسسي</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                {fmtInt(obamaV3?.corpus_rows)}
              </span>
              <span className="text-xs font-semibold text-emerald-700">سجل DCPD (معزول عن السلع)</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              v2: {obamaV2?.cold_test_detected ?? '—'}/{obamaV2?.cold_test_anchor_count ?? '—'} اختبار بارد (
              {fmtPct(obamaV2?.cold_test_hit_rate, 1)})
            </div>
          </div>
        </div>
      </section>

      {/* STAGE A -> STAGE B: BREAK & ANOMALY DISCOVERY -> CONDITIONAL FORECAST */}
      {(breakLive || breakForecast) && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>Live Break-to-Forecast Pipeline · Pure Python Stdlib</span>
                <span aria-hidden="true">·</span>
                <span dir="ltr" className="font-mono">is_imputed=false</span>
                <span aria-hidden="true">·</span>
                <span dir="ltr" className="font-mono">
                  Co-Fracture as_of: {breakCf?.as_of ?? btfStage1?.financial_co_fracture_as_of ?? '—'}
                </span>
              </div>
              <h2 className="mt-1 text-lg font-bold text-slate-900">
                مسار التنفيذ الحي: استكشاف الكسر البنيوي والشذوذ ← محرك التنبؤ المشروط
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
              {stage3Audit && (
                <span
                  dir="ltr"
                  className={`rounded-md border px-2.5 py-1 font-mono font-bold ${
                    stage3Audit.status === 'PASS'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : stage3Audit.status === 'DEGRADED_ARCHIVE_FALLBACK'
                        ? 'border-amber-200 bg-amber-50 text-amber-800'
                        : 'border-red-200 bg-red-50 text-red-800'
                  }`}
                >
                  Stage 3 Gate: {stage3Audit.status ?? (stage3Audit.passed ? 'PASS' : 'BLOCKED')}
                </span>
              )}
              <span>
                نمط التشغيل المفعّل:{' '}
                <span dir="ltr" className="font-mono font-bold text-blue-900">
                  {btfStage1?.trigger_mode ?? breakLive?.unified_trigger_summary?.recommended_mode ?? '—'}
                </span>
              </span>
              {onOpenForecasts && (
                <button
                  type="button"
                  onClick={onOpenForecasts}
                  className="rounded-lg bg-blue-900 px-3 py-1.5 font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  فتح لوحة نتائج التنبؤ والتحقق D3
                </button>
              )}
            </div>
          </div>

          {stage3Audit && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-slate-900">
                  تدقيق بوابة المرحلة 3 الحية وسجل التوقعات المستقبلي (As-Of + Provenance)
                </div>
                <div dir="ltr" className="font-mono text-[11px] text-slate-700">
                  forward_log entries={fwdEntriesCount} · appended={String(fwdLogMeta?.appended ?? false)} (
                  {fwdLogMeta?.reason ?? '—'})
                </div>
              </div>
              <div dir="ltr" className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-slate-700">
                <span>passed={String(stage3Audit.passed ?? false)}</span>
                <span>archive_fallback={String(stage3Audit.archive_fallback_used ?? false)}</span>
                <span>
                  stale=[{(stage3Audit.stale_platforms ?? []).join(', ') || 'none'}]
                </span>
                <span>
                  failed=[{(stage3Audit.failed_platforms ?? []).join(', ') || 'none'}]
                </span>
                <span>
                  input_sha={stage3Audit.input_vintages_sha256 ? stage3Audit.input_vintages_sha256.slice(0, 12) : '—'}
                </span>
              </div>
              {stage3Audit.per_source && (
                <div dir="ltr" className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-3 font-mono text-[11px]">
                  {(['noaa_cpc', 'wb_pink_sheet', 'fred'] as const).map((srcKey) => {
                    const srcAudit = stage3Audit.per_source?.[srcKey];
                    if (!srcAudit) return null;
                    return (
                      <div key={srcKey} className="rounded border border-slate-200 bg-white px-2.5 py-1.5">
                        <div className="flex items-center justify-between font-semibold">
                          <span className="text-slate-900">{srcKey}</span>
                          <span className={srcAudit.passed ? 'text-emerald-700' : 'text-red-700'}>
                            {srcAudit.status ?? (srcAudit.passed ? 'PASS' : 'FAIL')}
                          </span>
                        </div>
                        <div className="mt-0.5 text-slate-500 truncate">
                          vintage={srcAudit.vintage_id ?? '—'}
                        </div>
                        {srcAudit.errors && srcAudit.errors.length > 0 && (
                          <div className="mt-0.5 text-red-700">{srcAudit.errors.join('; ')}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 divide-y divide-slate-200 border border-slate-200 rounded-lg sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x lg:divide-x-reverse">
            <div className="p-4">
              <div className="text-xs text-slate-500">
                رصد Co-Fracture المبكر ({btfStage1?.co_fracture_telemetry_status ?? '—'})
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span
                  className={`font-mono text-base font-bold ${
                    (breakCf?.co_fracture_now ?? btfStage1?.co_fracture_now ?? 0) > 0
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {breakCf?.regime ?? btfStage1?.co_fracture_regime ?? '—'}
                </span>
                <span dir="ltr" className="font-mono text-xs text-slate-600 tabular-nums">
                  cf={breakCf?.co_fracture_now ?? btfStage1?.co_fracture_now ?? '—'} · tension=
                  {breakCf?.tension_now ?? btfStage1?.tension_now ?? '—'}
                </span>
              </div>
              <div className="mt-1 text-xs text-slate-500 font-mono" dir="ltr">
                non-gating · breaks: {(breakCf?.active_break_columns ?? btfStage1?.active_break_columns ?? []).join(', ') || 'none'}
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-slate-500">بوابة ذيل الإجهاد المعتمدة (v1.1 فقط)</div>
              <div className="mt-1 font-mono text-sm font-bold text-slate-900" dir="ltr">
                v1.1 ({btfStage1?.v11_as_of ?? breakLive?.financial_v11_breadth?.as_of ?? '—'}):{' '}
                {btfStage1?.v11_state ?? breakLive?.financial_v11_breadth?.state ?? '—'}{' '}
                ({btfStage1?.v11_breadth ?? breakLive?.financial_v11_breadth?.breadth ?? '—'}/8)
              </div>
              <div className="mt-1 text-xs text-slate-500 font-mono" dir="ltr">
                QUIET fire rate:{' '}
                {(btfStage1?.co_fracture_telemetry_vs_v11_quiet ?? breakLive?.co_fracture_quiet_telemetry)?.co_fracture_or_tension_pct_of_quiet_days ?? '—'}%
                {' '}({(btfStage1?.co_fracture_telemetry_vs_v11_quiet ?? breakLive?.co_fracture_quiet_telemetry)?.co_fracture_or_tension_episodes_per_quiet_year ?? '—'} ep/yr)
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-slate-500">الشذوذ المناخي (Rel Niño 3.4)</div>
              <div className="mt-1 font-mono text-base font-bold text-red-700 tabular-nums" dir="ltr">
                {btfStage1?.climate_rel_nino34_C !== undefined
                  ? `${btfStage1.climate_rel_nino34_C >= 0 ? '+' : ''}${btfStage1.climate_rel_nino34_C.toFixed(3)}°C`
                  : '—'}
              </div>
              <div className="mt-1 text-xs text-slate-500 font-mono" dir="ltr">
                gate={btfStage1?.climate_break_gate_active !== undefined ? String(btfStage1.climate_break_gate_active) : '—'} · total {btfStage1?.climate_nino34_total_C ?? '—'}°C
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-slate-500">نافذة الدخول المرجعية الحية</div>
              <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums" dir="ltr">
                As-Of {breakForecast?.as_of_reference_period ?? '—'} → Entry {breakForecast?.decision_window ?? '—'}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Urea ${btfWheat?.driver_spot_usd_mt ?? '—'}/mt · Wheat ${btfWheat?.spot_usd_mt ?? '—'}/mt
              </div>
            </div>
          </div>

          {breakCf?.snapshot && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pl-3 font-semibold">العمود</th>
                    <th className="py-2 px-3 font-semibold">السلسلة الحية (FRED / Yahoo)</th>
                    <th className="py-2 px-3 font-semibold">الحالة السببية</th>
                    <th className="py-2 px-3 font-semibold">المستوى</th>
                    <th className="py-2 px-3 font-semibold">ضغط الصعود / الهبوط</th>
                    <th className="py-2 px-3 font-semibold">تراجع 252 يوم</th>
                    <th className="py-2 pr-3 font-semibold">ميل 60 يوم (z)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {breakSeriesKeys.map((colKey) => {
                    const row = breakCf.snapshot?.[colKey];
                    if (!row) return null;
                    const st = row.state ?? '—';
                    const stateClass =
                      st.includes('BREAK') && st !== 'PRE_BREAK_TENSION'
                        ? 'text-red-700 font-bold'
                        : st === 'PRE_BREAK_TENSION'
                          ? 'text-amber-700 font-semibold'
                          : 'text-slate-600';
                    return (
                      <tr key={colKey} className="hover:bg-slate-50/60">
                        <td dir="ltr" className="py-2 pl-3 font-mono font-semibold text-slate-900 text-right">
                          {colKey}
                        </td>
                        <td dir="ltr" className="py-2 px-3 text-slate-800 text-right">
                          <span className="font-mono font-medium">{row.series}</span>{' '}
                          <span className="text-slate-400">({row.role})</span>
                        </td>
                        <td dir="ltr" className={`py-2 px-3 font-mono text-right ${stateClass}`}>
                          {st}
                        </td>
                        <td dir="ltr" className="py-2 px-3 font-mono tabular-nums text-slate-700 text-right">
                          {fmtInt(row.level)}
                        </td>
                        <td dir="ltr" className="py-2 px-3 font-mono tabular-nums text-slate-600 text-right">
                          ↑{fmtNum(row.up_pressure_ratio, 3)} / ↓{fmtNum(row.down_pressure_ratio, 3)}
                        </td>
                        <td dir="ltr" className="py-2 px-3 font-mono tabular-nums text-slate-600 text-right">
                          {fmtNum(row.drawdown_norm, 2)}
                        </td>
                        <td dir="ltr" className="py-2 pr-3 font-mono tabular-nums text-slate-700 text-right">
                          {fmtNum(row.trend_slope_z, 2)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {breakForecast && (() => {
            const palmStatus = btfPalm?.status ?? '—';
            const palmTone =
              palmStatus === 'APPROVED_ACTIVE'
                ? 'text-emerald-700'
                : palmStatus === 'DEGRADED_ARCHIVE_FALLBACK'
                  ? 'text-amber-700'
                  : 'text-red-700';
            const wheatStage3 = btfWheat?.stage3_status ?? '—';
            const wheatStage3Tone =
              wheatStage3 === 'APPROVED_ACTIVE'
                ? 'text-emerald-700'
                : wheatStage3 === 'DEGRADED_ARCHIVE_FALLBACK'
                  ? 'text-amber-700'
                  : 'text-red-700';
            return (
              <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 lg:grid-cols-2 text-xs">
                <div className="rounded-lg border border-slate-200 p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      1. تنبؤ زيت النخيل الحي (Palm oil ${btfPalm?.spot_usd_mt ?? '—'}/mt)
                    </span>
                    <span dir="ltr" className={`font-mono font-semibold ${palmTone}`}>
                      {palmStatus}
                    </span>
                  </div>
                  <div dir="ltr" className="font-mono text-slate-600 text-right">
                    L6 ({btfPalm?.L6?.target_month ?? '—'}): Causal {fmtSigned(btfPalm?.L6?.causal_linear_pct, 2, '%')} vs Base {fmtSigned(btfPalm?.L6?.baseline_pct, 2, '%')} · IQR [{fmtSigned(btfPalm?.L6?.analog_iqr_p25_pct, 1, '%')}..{fmtSigned(btfPalm?.L6?.analog_iqr_p75_pct, 1, '%')}] · {btfPalm?.L6?.conditional_tail_regime ?? '—'} (D1 P10 {fmtSigned(btfPalm?.L6?.conditional_p10_pct, 2, '%')} · C2 shadow {fmtSigned(btfPalm?.L6?.watchlist_c2_stress_p10_pct, 2, '%')})
                  </div>
                  <div dir="ltr" className="font-mono text-slate-600 text-right">
                    L9 ({btfPalm?.L9?.target_month ?? '—'}): Causal {fmtSigned(btfPalm?.L9?.causal_linear_pct, 2, '%')} vs Base {fmtSigned(btfPalm?.L9?.baseline_pct, 2, '%')} · IQR [{fmtSigned(btfPalm?.L9?.analog_iqr_p25_pct, 1, '%')}..{fmtSigned(btfPalm?.L9?.analog_iqr_p75_pct, 1, '%')}] · {btfPalm?.L9?.conditional_tail_regime ?? '—'} (D1 P10 {fmtSigned(btfPalm?.L9?.conditional_p10_pct, 2, '%')} · C2 shadow {fmtSigned(btfPalm?.L9?.watchlist_c2_stress_p10_pct, 2, '%')})
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      2. تنبؤ القمح الأمريكي الحي (Wheat ${btfWheat?.spot_usd_mt ?? '—'}/mt · Urea ${btfWheat?.driver_spot_usd_mt ?? '—'}/mt)
                    </span>
                    <span dir="ltr" className="font-mono font-semibold text-slate-700">
                      L9 {btfWheat?.L9_status ?? '—'} · L6 {btfWheat?.L6_status ?? '—'} ·{' '}
                      <span className={wheatStage3Tone}>{wheatStage3}</span>
                    </span>
                  </div>
                  <div dir="ltr" className="font-mono text-slate-700 text-right">
                    L9 Approved ({btfWheat?.L9?.target_month ?? '—'}): Causal {fmtSigned(btfWheat?.L9?.causal_linear_pct, 2, '%')} vs Base {fmtSigned(btfWheat?.L9?.baseline_pct, 2, '%')} · Analog Median {fmtSigned(btfWheat?.L9?.analog_median_pct, 2, '%')} · {btfWheat?.L9?.conditional_tail_regime ?? '—'} (D1 P10 {fmtSigned(btfWheat?.L9?.conditional_p10_pct, 2, '%')} / P90 {fmtSigned(btfWheat?.L9?.conditional_p90_pct, 2, '%')})
                  </div>
                  <div dir="ltr" className="font-mono text-amber-700 text-right">
                    L6 Watchlist ({btfWheat?.L6?.target_month ?? '—'}): Causal {fmtSigned(btfWheat?.L6?.causal_linear_pct, 2, '%')} vs Base {fmtSigned(btfWheat?.L6?.baseline_pct, 2, '%')} · D1 P10 {fmtSigned(btfWheat?.L6?.conditional_p10_pct, 2, '%')} (خاضع لحوكمة المراقبة)
                  </div>
                </div>
              </div>
            );
          })()}
        </section>
      )}

      {/* LIVE PLATFORM VINTAGES & 4-QUADRANT CONVERGENCE DIAGNOSTICS */}
      {liveReg && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="flex flex-col gap-2 border-b border-slate-200 pb-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>Live Intelligence Architecture</span>
                <span aria-hidden="true">·</span>
                <span dir="ltr" className="font-mono">is_imputed=false</span>
                <span aria-hidden="true">·</span>
                <span dir="ltr" className="font-mono">
                  updated {liveReg.updated_at ?? '—'}
                </span>
              </div>
              <h2 className="mt-1 text-lg font-bold text-slate-900">
                0. التغذية الحية المعزولة بالـ Vintage وتشخيص التطابق الرباعي
              </h2>
            </div>
            <div className="text-xs text-slate-600">
              مصدر محجوب إدارياً:{' '}
              <span dir="ltr" className="font-mono font-semibold text-red-700">
                ReliefWeb = {liveReg.excluded_sources?.reliefweb?.status ?? 'EXCLUDED'} ({liveReg.excluded_sources?.reliefweb?.http_status ?? '—'})
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pl-3 font-semibold">المنصة المعزولة</th>
                  <th className="py-2 px-3 font-semibold">الحالة</th>
                  <th className="py-2 px-3 font-semibold">معرّف اللقطة (Vintage ID)</th>
                  <th className="py-2 px-3 font-semibold">نشر المصدر (published_at)</th>
                  <th className="py-2 px-3 font-semibold">تاريخ السحب (fetched_at)</th>
                  <th className="py-2 pr-3 font-semibold">القراءة السليمة المحفوظة (LAST_GOOD)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {platformOrder.map((pid) => {
                  const p = liveReg.platforms?.[pid];
                  if (!p) return null;
                  const statusTone =
                    p.status === 'LAST_GOOD'
                      ? 'text-emerald-700'
                      : p.status === 'STALE'
                        ? 'text-amber-700'
                        : 'text-red-700';
                  let summary = '—';
                  if (pid === 'noaa_cpc') {
                    summary = `${String(p.reading?.latest_nino34_ym ?? '—')} · ${String(p.reading?.latest_roni ?? '—')}`;
                  } else if (pid === 'wb_pink_sheet') {
                    const pr = (p.reading?.prices_usd_mt as Record<string, number> | undefined) ?? {};
                    summary = `${String(p.reading?.latest_reference_period ?? '—')} · Palm $${pr['Palm oil'] ?? '—'} · Wheat $${pr['Wheat, US HRW'] ?? '—'} · Maize $${pr['Maize'] ?? '—'} · Urea $${pr['Urea'] ?? '—'}`;
                  } else if (pid === 'fred') {
                    const rm = (p.reading?.reverse_miner_v11_latest as Record<string, unknown> | undefined) ?? {};
                    summary = `v1.1 ${String(rm.date ?? '—')}: ${String(rm.state ?? '—')} (${String(rm.breadth ?? '—')}/8) · BAA10Y != BAMLH0A0HYM2`;
                  } else if (pid === 'federal_register') {
                    const counts = (p.reading?.counts as Record<string, unknown> | undefined) ?? {};
                    summary = `Bio PRORULE=${String(counts.biofuel_prorule_total ?? '—')} / Trade RULE=${String(counts.trade_rule_total ?? '—')} · API fields only`;
                  } else if (pid === 'gdelt') {
                    const fw = (p.reading?.fertwheat_latest as Record<string, unknown> | undefined) ?? {};
                    const pe = (p.reading?.palm_el_nino_latest as Record<string, unknown> | undefined) ?? {};
                    summary = `fertwheat=${String(fw.latest_value ?? '—')} (${String(fw.latest_date ?? '—')}) · palm_enso=${String(pe.latest_value ?? '—')} · 429 cache-safe`;
                  } else if (pid === 'nasa_power') {
                    const mb = (p.reading?.monthly_clean_belt_latest as Record<string, unknown> | undefined) ?? {};
                    summary = `PHYSICAL_WITNESS_ONLY (in_ols=false) · ${String(mb.reference_period ?? '—')} precip=${String(mb.precip_mm_day ?? '—')} mm/d · Johor excluded`;
                  }
                  return (
                    <tr key={pid} className="align-top hover:bg-slate-50/60">
                      <td dir="ltr" className="py-2.5 pl-3 font-mono font-semibold text-slate-900 text-right">
                        {pid}
                      </td>
                      <td dir="ltr" className={`py-2.5 px-3 font-mono font-semibold whitespace-nowrap text-right ${statusTone}`}>
                        {p.status ?? 'UNKNOWN'}
                      </td>
                      <td dir="ltr" className="py-2.5 px-3 font-mono text-[11px] text-slate-700 text-right">
                        {p.vintage_id ?? '—'}
                      </td>
                      <td dir="ltr" className="py-2.5 px-3 font-mono text-[11px] tabular-nums text-slate-600 text-right">
                        {p.published_at ?? '—'}
                      </td>
                      <td dir="ltr" className="py-2.5 px-3 font-mono text-[11px] tabular-nums text-slate-600 text-right">
                        {p.fetched_at ?? p.ingested_at ?? '—'}
                      </td>
                      <td dir="ltr" className="py-2.5 pr-3 text-slate-700 text-right">
                        {summary}
                        {p.last_error ? (
                          <div className="mt-0.5 text-[11px] text-amber-700">last_error: {p.last_error}</div>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {liveReg.convergence_diagnostics && (
            <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              <div className="space-y-1.5 border-l border-slate-100 pl-3">
                <div className="font-semibold text-emerald-700">التطابق (Convergence)</div>
                {(liveReg.convergence_diagnostics.convergence ?? []).map((line, i) => (
                  <p key={i} dir="ltr" className="text-slate-700 leading-relaxed text-right">{line}</p>
                ))}
              </div>
              <div className="space-y-1.5 border-l border-slate-100 pl-3">
                <div className="font-semibold text-amber-700">التباين (Divergence)</div>
                {(liveReg.convergence_diagnostics.divergence ?? []).map((line, i) => (
                  <p key={i} dir="ltr" className="text-slate-700 leading-relaxed text-right">{line}</p>
                ))}
              </div>
              <div className="space-y-1.5 border-l border-slate-100 pl-3">
                <div className="font-semibold text-red-700">النقاط العمياء (Blind Spots)</div>
                {(liveReg.convergence_diagnostics.blind_spots ?? []).map((line, i) => (
                  <p key={i} dir="ltr" className="text-slate-700 leading-relaxed text-right">{line}</p>
                ))}
              </div>
              <div className="space-y-1.5">
                <div className="font-semibold text-blue-900">التحوّل (Transition)</div>
                {(liveReg.convergence_diagnostics.transition ?? []).map((line, i) => (
                  <p key={i} dir="ltr" className="text-slate-700 leading-relaxed text-right">{line}</p>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* LAYER 1A: ENSO -> PALM OIL (Causal Relative Nino 3.4 + Regime Gated L=6 & L=9) */}
      {ensoPalm && (
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span dir="ltr" className="font-mono font-semibold text-blue-900">
                  {ensoPalm.adr_id}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-emerald-700">
                  معتمد ومثبّت في الإنتاج (APPROVED FROZEN)
                </span>
                <span aria-hidden="true">·</span>
                <span dir="ltr" className="font-mono">
                  Regime Gate |anom| ≥ {ensoPalm.validation_summary?.regime_gate_threshold_C ?? '—'}°C
                </span>
              </div>
              <h2 className="mt-1 text-lg font-bold text-slate-900">
                1.1 الجسر الفيزيائي الأول: ظاهرة النينيو النسبية السببية ← زيت النخيل العالمي
              </h2>
            </div>

            <div className="text-xs text-slate-600 tabular-nums">
              نطاق التحقق: <span dir="ltr" className="font-mono text-slate-900">1985–2026</span> · العينة:{' '}
              <span dir="ltr" className="font-mono text-slate-900">n={ensoPalm.validation_summary?.n_oos ?? '—'}</span> · الطيّات المستقلة (L=9):{' '}
              <span dir="ltr" className="font-mono font-semibold text-emerald-700">
                {ensoPalm.validation_summary?.non_overlap_L9 ?? '—'}
              </span>
            </div>
          </div>

          {/* Warming trend removal breakdown & live spot state */}
          <div className="mt-4 grid grid-cols-1 gap-4 border-b border-slate-100 pb-4 lg:grid-cols-2">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-700">
                حالة النينيو بعد نزع تضخم الاحترار المداري سببياً ({dash?.as_of_reference_period ?? '—'}):
              </div>
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs">
                <span>
                  TOTAL الخام:{' '}
                  <strong dir="ltr" className="font-mono tabular-nums text-slate-900">
                    {fmtNum(ensoPalm.enso_state?.nino34_raw_total_C, 2, '', '°C')}
                  </strong>
                </span>
                <span>
                  شذوذ 1950..t:{' '}
                  <strong dir="ltr" className="font-mono tabular-nums text-slate-700">
                    {fmtSigned(ensoPalm.enso_state?.nino34_raw_expanding_1950_anom_C, 3, '°C')}
                  </strong>
                </span>
                <span>
                  نزع الخلفية (ONI−RONI):{' '}
                  <strong dir="ltr" className="font-mono tabular-nums text-amber-700">
                    {ensoPalm.enso_state?.tropical_background_offset_C !== undefined
                      ? `−${ensoPalm.enso_state.tropical_background_offset_C.toFixed(3)}°C`
                      : '—'}
                  </strong>
                </span>
                <span>
                  النينيو النسبي السببي:{' '}
                  <strong dir="ltr" className="font-mono text-sm font-bold tabular-nums text-blue-900">
                    {fmtSigned(ensoPalm.enso_state?.nino34_causal_rel_anom_C, 3, '°C')}
                  </strong>
                </span>
              </div>
              <div className="text-xs text-slate-500">
                NOAA RONI SON: <span dir="ltr" className="font-mono tabular-nums text-slate-800">{fmtSigned(ensoPalm.enso_state?.roni_latest_SON_2026, 2, '°C')}</span> · تصنيف البوابة:{' '}
                <span className="font-semibold text-emerald-700">
                  {ensoPalm.enso_state?.regime_gate_active ? 'نشطة (CLIMATE_ACTIVE)' : 'محايدة (خط الأساس فقط)'} · {ensoPalm.enso_state?.regime_classification ?? '—'}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-700">
                حالة سوق زيت النخيل العالمي (World Bank Pink Sheet — {ensoPalm.target_state?.reference_period ?? dash?.as_of_reference_period ?? '—'}):
              </div>
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs">
                <span>
                  السعر الفعلي:{' '}
                  <strong dir="ltr" className="font-mono text-sm font-bold tabular-nums text-slate-900">
                    {fmtInt(ensoPalm.target_state?.price_usd_mt, '$', '/mt')}
                  </strong>
                </span>
                <span>
                  الشهر السابق:{' '}
                  <span dir="ltr" className="font-mono tabular-nums text-slate-600">
                    {fmtInt(ensoPalm.target_state?.prev_month_price_usd_mt, '$')}
                  </span>
                </span>
                <span>
                  الذروة التاريخية:{' '}
                  <span dir="ltr" className="font-mono tabular-nums text-slate-600">
                    {fmtInt(ensoPalm.target_state?.historical_peak_usd_mt, '$')}
                  </span>
                </span>
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-slate-600 font-mono tabular-nums" dir="ltr">
                <span>1m: {fmtSigned(ensoPalm.target_state?.momentum_1m_pct, 2, '%')}</span>
                <span>3m: {fmtSigned(ensoPalm.target_state?.momentum_3m_pct, 2, '%')}</span>
                <span>6m: {fmtSigned(ensoPalm.target_state?.momentum_6m_pct, 2, '%')}</span>
                <span>12m: {fmtSigned(ensoPalm.target_state?.momentum_12m_pct, 2, '%')}</span>
              </div>
            </div>
          </div>

          {/* L=6 and L=9 Parallel Evaluation & Live Forecast Table */}
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 pl-3 font-semibold">الأفق التنبؤي</th>
                  <th className="py-2.5 px-3 font-semibold">OOS Skill</th>
                  <th className="py-2.5 px-3 font-semibold">MedAE Skill</th>
                  <th className="py-2.5 px-3 font-semibold">CW NW HAC</th>
                  <th className="py-2.5 px-3 font-semibold">DM NW HAC</th>
                  <th className="py-2.5 px-3 font-semibold">توقع خط الأساس (AR+Mom)</th>
                  <th className="py-2.5 px-3 font-semibold">التوقع الخطي السببي</th>
                  <th className="py-2.5 pr-3 font-semibold">نطاق النظائر التاريخية (n={palmForecastL6?.empirical_analog_band?.n_analogs ?? '—'}, ≥+1.5°C)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-3 pl-3 font-semibold text-slate-900">
                    <div>6 أشهر (L=6)</div>
                    <div dir="ltr" className="font-mono text-[11px] font-normal text-slate-500">
                      {palmForecastL6?.entry_month ?? '—'} → {palmForecastL6?.target_month ?? '—'} (n={palmForecastL6?.n_train ?? '—'})
                    </div>
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono font-semibold text-emerald-700 tabular-nums text-right">
                    {fmtSigned(ensoPalm.validation_summary?.oos_skill_L6, 4)}
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono font-semibold text-emerald-700 tabular-nums text-right">
                    {fmtSigned(ensoPalm.validation_summary?.medae_skill_L6, 4)}
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-slate-900 text-right">
                    {fmtSigned(ensoPalm.validation_summary?.cw_t_L6, 3)}
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-slate-900 text-right">
                    {fmtSigned(ensoPalm.validation_summary?.dm_t_L6, 3)}
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-slate-600 text-right">
                    {fmtSigned(palmForecastL6?.baseline_seasonal_ar_mom?.pct_change, 2, '%')} (P↑{' '}
                    {fmtPct(palmForecastL6?.baseline_seasonal_ar_mom?.prob_up, 1)})
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono font-bold tabular-nums text-blue-900 text-right">
                    {fmtSigned(palmForecastL6?.causal_linear_forecast?.pct_change, 2, '%')} (P↑{' '}
                    {fmtPct(palmForecastL6?.causal_linear_forecast?.prob_up, 1)})
                  </td>
                  <td dir="ltr" className="py-3 pr-3 font-mono tabular-nums text-slate-800 text-right">
                    Med {fmtSigned(palmForecastL6?.empirical_analog_band?.median_pct, 2, '%')} · IQR [
                    {fmtSigned(palmForecastL6?.empirical_analog_band?.iqr_p25_pct, 1, '%')} ..{' '}
                    {fmtSigned(palmForecastL6?.empirical_analog_band?.iqr_p75_pct, 1, '%')}] ·{' '}
                    {fmtPct(palmForecastL6?.empirical_analog_band?.up_rate, 0)} صعود
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pl-3 font-semibold text-slate-900">
                    <div>9 أشهر (L=9)</div>
                    <div dir="ltr" className="font-mono text-[11px] font-normal text-slate-500">
                      {palmForecastL9?.entry_month ?? '—'} → {palmForecastL9?.target_month ?? '—'} (n={palmForecastL9?.n_train ?? '—'})
                    </div>
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono font-semibold text-emerald-700 tabular-nums text-right">
                    {fmtSigned(ensoPalm.validation_summary?.oos_skill_L9, 4)}
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono font-semibold text-emerald-700 tabular-nums text-right">
                    {fmtSigned(ensoPalm.validation_summary?.medae_skill_L9, 4)}
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-slate-900 text-right">
                    {fmtSigned(ensoPalm.validation_summary?.cw_t_L9, 3)} (p={ensoPalm.validation_summary?.p_pool_cw_L9 ?? ensoPalm.validation_summary?.p_pool_A_L9 ?? '—'})
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-slate-900 text-right">
                    {fmtSigned(ensoPalm.validation_summary?.dm_t_L9, 3)}
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-slate-600 text-right">
                    {fmtSigned(palmForecastL9?.baseline_seasonal_ar_mom?.pct_change, 2, '%')} (P↑{' '}
                    {fmtPct(palmForecastL9?.baseline_seasonal_ar_mom?.prob_up, 1)})
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono font-bold tabular-nums text-blue-900 text-right">
                    {fmtSigned(palmForecastL9?.causal_linear_forecast?.pct_change, 2, '%')} (P↑{' '}
                    {fmtPct(palmForecastL9?.causal_linear_forecast?.prob_up, 1)})
                  </td>
                  <td dir="ltr" className="py-3 pr-3 font-mono tabular-nums text-slate-800 text-right">
                    Med {fmtSigned(palmForecastL9?.empirical_analog_band?.median_pct, 2, '%')} · IQR [
                    {fmtSigned(palmForecastL9?.empirical_analog_band?.iqr_p25_pct, 1, '%')} ..{' '}
                    {fmtSigned(palmForecastL9?.empirical_analog_band?.iqr_p75_pct, 1, '%')}] ·{' '}
                    {fmtPct(palmForecastL9?.empirical_analog_band?.up_rate, 0)} صعود
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
            <DecadeStrip label="أداء العقود الـ 4 (L=6)" decades={ensoPalm.validation_summary?.decades_L6} />
            <DecadeStrip label="أداء العقود الـ 4 (L=9)" decades={ensoPalm.validation_summary?.decades_L9} />
            <p className="text-xs leading-relaxed text-amber-800">
              تنبيه التواضع الإحصائي: تظل العقود الأربعة موجبة بعد مواءمة الاحترار وبوابة النظام (4/4)، لكن الكفاءة
              تضاءلت بوضوح في العقد الأخير (2015–2026:{' '}
              {fmtSigned(ensoPalm.validation_summary?.decades_L6?.['2015_2026'], 4)} عند L=6 و
              {fmtSigned(ensoPalm.validation_summary?.decades_L9?.['2015_2026'], 4)} عند L=9) مقارنة بالعقود الثلاثة الأولى؛
              يُستخدم النطاق التاريخي التجريبي (IQR) كضمان من التمدد الخطي المفرط في ذيل التوزيع.
            </p>
          </div>
        </section>
      )}

      {/* LAYER 1B: WB UREA -> WHEAT US HRW (ADR-0003) */}
      {ureaWheat && (
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span dir="ltr" className="font-mono font-semibold text-blue-900">
                  {ureaWheat.adr_id}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-emerald-700">
                  مُرقّى ومثبّت تحت Pivotal CW+DM NW HAC
                </span>
                <span aria-hidden="true">·</span>
                <span dir="ltr" className="font-mono">
                  Pool G Null95: CW={fmtNum(poolGNull?.null_p95_cw_t, 3)}, DM={fmtNum(poolGNull?.null_p95_dm_t, 3)}
                </span>
              </div>
              <h2 className="mt-1 text-lg font-bold text-slate-900">
                1.2 الجسر الفيزيائي الثاني: اليوريا العالمية ← القمح الأمريكي الصلب (Wheat, US HRW)
              </h2>
            </div>

            <div className="text-xs text-slate-600 tabular-nums">
              العينة:{' '}
              <span dir="ltr" className="font-mono text-slate-900">
                n={ureaForecastL6?.n_train ?? '—'} (L6) / {ureaForecastL9?.n_train ?? '—'} (L9)
              </span>{' '}
              · الطيّات المستقلة:{' '}
              <span dir="ltr" className="font-mono font-semibold text-emerald-700">
                L6: {ureaWheat.validation_summary?.non_overlap_L6 ?? '—'} · L9:{' '}
                {ureaWheat.validation_summary?.non_overlap_L9 ?? '—'}
              </span>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 border-b border-slate-100 pb-4 lg:grid-cols-2">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-700">
                المحرك الدافع — اليوريا العالمية ({ureaWheat.driver_state?.reference_period ?? dash?.as_of_reference_period ?? '—'}):
              </div>
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs">
                <strong dir="ltr" className="font-mono text-sm font-bold tabular-nums text-slate-900">
                  {fmtNum(ureaWheat.driver_state?.price_usd_mt, 1, '$', '/mt')}
                </strong>
                <span dir="ltr" className="font-mono tabular-nums text-slate-600">
                  1m: {fmtSigned(ureaWheat.driver_state?.momentum_1m_pct, 2, '%')} · 3m:{' '}
                  {fmtSigned(ureaWheat.driver_state?.momentum_3m_pct, 2, '%')} · 6m:{' '}
                  {fmtSigned(ureaWheat.driver_state?.momentum_6m_pct, 2, '%')} · 12m:{' '}
                  {fmtSigned(ureaWheat.driver_state?.momentum_12m_pct, 2, '%')}
                </span>
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-700">
                السلعة الهدف — القمح الأمريكي الصلب Wheat US HRW ({ureaWheat.target_state?.reference_period ?? dash?.as_of_reference_period ?? '—'}):
              </div>
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs">
                <strong dir="ltr" className="font-mono text-sm font-bold tabular-nums text-slate-900">
                  {fmtNum(ureaWheat.target_state?.price_usd_mt, 1, '$', '/mt')}
                </strong>
                <span dir="ltr" className="font-mono tabular-nums text-slate-600">
                  1m: {fmtSigned(ureaWheat.target_state?.momentum_1m_pct, 2, '%')} · 3m:{' '}
                  {fmtSigned(ureaWheat.target_state?.momentum_3m_pct, 2, '%')} · 6m:{' '}
                  {fmtSigned(ureaWheat.target_state?.momentum_6m_pct, 2, '%')} · 12m:{' '}
                  {fmtSigned(ureaWheat.target_state?.momentum_12m_pct, 2, '%')}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 pl-3 font-semibold">الأفق التنبؤي</th>
                  <th className="py-2.5 px-3 font-semibold">OOS Skill</th>
                  <th className="py-2.5 px-3 font-semibold">MedAE Skill</th>
                  <th className="py-2.5 px-3 font-semibold">CW NW HAC (p_pool)</th>
                  <th className="py-2.5 px-3 font-semibold">DM NW HAC (p_pool)</th>
                  <th className="py-2.5 px-3 font-semibold">توقع خط الأساس</th>
                  <th className="py-2.5 px-3 font-semibold">التوقع الخطي السببي</th>
                  <th className="py-2.5 pr-3 font-semibold">نطاق النظائر (urea 12m ≥ +0.15)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-3 pl-3 font-semibold text-slate-900">
                    <div>6 أشهر (L=6)</div>
                    <div dir="ltr" className="font-mono text-[11px] font-normal text-slate-500">
                      {ureaForecastL6?.entry_month ?? '—'} → {ureaForecastL6?.target_month ?? '—'} (n={ureaForecastL6?.n_train ?? '—'})
                    </div>
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono font-semibold text-emerald-700 tabular-nums text-right">
                    {fmtSigned(ureaWheat.validation_summary?.oos_skill_L6, 4)}
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono font-semibold text-emerald-700 tabular-nums text-right">
                    {fmtSigned(ureaWheat.validation_summary?.medae_skill_L6, 4)}
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-slate-900 text-right">
                    {fmtSigned(ureaWheat.validation_summary?.cw_t_L6, 3)} (p={ureaWheat.validation_summary?.p_pool_cw_L6 ?? '—'})
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-slate-900 text-right">
                    {fmtSigned(ureaWheat.validation_summary?.dm_t_L6, 3)} (p={ureaWheat.validation_summary?.p_pool_dm_L6 ?? '—'})
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-slate-600 text-right">
                    {fmtSigned(ureaForecastL6?.baseline_seasonal_ar_mom?.pct_change, 2, '%')} (P↑{' '}
                    {fmtPct(ureaForecastL6?.baseline_seasonal_ar_mom?.prob_up, 1)})
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono font-bold tabular-nums text-blue-900 text-right">
                    {fmtSigned(ureaForecastL6?.causal_linear_forecast?.pct_change, 2, '%')} (P↑{' '}
                    {fmtPct(ureaForecastL6?.causal_linear_forecast?.prob_up, 1)})
                  </td>
                  <td dir="ltr" className="py-3 pr-3 font-mono tabular-nums text-slate-800 text-right">
                    Med {fmtSigned(ureaForecastL6?.empirical_analog_band?.median_pct, 2, '%')} · IQR [
                    {fmtSigned(ureaForecastL6?.empirical_analog_band?.iqr_p25_pct, 1, '%')} ..{' '}
                    {fmtSigned(ureaForecastL6?.empirical_analog_band?.iqr_p75_pct, 1, '%')}]
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pl-3 font-semibold text-slate-900">
                    <div>9 أشهر (L=9)</div>
                    <div dir="ltr" className="font-mono text-[11px] font-normal text-slate-500">
                      {ureaForecastL9?.entry_month ?? '—'} → {ureaForecastL9?.target_month ?? '—'} (n={ureaForecastL9?.n_train ?? '—'})
                    </div>
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono font-semibold text-emerald-700 tabular-nums text-right">
                    {fmtSigned(ureaWheat.validation_summary?.oos_skill_L9, 4)}
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono font-semibold text-emerald-700 tabular-nums text-right">
                    {fmtSigned(ureaWheat.validation_summary?.medae_skill_L9, 4)}
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-slate-900 text-right">
                    {fmtSigned(ureaWheat.validation_summary?.cw_t_L9, 3)} (p={ureaWheat.validation_summary?.p_pool_cw_L9 ?? '—'})
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-slate-900 text-right">
                    {fmtSigned(ureaWheat.validation_summary?.dm_t_L9, 3)} (p={ureaWheat.validation_summary?.p_pool_dm_L9 ?? '—'})
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-slate-600 text-right">
                    {fmtSigned(ureaForecastL9?.baseline_seasonal_ar_mom?.pct_change, 2, '%')} (P↑{' '}
                    {fmtPct(ureaForecastL9?.baseline_seasonal_ar_mom?.prob_up, 1)})
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono font-bold tabular-nums text-blue-900 text-right">
                    {fmtSigned(ureaForecastL9?.causal_linear_forecast?.pct_change, 2, '%')} (P↑{' '}
                    {fmtPct(ureaForecastL9?.causal_linear_forecast?.prob_up, 1)})
                  </td>
                  <td dir="ltr" className="py-3 pr-3 font-mono tabular-nums text-slate-800 text-right">
                    Med {fmtSigned(ureaForecastL9?.empirical_analog_band?.median_pct, 2, '%')} · IQR [
                    {fmtSigned(ureaForecastL9?.empirical_analog_band?.iqr_p25_pct, 1, '%')} ..{' '}
                    {fmtSigned(ureaForecastL9?.empirical_analog_band?.iqr_p75_pct, 1, '%')}]
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
            <DecadeStrip label="أداء العقود الـ 4 (L=6)" decades={ureaWheat.validation_summary?.decades_L6} />
            <DecadeStrip label="أداء العقود الـ 4 (L=9)" decades={ureaWheat.validation_summary?.decades_L9} />
          </div>
        </section>
      )}

      {/* WATCHLIST & BLOCKED BRIDGES (Pool G Watchlist + Pool W 0/518) */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="border-b border-slate-200 pb-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-amber-700">قائمة المراقبة والحجب التشغيلي</span>
            <span aria-hidden="true">·</span>
            <span dir="ltr" className="font-mono">
              Pool W ({poolWNull?.bridges_count ?? '—'} bridges / {fmtInt(poolWNull?.cells_count)} cells): Null95 CW={poolWNull?.all_null_p95_cw_t ?? '—'} · Passed={poolWNull?.passed_pool_structural_count ?? '—'}/{poolWNull?.bridges_count ?? '—'}
            </span>
          </div>
          <h2 className="mt-1 text-lg font-bold text-slate-900">
            1.3 الجسور المعلقة في قائمة المراقبة والمجمّعات المرفوضة (صفر توقعات تشغيلية)
          </h2>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 pl-3 font-semibold">المسار المرشح</th>
                <th className="py-2.5 px-3 font-semibold">القرار</th>
                <th className="py-2.5 px-3 font-semibold">العينة / الأفق</th>
                <th className="py-2.5 px-3 font-semibold">OOS / MedAE Skill</th>
                <th className="py-2.5 px-3 font-semibold">CW / DM NW HAC</th>
                <th className="py-2.5 pr-3 font-semibold">سبب الحجب المعتمد</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {watchlist.map((w) => (
                <tr key={`${w.bridge_id}-${w.lag}`} className="align-top hover:bg-slate-50/60">
                  <td dir="ltr" className="py-3 pl-3 font-mono font-semibold text-slate-900 text-right">
                    {w.bridge_id}
                  </td>
                  <td className="py-3 px-3 font-semibold text-amber-700 whitespace-nowrap">
                    {w.status === 'WATCHLIST_NEGATIVE_MEDAE_AND_DM'
                      ? 'مجمّد (فشل MedAE + DM)'
                      : 'محجوب (فشل Pool MaxStat)'}
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-slate-600 text-right">
                    L={w.lag} · n={w.n_oos}
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-right">
                    <span className={w.oos_skill >= 0 ? 'text-slate-900' : 'text-red-700'}>
                      {fmtSigned(w.oos_skill, 4)}
                    </span>{' '}
                    /{' '}
                    <span className={w.medae_skill >= 0 ? 'text-slate-900' : 'text-red-700 font-semibold'}>
                      {fmtSigned(w.medae_skill, 4)}
                    </span>
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-slate-800 text-right">
                    CW {w.cw_nw_hac_tstat.toFixed(2)} / DM {w.dm_nw_hac_tstat.toFixed(2)}
                  </td>
                  <td dir="ltr" className="py-3 pr-3 text-slate-600 text-right">
                    {w.failure_reason}
                  </td>
                </tr>
              ))}
              {rejectedPools.map((rp) => (
                <tr key={rp.pool_id} className="align-top bg-red-50/30 hover:bg-red-50/50">
                  <td dir="ltr" className="py-3 pl-3 font-mono font-semibold text-slate-900 text-right">
                    {rp.pool_id}
                  </td>
                  <td className="py-3 px-3 font-semibold text-red-700 whitespace-nowrap">
                    {rp.status}
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-slate-600 text-right">
                    {rp.bridges_evaluated
                      ? `${rp.bridges_evaluated} bridges / ${rp.cells_evaluated} cells`
                      : rp.non_overlap ?? 'L=6'}
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-red-700 text-right">
                    {rp.oos_skill_usdprice !== undefined
                      ? `${fmtSigned(rp.oos_skill_usdprice, 4)} USD / ${fmtSigned(rp.oos_skill_JOD, 4)} JOD`
                      : rp.passed_pool_structural !== undefined
                        ? `0/${rp.bridges_evaluated} passed`
                        : '—'}
                  </td>
                  <td dir="ltr" className="py-3 px-3 font-mono tabular-nums text-slate-700 text-right">
                    {rp.cw_nw_hac_tstat !== undefined
                      ? `CW ${rp.cw_nw_hac_tstat.toFixed(3)} (p=${rp.p_pool_cw})`
                      : rp.all_null_p95_cw_t !== undefined
                        ? `Null95 CW=${rp.all_null_p95_cw_t}`
                        : '—'}
                  </td>
                  <td dir="ltr" className="py-3 pr-3 text-slate-600 text-right">
                    {rp.note}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* LAYER 2 + LAYER 3 SIDE-BY-SIDE (2-Column Balanced Split, items-stretch) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-stretch">
        {/* Layer 2: CHAOS-Reverse-Miner */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6">
          <div>
            <div className="border-b border-slate-200 pb-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>CHAOS-Reverse-Miner</span>
                <span aria-hidden="true">·</span>
                <span dir="ltr" className="font-mono">
                  v1.1 as_of {breadth?.live?.as_of ?? '—'}
                </span>
                <span aria-hidden="true">·</span>
                <span dir="ltr" className="font-mono">
                  C6 as_of {radar?.live?.as_of ?? '—'}
                </span>
              </div>
              <h2 className="mt-1 text-lg font-bold text-slate-900">
                2. الرادار المالي السريع ومراقبة العدوى النظامية
              </h2>
            </div>

            <div className="mt-4 divide-y divide-slate-100 text-xs">
              <div className="pb-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">محرك الاتساع الحي v1.1 (FRED + Yahoo)</span>
                  <span className="font-mono font-bold text-blue-900 tabular-nums">
                    {rmLive?.latest?.date ?? '—'}: {rmLive?.latest?.state ?? '—'} ({rmLive?.latest?.breadth ?? '—'}/8) · Anchor {breadth?.live?.as_of ?? '—'}: {breadth?.live?.state ?? '—'}
                  </span>
                </div>
                <p className="text-slate-600">
                  عتبة الإنذار: {breadth?.live?.breadth_required_for_alarm ?? '—'}/8 طبقات · النشط الآن ({rmLive?.latest?.date ?? '—'}):{' '}
                  <span dir="ltr" className="font-mono font-semibold text-slate-900">
                    {(rmLive?.latest?.stressed_layers ?? []).join(', ') || 'none'}
                  </span>{' '}
                  · العزل القياسي:{' '}
                  <span dir="ltr" className="font-mono text-slate-700">
                    BAA10Y != BAMLH0A0HYM2 · ^GSPC != SP500 · ICSA +4d
                  </span>
                </p>
                {/* 8-week breadth trajectory strip */}
                <div className="pt-1">
                  <div className="mb-1.5 text-[11px] text-slate-500">تسلسل آخر 8 أسابيع (حد الإنذار = {breadth?.live?.breadth_required_for_alarm ?? '—'}):</div>
                  <div className="grid grid-cols-8 gap-1.5 text-center font-mono tabular-nums">
                    {(breadth?.live?.last_8_weeks_breadth ?? []).length > 0 ? (
                      (breadth?.live?.last_8_weeks_breadth ?? []).map((val, idx) => (
                        <div
                          key={idx}
                          className={`rounded border py-1.5 ${
                            val >= 3
                              ? 'border-amber-300 bg-amber-50 text-amber-900 font-bold'
                              : val > 0
                                ? 'border-slate-200 bg-slate-50 text-slate-800'
                                : 'border-slate-100 bg-white text-slate-400'
                          }`}
                        >
                          {val}
                        </div>
                      ))
                    ) : (
                      <div className="col-span-8 rounded border border-slate-100 py-1.5 text-slate-400">
                        بيانات آخر 8 أسابيع غير متوفرة حالياً
                      </div>
                    )}
                  </div>
                </div>
                <div className="pt-1 text-slate-600 tabular-nums">
                  التحقق التاريخي ({breadth?.evaluation?.years ?? '—'} سنة):{' '}
                  <strong className="font-mono text-emerald-700">
                    {breadth?.evaluation?.catches ?? '—'}/{breadth?.evaluation?.anchors_total ?? '—'}
                  </strong>{' '}
                  ({breadth?.evaluation?.early_catches ?? '—'} مبكرة) · إنذارات كاذبة:{' '}
                  <strong className="font-mono text-slate-900">
                    {breadth?.evaluation?.false_alarms ?? '—'} ({breadth?.evaluation?.false_alarms_per_year ?? '—'}/سنة)
                  </strong>{' '}
                  · الحكم: <strong className="text-emerald-700">{breadth?.evaluation?.verdict ?? '—'}</strong>
                </div>
              </div>

              <div className="py-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">الرادار الهرمي C6 (Hierarchical Radar)</span>
                  <span className="font-mono font-bold text-slate-800">
                    {radar?.live?.state ?? '—'}
                  </span>
                </div>
                <div className="text-slate-600 tabular-nums">
                  FAST_SHOCK:{' '}
                  <span className="font-mono">
                    {radar?.live?.fast_shock !== undefined ? String(radar.live.fast_shock) : '—'}
                  </span>{' '}
                  · MACRO_CRISIS:{' '}
                  <span className="font-mono">
                    {radar?.live?.macro_crisis !== undefined ? String(radar.live.macro_crisis) : '—'}
                  </span>
                </div>
                <div className="text-slate-600 tabular-nums">
                  الالتقاط المجمّع (1998–2026):{' '}
                  <strong className="font-mono text-slate-900">
                    {radar?.combined?.evaluation?.catch_count ?? '—'}/9
                  </strong>{' '}
                  · متوسط السبق: <strong className="font-mono text-slate-900">{radar?.combined?.evaluation?.mean_lead_days ?? '—'} يوماً</strong> · النوبات:{' '}
                  <span className="font-mono">{radar?.combined?.evaluation?.episodes ?? '—'} ({radar?.combined?.evaluation?.episodes_per_year ?? '—'}/سنة)</span>
                </div>
              </div>

              <div className="pt-4 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">الموجّه المركّب v3.0 (Composite Router)</span>
                  <span className="font-mono text-slate-700 tabular-nums">
                    Combined: {router?.combined?.hits ?? '—'}/{router?.combined?.events_total ?? '—'} ({router?.combined?.false_alarms ?? '—'} FA)
                  </span>
                </div>
                <div className="text-slate-600 tabular-nums">
                  المتخصص الشهري: {router?.monthly_specialist?.routed_catches ?? '—'} التقاط /{' '}
                  {router?.monthly_specialist?.routed_false_alarms ?? '—'} FA · طبقة ترحيل C4:{' '}
                  <span dir="ltr" className="font-mono">ICSA:+1 (1/1) · WCOILBRENTEU:+1 (1/1)</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Layer 3: Obama-juncture v2/v3 */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6">
          <div>
            <div className="border-b border-slate-200 pb-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>Obama-juncture</span>
                <span aria-hidden="true">·</span>
                <span dir="ltr" className="font-mono font-semibold text-emerald-700">
                  {data.layer3Institutional.independenceAudit?.status ?? '—'}
                </span>
                <span aria-hidden="true">·</span>
                <span dir="ltr" className="font-mono">
                  forced_commodity_coupling={data.layer3Institutional.independenceAudit?.forced_commodity_coupling !== undefined ? String(data.layer3Institutional.independenceAudit.forced_commodity_coupling) : '—'}
                </span>
              </div>
              <h2 className="mt-1 text-lg font-bold text-slate-900">
                3. كاشف التحوّل والانقطاع المؤسسي (Institutional Abandonment v2/v3)
              </h2>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 border-b border-slate-100 pb-3 sm:grid-cols-4">
                <div>
                  <div className="text-slate-500">وثائق v2 الكلية</div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                    {fmtInt(obamaV2?.presidential_documents)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">كشف الاختبار البارد v2</div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-emerald-700 tabular-nums">
                    {obamaV2?.cold_test_detected ?? '—'}/{obamaV2?.cold_test_anchor_count ?? '—'} ({fmtPct(obamaV2?.cold_test_hit_rate, 1)})
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">مدونة DCPD v3</div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                    {fmtInt(obamaV3?.corpus_rows, '', ' صفاً')}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">إنذارات بعد الإغلاق</div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-emerald-700 tabular-nums">
                    {obamaV2?.zero_event_quiet_false_alerts ?? '—'} (ISS-02/05/06)
                  </div>
                </div>
              </div>

              <div className="text-slate-600 tabular-nums">
                معاملات v3 المجمّدة:{' '}
                <span dir="ltr" className="font-mono text-slate-900">
                  S_min={obamaV3?.frozen_parameters?.s_min ?? '—'} · theta_drop={obamaV3?.frozen_parameters?.theta_drop ?? '—'} · theta_rebound={obamaV3?.frozen_parameters?.theta_rebound ?? '—'}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-right text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pl-2 font-semibold">القضية</th>
                      <th className="py-2 px-2 font-semibold">التقسيم</th>
                      <th className="py-2 px-2 font-semibold">S0 الأساس</th>
                      <th className="py-2 px-2 font-semibold">أرباع التخلّي</th>
                      <th className="py-2 pr-2 font-semibold">ربع الإغلاق</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {obamaIssues.map((row) => (
                      <tr key={row.issue} className="hover:bg-slate-50/50">
                        <td dir="ltr" className="py-2 pl-2 font-mono font-semibold text-slate-900 text-right">
                          {row.issue}
                        </td>
                        <td dir="ltr" className="py-2 px-2 font-mono text-slate-600 text-right">
                          {row.split}
                        </td>
                        <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-slate-700 text-right">
                          {row.baselineS0.toFixed(6)}
                        </td>
                        <td dir="ltr" className="py-2 px-2 font-mono text-slate-800 text-right">
                          {row.onsetQuarters}
                        </td>
                        <td dir="ltr" className="py-2 pr-2 font-mono text-slate-600 text-right">
                          {row.resolutionQuarter}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* SECTION 4: NASA POWER PHYSICAL WITNESS + POLICY & NEWS (FEDERAL REGISTER & GDELT) */}
      {(nasaWitness || pnr) && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="border-b border-slate-200 pb-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>NASA POWER + Federal Register + GDELT DOC 2.0</span>
              <span aria-hidden="true">·</span>
              <span dir="ltr" className="font-mono">is_imputed=false</span>
            </div>
            <h2 className="mt-1 text-lg font-bold text-slate-900">
              4. الشاهد الفيزيائي NASA POWER ووحدة السياسات والأخبار (Federal Register & GDELT)
            </h2>
          </div>

          {nasaWitness && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 text-xs space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-slate-900">
                  الشاهد الفيزيائي لحزام النخيل ({nasaWitness.role ?? 'PHYSICAL_WITNESS_ONLY'})
                </strong>
                <span dir="ltr" className="font-mono font-semibold text-blue-900">
                  in_ols_equation = {String(nasaWitness.in_ols_equation ?? false)}
                </span>
              </div>
              <div className="text-slate-700 tabular-nums">
                المحطات الثلاث السليمة:{' '}
                <span dir="ltr" className="font-mono">{(nasaWitness.stations_included ?? []).join(', ')}</span> · المستبعدة:{' '}
                <span dir="ltr" className="font-mono text-amber-800">{nasaWitness.station_excluded_artifact}</span>
              </div>
              <div className="text-slate-700 font-mono tabular-nums" dir="ltr">
                Monthly ({nasaWitness.monthly_clean_belt_latest?.reference_period ?? '—'}): precip={nasaWitness.monthly_clean_belt_latest?.precip_mm_day ?? '—'} mm/d · tmax={nasaWitness.monthly_clean_belt_latest?.tmax_C ?? '—'}°C · temp_z={fmtSigned(nasaWitness.monthly_clean_belt_latest?.temp_z, 3)} | Daily ({nasaWitness.daily_recent_10d?.window ?? '—'}): precip={nasaWitness.daily_recent_10d?.mean_precip_mm_day ?? '—'} mm/d
              </div>
            </div>
          )}

          {pnr && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-3 text-xs">
                <div className="border-b border-slate-100 pb-2">
                  <div className="font-bold text-slate-900">
                    Federal Register (1994–2026) — {pnr.federal_register?.verdict ?? '—'}
                  </div>
                  <div className="mt-1 text-slate-600 tabular-nums">
                    PRORULE=<span className="font-mono font-semibold">{pnr.federal_register?.metadata?.counts?.Telegraphed_Proposed_PRORULE ?? '—'}</span> · Immediate=<span className="font-mono font-semibold">{pnr.federal_register?.metadata?.counts?.Immediate_Action_Total ?? '—'}</span> · Residual RULE=<span className="font-mono font-semibold">{pnr.federal_register?.metadata?.counts?.Unmatched_Final_Residual_RULE ?? '—'}</span>
                  </div>
                  <div className="mt-1 text-amber-800 tabular-nums">
                    توثيق <span dir="ltr" className="font-mono">effective_on = null / unknown</span> دون استنتاج:{' '}
                    <strong className="font-mono">
                      {pnr.federal_register?.metadata?.counts?.effective_on_null_total ?? '—'} / {pnr.federal_register?.metadata?.counts?.inspected_docs_total ?? '—'}
                    </strong>{' '}
                    وثيقة (عدم تصنيف PRESDOCU كمفاجأة بالنوع فقط)
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-right">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-1.5 pl-2">الفوج / الهدف</th>
                        <th className="py-1.5 px-2">L</th>
                        <th className="py-1.5 px-2">OOS Skill</th>
                        <th className="py-1.5 px-2">CW t (p)</th>
                        <th className="py-1.5 pr-2">الحكم</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(pnr.federal_register?.evaluations ?? []).slice(0, 6).map((row, i) => (
                        <tr key={i} className="hover:bg-slate-50/50">
                          <td dir="ltr" className="py-1.5 pl-2 font-mono text-right text-slate-800">
                            {row.cohort} · {row.target} ({row.window === 'post2015_biofuel_regime' ? 'post15' : 'full'})
                          </td>
                          <td dir="ltr" className="py-1.5 px-2 font-mono text-right">{row.lag_months}</td>
                          <td dir="ltr" className="py-1.5 px-2 font-mono text-red-700 tabular-nums text-right">
                            {fmtSigned(row.oos_skill, 4)}
                          </td>
                          <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                            {fmtSigned(row.cw_nw_hac_t, 2)} ({row.cw_p_value.toFixed(3)})
                          </td>
                          <td className="py-1.5 pr-2 font-semibold text-red-700">{row.classification}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-3 text-xs">
                <div className="border-b border-slate-100 pb-2">
                  <div className="font-bold text-slate-900">
                    GDELT DOC 2.0 — {pnr.gdelt?.verdict ?? '—'}
                  </div>
                  <div className="mt-1 text-slate-600 tabular-nums">
                    شهري سببي (Palm_oil, Wheat_US_HRW, Urea, Maize · صفر تفتيت شهري لأسعار أسبوعية) · أسبوعي FRED موسوم{' '}
                    <span dir="ltr" className="font-mono font-semibold text-blue-900">
                      {pnr.gdelt?.weekly_fred_metadata?.cadence_origin ?? '—'} (wef+avg)
                    </span>{' '}
                    · المفقود غير المستكمل: <span className="font-mono">{pnr.gdelt?.missing_gdelt_weeks_logged_non_imputed ?? '—'}/{pnr.gdelt?.total_target_fridays_2017_2026 ?? '—'}</span>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-right">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-1.5 pl-2">السلسلة / الرتبة</th>
                        <th className="py-1.5 px-2">الأفق</th>
                        <th className="py-1.5 px-2">OOS Skill</th>
                        <th className="py-1.5 px-2">CW p / DM p</th>
                        <th className="py-1.5 pr-2">الحكم</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(pnr.gdelt?.monthly_wb_evaluations ?? [])
                        .filter((m) => m.lag_months === 1)
                        .map((m) => (
                          <tr key={`${m.target}-${m.lag_months}`} className="hover:bg-slate-50/50">
                            <td dir="ltr" className="py-1.5 pl-2 font-mono text-right text-slate-800">
                              {m.target} (Monthly Exhaustion)
                            </td>
                            <td dir="ltr" className="py-1.5 px-2 font-mono text-right">L={m.lag_months}m</td>
                            <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                              {fmtSigned(m.exhaustion_reversal?.oos_skill, 4)}
                            </td>
                            <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                              {m.exhaustion_reversal?.cw_p_value?.toFixed(3) ?? '—'} / {m.exhaustion_reversal?.dm_p_value?.toFixed(3) ?? '—'}
                            </td>
                            <td className="py-1.5 pr-2 font-semibold text-red-700">
                              {m.exhaustion_reversal?.classification ?? '—'}
                            </td>
                          </tr>
                        ))}
                      {(pnr.gdelt?.native_weekly_fred_evaluations ?? [])
                        .filter((w) => w.lead_weeks === 2 && w.fred_target !== 'breadth')
                        .map((w) => (
                          <tr key={`${w.fred_target}-${w.lead_weeks}`} className="bg-slate-50/40">
                            <td dir="ltr" className="py-1.5 pl-2 font-mono text-right text-slate-800">
                              {w.fred_target} ({w.cadence_origin})
                            </td>
                            <td dir="ltr" className="py-1.5 px-2 font-mono text-right">{w.lead_weeks}w</td>
                            <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                              {fmtSigned(w.oos_skill, 5)}
                            </td>
                            <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                              {w.cw_p_value.toFixed(3)} / {w.dm_p_value.toFixed(3)}
                            </td>
                            <td className="py-1.5 pr-2 font-semibold text-red-700">{w.classification}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* SECTION 5: CLSD-01 CROSS-LAYER MODES A/B/C/D + MAIZE WATCHLIST */}
      {clsd && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="flex flex-col gap-2 border-b border-slate-200 pb-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span dir="ltr" className="font-mono font-semibold text-blue-900">CLSD-01</span>
                <span aria-hidden="true">·</span>
                <span>توزيع المخاطر الشرطي Mode C (متوسط فيزيائي × ذيول D1 المعتمدة تشغيلياً بعد EXP1/EXP4)</span>
              </div>
              <h2 className="mt-1 text-lg font-bold text-slate-900">
                5. مصفوفة الاقتران العابر للطبقات CLSD-01 (أوضاع A / B / C / D بما فيها Maize)
              </h2>
            </div>
            <div dir="ltr" className="font-mono text-xs text-red-700 font-semibold">
              D3 Gate C6/v1.1: {clsd.ablation_D3_c6_and_v11_layer1_intersection?.v11_crisis_anchors_caught_standalone ?? '—'} →{' '}
              {clsd.ablation_D3_c6_and_v11_layer1_intersection?.v11_crisis_anchors_caught_if_intersected ?? '—'} (Killed)
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pl-3 font-semibold">الجسر والأفق</th>
                  <th className="py-2 px-3 font-semibold">Mode A (نقطي OOS / MedAE · CW/DM p)</th>
                  <th className="py-2 px-3 font-semibold">Mode B (تقاطع ساذج: احتفاظ / OOS)</th>
                  <th className="py-2 px-3 font-semibold">Mode C (Pinball / ΔP10 إجهاد-هدوء)</th>
                  <th className="py-2 px-3 font-semibold">D1 / D2 Pinball</th>
                  <th className="py-2 pr-3 font-semibold">الحكم الصريح</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(clsd.evaluations ?? []).map((ev) => {
                  const mc = ev.mode_C_conditional_distribution;
                  const verdictTone =
                    mc?.classification === 'Approved'
                      ? 'text-emerald-700'
                      : mc?.classification === 'Watchlist'
                        ? 'text-amber-700'
                        : 'text-red-700';
                  return (
                    <tr key={`${ev.pair}-${ev.lag_months}`} className="align-top hover:bg-slate-50/60">
                      <td dir="ltr" className="py-2.5 pl-3 font-mono text-right">
                        <div className="font-semibold text-slate-900">{ev.pair}</div>
                        <div className="text-[11px] text-slate-500">
                          L={ev.lag_months} · n={ev.n_common_oos} ({ev.common_oos_span})
                        </div>
                      </td>
                      <td dir="ltr" className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700">
                        <div>
                          {fmtSigned(ev.mode_A_standalone_point?.oos_skill, 4)} / {fmtSigned(ev.mode_A_standalone_point?.medae_skill, 4)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          p={ev.mode_A_standalone_point?.cw_p_value?.toFixed(3)} / {ev.mode_A_standalone_point?.dm_p_value?.toFixed(3)}
                        </div>
                      </td>
                      <td dir="ltr" className="py-2.5 px-3 font-mono tabular-nums text-right text-red-700">
                        <div>
                          {ev.mode_B_naive_intersection?.signal_retention_pct?.toFixed(1)}% · {fmtSigned(ev.mode_B_naive_intersection?.oos_skill, 4)}
                        </div>
                        <div className="text-[11px]">[Killed]</div>
                      </td>
                      <td dir="ltr" className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-900">
                        <div>
                          {mc?.mean_pinball_loss?.toFixed(5)} · ΔP10 {fmtSigned(mc?.delta_p10_stress_vs_calm_pp, 2, 'pp')}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          vs D2: {fmtSigned(mc?.pinball_skill_vs_D2_no_physical_mean, 4)} ({mc?.stress_vs_calm_width_ratio}x width)
                        </div>
                      </td>
                      <td dir="ltr" className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-600">
                        {ev.mode_D_ablations?.D1_remove_v11_tail_conditioning?.mean_pinball_loss?.toFixed(5)} /{' '}
                        {ev.mode_D_ablations?.D2_remove_physical_mean_shift?.mean_pinball_loss?.toFixed(5)}
                      </td>
                      <td className={`py-2.5 pr-3 font-semibold whitespace-nowrap ${verdictTone}`}>
                        {mc?.classification ?? ev.target_tier}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* SECTION 6: TARGETED DIAGNOSTIC EXPERIMENTS (EXP1..EXP4) */}
      {(exp1 || exp2 || exp3 || exp4) && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span dir="ltr" className="font-mono font-semibold text-blue-900">
                  EXP1..EXP4 DIAGNOSTICS
                </span>
                <span aria-hidden="true">·</span>
                <span dir="ltr" className="font-mono">
                  causal &lt;= t_D - 1 · is_imputed=false · 0 OOS tuning
                </span>
              </div>
              <h2 className="mt-1 text-lg font-bold text-slate-900">
                6. التجارب التشخيصية المستهدفة (Mode C النخيل والقمح + صدمات السياسة + معيار Co-Fracture)
              </h2>
            </div>

            {(exp1 || exp4) && (
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs shrink-0">
                {(['L6', 'L9'] as const).map((hz) => (
                  <button
                    key={hz}
                    type="button"
                    onClick={() => setDiagHorizon(hz)}
                    className={`rounded-md px-3 py-1.5 font-mono font-semibold cursor-pointer transition-colors ${
                      diagHorizon === hz
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {hz}
                  </button>
                ))}
              </div>
            )}
          </div>

          {exp1 && (() => {
            const hzData = exp1.horizons?.[diagHorizon];
            const modelOrder = ['Mode_A', 'D1', 'D2', 'C1', 'C2', 'C3'] as const;
            const recs = exp1.recommendations ?? {};
            return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-bold text-slate-900">
                    التجربة 1 — مقارنة إصلاح Mode C لـ <span dir="ltr" className="font-mono">Palm_oil</span> ({diagHorizon}: {hzData?.eval_span ?? hzData?.span ?? '—'}, n={hzData?.n_eval ?? 0}/{hzData?.n_common_full ?? 0}, stress={hzData?.stress_eval_months ?? hzData?.stress_months ?? 0})
                  </div>
                  <div dir="ltr" className="font-mono text-slate-600 tabular-nums">
                    C1 shrink={(hzData?.c1_avg_shrinkage_when_active_stress ?? hzData?.c1_avg_shrinkage_in_stress)?.toFixed(4) ?? '—'} · C2 kappa={hzData?.c2_avg_kappa_in_stress?.toFixed(4) ?? '—'}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[860px] border-collapse text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pl-3 font-semibold">النموذج</th>
                        <th className="py-2 px-2 font-semibold">OOS Skill</th>
                        <th className="py-2 px-2 font-semibold">MedAE</th>
                        <th className="py-2 px-2 font-semibold">RMSE</th>
                        <th className="py-2 px-2 font-semibold">P10 (%)</th>
                        <th className="py-2 px-2 font-semibold">Pinball (vs D1 / D2)</th>
                        <th className="py-2 px-2 font-semibold">التغطية 80% (Stress)</th>
                        <th className="py-2 pr-2 font-semibold">Point CW/DM p</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {modelOrder.map((mKey) => {
                        const m = hzData?.models?.[mKey];
                        if (!m) return null;
                        const highlight = mKey === 'C2' ? 'bg-amber-50/40' : '';
                        return (
                          <tr key={mKey} className={`hover:bg-slate-50/60 ${highlight}`}>
                            <td dir="ltr" className="py-2 pl-3 font-mono font-semibold text-slate-900 text-right">
                              {mKey}
                            </td>
                            <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                              {fmtSigned(m.oos_skill_eval_sample, 5)}
                            </td>
                            <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                              {fmtSigned(m.medae_skill, 5)}
                            </td>
                            <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                              {m.rmse?.toFixed(5) ?? '—'}
                            </td>
                            <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                              {m.mean_p10_pct !== undefined ? `${m.mean_p10_pct.toFixed(2)}%` : '—'}
                            </td>
                            <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                              {m.pinball_loss?.toFixed(5)} ({fmtSigned(m.pinball_skill_vs_D1, 4)} / {fmtSigned(m.pinball_skill_vs_D2, 4)})
                            </td>
                            <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                              {m.interval_coverage_80?.toFixed(3)} ({m.interval_coverage_80_stress?.toFixed(3)})
                            </td>
                            <td dir="ltr" className="py-2 pr-2 font-mono tabular-nums text-right text-slate-600">
                              {m.cw_p_value?.toFixed(4)} / {m.dm_p_value?.toFixed(4)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3 text-xs">
                  {(['C1', 'C2', 'C3'] as const).map((k) => {
                    const rec = recs[k];
                    const verdict = rec?.recommendation ?? 'REJECT';
                    const tone =
                      verdict === 'WATCHLIST'
                        ? 'text-amber-700 border-amber-200 bg-amber-50/40'
                        : 'text-red-700 border-red-200 bg-red-50/30';
                    return (
                      <div key={k} className={`rounded-lg border p-3 ${tone}`}>
                        <div className="flex items-center justify-between font-mono font-bold">
                          <span>{rec?.component ?? k}</span>
                          <span>{verdict}</span>
                        </div>
                        <div dir="ltr" className="mt-1 font-mono text-[11px] text-slate-700">
                          {k === 'C1'
                            ? `ΔOOS L6=${fmtSigned(rec?.l6_delta_oos, 5)} · L9=${fmtSigned(rec?.l9_delta_oos, 5)}`
                            : `Pinball vs D1: L6=${fmtSigned(rec?.l6_pinball_vs_D1, 4)} · L9=${fmtSigned(rec?.l9_pinball_vs_D1, 4)}`}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {exp2 && (
            <div className="space-y-4 border-t border-slate-200 pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="font-bold text-slate-900">
                  التجربة 2 — حجم الصدمة والتقلب المستقبلي (<span dir="ltr" className="font-mono">|log return| &amp; forward_realized_vol</span>) · <span className="text-red-700">0 PROMOTE</span>
                </div>
                <div className="text-slate-600">
                  مقارنة بخط أساس <span dir="ltr" className="font-mono">Trailing/Seasonal Volatility AR &lt;= t_D - 1</span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                {Object.entries(exp2.summary_recommendations ?? {}).map(([key, item]) => {
                  const rec = item.recommendation ?? 'REJECT';
                  const tone =
                    rec === 'WATCHLIST'
                      ? 'border-amber-200 bg-amber-50/40 text-amber-800'
                      : 'border-slate-200 bg-slate-50/60 text-red-700';
                  return (
                    <div key={key} className={`rounded-lg border px-3 py-2 flex items-center justify-between gap-2 ${tone}`}>
                      <span dir="ltr" className="font-mono text-[11px] text-slate-800">{key}</span>
                      <span dir="ltr" className="font-mono font-bold whitespace-nowrap">
                        {rec} ({item.promoted_count ?? 0}/{item.total_evals ?? 0})
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 text-xs">
                <div className="overflow-x-auto">
                  <div className="mb-2 font-semibold text-slate-800">أعلى نتائج Federal Register (حجم الصدمة / التقلب)</div>
                  <table className="w-full border-collapse text-right">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-1.5 pl-2">الفوج والهدف</th>
                        <th className="py-1.5 px-2">n (أحداث)</th>
                        <th className="py-1.5 px-2">OOS / MedAE</th>
                        <th className="py-1.5 px-2">CW p / DM p</th>
                        <th className="py-1.5 pr-2">الحكم</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(exp2.federal_register?.evaluations ?? [])
                        .slice()
                        .sort((a, b) => b.oos_skill - a.oos_skill)
                        .slice(0, 5)
                        .map((r, i) => (
                          <tr key={i} className="hover:bg-slate-50/50">
                            <td dir="ltr" className="py-1.5 pl-2 font-mono text-right text-slate-800">
                              {r.cohort} · {r.target} L{r.lag_months} ({r.target_kind === 'forward_realized_vol' ? 'RV' : '|r|'})
                            </td>
                            <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                              {r.n_oos} ({r.n_active_events})
                            </td>
                            <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                              {fmtSigned(r.oos_skill, 5)} / {fmtSigned(r.medae_skill, 4)}
                            </td>
                            <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                              {r.cw_p_value.toFixed(4)} / {r.dm_p_value.toFixed(4)}
                            </td>
                            <td className={`py-1.5 pr-2 font-semibold ${r.recommendation === 'WATCHLIST' ? 'text-amber-700' : 'text-red-700'}`}>
                              {r.recommendation}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>

                <div className="overflow-x-auto">
                  <div className="mb-2 font-semibold text-slate-800">أعلى نتائج GDELT (الشهري والأسبوعي source_derived_weekly)</div>
                  <table className="w-full border-collapse text-right">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-1.5 pl-2">النطاق والهدف</th>
                        <th className="py-1.5 px-2">n (أحداث)</th>
                        <th className="py-1.5 px-2">OOS / MedAE</th>
                        <th className="py-1.5 px-2">CW p / DM p</th>
                        <th className="py-1.5 pr-2">الحكم</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(exp2.gdelt?.monthly_evaluations ?? [])
                        .slice()
                        .sort((a, b) => (b.exhaustion_reversal?.oos_skill ?? -9) - (a.exhaustion_reversal?.oos_skill ?? -9))
                        .slice(0, 3)
                        .map((m, i) => (
                          <tr key={`gm-${i}`} className="hover:bg-slate-50/50">
                            <td dir="ltr" className="py-1.5 pl-2 font-mono text-right text-slate-800">
                              Monthly · {m.target} L{m.lag_months} ({m.target_kind === 'forward_realized_vol' ? 'RV' : '|r|'})
                            </td>
                            <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                              {m.exhaustion_reversal?.n_oos ?? 0} ({m.exhaustion_reversal?.n_active_events ?? 0})
                            </td>
                            <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                              {fmtSigned(m.exhaustion_reversal?.oos_skill, 5)} / {fmtSigned(m.exhaustion_reversal?.medae_skill, 4)}
                            </td>
                            <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                              {m.exhaustion_reversal?.cw_p_value?.toFixed(4)} / {m.exhaustion_reversal?.dm_p_value?.toFixed(4)}
                            </td>
                            <td className={`py-1.5 pr-2 font-semibold ${m.exhaustion_reversal?.recommendation === 'WATCHLIST' ? 'text-amber-700' : 'text-red-700'}`}>
                              {m.exhaustion_reversal?.recommendation ?? 'REJECT'}
                            </td>
                          </tr>
                        ))}
                      {(exp2.gdelt?.weekly_evaluations ?? [])
                        .slice()
                        .sort((a, b) => b.oos_skill - a.oos_skill)
                        .slice(0, 2)
                        .map((w, i) => (
                          <tr key={`gw-${i}`} className="bg-slate-50/40">
                            <td dir="ltr" className="py-1.5 pl-2 font-mono text-right text-slate-800">
                              Weekly ({w.cadence_origin ?? 'source_derived_weekly'}) · {w.target} {w.lead_weeks}w
                            </td>
                            <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                              {w.n_oos_weeks} ({w.n_active_events})
                            </td>
                            <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                              {fmtSigned(w.oos_skill, 5)} / {fmtSigned(w.medae_skill, 4)}
                            </td>
                            <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                              {w.cw_p_value.toFixed(4)} / {w.dm_p_value.toFixed(4)}
                            </td>
                            <td className={`py-1.5 pr-2 font-semibold ${w.recommendation === 'WATCHLIST' ? 'text-amber-700' : 'text-red-700'}`}>
                              {w.recommendation}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {exp3 && (
            <div className="space-y-4 border-t border-slate-200 pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="font-bold text-slate-900">
                  التجربة 3 — الاختبار السببي خارج العينة لكاشف <span dir="ltr" className="font-mono">Co-Fracture</span> مقابل{' '}
                  <span dir="ltr" className="font-mono">v1.1</span> وذيول <span dir="ltr" className="font-mono">CLSD-01</span> (2005–2026)
                </div>
                <div dir="ltr" className="font-mono font-semibold text-red-700">
                  QUARANTINED TELEMETRY · 0/4 Rules Promoted as Tail Gate
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[840px] border-collapse text-right text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pl-3 font-semibold">القاعدة</th>
                      <th className="py-2 px-2 font-semibold">الأيام النشطة</th>
                      <th className="py-2 px-2 font-semibold">النوبات / السنة</th>
                      <th className="py-2 px-2 font-semibold">التقاط الأزمات</th>
                      <th className="py-2 px-2 font-semibold">إنذار كاذب/سنة</th>
                      <th className="py-2 px-2 font-semibold">الدقة</th>
                      <th className="py-2 pr-2 font-semibold">حكم بوابة الذيل (Palm L6/L9 · Wheat)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(exp3.part_A_crisis_anchor_benchmark_post_2005 ?? []).map((row) => {
                      const gv = exp3.governance_verdicts?.[row.rule_id];
                      const isV11 = row.rule_id.startsWith('V11_');
                      const verdict = isV11
                        ? row.rule_id === 'V11_WATCH_OR_ALARM'
                          ? 'OPERATIONAL_TAIL_GATE'
                          : 'CANONICAL_BENCHMARK'
                        : gv?.verdict ?? '—';
                      const tone = isV11
                        ? 'text-emerald-700 font-semibold'
                        : verdict === 'WATCHLIST'
                          ? 'text-amber-700 font-semibold'
                          : 'text-red-700 font-semibold';
                      return (
                        <tr key={row.rule_id} className={row.rule_id === 'CF_LOCAL_TENSION' ? 'bg-red-50/30' : 'hover:bg-slate-50/50'}>
                          <td dir="ltr" className="py-2 pl-3 font-mono text-right">
                            <div className="font-semibold text-slate-900">{row.rule_id}</div>
                            <div className="text-[11px] text-slate-500">{row.label}</div>
                          </td>
                          <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                            {row.active_days_pct.toFixed(2)}% ({row.active_days}/{row.n_business_days})
                          </td>
                          <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                            {row.episodes_total} ({row.episodes_per_year.toFixed(2)}/yr)
                          </td>
                          <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                            {row.anchors_caught} ({row.early_catches} early)
                          </td>
                          <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                            {row.false_alarms_per_year.toFixed(3)} ({row.false_alarm_episodes})
                          </td>
                          <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                            {row.episode_precision_pct.toFixed(1)}%
                          </td>
                          <td dir="ltr" className={`py-2 pr-2 font-mono text-right ${tone}`}>
                            <div>{verdict}</div>
                            {gv && (
                              <div className="text-[11px] font-normal text-slate-600 tabular-nums">
                                Palm L6 {fmtSigned(gv.palm_L6_pinball_vs_D1, 5)} / L9 {fmtSigned(gv.palm_L9_pinball_vs_D1, 5)} · Wheat L6{' '}
                                {fmtSigned(gv.wheat_L6_pinball_vs_D1, 5)}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {exp3.policy_conclusion && (
                <p dir="ltr" className="font-mono text-[11px] text-slate-600">
                  {exp3.policy_conclusion}
                </p>
              )}
            </div>
          )}

          {exp4 && (() => {
            const hzWheat = exp4.horizons?.[diagHorizon];
            const modelOrder = ['Mode_A', 'D1', 'D2', 'C1', 'C2', 'C3'] as const;
            const recs = exp4.recommendations ?? {};
            return (
              <div className="space-y-4 border-t border-slate-200 pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-bold text-slate-900">
                    التجربة 4 — اختبار إصلاح Mode C لجسر <span dir="ltr" className="font-mono">Urea → Wheat_US_HRW</span> ({diagHorizon}:{' '}
                    {hzWheat?.eval_span ?? '—'}, n={hzWheat?.n_eval ?? 0}/{hzWheat?.n_common_full ?? 0},{' '}
                    <span className={hzWheat?.common_window_tier === 'Approved' ? 'text-emerald-700' : 'text-amber-700'}>
                      {hzWheat?.common_window_tier ?? '—'}
                    </span>
                    )
                  </div>
                  <div dir="ltr" className="font-mono text-slate-600 tabular-nums">
                    C1 shrink={hzWheat?.c1_avg_shrinkage_when_stress?.toFixed(4) ?? '—'} · C2 kappa={hzWheat?.c2_avg_kappa_in_stress?.toFixed(4) ?? '—'}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[840px] border-collapse text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pl-3 font-semibold">النموذج</th>
                        <th className="py-2 px-2 font-semibold">OOS Skill</th>
                        <th className="py-2 px-2 font-semibold">MedAE</th>
                        <th className="py-2 px-2 font-semibold">P10 (%)</th>
                        <th className="py-2 px-2 font-semibold">Pinball (vs D1 / D2)</th>
                        <th className="py-2 px-2 font-semibold">التغطية 80% (Stress)</th>
                        <th className="py-2 pr-2 font-semibold">Pinball DM vs D1 p</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {modelOrder.map((mKey) => {
                        const m = hzWheat?.models?.[mKey];
                        if (!m) return null;
                        const highlight = mKey === 'D1' ? 'bg-emerald-50/40' : '';
                        return (
                          <tr key={`exp4-${mKey}`} className={`hover:bg-slate-50/60 ${highlight}`}>
                            <td dir="ltr" className="py-2 pl-3 font-mono font-semibold text-slate-900 text-right">
                              {mKey}
                            </td>
                            <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                              {fmtSigned(m.oos_skill_eval_sample, 5)}
                            </td>
                            <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                              {fmtSigned(m.medae_skill, 5)}
                            </td>
                            <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                              {m.mean_p10_pct !== undefined ? `${m.mean_p10_pct.toFixed(2)}%` : '—'}
                            </td>
                            <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                              {m.pinball_loss?.toFixed(5)} ({fmtSigned(m.pinball_skill_vs_D1, 5)} / {fmtSigned(m.pinball_skill_vs_D2, 5)})
                            </td>
                            <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                              {m.interval_coverage_80?.toFixed(3)} ({m.interval_coverage_80_stress?.toFixed(3)})
                            </td>
                            <td dir="ltr" className="py-2 pr-2 font-mono tabular-nums text-right text-slate-600">
                              {m.pinball_dm_vs_D1_p?.toFixed(4) ?? '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3 text-xs">
                  {(['C1', 'C2', 'C3'] as const).map((k) => {
                    const rec = recs[k];
                    const verdict = rec?.recommendation ?? 'REJECT';
                    return (
                      <div key={`exp4-rec-${k}`} className="rounded-lg border border-red-200 bg-red-50/30 p-3 text-red-700">
                        <div className="flex items-center justify-between font-mono font-bold">
                          <span>{rec?.component ?? k}</span>
                          <span>{verdict}</span>
                        </div>
                        <div dir="ltr" className="mt-1 font-mono text-[11px] text-slate-700">
                          {k === 'C1'
                            ? `ΔOOS L6=${fmtSigned(rec?.l6_delta_oos, 5)} · L9=${fmtSigned(rec?.l9_delta_oos, 5)}`
                            : `Pinball vs D1: L6=${fmtSigned(rec?.l6_pinball_vs_D1, 5)} (p=${rec?.l6_pinball_dm_vs_D1_p?.toFixed(3) ?? '—'}) · L9=${fmtSigned(rec?.l9_pinball_vs_D1, 5)}`}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </section>
      )}

      {/* KILLED & EXCLUDED REGISTRY */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              سجل الشطب والكيانات المقتولة والمستبعدة ({data.killedRegistry.length} مساراً موثقاً)
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              الشفافية السلبية الكاملة: كل نموذج أو سلسلة أو جسر رُفض أو شُطب أثناء مراحل الفحص الثلاث (مطابق لملف{' '}
              <span dir="ltr" className="font-mono text-slate-800">01_deleted_and_killed_registry.csv</span>).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs">
            {(
              [
                {id: 'ALL', label: `الكل (${data.killedRegistry.length})`},
                {id: 'KILLED', label: 'KILLED'},
                {id: 'BLOCKED_WATCHLIST', label: 'WATCHLIST'},
                {id: 'EXCLUDED_REPLACED', label: 'EXCLUDED / REPLACED'},
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setKilledFilter(opt.id)}
                className={`rounded-md px-3 py-1.5 font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  killedFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[840px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 pl-3 font-semibold">المرجع</th>
                <th className="py-2.5 px-3 font-semibold">الطبقة</th>
                <th className="py-2.5 px-3 font-semibold">المسار / النموذج</th>
                <th className="py-2.5 px-3 font-semibold">التصرف</th>
                <th className="py-2.5 px-3 font-semibold">المؤشرات المرصودة</th>
                <th className="py-2.5 pr-3 font-semibold">سبب الشطب / الحجب</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredKilled.map((item) => {
                const statusColor =
                  item.disposition === 'KILLED'
                    ? 'text-red-700'
                    : item.disposition === 'BLOCKED_WATCHLIST'
                      ? 'text-amber-700'
                      : 'text-slate-700';
                return (
                  <tr key={item.id} className="align-top hover:bg-slate-50/60">
                    <td dir="ltr" className="py-3 pl-3 font-mono font-semibold text-slate-700 text-right">
                      {item.id}
                    </td>
                    <td className="py-3 px-3 text-slate-600 whitespace-nowrap">{item.layer}</td>
                    <td dir="ltr" className="py-3 px-3 font-mono font-semibold text-slate-900 text-right">
                      {item.candidate}
                    </td>
                    <td className={`py-3 px-3 font-mono font-semibold whitespace-nowrap ${statusColor}`}>
                      {item.disposition}
                    </td>
                    <td dir="ltr" className="py-3 px-3 font-mono text-slate-700 tabular-nums text-right">
                      <div>{item.keyMetrics}</div>
                      <div className="text-[11px] text-slate-500">{item.sampleSize}</div>
                    </td>
                    <td className="py-3 pr-3 leading-relaxed text-slate-700">{item.causeAr}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
