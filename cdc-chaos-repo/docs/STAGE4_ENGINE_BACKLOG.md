# CDC-CHAOS — Stage 4: Engine Backlog & Transition Note

> **Governance Context:** In the upstream `CDC-CHAOS` founding lifecycle (`activities_matrix.json`), `stage4_open` is open following `ACT-04` (`ADR-0001`). In **`CDC-CHAOS-Gemini`**, audited Stage 4 empirical bridges (`src/bridges/enso_palm_oil/`, `src/bridges/structural_pool/`, `src/bridges/clsd_01/`, `src/bridges/policy_and_news/`) and the live Stage A/B engine (`src/engines/`, orchestrated via `src/engines/run_stage4_experiment.py` and scored at maturation via `src/engines/score_forward_predictions.py`) are implemented as pure Python 3 stdlib modules and covered by `tests/stage4_convergence_and_ingestion.test.mjs`. Under **`ADR-0004`**, the legacy `V0: SOM-BAY` archive pull (`ACT-04A..ACT-04D`) is formally superseded out of active scope while synthetic `ROLE-01/02` boundary tests remain intact. See `README.md`, `docs/decisions/ADR-0004-som-bay-superseded-and-live-forward-d3.md`, and `docs/PORTABLE_EXECUTION_GUIDE.md`.

## 1. Proposed Implementation Skeleton (Deferred / Historical Reference)
5-directory V0 layout proposed by Systems Seat:
- `docs/decisions/`, `data/{archives,ledger,registry}/`, `src/{adapters,constraints,linking,baseline}/`, `tests/`, `runs/`

## 2. Candidate Engines & Bridges Parked from Council Deliberations
### [مؤرشف خارج النطاق — ADR-0004] CHIRPS 10-day → FEWS NET (SOM-BAY)
- **Provider**: مقترح المجلس في الجولة الثانية (Bay, Somalia)
- **Domain**: هطول الأمطار ← تصعيد الأمن الغذائي Phase 2 → 3+ خلال 3 أشهر
- **Cadence**: كل 10 أيام / دوري
- **Revision Behavior**: نسخة أولية ثم نهائية لـ CHIRPS؛ تصنيف حالي مقابل توقعات ML1 لـ FEWS NET.
- **As-Of / Shared Data Constraint**: فخ التداخل: تستخدم FEWS NET بيانات CHIRPS؛ يلزم إثبات قيمة إضافية فوق الاستمرارية وML1.
- **Backlog Status**: مُؤرشف خارج النطاق بموجب `ADR-0004` (تم الاكتفاء باختبارات العقد الاصطناعية `ACT-04A..04D` بعد اعتماد `ENSO -> Palm_oil` و`Urea -> Wheat` ورفض الأسواق المحلية `Pool W` 0/518).

### [مؤرشف — عُزل في Pool W 0/518] FAO Cereals → World Bank RTFP (Somalia)
- **Provider**: مقترح المجلس في الجولة الثانية (45 سوقاً)
- **Domain**: أسعار الحبوب العالمية ← أسعار الغذاء المحلية (1–3 أشهر)
- **Cadence**: شهري
- **Revision Behavior**: يحتوي RTFP على استكمالات تقديرية للبيانات المفقودة (Imputations) ويجمع WFP وFAO.
- **As-Of / Shared Data Constraint**: مقيّد بقاعدة ART-01: مرفوض للاستخدام المباشر ما لم تُعزل القيم المرصودة الخام.
- **Backlog Status**: فُحص تجريبياً في `ADR-0003` (`Pool W` على بيانات WFP المرصودة غير المستكملة، 0/518 مؤهل — مرفوض للترقية).

### [مؤجّل للمرحلة 4] NOAA CPC ENSO (ONI / RONI)
- **Provider**: NOAA Climate Prediction Center
- **Domain**: أرشيف التذبذب المناخي والاحترار المحيطي
- **Cadence**: شهري (متوسط متحرك 3 أشهر)
- **Revision Behavior**: تخضع القراءات الأولية لمراجعات طفيفة مع اكتمال الشهرين اللاحقين.
- **As-Of / Shared Data Constraint**: تسجيل تاريخ إصدار النشرة الشهرية لا مركز النافذة.
- **Backlog Status**: مجمّد في رف المرحلة 4 — مرشح مستقبلي عام.

### [مؤجّل للمرحلة 4] USGS PAGER / ComCat
- **Provider**: U.S. Geological Survey
- **Domain**: النشاط الزلزالي وتقدير الأثر
- **Cadence**: فوري مع تحديثات متتالية
- **Revision Behavior**: تتغير التقديرات بين التنبيه الأولي والتقييم المستقر.
- **As-Of / Shared Data Constraint**: التقاط نسخة التنبيه الزمنية لتفادي التحيز الرجعي.
- **Backlog Status**: مجمّد في رف المرحلة 4 — مرشح مستقبلي عام.

### [مؤجّل للمرحلة 4] Philadelphia Fed SPF & Anxious Index
- **Provider**: Federal Reserve Bank of Philadelphia
- **Domain**: مسح المتنبئين المحترفين ومؤشر القلق الاقتصادي
- **Cadence**: ربع سنوي
- **Revision Behavior**: أرشيف Real-Time Data موثق بتاريخ الإصدار.
- **As-Of / Shared Data Constraint**: اعتماد موعد إغلاق المسح وإصداره الرسمي كطابع As-Of.
- **Backlog Status**: مجمّد في رف المرحلة 4 — مرشح مستقبلي عام.


## 3. Parked Validation & Pruning Mechanics (For Stage 4 Design Only)
- **Candidate Target Example**: `SOM-BAY` `IPC Phase 2 -> Phase 3+` (3-month horizon, polygon-level).
- **Candidate Physical Pruning Equation**: `Q_max = S_0 + H + I_max - E - L` (conditional: only apply where documented `As-Of` physical bounds exist; never estimate missing stocks).
- **Candidate Kill Gate**: Persistence Baseline + Rolling-Origin Holdout + `BSS = 1 - (BS_Bridge / BS_Baseline)` (`BSS <= 0` or `< 5` transitions => permanent closure).
