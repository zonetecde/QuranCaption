export default {
	translateVideoWithAi: 'Terjemahkan video dengan AI',
	aiTranslationTitle: 'Terjemahan video dengan AI',
	aiTranslationScope: 'Takarir yang akan diterjemahkan',
	aiTranslationScopeMissing: 'Terjemahan yang belum ada, gagal, dan ditandai',
	aiTranslationScopeAi: 'Terjemahan yang belum ada, gagal, ditandai, dan hasil AI',
	aiTranslationScopeAll: 'Semua terjemahan, termasuk terjemahan manual',
	aiTranslationPreferences: 'Preferensi tambahan',
	aiTranslationSalawatSymbol: 'Tulis selawat sebagai ﷺ',
	aiTranslationSalawatSymbolHint:
		'Jika dinonaktifkan, AI menulis selawat secara lengkap dalam bahasa tujuan.',
	aiTranslationPreferencesHint:
		'Misalnya, gunakan bahasa Prancis sederhana atau tulis nama Yusuf sebagai Yousouf.',
	aiTranslationAdvanced: 'Opsi lanjutan',
	aiTranslationStop: 'Hentikan setelah permintaan saat ini selesai',
	aiTranslationStopping: 'Menunggu permintaan saat ini selesai sebelum berhenti…',
	aiTranslationStopped: 'Penerjemahan dihentikan. Terjemahan yang sudah selesai tetap disimpan.',
	aiTranslationStopHint:
		'Permintaan yang sudah dikirim mungkin tetap diproses hingga selesai dan dikenai biaya. Tidak ada bagian baru yang akan diproses.',
	aiTranslationPreview: 'Pratinjau terjemahan',
	aiTranslationWaiting: 'Menerjemahkan… Teks akan muncul setelah bagian ini lolos validasi.',
	aiTranslationSourceChanged:
		'Proyek atau takarir berubah selama penerjemahan. Jalankan penerjemahan lagi.',
	aiTranslationOpenSettings: 'Buka pengaturan AI teks',
	aiTranslationSubtitle: 'Terjemahkan takarir terstruktur ke dalam bahasa {language}.',
	aiTranslatedStatus: 'Diterjemahkan oleh AI',
	manuallyTranslatedStatus: 'Diterjemahkan secara manual',
	percentageTranslated: 'Persentase yang diterjemahkan:',
	aiTranslationEligibleCount: '{count} takarir siap diterjemahkan',
	aiTranslationIslamicTerms: 'Istilah Islam dalam bahasa Arab',
	aiTranslationIslamicTermsDescription:
		'Pilih cara menampilkan istilah teknis bahasa Arab di seluruh terjemahan.',
	aiTranslationTermsTranslated: 'Hanya terjemahan istilah — ilmu hukum Islam',
	aiTranslationTermsBoth: 'Terjemahan istilah dan istilah Arab — ilmu hukum Islam (fikih)',
	aiTranslationTermsTransliterated: 'Hanya istilah Arab — fikih',
	aiTranslationNoEligible: 'Saat ini tidak ada takarir yang sesuai dengan opsi terpilih.',
	aiTranslationOverwriteManualQuran: 'Timpa terjemahan Al-Qur’an manual',
	aiTranslationStart: 'Terjemahkan video',
	aiTranslationPreparing: 'Menyiapkan bagian terstruktur...',
	aiTranslationBatchProgress: 'Menerjemahkan bagian {current} dari {total}...',
	aiTranslationCompleted: '{count} takarir berhasil diterjemahkan.',
	aiTranslationFailed: '{count} takarir gagal diterjemahkan.',
	aiTranslationProviderMissing:
		'Atur endpoint, model, dan kunci API untuk AI teks di Pengaturan terlebih dahulu.',
	aiTranslationNeedsReview:
		'Beberapa bagian perlu diperiksa. Editor kini hanya menampilkan terjemahan yang perlu ditinjau.',
	aiTranslationUnclearOutput:
		'AI mengembalikan catatan ketidakpastian alih-alih terjemahan yang bisa digunakan. Periksa susunan kata dalam teks sumber dan terjemahkan ulang bagian ini.'
} as const;
