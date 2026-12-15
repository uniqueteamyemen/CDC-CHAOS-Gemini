# CDC-CHAOS — Stage 2: Foundational Literature & Charter

## ART-01 — المرحلة 2 — ميثاق النزاهة ومنع الاختلاق (AGENTS.md Core Law)
- **Category**: `integrity`
- **Ratification**: `ratified`
- **Epistemic Tag**: `verified`
- **Updated**: `2026-11-30T09:06:00Z`

يُمنع منعاً باتاً اختلاق أو تقدير أو محاكاة أي بيانات أو أرقام أو نتائج أو مخرجات اختبار، أو ادعاء التحقق من أي تشغيل لم يُنفذ فعلياً. كل معلومة أو ربط سببي مقترح يجب أن يُصنَّف صراحةً بين [Verified] و[Hypothesis] و[Deferred] و[Rejected]، مع رفض أي سلسلة تاريخية تعتمد على قيم مستكملة تقديرياً (Imputed) كحقيقة أرضية.

---

## ART-02 — المرحلة 2 — الانضباط الزمني الصارم بالطوابع السبعة (As-Of Discipline)
- **Category**: `integrity`
- **Ratification**: `ratified`
- **Epistemic Tag**: `verified`
- **Updated**: `2026-11-30T09:06:00Z`

لا تُقبل أي إشارة أو سجل تاريخي إلا بطوابعه الزمنية السبعة المميزة: event_time، reference_period، published_at، first_seen_at، ingested_at، revised_at، و decision_time. ويُلزم كل سجل بحفظ vintage_id وبصمة raw_sha256 ومعرف التشغيل ingest_run_id لمنع تسرب أي مراجعة مستقبلية إلى إعادة التشغيل التاريخية.

---

## ART-03 — المرحلة 2 — فلسفة الحتمية البنيوية الثلاثية واستقلال الأدلة
- **Category**: `determinism`
- **Ratification**: `ratified`
- **Epistemic Tag**: `verified`
- **Updated**: `2026-11-30T09:06:00Z`

تُضبط الحتمية في ثلاثة مستويات: (1) Hard Constraints للاستحالة المنطقية أو الفيزيائية القطعية، (2) Conditional Constraints للحدود المشروطة ببقاء افتراضاتها، (3) Probabilistic/Unknown للمسارات غير المحسومة. القاعدة المركزية: غير الممكن ≠ غير المرجح ≠ غير المعروف.
كما يلتزم النظام بفحص اعتمادية الأدلة (Evidence Dependency) لمنع احتساب إشارات تشترك في نفس البيانات الأساسية كشهادات مستقلة، والتمييز الصارم بين No Evidence و Evidence of Absence و Evidence of Suppression.

---

## ART-04 — المرحلة 2 — حوكمة القرار والنتائج وبوابات الإغلاق (ADRs & Kill Gates)
- **Category**: `philosophy`
- **Ratification**: `ratified`
- **Epistemic Tag**: `verified`
- **Updated**: `2026-11-30T09:06:00Z`

تُفصل سجلات القرارات المعمارية (ADRs) عن سجلات نتائج التشغيل (Runs)؛ فلا تُعدّل نتيجة فاشلة لتبرير قرار، ولا يُعاد تدوير فرضية مغلقة دون سبب مبرر. أي مسار تجريبي مستقبلي يُقاس أمام خط أساس بسيط (مثل الاستمرارية) في اختبار زمني خارج العينة (Rolling-Origin Holdout)، وإذا عجز عن تجاوز خط الأساس أو افتقر لعدد كافٍ من التحولات الفعلية يُغلق ويُؤرشف نهائياً.


---

# Council Deliberation & Distribution Ledger (7 Entries)

### [2026-11-29] Philosophy & Logic (بالمشاركة مع مقعد هندسة النظم)
- **Epistemic Status**: `verified`
- **Prompt Asked**: الجولة الثالثة — محاولة كسر قاعدة الاقتران المشروط بهشاشة النظام
- **Verbatim Council Output**:
> مؤيد بشرط محدد: Compound Shock Override. قد يبدو النظام مستقراً ثم تضربه صدمتان مستقلتان ومتزامنتان تتجاوزان معاً احتياطي امتصاصه قبل ظهور الهشاشة المعتادة. يُسمح بتفعيل الاقتران رغم غياب هشاشة سابقة فقط عندما تكون الصدمات مستقلة معلوماتياً وسببياً، وتستهدف النظام نفسه ضمن نافذة زمنية محددة، ويثبت نموذج تشغيلي قابل للقياس أن حملها المشترك تجاوز احتياطي الاستيعاب.
- **Engineering Critique**: تعديل جوهري رفيع يُعتمد ويُسجّل في IDEA-02. القيد الهندسي الحاسم لمنع التحايل: لا يُفعّل استثناء Compound Shock إلا إذا كان احتياطي الاستيعاب موثقاً ومقيساً فعلياً (بدون افتراض قيمة الاحتياطي تقديرياً) وإذا تجاوزت كل صدمة حد الضجيج المستقل.
- **Decision**: اعتماد مسار Compound Shock Override كاستثناء منضبط في الفكرة المتكاملة (المرحلة 1).

### [2026-11-29] Sociology (بالمشاركة مع الحوكمة وخبير النظم المعقدة)
- **Epistemic Status**: `verified`
- **Prompt Asked**: الجولة الثالثة — أخطر نقطة عمى عند استبعاد الأسواق السريعة وتأجيل قياس الإخفاء
- **Verbatim Council Output**:
> مؤيد بشرط محدد: Consequential Assimilation Lag. أخطر نقطة عمى هي الخلط بين تأخر النشر وتأخر الاستيعاب الفعلي. لا تُحتسب فجوة زمنية دليلاً على هشاشة النظام إلا إذا قيس التأخر بين وصول الإشارة الموثق إلى جهة القرار وبدء استجابة تشغيلية فعالة قابلة للرصد، وثبت أن التأخر استهلك احتياطياً أو فاقم التدهور. لا نحتاج إثبات نية الإخفاء؛ نحتاج إثبات أثر تأخر الاستيعاب.
- **Engineering Critique**: تشخيص ممتاز يغلق فجوة سوسيولوجية كبرى. القيد الهندسي لإبقائه قابلاً للقياس دون قراءة نوايا سرية: نتحقق من الأثر التراكمي لتأخر الاستيعاب عبر استمرار تآكل الاحتياطيات أو تدهور المؤشرات التشغيلية المرصودة بعد تاريخ توفر الإشارة الأولية (published_at).
- **Decision**: اعتماد شرط Consequential Assimilation Lag في IDEA-03 وإغلاق المرحلة 1.

### [2026-11-29] Institutional Governance
- **Epistemic Status**: `verified`
- **Prompt Asked**: الجلسة التأسيسية الأولى — المراجعة العدائية لفكرة المستودع المستقل
- **Verbatim Council Output**:
> تمييز ثلاث قدرات (Sensing, Structural Reasoning, Transition Assessment). فصل الطوابع الزمنية السبعة (event_time, reference_period, published_at, first_seen_at, ingested_at, revised_at, decision_time). التحذير من Correlated Forecast Errors ومن الخلط بين التوقع والدليل ومن No Evidence vs Evidence of Absence. مخرج المرحلة الأولى: Convergence / Divergence / Blind Spots بدلاً من درجة خطر موحدة.
- **Engineering Critique**: المكاسب وُزعت على المراحل المناسبة: القدرات الثلاث وConvergence/Divergence/Blind Spots نُقلت إلى المرحلة 1، والطوابع السبعة واعتمادية الأدلة نُقلت إلى المرحلة 2، بينما رُفض التضخم المجلدي (+35 مجلداً) والتحوط غير المنطبق على التجارب المغلقة.
- **Decision**: توزيع مخرجات الجلسة الأولى على المراحل 1 و2 مع إزالة التضخم.

### [2026-11-29] Philosophy & Logic
- **Epistemic Status**: `deferred`
- **Prompt Asked**: الجولة الثانية — تعريف حالة انتقالية واحدة قابلة للقياس + شرط استبعاد حتمي
- **Verbatim Council Output**:
> اقترح حالة انتقال State A → State B على مضلع محدد (SOM-BAY Phase 2 → 3+ خلال 3 أشهر)، ومعادلة حد فيزيائي Q_max = S_0 + H + I_max - E - L، مع التأكيد أن الاستبعاد لا يُطبق إلا بحدود مادية موثقة لا بتقديرات تخمينية.
- **Engineering Critique**: المبدأ المنهجي العام نُقل إلى المرحلتين 1 و2. أما اختيار SOM-BAY ومعادلة الغذاء فقد أُرجئا إلى رف المرحلة 4 لحين إتمام المراحل 1–3.
- **Decision**: أُخذ المبدأ المنهجي للانتقال، ورُحّل تطبيق SOM-BAY إلى المرحلة 4.

### [2026-11-29] Systems Tech
- **Epistemic Status**: `verified`
- **Prompt Asked**: الجولة الثانية — تقليص المستودع إلى V0 (5 مجلدات) وعقد As-Of الأدنى
- **Verbatim Council Output**:
> هيكل V0 من 5 مجلدات رئيسية (docs, data, src, tests, runs) + AGENTS.md و README.md، وسجل As-Of الأدنى بالطوابع السبعة وvintage_id وraw_sha256 وingest_run_id.
- **Engineering Critique**: اعتماد الطوابع السبعة وبصمة التحقق في الأدبيات (المرحلة 2)، وتأجيل بناء مجلدات التنفيذ src/ حتى بلوغ المرحلة 4.
- **Decision**: فصل عقد As-Of العام في المرحلة 2 عن مجلدات الكود المؤجلة للمرحلة 4.

### [2026-11-29] Sociology (بالتكامل مع خبير الأرشيفات)
- **Epistemic Status**: `deferred`
- **Prompt Asked**: الجولة الثانية — ترشيح جسرين محددين وتسمية Shared Data Trap
- **Verbatim Council Output**:
> ترشيح CHIRPS → FEWS NET (فخ التداخل: CHIRPS مدخل لـ FEWS NET) وFAO Cereals → World Bank RTFP (فخ التداخل: دمج WFP/FAO + تقديرات مفقودة Imputations).
- **Engineering Critique**: المبدأ العام لرفض البيانات المستكملة تقديرياً (Imputations) وكشف فخ البيانات المشتركة أُدرج في الأدبيات (المرحلة 2). أما المقترحان نفساهما فحُفظا في رف المرحلة 4.
- **Decision**: تجميد الجسرين في رف المرحلة 4 وتثبيت قاعدة رفض التقديرات في المرحلة 2.

### [2026-11-29] Institutional Governance
- **Epistemic Status**: `verified`
- **Prompt Asked**: الجولة الثانية — تحديد Baseline وشرط الإغلاق القطعي Kill Gate
- **Verbatim Council Output**:
> اعتماد نموذج الاستمرارية (Persistence Baseline) وبروتوكول Rolling-Origin Holdout ومقياس Brier Skill Score (BSS ≤ 0 يعني إغلاق المسار نهائياً، مع حد أدنى من الانتقالات الفعلية).
- **Engineering Critique**: هذا المبدأ العام لبوابات الإغلاق (عدم التمديد عند الفشل أمام خط الأساس البسيط) يُدرج كمبدأ معياري في المرحلة 2 و3، بينما يُضبط الاختبار الرقمي لكل محرك عند الدخول للمرحلة 4.
- **Decision**: تعميم قاعدة Kill Gate في الأدبيات والأنشطة قبل ربطها بأي محرك بعينه.

