# CDC-CHAOS — دليل الإجراءات التنفيذية والقياسية للمرحلة 3 (`SOP_STAGE3`)

> **الغرض:** تحويل أنشطة المرحلة الثالثة (`ACT-03A`, `ACT-03E`, `ACT-03B`, `ACT-03C`, `ACT-03D`) إلى إجراءات تشغيلية مرقمة وقابلة للتنفيذ والقياس الآلي قبل فتح المرحلة الرابعة (`ACT-04`).
> **المحرك التنفيذي:** `src/stage3/stage3_gate_engine.mjs`
> **حزمة التحقق الآلية:** `node --test tests/stage3_gates.test.mjs`

---

## 0. ترتيب التنفيذ الإلزامي

1. **`ACT-03A`** (التحقق الزمني ومنع الاستكمال التقديري على كل سجل خام).
2. **`ACT-03E`** (قياس الهشاشة وتآكل الاحتياطي الموثق — يُنفذ قبل `ACT-03C` لمنع أي اعتماد دائري).
3. **`ACT-03B`** (تجميع سلاسل التوريد المعرفية وإصدار المخرج الثلاثي).
4. **`ACT-03C`** (فحص فجوة الاستيعاب وتطبيق مساري الاقتران على الأنظمة غير الفورية).
5. **`ACT-03D`** (فصل `ADR` عن `Run` وتنفيذ اختبار خط الأساس `Kill Gate`).

---

## 1. إجراء `ACT-03A` — بوابة السجل الزمني السباعي ومنع التقدير

* **المرجع:** `ART-01` + `ART-02`
* **المخطط الملزم:** `data/registry/as_of_record.schema.json`
* **الدالة التنفيذية:** `validateAsOfRecord(record)`

### خطوات التنفيذ
1. فحص وجود الحقول الـ14 الإلزامية (`record_id`, `source_id`, `series_id`, `geo_id`, `reference_period`, `value`, `unit`, `is_imputed`, `time`, `vintage_id`, `source_uri`, `raw_sha256`, `ingest_run_id`, `epistemic_status`).
2. التحقق من بصمة المحتوى الخام (`raw_sha256` بطول 64 محرفاً سداسي عشري).
3. فحص وسم عدم الاستكمال التقديري: يجب أن تكون قيمة `is_imputed === false`.
4. فحص الطوابع السبعة داخل `time` وترتيبها الزمني الصارم:
   - `event_time <= published_at`
   - `published_at <= first_seen_at`
   - `first_seen_at <= ingested_at`
   - **`published_at <= decision_time`**
   - إذا كان `revised_at !== null`: يجب تحقق `published_at <= revised_at` و`revised_at <= decision_time`.

### معيار القياس (`Pass / Fail`)
* **`PASS`**: تحقق جميع الخطوات (1–4) مع مصفوفة أخطاء فارغة.
* **`FAIL`**: رفض قطعي لأي سجل ناقص، أو `is_imputed !== false`، أو وجود تسرب زمني (`published_at > decision_time`).

---

## 2. إجراء `ACT-03E` — بوابة قياس الاحتياطي وتآكل الهوامش (`IDEA-01`)

* **المرجع:** `IDEA-01` (القدرة 1 والقدرة 3)
* **المخطط الملزم:** `$defs.ReserveObservation` في `data/registry/stage3_contracts.schema.json`
* **الدالة التنفيذية:** `evaluateReserveAndReadiness(reserveObs, fragilityThreshold)`

### خطوات التنفيذ
1. تمرير `reserveObs.as_of_record` عبر `validateAsOfRecord`.
2. التحقق من أن `is_imputed === false` ومن أن `measurement_method` ضمن القائمة الحقيقية المقيسة (`direct_gauge` | `audited_stock` | `instrumented_inventory`) ورفض أي قيمة مقدّرة أو تخمينية.
3. التحقق من `measured_capacity > 0` و`0 <= current_level <= measured_capacity`.
4. حساب نسبة التآكل البنيوي: `erosion_ratio = 1 - (current_level / measured_capacity)`.
5. مقارنة `erosion_ratio` بعتبة الهشاشة الموثقة (`fragilityThreshold`).

### معيار القياس (`Pass / Abstain`)
* **`FRAGILE` (`passed: true`)**: إذا كانت `erosion_ratio >= fragilityThreshold`.
* **`STABLE` (`passed: true`)**: إذا كانت `erosion_ratio < fragilityThreshold`.
* **`ABSTAIN_NO_EVIDENCE` (`passed: false`)**: عند غياب قياس احتياطي حقيقي غير مستكمل أو إخلاله بقيود `As-Of`.

---

## 3. إجراء `ACT-03B` — بوابة استقلال الأدلة والمخرج الثلاثي

* **المرجع:** `IDEA-04` + `ART-03`
* **المخطط الملزم:** `$defs.EvidenceDependencyGraph` و`$defs.CanonicalOutput` في `data/registry/stage3_contracts.schema.json`
* **الدالة التنفيذية:** `evaluateEvidenceIndependenceAndOutput(claims, depGraph, absenceClassification)`

### خطوات التنفيذ
1. إذا كانت `claims` فارغة: يُمنع إرجاع `PRESENT`؛ يجب التوثيق الصريح ضمن إحدى فئات الغياب الثلاث (`NO_EVIDENCE` | `EVIDENCE_OF_ABSENCE` | `EVIDENCE_OF_SUPPRESSION`).
2. ربط كل ادعاء بمصدره داخل `depGraph.sources` لاستخراج جذور مدخلاته الأولية (`upstream_root_ids`)؛ يُرفض أي مصدر غير مسجل النسب.
3. دمج المصادر التي تشترك في أي `upstream_root_id` في عنقود واحد مستقل (منع فخ البيانات المشتركة `Shared Data Trap`).
4. حساب المخرج الثلاثي:
   - **`convergence`**: لا يُفعّل إلا عند وجود **عنقودين مستقلين على الأقل** (`independent_cluster_count >= 2`).
   - **`divergence`**: وجود عنقود داعم مقابل عنقود معارض واحد على الأقل.
   - **`blind_spots`**: توثيق حالة العنقود الوحيد أو دمج المصادر المتداخلة.

### معيار القياس (`Pass / Abstain / Fail`)
* **`PASS`**: توفر عنقودين مستقلين على الأقل أو رصد تعارض موثق.
* **`ABSTAIN`**: عدم تحقق عنقودين مستقلين؛ يمتنع النظام عن إعلان تقارب.
* **`FAIL`**: وجود مصدر مجهول النسب أو ادعاء `PRESENT` بلا أدلة.

---

## 4. إجراء `ACT-03C` — بوابة الاستيعاب الزمني والاقتران المنضبط

* **المرجع:** `IDEA-02` + `IDEA-03` + `ART-03` (ومدخل إجباري من `ACT-03E`)
* **المخطط الملزم:** `$defs.CouplingEvaluationInput` في `data/registry/stage3_contracts.schema.json`
* **الدالة التنفيذية:** `evaluateCouplingAndAssimilationLag(input)`

### خطوات التنفيذ
1. فحص تصنيف الامتصاص (`absorption_class`): إذا كان `INSTANT_ABSORPTION` يُستبعد النظام فوراً (`EXCLUDED_INSTANT_ABSORPTION`).
2. استدعاء `evaluateReserveAndReadiness` (`ACT-03E`) لقياس الاحتياطي عند `decision_time` وعند `published_at`.
3. فحص `Consequential Assimilation Lag`: يجب إثبات تآكل فعلي بعد النشر (`current_level < reserve_at_published_at.current_level`) أو تدهور تشغيلي مرصود (`operational_degradation_post_published === true`).
4. تصفية الصدمات الموثقة زمنياً (`published_at <= decision_time` و`load > noise_floor`).
5. تطبيق مساري التفعيل فقط:
   - **المسار 1 (`REGIME_CONDITIONED_COUPLING`)**: `readiness === 'FRAGILE'` + صدمة واحدة فوق الضجيج.
   - **المسار 2 (`COMPOUND_SHOCK_OVERRIDE`)**: صدمتان ذواتا `upstream_root_ids` منفصلة تماماً يتجاوز مجموع حملهما `current_level` المقيس من `ACT-03E`.

### معيار القياس (`Activated / Excluded / No-Lag / Pruned`)
* يرفض آلياً أي سوق فوري، أو حالة تأخر نشر بلا أثر احتياطي/تشغيلي، أو احتياطي غير مقيس.

---

## 5. إجراء `ACT-03D` — بوابة فصل `ADRs` عن `Runs` وإغلاق خط الأساس (`Kill Gate`)

* **المرجع:** `ART-04`
* **المخطط الملزم:** `$defs.AdrAndRunRecord` في `data/registry/stage3_contracts.schema.json`
* **الدالة التنفيذية:** `evaluateAdrSeparationAndKillGate(record)`

### خطوات التنفيذ
1. التحقق من استقلال `adr_id` (`ADR-XXXX`) عن `run_id` (`RUN-...`) ووجود `replay_hash` (SHA-256) و`baseline_model`.
2. فحص سلامة طيّات `rolling_origin_folds`: عدد لا يقل عن `min_folds`، وترتيب زمني تصاعدي بدون تسرب (`train_end <= eval_start < eval_end`).
3. حساب `mean_bss = mean(1 - bs_candidate / bs_baseline)`.
4. مقارنة `actual_transitions >= min_transitions` و`mean_bss > kill_gate_min_bss`.

### معيار القياس (`Pass / Kill / Fail`)
* **`PASS`**: تفوق فعلي على خط الأساس مع توفر الحد الأدنى من التحولات.
* **`KILL_PERMANENTLY`**: إغلاق نهائي عند العجز عن تجاوز خط الأساس أو نقص التحولات دون السماح بتدوير الفرضية صمتاً.
* **`FAIL`**: خلل في فصل الهويات أو تسرب في طيّات التقييم.

---

## 6. أمر التحقق القياسي قبل قفل المرحلة الثالثة

```bash
node --test tests/stage3_gates.test.mjs
```

شرط العبور إلى `ACT-04`: نجاح جميع اختبارات `tests/stage3_gates.test.mjs` بنسبة **100% (`fail = 0`)**.
