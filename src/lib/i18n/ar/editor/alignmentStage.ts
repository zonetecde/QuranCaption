export default {
	alignmentStage: {
		preparing: 'تحضير الصوت',
		uploading: 'جارٍ تحميل الصوت',
		uploaded: 'اكتمل التحميل',
		queued_gpu: 'في انتظار GPU',
		queued_cpu: 'في انتظار وحدة المعالجة المركزية',
		segmenting: 'إيجاد حدود التلاوة',
		transcribing: 'نسخ التلاوة',
		matching: 'مطابقة آيات القرآن',
		timing_words: 'توقيت كل كلمة',
		building: 'نتائج البناء',
		splitting: 'إنشاء مقطع نصي واحد لكل آية',
		processing: 'معالجة الصوت'
	}
} as const;
