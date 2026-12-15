export default {
	aiBoldStarting:
		'Memulai penebalan teks dengan AI untuk {segments} segmen dalam {batches} kelompok.',
	aiBoldSegments: 'AI menebalkan teks pada {applied}/{total} segmen.',
	aiBoldDescription:
		'AI hanya mengganti format tebal pada segmen yang diproses. Format miring dan garis bawah tetap dipertahankan.',
	aiBoldRunHint:
		'AI menerima teks Arab dan kata-kata terjemahan yang diberi indeks. AI hanya boleh mengembalikan indeks kata dalam format JSON.',
	runningAiBold: 'AI sedang menebalkan teks...',
	runAiBold: 'Tebalkan teks dengan AI',
	aiBoldInProgress: 'AI sedang menebalkan teks',
	latestAiBoldRun: 'Penebalan teks dengan AI terakhir',
	aiBoldSubtitle:
		'Pilih edisi dan rentang waktu. Penyedia AI teks Anda hanya akan mengembalikan indeks kata yang perlu ditebalkan.',
	aiBoldNoteHint:
		'Catatan ini disimpan di pengaturan umum dan ditambahkan ke instruksi tetap AI. AI tetap hanya mengembalikan indeks kata.',
	includeBoldSegments: 'Sertakan segmen yang sudah berisi teks tebal',
	includeBoldSegmentsHint:
		'Jika diaktifkan, AI dapat mengganti format tebal pada segmen yang sudah berisi teks tebal.',
	trimStarting: 'Memulai pemangkasan lanjutan untuk {verses} ayat dalam {batches} kelompok.',
	trimBatchQueued: '{label}: {verses} ayat, {words} kata.',
	trimAligned:
		'Penyelarasan diterapkan pada {applied}/{total} ayat lengkap dengan {segments} segmen yang selaras.',
	trimBatchRejected: 'Tidak ada ayat dalam kelompok ini yang lolos validasi.',
	trimRemappingFailed:
		'{count} segmen dipertahankan dan ditandai sebagai kesalahan AI karena pemetaan ulang rentang kata gagal.',
	trimSummary:
		'{successful}/{total} kelompok berhasil sepenuhnya. AI menetapkan {segments} segmen. {errors} segmen ditandai sebagai kesalahan AI dan perlu ditinjau. Total ada {failed} ayat yang bermasalah.',
	noEligibleVersesTitle: 'Tidak ada ayat yang memenuhi syarat',
	trimAlreadyComplete: 'Pemangkasan lanjutan untuk edisi yang dipilih tampaknya sudah selesai.',
	latestRunRecap: 'Ringkasan proses terakhir',
	fullySuccessfulBatches: 'Kelompok yang sepenuhnya berhasil',
	aiSetSegments: 'Segmen yang ditetapkan AI',
	aiErrorSegments: 'Segmen dengan kesalahan AI yang perlu ditinjau',
	rejectedVerses: 'Ayat yang ditolak saat validasi',
	cleanVersesHint: '{count} ayat berhasil dipotong oleh AI.',
	problemVersesHint:
		'Validasi atau pemetaan ulang gagal untuk {count} ayat. Lihat log aktivitas untuk mengetahui penyebabnya.',
	running: 'Sedang berjalan...',
	runAdvancedAiTrimming: 'Jalankan pemangkasan lanjutan dengan AI',
	promptEstimate: 'Perkiraan hanya berdasarkan ukuran perintah dan keluaran.',
	unknownModelCost: 'Biaya untuk satu atau beberapa model khusus tidak tersedia.',
	reasoningCost: 'Tingkat penalaran dapat meningkatkan biaya sebenarnya.'
} as const;
