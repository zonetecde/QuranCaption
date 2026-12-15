export default {
	customDimensions: 'Dimensi khusus',
	videoQualityOrientation: 'Kualitas & Orientasi Video',
	setResolutionOrientation:
		'Atur resolusi dan orientasi video hasil ekspor. Resolusi dikunci mengikuti dimensi proyek saat ini.',
	quranCaptionPromotion: 'Promosikan Quran Caption',
	addQuranCaptionPromotion: 'Tambahkan kartu promosi Quran Caption',
	quranCaptionPromotionDescription:
		'Tambahkan kartu 3 detik dengan logo dan situs web Quran Caption sebelum atau sesudah video.',
	quranCaptionPromotionPosition: 'Posisi promosi',
	quranCaptionPromotionAtStart: 'Di awal',
	quranCaptionPromotionAtEnd: 'Di akhir',
	performanceSettings: 'Pengaturan performa',
	setFpsDescription:
		'Atur laju bingkai (fps) untuk video hasil ekspor. Nilai lebih tinggi membuat pemutaran lebih halus tapi ukuran file lebih besar.',
	videoFileName: 'Nama File Video & Lokasi Ekspor',
	enterFileName:
		'Masukkan nama file video Anda. Nama ini akan dipakai sebagai nama file hasil ekspor.',
	extensionAddedAutomatically: 'Ekstensi (.mp4/.webm/.mov) akan ditambahkan otomatis.',
	exportFileName: 'Nama berkas',
	enterExportFileName:
		'Masukkan nama berkas untuk ekspor ini. Kosongkan untuk menggunakan nama bawaan.',
	fileExtensionAddedAutomatically: 'Ekstensi berkas akan ditambahkan secara otomatis.',
	chooseExportLocation: 'Pilih lokasi penyimpanan video hasil ekspor Anda.',
	exportButton: 'Ekspor Video',
	startExportDescription: 'Mulai proses ekspor video dengan rentang waktu yang Anda pilih',
	exportLowConfidenceReviewWarning:
		'Perhatian: proyek Anda memiliki {count} takarir dengan kepercayaan rendah.',
	exportMissingWordsReviewWarning:
		'Perhatian: proyek Anda memiliki {count} takarir dengan kata-kata yang hilang.',
	exportTranslationReviewWarning:
		'Perhatian: proyek Anda memiliki {count} terjemahan yang perlu ditinjau.',
	exportReviewAcknowledgement:
		'Saya memahami bahwa proyek saya mungkin berisi kesalahan jika saya tidak meninjau masalah ini.',
	advancedSettings: 'Pengaturan lanjutan',
	controlExportPerformance: 'Atur filter tilawah, latar belakang, codec, dan performa.',
	exportOnlyRecitation: 'Ekspor hanya tilawah',
	exportOnlyRecitationDescription:
		"Mengekspor tilawah dengan tetap menyertakan basmala, isti'adha, dan Amin, serta melewati takbir, taslim, bagian non-Qur’an lainnya, dan jeda panjang.",
	recitationContent: 'Konten tilawah',
	recitationCutMargin: 'Margin potongan (ms)',
	recitationCutMarginDescription:
		'Mempertahankan durasi audio ini sebelum dan sesudah setiap potongan tilawah.',
	recitationMinimumSilence: 'Jeda minimum untuk dipotong (ms)',
	recitationMinimumSilenceDescription: 'Jeda alami yang lebih pendek tetap dipertahankan.',
	noRecitationInExportRange:
		'Tidak ada tilawah Al-Qur’an yang ditemukan dalam rentang ekspor yang dipilih.',
	noContentAfterSkips:
		'Rentang yang dilewati mencakup seluruh ekspor. Sisakan setidaknya satu bagian.',
	background: 'Latar belakang',
	addRandomBackground: 'Tambahkan latar belakang acak ke video',
	addRandomBackgroundDescription:
		'Hanya berfungsi jika trek video kosong. Gambar atau video acak akan digunakan untuk ekspor.',
	selectRandomBackgroundFolder: 'Pilih folder kumpulan latar belakang',
	randomBackgroundFolderDescription:
		'Gambar dan video yang berada langsung di folder ini dapat dipilih secara acak untuk setiap ekspor.',
	exportWithoutBackground: 'Ekspor tanpa latar belakang',
	rendersOnlyOverlay: 'Hanya merender overlay dengan transparansi (alpha).',
	transparentExportFormat: 'Format ekspor transparan',
	movQtrleRecommended: 'MOV (QTRLE alpha) — Direkomendasikan',
	webmVp9: 'WEBM (VP9 alfa)',
	movQtrleCompatibility:
		'MOV (QTRLE alpha) memberi kompatibilitas yang lebih baik dengan tool editing.'
} as const;
