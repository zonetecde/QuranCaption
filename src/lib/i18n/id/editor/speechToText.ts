export default {
	speechToText: {
		aiTools: 'Alat AI',
		tashkeelTitle: 'Tambahkan harakat',
		tashkeelHint: 'Beri harakat pada takarir dan kutipan berbahasa Arab',
		tashkeelDescription:
			'AI menambahkan harakat pada teks asli dan kutipan berbahasa Arab. Ayat Al-Qur’an dan terjemahan tetap sama. Periksa kembali hasilnya.',
		tashkeelEmpty: 'Tidak ditemukan teks atau kutipan berbahasa Arab di luar ayat Al-Qur’an.',
		tashkeelKey: 'Tambahkan kunci API Anda di pengaturan AI teks untuk menggunakan opsi ini.',
		tashkeelInvalid:
			'Jawaban harus mempertahankan urutan dan isi setiap bagian serta hanya menambahkan harakat.',
		title: 'Transkripsi otomatis',
		description: 'Transkripsikan klip audio di linimasa dengan akun Groq atau ElevenLabs milikmu.',
		provider: 'Penyedia',
		model: 'Model',
		maxDuration: 'Durasi maksimum (detik)',
		transcribeInBatches: 'Kirim audio dalam beberapa bagian',
		batchDuration: 'Durasi tiap bagian audio (detik)',
		batchesHint: 'Berguna untuk video panjang.',
		invalidBatchDuration:
			'Pilih durasi dalam bilangan bulat antara 30 dan 600 detik untuk setiap bagian audio.',
		waiting: 'Batas permintaan tercapai. Menunggu sebelum mencoba lagi…',
		audioTooLarge:
			'Ukuran berkas audio melebihi batas penyedia. Aktifkan pengiriman dalam beberapa bagian atau kurangi durasi tiap bagian.',
		paddingBefore: 'Jeda tambahan sebelum (ms)',
		paddingAfter: 'Jeda tambahan sesudah (ms)',
		paddingHint:
			'Jeda tambahan hanya menggunakan waktu hening yang tersedia. Batas antara takarir yang berurutan tetap sama.',
		invalidPadding:
			'Masukkan bilangan bulat nol atau lebih dalam milidetik untuk setiap jeda tambahan.',
		preferences: 'Preferensi takarir',
		rearrangeTitle: 'Susun ulang takarir berdasarkan makna',
		rearrangeDescription:
			'Pilih preferensimu, lalu tinjau batas takarir yang diusulkan sebelum menerapkannya.',
		rearrangePreviewDescription:
			'Bandingkan takarir yang terdampak sebelum dan sesudah penyusunan ulang yang diusulkan.',
		rearrangeApplyAll: 'Terapkan semua usulan perubahan',
		rearrangeNoChanges: 'Tidak ada usulan perubahan takarir.',
		rearrangeAction: 'Susun ulang takarir',
		rearranging: 'Menyusun ulang takarir berdasarkan makna',
		rearrangeSkipped:
			'Beberapa klip tidak diubah jika waktu katanya tidak tersedia atau tidak konsisten, atau jika klip berisi gaya kustom atau penggabungan visual.',
		rearrangeNoTimings:
			'Tidak ditemukan takarir yang bisa diedit dengan penanda waktu per kata yang andal.',
		rearrangeSourceChanged:
			'Takarir atau proyek berubah selama pemrosesan. Penyusunan ulang tidak diterapkan.',
		rearrangeOverlap:
			'Perbaiki waktu takarir yang bertumpang tindih atau tidak valid sebelum menyusun ulang.',
		rearrangeProviderError:
			'Permintaan ke AI teks gagal. Periksa kunci API, endpoint, model, dan kuota akunmu.',
		rearrangeNotice:
			'Jeda kosong dipertahankan. Jeda terukur selama satu detik atau lebih harus menjadi batas pemisah. Periksa terjemahan setelah penataan ulang.',
		rearrangeKeyRequired:
			'Tambahkan kunci API di pengaturan AI teks untuk mengaktifkan penyusunan ulang takarir.',
		additionalPreferences: 'Preferensi tambahan',
		additionalPreferencesHint:
			'Misalnya, pertahankan tiap baris puisi sebagai satu kesatuan atau utamakan kalimat pendek.',
		keyHelp: 'Bagaimana cara mendapatkan kunci API?',
		groqKeyStep1:
			'Groq menyediakan transkripsi gratis. Buka Groq Console, lalu masuk atau buat akun.',
		groqKeyStep2: 'Di bagian API Keys, pilih Create API Key dan beri nama kuncimu.',
		groqKeyStep3: 'Buat kunci dan salin nilai yang ditampilkan.',
		elevenLabsKeyStep1:
			'ElevenLabs berbayar, tetapi menawarkan transkripsi yang lebih akurat daripada Groq. Buka ElevenLabs, lalu masuk atau buat akun.',
		elevenLabsKeyStep2: 'Buka Developers, lalu API Keys, dan buat kunci baru.',
		elevenLabsKeyStep3:
			'Beri nama kuncimu, aktifkan izin Speech to Text, lalu buat dan salin kunci tersebut.',
		keyPasteStep: 'Tempel kunci di kolom kunci API. Kunci akan disimpan secara otomatis.',
		transcriptKeySettings: 'Pengaturan kunci transkripsi',
		keyRequired: 'Tambahkan kunci API penyedia yang dipilih di Pengaturan > Kunci transkripsi.',
		overwriteConfirm:
			'Linimasa ini sudah berisi takarir. Ganti semua takarir yang ada dengan transkripsi baru? Jika transkripsi gagal, takarir yang ada tetap dipertahankan. Kamu bisa membatalkan penggantian ini.',
		openKeysPage: 'Buka halaman kunci API',
		containsArabicTerms: 'Audio mungkin juga berisi istilah bahasa Arab',
		languageHint:
			'Kosongkan untuk mendeteksi secara otomatis, atau masukkan kode bahasa seperti ar, fr, atau en.',
		textAiSettings: 'Pengaturan AI teks',
		start: 'Transkripsikan dan tambahkan takarir',
		transcribing: 'Mentranskripsikan audio',
		segmenting: 'Membagi takarir',
		complete: 'Takarir ditambahkan ke proyek.',
		noSpeech: 'Tidak ada ucapan yang terdeteksi dalam klip audio ini.',
		invalidTimings: 'Penyedia tidak mengembalikan penanda waktu per kata yang bisa digunakan.',
		invalidBoundaries: 'AI mengembalikan batas takarir yang tidak valid.',
		invalidLimits: 'Pilih 1–50 kata dan durasi 1–30 detik.',
		invalidKey: 'Masukkan kunci API yang valid untuk penyedia transkripsi yang dipilih.',
		rateLimit:
			'Kuota atau batas permintaan penyedia tercapai. Coba lagi nanti atau periksa paketmu.',
		audioError: 'Gagal mengekstrak audio. Periksa berkas sumber dan instalasi FFmpeg.',
		providerError: 'Permintaan ke penyedia transkripsi gagal. Periksa koneksi dan akunmu.',
		sourceChanged:
			'Proyek, klip audio, atau takarir berubah selama pemrosesan. Transkripsi tidak diterapkan.',
		overlap:
			'Rentang audio ini sudah berisi takarir. Pilih klip yang tidak bertumpang tindih dengan takarir yang ada.',
		noAudio: 'Tambahkan klip audio ke linimasa terlebih dahulu.',
		selectAudio: 'Klip audio di linimasa',
		saved: 'Pengaturan disimpan.',
		cancelHint:
			'Pembatalan mencegah penambahan takarir dan menghentikan permintaan berikutnya. Permintaan yang sudah dikirim mungkin tetap diproses hingga selesai dan dikenai biaya.',
		saveError: 'Gagal menyimpan pengaturan transkripsimu.'
	}
} as const;
