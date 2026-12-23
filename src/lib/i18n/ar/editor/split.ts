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
	latestAiSemanticSplitRun: 'آخر تقسيم دلالي بالذكاء الاصطناعي',
	aiSemanticSplitStarting:
		'بدء التقسيم الدلالي بالذكاء الاصطناعي. عدد المقاطع: {segments}، عدد الدفعات: {batches}.',
	aiSemanticSplitBatchQueued: '{label}: عدد المقاطع: {segments}، عدد الكلمات: {words}.',
	aiSemanticSplitAppliedSegments: 'المقاطع التي قُسّمت حسب المعنى: {applied}/{total}.',
	aiSemanticSplitRunSummary:
		'المقاطع المعالجة: {successful}/{total}. عدد التقسيمات: {splits}. المقاطع التي واجهت مشكلات: {failed}.',
	aiSemanticSplitCompletedWithIssues:
		'اكتمل تقسيم الذكاء الاصطناعي مع وجود مشكلات. انظر سجل النشاط.',
	aiSemanticSplitApplied: 'عدد التقسيمات الدلالية المطبّقة: {count}.',
	aiSemanticSplitMissingWbw: 'عدد المقاطع التي لن تُقسّم لعدم توفر توقيت الكلمات: {count}.',
	splitWbwRequired:
		'لن يعمل هذا إلا مع الترجمات المصاحبة التي تحتوي على طوابع زمنية لكل كلمة على حدة.',
	waqfDescription:
		'تظل المقاطع التي لا تحتوي على علامة الوقف كما هي، حتى لو تجاوزت حدود الكلمات/المدة.'
} as const;
