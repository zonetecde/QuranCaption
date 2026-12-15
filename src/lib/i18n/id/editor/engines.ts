export default {
	prepareMethod: 'Siapkan metode ini',
	prepareMethodCloudDesc: 'Tidak perlu instalasi lokal.',
	prepareMethodLocalV2Desc: 'Instal paket lokal yang diperlukan dan atur token Hugging Face Anda.',
	prepareMethodLegacyDesc: 'Instal dependensi lokal versi lama.',
	cloudMethodDescription:
		'Metode ini dijalankan di server jarak jauh dan tidak memerlukan paket Python lokal.',
	huggingFaceTokenLabel: 'Token unduhan model lokal',
	hfTokenRequiredHint: 'Diperlukan untuk model lokal privat Quranic Universal Aligner.',
	updateToken: 'Perbarui token',
	setToken: 'Atur token',
	clearToken: 'Hapus token',
	requiredLocalPackages: 'Paket lokal yang diperlukan',
	checkingLocalEngines: 'Memeriksa mesin lokal di latar belakang...',
	chooseMethodLabel: 'Pilih metode',
	chooseMethodDesc:
		'Pilih metode paling sederhana sesuai kebutuhan Anda. Opsi lanjutan tetap dapat diubah nanti.',
	quranicUniversalAlignerLabel: 'Quranic Universal Aligner',
	bestOverallQuality: 'Kualitas keseluruhan terbaik dan pengaturan termudah',
	usesOfficialRemote:
		'Menggunakan Quranic Universal Aligner resmi di server jarak jauh. Disarankan untuk sebagian besar pengguna.',
	privateLocalQuranicAlignerLabel: 'Quranic Universal Aligner lokal privat',
	bestLocalAccuracy: 'Akurasi lokal terbaik',
	privateLocalQuranicAlignerDetail:
		'Berjalan di perangkat Anda dengan komponen lokal privat Quranic Universal Aligner. Memerlukan konfigurasi Python dan token Hugging Face.',
	quranwordtimingLabel: 'Penyelarasan kata Quran Karim',
	quranwordtimingDesc: 'Ayahs Aligner - Tanpa koneksi internet',
	quranwordtimingDetail:
		"Pengenalan bacaan Al-Qur'an dan penyelarasan penanda waktu per kata secara luring.",
	quranwordtimingDownloadSizeHint:
		'Unduhan satu kali: ~150 MB (~75 MB paket + ~74 MB model). Setelah itu, dapat digunakan sepenuhnya secara luring.',
	offlineLabel: 'Luring',
	advancedLabel: 'Lanjutan',
	importHuggingFaceJson: 'Impor JSON Hugging Face',
	importMultiAlignerJson: 'Impor JSON Multi-Aligner',
	importMultiAlignerJsonDesc:
		'Tempel atau lepas hasil ekspor JSON yang dibuat di luar aplikasi, lalu terapkan langsung ke linimasa.',
	quranMultiAlignerExport: 'Ekspor Quran Multi-Aligner',
	openHuggingFaceSpace: 'Buka Hugging Face Space',
	dragAndDropJsonFile: 'Seret dan lepas berkas `.json` Anda di jendela aplikasi',
	browseJsonFile: 'Pilih berkas JSON',
	loadedFileLabel: 'Berkas yang dimuat',
	rawJsonContentLabel: 'Isi JSON mentah',
	pasteJsonContentPlaceholder: 'Tempel isi hasil ekspor JSON di sini',
	tokenRequiredHint: 'Metode ini memerlukan token Hugging Face yang valid agar dapat dijalankan.',
	legacyV1ReviewHint:
		'Legacy V1 adalah metode cadangan versi lama dengan kualitas penyelarasan yang lebih rendah.',
	noAudioDetectedWarning: 'Tidak ada klip audio yang terdeteksi di linimasa saat ini.'
} as const;
