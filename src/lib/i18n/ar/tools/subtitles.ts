export default {
	shiftAllSubtitles: 'تحويل كافة الترجمات',
	mergeAllSubtitles: 'دمج جميع الترجمات',
	mergeVerseScope: 'نطاق الدمج',
	mergeSameVerse: 'داخل الآية نفسها فقط',
	mergeAcrossVerses: 'عبر الآيات',
	importSrtTranslation: 'استيراد ترجمة SRT',
	srtFileFilter: 'ملفات الترجمة SRT',
	srtImportSuccess: 'تم استيراد "{fileName}" وترجمات مشروع {count} المطابقة.',
	srtImportError: 'تعذر استيراد ترجمة SRT.',
	srtNoSubtitles: 'لا يحتوي هذا المشروع على ترجمة للقرآن الكريم للترجمة.',
	srtNoMatches: 'لا يمكن مطابقة أي ترجمات SRT لهذا المشروع.',
	shiftDescription: 'انقل كافة الترجمات للأمام أو للخلف في الوقت المناسب',
	shiftBody:
		'انقل كافة الترجمات للأمام أو للخلف بمقدار محدد. استخدم القيم الموجبة للتحرك لليمين، والقيم السلبية للتحرك لليسار.',
	backward: 'إلى الخلف (يسار)',
	forward: 'إلى الأمام (يمين)',
	shiftAmount: 'مبلغ التحول',
	applyFromTime: 'التقديم من الوقت (ثواني)',
	usePlayhead: 'استخدم رأس التشغيل',
	subtitlesBeforeTimeStay:
		'الترجمات التي تبدأ قبل هذا الوقت تبقى في مكانها. سيتم نقل الترجمات المصاحبة في هذا الوقت أو بعده فقط.',
	readyToApply: 'جاهز لتطبيق التغييرات.',
	applyShift: 'تطبيق التحول',
	enterValidShiftAmount: 'الرجاء إدخال مبلغ صالح للتحول.',
	subtitlesShifted: 'تم نقل الترجمات بواسطة {amount} {unit} إلى {direction}{scope}.',
	selectAyahRange: 'حدد نطاق آية',
	selectAyahRangeDescription: 'احتفظ فقط بمجموعة مختارة من آيات القرآن',
	ayahsAvailable: 'آيات',
	selectAyahRangeHint: 'اختر الآية الأولى والأخيرة للاحتفاظ بها.',
	cropToAyahRange: 'المحاصيل إلى نطاق آية',
	cropToAyahRangeConfirm:
		'سيتم اقتصاص الصوت والفيديو إلى {range}. سيتم حذف الترجمات وعناصر الجدول الزمني خارج نطاق الآية هذا. يكمل؟',
	noQuranSubtitlesToCrop: 'لا توجد ترجمات للقرآن متاحة للاقتصاص.',
	noAyahRangeSelected: 'اختر آية واحدة على الأقل للاحتفاظ بها.',
	ayahRangeCropSuccess: 'تم اقتصاص المشروع إلى نطاق الآية المحدد.',
	shiftPreview:
		'المقاطع النصية المراد إزاحتها: {count} من {total}. تأكد من أن أيًا منها لن يبدأ قبل 0:00.'
} as const;
