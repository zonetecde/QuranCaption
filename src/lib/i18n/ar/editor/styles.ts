export default {
	textTags: {
		verse: {
			label: 'رقم الآية',
			help: 'رقم الآية الحالية. أثناء الصمت يظهر رقم الآية السابقة، وقبل بدء التلاوة يظهر رقم الآية الأولى.'
		},
		surah: { label: 'رقم السورة', help: 'رقم السورة من ١ إلى ١١٤.' },
		'min-range': { label: 'أول آية', help: 'رقم أول آية من هذه السورة ضمن نطاق التصدير الحالي.' },
		'max-range': { label: 'آخر آية', help: 'رقم آخر آية من هذه السورة ضمن نطاق التصدير الحالي.' },
		transliteration: { label: 'اسم السورة', help: 'اسم السورة بالحروف اللاتينية مثل Al-Fatihah.' },
		translation: {
			label: 'ترجمة تلقائية',
			help: 'ترجمة اسم السورة حسب ترجمات المشروع، وبالإنجليزية افتراضيًا.'
		},
		arabic: { label: 'القارئ بالعربية', help: 'اسم قارئ المشروع بالحروف العربية.' },
		reciter: { label: 'اسم القارئ', help: 'اسم قارئ المشروع بالحروف اللاتينية.' },
		speaker: { label: 'اسم المتحدث', help: 'اسم المتحدث بالحروف اللاتينية.' },
		speakerArabic: { label: 'المتحدث بالعربية', help: 'اسم المتحدث بالحروف العربية.' },
		id: { label: 'رقم الفهرس', help: 'رقم هذا الشخص في فهرس التطبيق.' },
		number: { label: 'رقم الآية', help: 'رقم الآية المرتبطة بهذا المقطع.' },
		br: { label: 'سطر جديد', help: 'يبدأ ما يلي من النص في سطر جديد.' },
		language: {
			label: 'لغات أخرى',
			help: 'يترجم اسم السورة إلى هذه اللغة بغض النظر عن ترجمات المشروع.'
		}
	},
	saveStylesTooltip: 'احفظ الأنماط واستكشف الإعدادات المسبقة للمجتمع',
	presetsLabel: 'الإعدادات المسبقة',
	chooseTarget: 'اختر هدفا',
	subtitlesSelected: 'عدد المقاطع النصية المحددة: {count}. لن تُطبّق الأنماط إلا على التحديد.',
	clearSelection: 'مسح التحديد',
	visualMerge: 'الدمج البصري',
	visualMergeDescription: 'دمج العرض الذي يظهر على الشاشة فقط.',
	arabic: 'العربية',
	translation: 'الترجمة',
	both: 'كلاهما',
	unmergeGroup: 'إلغاء دمج المجموعة',
	videoClipsSelected:
		'عدد مقاطع الوسائط المحددة: {count}. لن تُطبّق أنماط التراكب وإطار الفيديو إلا على التحديد.',
	cannotEditGlobalWithSelection:
		'لا يمكنك تحرير الأنماط العامة عند تحديد مقاطع الترجمة. امسح التحديد لتحرير الأنماط العامة.',
	customText: 'نص مخصص',
	customImage: 'صورة مخصصة',
	resetOverrideSelection: 'إعادة تعيين التجاوز للاختيار',
	loadingFonts: 'جارٍ تحميل الخطوط...',
	errorLoadingFonts: 'خطأ في تحميل الخطوط: {error}',
	searchFonts: 'البحث عن الخطوط...',
	noFontsFound: 'لم يتم العثور على الخطوط',
	importFontFromFile: 'استيراد من ملف',
	fontFiles: 'ملفات الخطوط',
	fontImportError: 'لا يمكن استيراد ملف الخط هذا.',
	usePreviewCursorTime: 'استخدم وقت مؤشر المعاينة',
	arabicCalligraphyUnavailable: 'نص عربي عادي',
	presetNameLabel: 'الاسم',
	presetNamePlaceholder: 'أسلوب القرآن النظيف',
	authorLabel: 'المؤلف',
	authorPlaceholder: 'اسمك',
	tagsPlaceholder: 'نظيفة، المقطع النصي، جريئة',
	descriptionPlaceholder: 'صف بإيجاز أين يعمل هذا النمط بشكل أفضل.',
	styleOverlaysToInclude: 'تراكبات النمط المراد تضمينها',
	likePreset: 'مثل الإعداد المسبق',
	downloadAndApply: 'تحميل وتطبيق',
	minimalQuran: 'الحد الأدنى من القرآن'
} as const;
