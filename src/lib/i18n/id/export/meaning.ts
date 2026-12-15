export default {
	meaning: {
		mode: 'Berdasarkan makna',
		title: 'Asisten AI untuk cuplikan',
		description:
			'Usulkan cuplikan yang bisa dipahami secara mandiri dari keseluruhan ceramah. Setiap cuplikan memuat pengantar, penjelasan, dan kesimpulan sesuai batas durasi. Topik yang membutuhkan waktu lebih lama akan dilewati.',
		maxDuration: 'Durasi maksimum cuplikan (detik)',
		preferencesHint: 'Misalnya, fokus pada kesabaran atau utamakan nasihat praktis.',
		generate: 'Usulkan cuplikan',
		generating: 'Menganalisis seluruh ceramah…',
		apply: 'Gunakan saran ini',
		empty: 'Buka asisten AI untuk mendapatkan saran cuplikan lengkap dari ceramahmu.',
		noResults:
			'Tidak ada cuplikan lengkap yang sesuai dengan durasi ini. Tambah batas durasi atau coba lagi.',
		noTranscript: 'Tambahkan transkrip sebelum meminta saran cuplikan.',
		invalidDuration: 'Masukkan durasi maksimum setidaknya satu detik.',
		invalidResponse:
			'Respons berisi cuplikan yang tidak valid, bertumpang tindih, atau terlalu panjang. Buat respons baru dengan cuplikan lengkap yang sesuai dengan batas durasi.',
		requestError: 'Gagal membuat cuplikan. Periksa pengaturan AI dan coba lagi.',
		sourceChanged: 'Transkrip telah berubah. Buat saran cuplikan baru.',
		selectionHint:
			'Pilih satu cuplikan, atau tekan Ctrl/Cmd sambil mengeklik untuk memilih beberapa cuplikan sebagai video terpisah.',
		exportSelected: 'Ekspor cuplikan terpilih'
	}
} as const;
