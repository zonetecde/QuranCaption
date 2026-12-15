export default {
	aiSemanticSplit: 'انقسام الذكاء الاصطناعي',
	aiSemanticSplitAssistant: 'مساعد تقسيم مدرك للمعنى بالذكاء الاصطناعي',
	aiSemanticSplitDescription:
		'اسمح لمزود الذكاء الاصطناعي للنص الخاص بك باختيار حدود المقاطع العربية الطبيعية ضمن الحد الأقصى للكلمات.',
	aiSemanticSplitExplanation:
		'يتم إرسال الترجمات المصاحبة التي تتجاوز حد الكلمات المحدد فقط. يقوم الذكاء الاصطناعي بإرجاع الحدود المفهرسة دون إعادة كتابة أي نص قرآني.',
	resultingChunks: 'القطع الناتجة',
	aiSemanticSplitRunDescription:
		'يستقبل الذكاء الاصطناعي كل كلمة عربية مفهرسة ويعيد النهايات الصحيحة ذات المعنى الأكبر.',
	runAiSemanticSplit: 'قم بتشغيل تقسيم الذكاء الاصطناعي',
	runningAiSemanticSplit: 'تشغيل تقسيم الذكاء الاصطناعي...',
	aiSemanticSplitInProgress: 'تقسيم الذكاء الاصطناعي قيد التقدم',
	latestAiSemanticSplitRun: 'أحدث عملية تقسيم لمنظمة العفو الدولية',
	aiSemanticSplitStarting:
		'بدء تقسيم الذكاء الاصطناعي لقطاع (شرائح) {segments} عبر دفعة (دفعات) {batches}.',
	aiSemanticSplitBatchQueued: '{label}: مقطع (مقاطع) {segments}، كلمات {words}.',
	aiSemanticSplitAppliedSegments: 'تم تطبيق تقسيمات ذات معنى على مقطع (مقاطع) {applied}/{total}.',
	aiSemanticSplitRunSummary:
		'تمت معالجة مقطع (مقاطع) {successful}/{total}، وتم تطبيق تقسيم (تقسيمات) {splits}، وكانت هناك مشكلات في مقطع (مقاطع) {failed}.',
	aiSemanticSplitCompletedWithIssues:
		'اكتمل تقسيم الذكاء الاصطناعي مع وجود مشكلات. انظر سجل النشاط.',
	aiSemanticSplitApplied: 'تم تطبيق {count} على تقسيمات مدركة للمعنى.',
	aiSemanticSplitMissingWbw:
		'لن يتم تقسيم الترجمة (العناوين) الفرعية {count} نظرًا لأن الطوابع الزمنية لكل كلمة على حدة مفقودة.',
	splitWbwRequired:
		'لن يعمل هذا إلا مع الترجمات المصاحبة التي تحتوي على طوابع زمنية لكل كلمة على حدة.',
	waqfDescription:
		'تظل المقاطع التي لا تحتوي على علامة الوقف كما هي، حتى لو تجاوزت حدود الكلمات/المدة.'
} as const;
