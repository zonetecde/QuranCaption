export default {
	customDimensions: 'أبعاد مخصصة',
	videoQualityOrientation: 'جودة الفيديو واتجاهه',
	setResolutionOrientation:
		'قم بتعيين الدقة والاتجاه للفيديو المُصدر. الدقة مقفلة على أبعاد المشروع الحالية.',
	quranCaptionPromotion: 'تعزيز التسمية التوضيحية للقرآن',
	addQuranCaptionPromotion: 'إضافة بطاقة ترويج للتعليق على القرآن الكريم',
	quranCaptionPromotionDescription:
		'إضافة بطاقة مدتها 3 ثوانٍ تحمل شعار المصحف وموقع الويب قبل الفيديو أو بعده.',
	quranCaptionPromotionPosition: 'موقف الترويج',
	quranCaptionPromotionAtStart: 'في البداية',
	quranCaptionPromotionAtEnd: 'في النهاية',
	performanceSettings: 'إعدادات الأداء',
	setFpsDescription:
		'قم بتعيين الإطارات في الثانية للفيديو المصدر. تؤدي القيم الأعلى إلى تشغيل أكثر سلاسة ولكن بأحجام ملفات أكبر.',
	videoFileName: 'اسم ملف الفيديو وموقع التصدير',
	enterFileName:
		'أدخل اسمًا لملف الفيديو الخاص بك. سيتم استخدام الاسم كاسم ملف للفيديو الذي تم تصديره.',
	extensionAddedAutomatically: 'سيتم إضافة الامتداد (.mp4/.webm/.mov) تلقائيًا.',
	exportFileName: 'اسم الملف',
	enterExportFileName: 'أدخل اسم ملف لهذا التصدير. اتركه فارغًا لاستخدام الاسم الافتراضي.',
	fileExtensionAddedAutomatically: 'سيتم إضافة امتداد الملف تلقائيًا.',
	chooseExportLocation: 'اختر المكان الذي سيتم حفظ مقاطع الفيديو المصدرة الخاصة بك.',
	exportButton: 'تصدير الفيديو',
	startExportDescription: 'ابدأ عملية تصدير الفيديو بالنطاق الزمني الذي حددته',
	exportLowConfidenceReviewWarning:
		'تحذير: يحتوي مشروعك على ترجمة (عناوين) فرعية منخفضة الثقة {count}.',
	exportMissingWordsReviewWarning: 'تحذير: يحتوي مشروعك على مقطع نصي {count} مع كلمات مفقودة.',
	exportTranslationReviewWarning:
		'تحذير: يحتوي مشروعك على ترجمة (ترجمات) {count} تحتاج إلى مراجعة.',
	exportReviewAcknowledgement:
		'أدرك أن الفيديو الخاص بي قد يحتوي على أخطاء إذا لم أراجع هذه المشكلات.',
	advancedSettings: 'الإعدادات المتقدمة',
	controlExportPerformance: 'تكوين تصفية التلاوة، والخلفية، والترميز، والأداء.',
	exportOnlyRecitation: 'تصدير التلاوة فقط',
	exportOnlyRecitationDescription:
		'يصدر التلاوة مع الاحتفاظ بالبسملة والاستغاثة والأمين، ويتخطى التكبيرات والتسليم وغيرها من المقاطع غير القرآنية والصمت الطويل.',
	recitationContent: 'محتوى التلاوة',
	recitationCutMargin: 'هامش القطع (مللي ثانية)',
	recitationCutMarginDescription: 'يحافظ على هذا القدر من الصوت قبل وبعد كل قطع تلاوة.',
	recitationMinimumSilence: 'الحد الأدنى من الصمت للقطع (مللي ثانية)',
	recitationMinimumSilenceDescription: 'تبقى فترات التوقف الطبيعية الأقصر في التصدير.',
	noRecitationInExportRange: 'لم يتم العثور على تلاوة للقرآن الكريم في نطاق التصدير المحدد.',
	noContentAfterSkips: 'تغطي نطاقات التخطي عملية التصدير بأكملها. احتفظ بقسم واحد على الأقل.',
	background: 'الخلفية',
	addRandomBackground: 'إضافة خلفية عشوائية للفيديو',
	addRandomBackgroundDescription:
		'يعمل فقط عندما يكون مسار الفيديو فارغًا. سيتم استخدام صورة أو فيديو عشوائي للتصدير.',
	selectRandomBackgroundFolder: 'حدد مجلد تجمع الخلفية',
	randomBackgroundFolderDescription:
		'يمكن اختيار الصور ومقاطع الفيديو مباشرة داخل هذا المجلد بشكل عشوائي لكل عملية تصدير.',
	exportWithoutBackground: 'تصدير بدون خلفية',
	rendersOnlyOverlay: 'يعرض فقط التراكب بالشفافية (alpha).',
	transparentExportFormat: 'تنسيق تصدير شفاف',
	movQtrleRecommended: 'MOV (QTRLE ألفا) - مستحسن',
	webmVp9: 'ويب إم (VP9 ألفا)',
	movQtrleCompatibility: 'يعمل MOV (QTRLE alpha) على تحسين التوافق مع أدوات التحرير.'
} as const;
