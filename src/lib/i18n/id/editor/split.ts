export default {
	aiSemanticSplit: 'Pembagian AI',
	aiSemanticSplitAssistant: 'Asisten AI Pembagian Berdasarkan Makna',
	aiSemanticSplitDescription:
		'Biarkan penyedia AI teks memilih batas potongan Arab yang alami sesuai batas kata.',
	aiSemanticSplitExplanation:
		'Hanya takarir yang melebihi batas kata yang dikirim. AI mengembalikan batas berindeks tanpa menulis ulang teks Al-Quran.',
	resultingChunks: 'Potongan hasil',
	aiSemanticSplitRunDescription:
		'AI menerima setiap kata Arab berindeks dan mengembalikan akhir potongan valid yang paling bermakna.',
	runAiSemanticSplit: 'Jalankan pembagian AI',
	runningAiSemanticSplit: 'Menjalankan pembagian AI...',
	aiSemanticSplitInProgress: 'Pembagian AI sedang berjalan',
	latestAiSemanticSplitRun: 'Pembagian AI terbaru',
	aiSemanticSplitStarting: 'Memulai pembagian AI untuk {segments} segmen dalam {batches} batch.',
	aiSemanticSplitBatchQueued: '{label}: {segments} segmen, {words} kata.',
	aiSemanticSplitAppliedSegments:
		'Pembagian berdasarkan makna diterapkan pada {applied}/{total} segmen.',
	aiSemanticSplitRunSummary:
		'{successful}/{total} segmen diproses, {splits} pembagian diterapkan, {failed} segmen bermasalah.',
	aiSemanticSplitCompletedWithIssues: 'Pembagian AI selesai dengan masalah. Lihat log aktivitas.',
	aiSemanticSplitApplied: '{count} pembagian berdasarkan makna diterapkan.',
	aiSemanticSplitMissingWbw:
		'{count} takarir tidak akan dibagi karena timestamp kata demi katanya tidak tersedia.',
	splitWbwRequired: 'Ini hanya bekerja untuk takarir yang memiliki timestamp kata demi kata.',
	waqfDescription:
		'Segmen tanpa tanda waqaf akan tetap apa adanya, meskipun melebihi batas kata/durasi.'
} as const;
