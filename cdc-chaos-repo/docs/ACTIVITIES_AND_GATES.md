# CDC-CHAOS — Stage 3: Unambiguous Activities, Objectives & Gates

## ACT-01 (Stage 1) — إكمال الفكرة المتكاملة وحسم حدودها المفهومية
- **Goal**: `GOAL-001` — إرساء الفكرة المتكاملة وميثاق النزاهة والحوكمة التأسيسية (Stages 1–2)
- **Execution Status**: `مكتمل (completed)` | **Workflow Status**: `نجح (success)` | **D1+D2 Readiness (%)**: `100%` | **D3 Attainment (%)**: `100%` | **Completion (%)**: `100%` | **Gate Status**: `locked` | **Realization**: `100% (complete)` | **Epistemic**: `verified`
- **Executor**: المؤسس + مجلس التأسيس (الجلسات 1–3) | **Executed At**: `2026-11-29T13:25:00Z`
- **Charter Reference**: `IDEA-02` — المرحلة 1 — إسقاط "الهمسات الضعيفة" واعتماد مساري الاقتران المنضبط
- **Inputs**: الرؤية التأسيسية + مخرجات الجلسات 1–3 + نقد الهمسات والزمن من فوق.
- **Outputs**: وثيقة الفكرة المتكاملة IDEA_AND_VISION.md (IDEA-01 حتى IDEA-04) خالية من التناقضات.
- **Acceptance Gate (Pass/Fail)**: اعتماد مساري الاقتران (الهشاشة + Compound Shock Override) وشرط Consequential Assimilation Lag واستبعاد الأسواق الفورية.
- **KPIs & Measurement Scopes**:
  - نسبة تغطية البنود المفهومية (IDEA-01..04): `4/4 بنود (100%)`
  - عدد التناقضات المنطقية في الوثيقة: `0 تناقض (الحد الأقصى = 0)`
- **Execution & Measurement**: 1) صياغة القدرات الثلاث (IDEA-01). 2) إسقاط الهمسات واعتماد مساري الاقتران (IDEA-02). 3) ضبط فجوة الاستيعاب واستبعاد الأسواق الفورية (IDEA-03). 4) تثبيت المخرج الثلاثي (IDEA-04).
- **Verification Evidence**: docs/IDEA_AND_VISION.md (معتمد ومقفول)

---

## ACT-02 (Stage 2) — كتابة واعتماد الأدبيات التأسيسية الكاملة (AGENTS.md و CHARTER.md)
- **Goal**: `GOAL-001` — إرساء الفكرة المتكاملة وميثاق النزاهة والحوكمة التأسيسية (Stages 1–2)
- **Execution Status**: `مكتمل (completed)` | **Workflow Status**: `نجح (success)` | **D1+D2 Readiness (%)**: `100%` | **D3 Attainment (%)**: `100%` | **Completion (%)**: `100%` | **Gate Status**: `locked` | **Realization**: `100% (complete)` | **Epistemic**: `verified`
- **Executor**: المؤسس + مجلس التأسيس (الجلسات 1–7) | **Executed At**: `2026-11-30T09:06:00Z`
- **Charter Reference**: `ART-01` — المرحلة 2 — ميثاق النزاهة ومنع الاختلاق (AGENTS.md Core Law)
- **Inputs**: وثيقة الفكرة المعتمدة من ACT-01 + قواعد As-Of السبعة + الحتمية الثلاثية + ميثاق منع الاختلاق.
- **Outputs**: ملفات AGENTS.md و docs/CHARTER.md و docs/IDEA_AND_VISION.md معتمدة وملزمة.
- **Acceptance Gate (Pass/Fail)**: اتساق الأدبيات وخلوها من الخلط بين التعليمات التشغيلية والفلسفة واعتمادها رسمياً من المؤسس.
- **KPIs & Measurement Scopes**:
  - نسبة تغطية بنود الميثاق (ART-01..04): `4/4 بنود (100%)`
  - توثيق جلسات المجلس الهندسي: `7/7 جلسات موثقة حرفياً`
- **Execution & Measurement**: 1) فصل القواعد التشغيلية في AGENTS.md. 2) تثبيت بنود ART-01..04 في CHARTER.md. 3) أرشفة مخرجات المجلس السبعة حرفياً مع النقد الهندسي.
- **Verification Evidence**: AGENTS.md + docs/CHARTER.md (معتمد ومقفول)

---

## ACT-03A (Stage 3) — تحديد عقد السجل الزمني السباعي ورفض البيانات المقدّرة (As-Of & Provenance Gate)
- **Goal**: `GOAL-002` — ضبط بوابات التحقق الحتمية ومنع تسرب المستقبل والاعتماد الزائف (Stage 3 Engine)
- **Execution Status**: `مكتمل (completed)` | **Workflow Status**: `نجح (success)` | **D1+D2 Readiness (%)**: `100%` | **D3 Attainment (%)**: `[Deferred — Stage 4]` | **Completion (%)**: `100%` | **Gate Status**: `locked` | **Realization**: `100% (complete)` | **Epistemic**: `verified`
- **Executor**: GitHub Actions CI (stage3-gates-ci.yml) + مراجعة المؤسس | **Executed At**: `2026-11-30T10:35:00Z`
- **Charter Reference**: `ART-02` — المرحلة 2 — الانضباط الزمني الصارم بالطوابع السبعة (As-Of Discipline)
- **Inputs**: البند ART-01 (منع الاختلاق/الاستكمال التقديري) + البند ART-02 (الطوابع السبعة).
- **Outputs**: data/registry/as_of_record.schema.json (بشرط is_imputed=false والقيود الزمنية) + validateAsOfRecord في src/stage3/stage3_gate_engine.mjs + اختبارات tests/stage3_gates.test.mjs.
- **Acceptance Gate (Pass/Fail)**: نجاح اختبار الرفض القطعي (Pass/Fail) في tests/stage3_gates.test.mjs لأي سجل ينقصه طابع زمني أو يكون فيه published_at > decision_time أو is_imputed=true.
- **KPIs & Measurement Scopes**:
  - الحقول الإلزامية في as_of_record: `14/14 حقل إلزامي`
  - نسبة رفض الاستكمال التقديري (is_imputed=true): `100% رفض قطعي`
  - نسبة رفض التسرب الزمني (published_at > decision_time): `100% رفض قطعي`
- **Execution & Measurement**: 1) فحص مخطط as_of_record.schema.json. 2) فحص raw_sha256 (64-hex) وis_imputed === false. 3) فحص ترتيب الطوابع السبعة وشرط published_at <= decision_time عبر GitHub Actions CI.
- **Verification Evidence**: data/registry/as_of_record.schema.json + validateAsOfRecord (2/2 PASS)

---

## ACT-03E (Stage 3) — مواصفة قياس الهشاشة البنيوية وتآكل الاحتياطيات وجاهزية التحول (IDEA-01 Operational Gate)
- **Goal**: `GOAL-002` — ضبط بوابات التحقق الحتمية ومنع تسرب المستقبل والاعتماد الزائف (Stage 3 Engine)
- **Execution Status**: `مكتمل (completed)` | **Workflow Status**: `نجح (success)` | **D1+D2 Readiness (%)**: `100%` | **D3 Attainment (%)**: `[Deferred — Stage 4]` | **Completion (%)**: `100%` | **Gate Status**: `locked` | **Realization**: `100% (complete)` | **Epistemic**: `verified`
- **Executor**: GitHub Actions CI (stage3-gates-ci.yml) + مراجعة المؤسس | **Executed At**: `2026-11-30T10:35:00Z`
- **Charter Reference**: `IDEA-01` — المرحلة 1 — جوهر الفكرة: ما هو CDC-CHAOS؟ (القدرات الثلاث)
- **Inputs**: البند IDEA-01 (القدرات الثلاث: الاستشعار وتقييم التحول) + البند ART-01 (منع القيم المخمنة).
- **Outputs**: عقد ReserveObservation في data/registry/stage3_contracts.schema.json + evaluateReserveAndReadiness في src/stage3/stage3_gate_engine.mjs + القسم 2 في docs/SOP_STAGE3.md.
- **Acceptance Gate (Pass/Fail)**: حساب erosion_ratio وتصنيف FRAGILE / STABLE / ABSTAIN_NO_EVIDENCE حتمياً من قياس حقيقي غير مستكمل ورفض أي طريقة قياس تخمينية في tests/stage3_gates.test.mjs.
- **KPIs & Measurement Scopes**:
  - رفض طرق القياس التخمينية (Non-Measured): `100% رفض غير المقيس`
  - نسبة تآكل الاحتياطي (erosion_ratio): `ضمن [0.00, 1.00] مقابل fragilityThreshold`
- **Execution & Measurement**: 1) التحقق من as_of_record. 2) قبول طرق القياس المقيسة فقط (direct_gauge / audited_stock / instrumented_inventory). 3) تشغيل اختبارات التحقق في GitHub Actions CI.
- **Verification Evidence**: stage3_contracts.schema.json (ReserveObservation) + evaluateReserveAndReadiness (1/1 PASS)

---

## ACT-03B (Stage 3) — تحديد خريطة استقلال الأدلة والمخرج الثلاثي (Dependency & Canonical Output Gate)
- **Goal**: `GOAL-002` — ضبط بوابات التحقق الحتمية ومنع تسرب المستقبل والاعتماد الزائف (Stage 3 Engine)
- **Execution Status**: `مكتمل (completed)` | **Workflow Status**: `نجح (success)` | **D1+D2 Readiness (%)**: `100%` | **D3 Attainment (%)**: `[Deferred — Stage 4]` | **Completion (%)**: `100%` | **Gate Status**: `locked` | **Realization**: `100% (complete)` | **Epistemic**: `verified`
- **Executor**: GitHub Actions CI (stage3-gates-ci.yml) + مراجعة المؤسس | **Executed At**: `2026-11-30T10:35:00Z`
- **Charter Reference**: `ART-03` — المرحلة 2 — فلسفة الحتمية البنيوية الثلاثية واستقلال الأدلة
- **Inputs**: البند IDEA-04 (المخرج الثلاثي) + البند ART-03 (استقلالية الأدلة والتمييز الثلاثي للغياب).
- **Outputs**: عقدا EvidenceDependencyGraph وCanonicalOutput في stage3_contracts.schema.json + evaluateEvidenceIndependenceAndOutput + القسم 3 في SOP_STAGE3.md.
- **Acceptance Gate (Pass/Fail)**: دمج المصادر المشتركة في مدخل واحد بعنقود وحيد ومنع التقارب الزائف، والامتناع الصريح عند No Evidence في tests/stage3_gates.test.mjs.
- **KPIs & Measurement Scopes**:
  - عناقيد الأدلة المستقلة (independent_cluster_count): `>= 2 عناقيد مستقلة للاعتماد`
  - دمج المصادر ذات الجذر المشترك: `100% دمج في عنقود وحيد`
  - حالات خلط No Evidence بـ Absence: `0 حالات خلط مسموحة`
- **Execution & Measurement**: 1) فحص تسجيل upstream_root_ids لكل مصدر في EvidenceDependencyGraph. 2) دمج المصادر المشتركة في عنقود وحيد. 3) تشغيل اختبارات CanonicalOutput في GitHub Actions CI.
- **Verification Evidence**: stage3_contracts.schema.json (CanonicalOutput) + evaluateEvidenceIndependenceAndOutput (1/1 PASS)

---

## ACT-03C (Stage 3) — ترجمة شروط الاقتران والزمن والحتمية إلى قواعد تشغيلية لا تقبل التأويل
- **Goal**: `GOAL-002` — ضبط بوابات التحقق الحتمية ومنع تسرب المستقبل والاعتماد الزائف (Stage 3 Engine)
- **Execution Status**: `مكتمل (completed)` | **Workflow Status**: `نجح (success)` | **D1+D2 Readiness (%)**: `100%` | **D3 Attainment (%)**: `[Deferred — Stage 4]` | **Completion (%)**: `100%` | **Gate Status**: `locked` | **Realization**: `100% (complete)` | **Epistemic**: `verified`
- **Executor**: GitHub Actions CI (stage3-gates-ci.yml) + مراجعة المؤسس | **Executed At**: `2026-11-30T10:35:00Z`
- **Charter Reference**: `IDEA-03` — المرحلة 1 — نافذة الامتصاص الزمنية والتمييز عن تأخر النشر
- **Inputs**: IDEA-02 + IDEA-03 + ART-03 + مخرج الاحتياطي المقيس من ACT-03E (ReserveObservation).
- **Outputs**: عقد CouplingEvaluationInput في stage3_contracts.schema.json + evaluateCouplingAndAssimilationLag + القسم 4 في SOP_STAGE3.md.
- **Acceptance Gate (Pass/Fail)**: استبعاد الأنظمة الفورية آلياً، ورفض أي اقتران بلا تآكل احتياطي/تشغيلي بعد published_at، وتشغيل Compound Shock بالاحتياطي المقيس في tests/stage3_gates.test.mjs.
- **KPIs & Measurement Scopes**:
  - استبعاد الأنظمة فورية الامتصاص (INSTANT_ABSORPTION): `100% استبعاد تلقائي`
  - فجوة الاستيعاب بعد published_at: `lag > 0 مع تآكل تشغيلي موثق`
  - شرط الصدمة المركبة (Compound Shock): `مجموع الحملين > current_level`
- **Execution & Measurement**: 1) استبعاد INSTANT_ABSORPTION فوراً. 2) استدعاء مخرج ACT-03E. 3) إثبات Consequential Assimilation Lag وتشغيل البوابة عبر GitHub Actions CI.
- **Verification Evidence**: stage3_contracts.schema.json (CouplingEvaluationInput) + evaluateCouplingAndAssimilationLag (1/1 PASS)

---

## ACT-03D (Stage 3) — تثبيت بروتوكول التقييم التاريخي وفصل القرارات عن النتائج (ADRs & Kill Gate)
- **Goal**: `GOAL-002` — ضبط بوابات التحقق الحتمية ومنع تسرب المستقبل والاعتماد الزائف (Stage 3 Engine)
- **Execution Status**: `مكتمل (completed)` | **Workflow Status**: `نجح (success)` | **D1+D2 Readiness (%)**: `100%` | **D3 Attainment (%)**: `[Deferred — Stage 4]` | **Completion (%)**: `100%` | **Gate Status**: `locked` | **Realization**: `100% (complete)` | **Epistemic**: `verified`
- **Executor**: GitHub Actions CI (stage3-gates-ci.yml) + مراجعة المؤسس | **Executed At**: `2026-11-30T10:35:00Z`
- **Charter Reference**: `ART-04` — المرحلة 2 — حوكمة القرار والنتائج وبوابات الإغلاق (ADRs & Kill Gates)
- **Inputs**: البند ART-04 (فصل سجلات القرارات ADRs عن سجلات التشغيل Runs وبوابة التقييم أمام خط الأساس).
- **Outputs**: عقد AdrAndRunRecord في stage3_contracts.schema.json + evaluateAdrSeparationAndKillGate + القسم 5 في SOP_STAGE3.md.
- **Acceptance Gate (Pass/Fail)**: فصل adr_id عن run_id، ومنع تسرب طيّات Rolling-Origin، وتفعيل KILL_PERMANENTLY عند العجز أمام خط الأساس في tests/stage3_gates.test.mjs.
- **KPIs & Measurement Scopes**:
  - استقلال سجل القرار عن التشغيل (adr_id !== run_id): `100% فصل تام`
  - طيّات التقييم التاريخي (Rolling-Origin): `>= min_folds مع train_end <= eval_start`
  - التفوق على خط الأساس (mean_bss): `> kill_gate_min_bss (وإلا إغلاق نهائي)`
- **Execution & Measurement**: 1) فصل ADR-XXXX عن RUN-ID وتوثيق replay_hash. 2) فحص تسلسل الطيّات بدون تسرب. 3) مقارنة mean_bss بعتبة kill_gate_min_bss داخل GitHub Actions.
- **Verification Evidence**: stage3_contracts.schema.json (AdrAndRunRecord) + evaluateAdrSeparationAndKillGate (1/1 PASS)

---

## ACT-03F (Stage 3) — إقرار وثيقة التصميم المعماري الموحّدة وترقية كيان الأهداف (GOAL-*)
- **Goal**: `GOAL-003` — اعتماد التصميم المعماري الموحّد ونموذج الكيانات المرتبطة بالأهداف (GOAL-*)
- **Execution Status**: `مكتمل (completed)` | **Workflow Status**: `نجح (success)` | **D1+D2 Readiness (%)**: `100%` | **D3 Attainment (%)**: `[Deferred — Stage 4]` | **Completion (%)**: `100%` | **Gate Status**: `locked` | **Realization**: `100% (complete)` | **Epistemic**: `verified`
- **Executor**: GitHub Actions CI (validate-activities.yml) + القرار المعماري | **Executed At**: `2026-12-01T12:45:00Z`
- **Charter Reference**: `ART-04` — المرحلة 2 — حوكمة القرار والنتائج وبوابات الإغلاق (ADRs & Kill Gates)
- **Inputs**: مداولات المجلس (1–7) + IDEA-01..04 + ART-01..04 + عقود المرحلة 3 (ACT-03A..E).
- **Outputs**: docs/ARCHITECTURE_DESIGN.md + مصفوفة goals في data/registry/activities_matrix.json + فحص GOAL-* وD1+D2/D3 في scripts/validate-activities.mjs.
- **Acceptance Gate (Pass/Fail)**: وجود docs/ARCHITECTURE_DESIGN.md، ربط 100% من الأنشطة بأهداف GOAL-* (0 أنشطة يتيمة، 0 أهداف غير مخدومة)، وفصل D1+D2 Readiness عن D3 Attainment في CI.
- **KPIs & Measurement Scopes**:
  - تغطية ربط الأنشطة بالأهداف (GOAL-001..004): `100% تغطية (0 يتيمة، 0 غير مخدومة)`
  - حسم القرارات المعمارية في الوثيقة الموحّدة: `5/5 قرارات محسومة في ARCHITECTURE_DESIGN.md`
- **Execution & Measurement**: 1) توثيق القرارات الخمسة في ARCHITECTURE_DESIGN.md. 2) ترقية Goal إلى كيان أولي GOAL-*. 3) فرض التزامن وفصل D1+D2 عن D3 عبر validate-activities.yml.
- **Verification Evidence**: docs/ARCHITECTURE_DESIGN.md + scripts/validate-activities.mjs (GOAL-* & D1+D2/D3)

---

## ACT-04 (Stage 4) — بوابة فتح المرحلة الرابعة: اعتماد أول جسر عابر للمجالات (`ENSO -> Palm_oil`) وإثباته خارج العينة
- **Goal**: `GOAL-004` — إثبات الجدوى التجريبية خارج العينة (الجسور العابرة للمجالات + نضج التوقعات الحية `D3` بموجب `ADR-0004`) أمام خط الأساس
- **Execution Status**: `مكتمل (completed)` | **Workflow Status**: `نجح (success)` | **D1+D2 Readiness (%)**: `100%` | **D3 Attainment (%)**: `100%` | **Completion (%)**: `100%` | **Gate Status**: `locked` | **Realization**: `100% (complete)` | **Epistemic**: `verified`
- **Executor**: CDC-CHAOS Engineer | **Executed At**: `2026-12-11T20:32:00Z`
- **Charter Reference**: `ART-04` — المرحلة 2 — حوكمة القرار والنتائج وبوابات الإغلاق (ADRs & Kill Gates)
- **Inputs**: إغلاق ACT-03A حتى ACT-03F + نجاح tests/stage3_gates.test.mjs + أرشيف NOAA/WB/FAO الخام (is_imputed=false).
- **Outputs**: docs/decisions/ADR-0001-enso-palm-oil-bridge.md + docs/decisions/ADR-0004-som-bay-superseded-and-live-forward-d3.md + src/bridges/enso_palm_oil/ + runs/stage4/enso_palm_oil/{grid_results.csv,non_overlapping_folds.csv,maxstat_summary.json,live_signal.json,stage3_gate_receipt.json} + tests/enso_palm_oil_bridge.test.mjs.
- **Acceptance Gate (Pass/Fail)**: نجاح validate-activities.mjs وstage3_gates.test.mjs وenso_palm_oil_bridge.test.mjs واجتياز stage3_gate_receipt.json (Kill Gate PASS).
- **KPIs & Measurement Scopes**:
  - نجاح بوابات المرحلة 3 (7/7 PASS) + قفل أنشطة المرحلة 3: `6/6 أنشطة مقفولة (locked)`
  - اجتياز جسر ENSO -> Palm_oil: `9/9 طيّات غير متداخلة، MaxStat p=0.001، تفوق فوق Seasonal AR + Momentum (L9 oos_skill=+0.1648, p=0.001)، وmean_bss=+0.1372 PASS`
- **Execution & Measurement**: 1) قفل ACT-03A..F. 2) تثبيت ADR-0001-enso-palm-oil-bridge. 3) تشغيل run_bridge.py وverify_stage3_gates.mjs واختبارات الجسر والتحقق الحتمي.
- **Verification Evidence**: docs/decisions/ADR-0001-enso-palm-oil-bridge.md + runs/stage4/enso_palm_oil/stage3_gate_receipt.json + runs/stage4/enso_palm_oil/live_signal.json

---

## ACT-04A (Stage 4) — تنفيذ V0 — تجميد أرشيف SOM-BAY (CHIRPS + FEWS NET) وبناء محوّل As-Of (SYS-L1) [مُؤرشف خارج النطاق بموجب ADR-0004]
- **Goal**: `GOAL-004` — إثبات الجدوى التجريبية خارج العينة (طُوي مسار SOM-BAY بموجب ADR-0004 لصالح الجسور العالمية + نضج التوقعات الحية D3)
- **Execution Status**: `synthetic_contract_verified (مُؤرشف خارج النطاق بموجب ADR-0004؛ عقود ROLE-01 مختبرة فقط)` | **Workflow Status**: `لم يُشغّل بعد (not_run)` | **D1+D2 Readiness (%)**: `100% (اختبار عقد اصطناعي)` | **D3 Attainment (%)**: `[Deferred — Stage 4]` | **Completion (%)**: `غير معبأ (مُؤرشف خارج النطاق بموجب ADR-0004)` | **Gate Status**: `unstarted` | **Realization**: `contract_verified (superseded_out_of_scope)` | **Epistemic**: `deferred`
- **Executor**: ROLE-01 Contract Suite (`tests/agents_v0_contract.test.mjs`) — أُرشف بموجب ADR-0004 | **Executed At**: `2026-12-11T20:32:00Z (synthetic_contract_verified; superseded by ADR-0004)`
- **Charter Reference**: `ART-02` — المرحلة 2 — الانضباط الزمني الصارم بالطوابع السبعة (As-Of Discipline)
- **Inputs**: مسودة `ADR-0000-som-bay-draft` (الملغاة بموجب `ADR-0004`) + عقود ROLE-01 + بوابة ACT-03A.
- **Outputs**: عقود `src/agents/role01_data_intake.mjs` و`tests/agents_v0_contract.test.mjs` + قرار الطيّ `docs/decisions/ADR-0004-som-bay-superseded-and-live-forward-d3.md`.
- **Acceptance Gate (Pass/Fail)**: الحفاظ على نجاح اختبارات العقد `ROLE-01` (4/4 PASS) وعدم اختلاق سحب تجريبي لمسار SOM-BAY بعد اعتماد ADR-0004.
- **KPIs & Measurement Scopes**:
  - سلامة سجلات As-Of (0 تسرب و0 تقدير): `100% اجتياز validateAsOfRecord (عقد اصطناعي)`
  - مسار SOM-BAY التجريبي: `مُؤرشف خارج النطاق (SUPERSEDED_OUT_OF_SCOPE_BY_ADR_0004)`
- **Execution & Measurement**: 1) الإبقاء على تغطية العقد الاصطناعي لـ SYS-L1. 2) إغلاق نطاق SOM-BAY عبر ADR-0004 ونقل التحقق الميداني إلى Forward D3 (`score_forward_predictions.py`).
- **Verification Evidence**: docs/decisions/ADR-0004-som-bay-superseded-and-live-forward-d3.md + tests/agents_v0_contract.test.mjs

---

## ACT-04B (Stage 4) — تنفيذ V0 — قياس الاحتياطيات ومخطط استقلال الأدلة وكشف Shared Data Trap (SYS-L2/L3) [مُؤرشف خارج النطاق بموجب ADR-0004]
- **Goal**: `GOAL-004` — إثبات الجدوى التجريبية خارج العينة (طُوي مسار SOM-BAY بموجب ADR-0004 لصالح الجسور العالمية + نضج التوقعات الحية D3)
- **Execution Status**: `synthetic_contract_verified (مُؤرشف خارج النطاق بموجب ADR-0004؛ عقود ROLE-01/02 مختبرة فقط)` | **Workflow Status**: `لم يُشغّل بعد (not_run)` | **D1+D2 Readiness (%)**: `100% (اختبار عقد اصطناعي)` | **D3 Attainment (%)**: `[Deferred — Stage 4]` | **Completion (%)**: `غير معبأ (مُؤرشف خارج النطاق بموجب ADR-0004)` | **Gate Status**: `unstarted` | **Realization**: `contract_verified (superseded_out_of_scope)` | **Epistemic**: `deferred`
- **Executor**: ROLE-01 + ROLE-02 Contract Suite (`tests/agents_v0_contract.test.mjs`) — أُرشف بموجب ADR-0004 | **Executed At**: `2026-12-11T20:32:00Z (synthetic_contract_verified; superseded by ADR-0004)`
- **Charter Reference**: `ART-03` — المرحلة 2 — فلسفة الحتمية البنيوية الثلاثية واستقلال الأدلة
- **Inputs**: مخرجات ACT-04A + عقود ReserveObservation (ACT-03E) وEvidenceDependencyGraph (ACT-03B).
- **Outputs**: عقود دمج التقاطع واستقلال الأدلة في `tests/agents_v0_contract.test.mjs` + توثيق Shared Data Trap في `ADR-0004`.
- **Acceptance Gate (Pass/Fail)**: 0 دمج مزيف للمصادر المشتركة، توثيق صريح لحالات ABSTAIN_NO_EVIDENCE، وبقاء عقد Shared Data Trap مصوناً في الاختبارات.
- **KPIs & Measurement Scopes**:
  - كشف ودمج Shared Data Trap بين CHIRPS وFEWS NET: `100% دمج في عنقود واحد (عقد اصطناعي)`
  - التنفيذ التجريبي على أرشيف SOM-BAY: `مُؤرشف خارج النطاق (SUPERSEDED_OUT_OF_SCOPE_BY_ADR_0004)`
- **Execution & Measurement**: 1) صون اختبارات العقد لـ SYS-L2/L3. 2) عزل CHIRPS+FEWS NET خارج سجل المنصات الحية الست بموجب ADR-0004.
- **Verification Evidence**: docs/decisions/ADR-0004-som-bay-superseded-and-live-forward-d3.md + tests/agents_v0_contract.test.mjs

---

## ACT-04C (Stage 4) — تنفيذ V0 — فجوة الاستيعاب، مساري الاقتران، والخريطة المعرفية الثلاثية (SYS-L4/L5) [مُؤرشف خارج النطاق بموجب ADR-0004]
- **Goal**: `GOAL-004` — إثبات الجدوى التجريبية خارج العينة (طُوي مسار SOM-BAY بموجب ADR-0004 لصالح الجسور العالمية + نضج التوقعات الحية D3)
- **Execution Status**: `synthetic_contract_verified (مُؤرشف خارج النطاق بموجب ADR-0004؛ عقود ROLE-02 مختبرة فقط)` | **Workflow Status**: `لم يُشغّل بعد (not_run)` | **D1+D2 Readiness (%)**: `100% (اختبار عقد اصطناعي)` | **D3 Attainment (%)**: `[Deferred — Stage 4]` | **Completion (%)**: `غير معبأ (مُؤرشف خارج النطاق بموجب ADR-0004)` | **Gate Status**: `unstarted` | **Realization**: `contract_verified (superseded_out_of_scope)` | **Epistemic**: `deferred`
- **Executor**: ROLE-02 Contract Suite (`tests/agents_v0_contract.test.mjs`) — أُرشف بموجب ADR-0004 | **Executed At**: `2026-12-11T20:32:00Z (synthetic_contract_verified; superseded by ADR-0004)`
- **Charter Reference**: `IDEA-04` — المرحلة 1 — المخرج المعرفي وحدود النظام (ما لا يدعيه المشروع)
- **Inputs**: مخرجات ACT-04B + بوابة ACT-03C + خريطة CanonicalOutput (ACT-03B).
- **Outputs**: عقد الخريطة الثلاثية `Convergence / Divergence / Blind Spots` في `tests/agents_v0_contract.test.mjs` وتطبيقها في `convergence_diagnostics`.
- **Acceptance Gate (Pass/Fail)**: التزام المخرج الثلاثي وحد Q_max في عقود `ROLE-02` مع طيّ هدف SOM-BAY خارج النطاق الفعلي.
- **KPIs & Measurement Scopes**:
  - التزام المخرج الثلاثي (CanonicalOutput) وحد Q_max: `100% مطابق في الاختبار الاصطناعي`
  - التشغيل التجريبي على أرشيف SOM-BAY: `مُؤرشف خارج النطاق (SUPERSEDED_OUT_OF_SCOPE_BY_ADR_0004)`
- **Execution & Measurement**: 1) صون عقود الخريطة الثلاثية في الاختبارات. 2) تشغيل Convergence / Divergence الفعلي على المنصات الحية الست (`platform_registry.json`).
- **Verification Evidence**: docs/decisions/ADR-0004-som-bay-superseded-and-live-forward-d3.md + tests/agents_v0_contract.test.mjs

---

## ACT-04D (Stage 4) — تنفيذ V0 — التكذيب التاريخي (Rolling-Origin) وبوابة Kill Gate في GitHub Actions (SYS-L6) [مُؤرشف خارج النطاق بموجب ADR-0004]
- **Goal**: `GOAL-004` — إثبات الجدوى التجريبية خارج العينة (طُوي مسار SOM-BAY بموجب ADR-0004 لصالح الجسور العالمية + نضج التوقعات الحية D3)
- **Execution Status**: `synthetic_contract_verified (مُؤرشف خارج النطاق بموجب ADR-0004؛ عقود ROLE-02 مختبرة فقط)` | **Workflow Status**: `لم يُشغّل بعد (not_run)` | **D1+D2 Readiness (%)**: `100% (اختبار عقد اصطناعي)` | **D3 Attainment (%)**: `[Deferred — Stage 4]` | **Completion (%)**: `غير معبأ (مُؤرشف خارج النطاق بموجب ADR-0004)` | **Gate Status**: `unstarted` | **Realization**: `contract_verified (superseded_out_of_scope)` | **Epistemic**: `deferred`
- **Executor**: ROLE-02 Contract Suite (`tests/agents_v0_contract.test.mjs`) — أُرشف بموجب ADR-0004 | **Executed At**: `2026-12-11T20:32:00Z (synthetic_contract_verified; superseded by ADR-0004)`
- **Charter Reference**: `ART-04` — المرحلة 2 — حوكمة القرار والنتائج وبوابات الإغلاق (ADRs & Kill Gates)
- **Inputs**: مخرجات ACT-04C + مسودة `ADR-0000-som-bay-draft` (الملغاة بموجب `ADR-0004`) + بوابة ACT-03D.
- **Outputs**: محرك تجارب Stage 4 الموحّد `src/engines/run_stage4_experiment.py` + وحدة تقييم نضج التوقعات الحية `src/engines/score_forward_predictions.py` (`D3 Scorecard`).
- **Acceptance Gate (Pass/Fail)**: تشغيل بوابة `Rolling-Origin / Kill Gate` فعلياً على الجسور الحية والعابرة للمجالات في `stage4-heavy-experiments.yml` دون تنفيذ `SOM-BAY`.
- **KPIs & Measurement Scopes**:
  - التكذيب التاريخي Kill Gate: `100% تحقق على بيانات عقدية اصطناعية؛ التشغيل الفعلي منقول إلى ENSO/Urea + D3 Forward Scorecard بموجب ADR-0004`
  - التشغيل التجريبي الفعلي على SOM-BAY: `مُؤرشف خارج النطاق (SUPERSEDED_OUT_OF_SCOPE_BY_ADR_0004)`
- **Execution & Measurement**: 1) تشغيل تجارب Stage 4 من المحرك الموحّد `run_stage4_experiment.py`. 2) تقييم التوقعات الحية عند النضج عبر `score_forward_predictions.py`.
- **Verification Evidence**: docs/decisions/ADR-0004-som-bay-superseded-and-live-forward-d3.md + src/engines/score_forward_predictions.py



