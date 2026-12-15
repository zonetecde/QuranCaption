export default {
	prepareMethod: 'تحضير هذه الطريقة',
	prepareMethodCloudDesc: 'لا يلزم التثبيت المحلي.',
	prepareMethodLocalV2Desc:
		'قم بتثبيت الحزم المحلية المطلوبة وقم بتكوين رمز Hugging Face المميز الخاص بك.',
	prepareMethodLegacyDesc: 'تثبيت التبعيات المحلية القديمة.',
	cloudMethodDescription: 'تعمل هذه الطريقة عن بعد ولا تحتاج إلى حزم Python المحلية.',
	huggingFaceTokenLabel: 'رمز تنزيل النموذج المحلي',
	hfTokenRequiredHint: 'مطلوب لموديلات المحاذاة القرآنية العالمية الخاصة المحلية.',
	updateToken: 'تحديث الرمز المميز',
	setToken: 'تعيين الرمز المميز',
	clearToken: 'رمز واضح',
	requiredLocalPackages: 'الحزم المحلية المطلوبة',
	checkingLocalEngines: 'فحص المحركات المحلية في الخلفية...',
	chooseMethodLabel: 'اختر طريقة',
	chooseMethodDesc: 'اختر أبسط طريقة لموقفك. لا يزال بإمكانك تغيير الخيارات المتقدمة لاحقًا.',
	quranicUniversalAlignerLabel: 'محاذاة قرآنية عالمية',
	bestOverallQuality: 'أفضل جودة شاملة وأسهل إعداد',
	usesOfficialRemote: 'يستخدم المصفف القرآني العالمي الرسمي عن بعد. يوصى به لمعظم المستخدمين.',
	privateLocalQuranicAlignerLabel: 'مصفف قرآني عالمي خاص محلي',
	bestLocalAccuracy: 'أفضل دقة محلية',
	privateLocalQuranicAlignerDetail:
		'يعمل على جهازك باستخدام مكدس محاذاة القرآن الكريم المحلي الخاص. يتطلب إعداد Python ورمز Hugging Face.',
	quranwordtimingLabel: 'محاذاة كلمات القرآن الكريم',
	quranwordtimingDesc: 'Ayahs Aligner - لا يتطلب الإنترنت',
	quranwordtimingDetail:
		'التعرف على الكلام القرآني دون اتصال بالإنترنت ومحاذاة الطابع الزمني لكل كلمة على حدة.',
	quranwordtimingDownloadSizeHint:
		'تنزيل لمرة واحدة: حوالي 150 ميغابايت (~75 ميغابايت حزم + ~74 ميغابايت نماذج). يعمل بعد ذلك دون اتصال بالإنترنت تمامًا.',
	offlineLabel: 'غير متصل',
	advancedLabel: 'متقدم',
	importHuggingFaceJson: 'استيراد معانقة الوجه JSON',
	importMultiAlignerJson: 'استيراد متعدد المحاذاة JSON',
	importMultiAlignerJsonDesc:
		'قم بلصق أو إسقاط تصدير JSON الذي تم إنشاؤه خارج التطبيق، ثم قم بتطبيقه مباشرة على مخططك الزمني.',
	quranMultiAlignerExport: 'تصدير مصحف متعدد المحاذاة',
	openHuggingFaceSpace: 'فتح مساحة الوجه المعانقة',
	dragAndDropJsonFile: 'قم بسحب وإسقاط ملف `.json` الخاص بك في نافذة التطبيق',
	browseJsonFile: 'تصفح ملف JSON',
	loadedFileLabel: 'تم تحميل الملف',
	rawJsonContentLabel: 'محتوى JSON الخام',
	pasteJsonContentPlaceholder: 'الصق محتوى تصدير JSON هنا',
	tokenRequiredHint:
		'تتطلب هذه الطريقة رمزًا مميزًا صالحًا لـ Hugging Face قبل أن تتمكن من التشغيل.',
	legacyV1ReviewHint: 'Legacy V1 عبارة عن مسار احتياطي أقدم بجودة محاذاة أقل.',
	noAudioDetectedWarning: 'لم يتم اكتشاف أي مقطع صوتي في المخطط الزمني الحالي.'
} as const;
