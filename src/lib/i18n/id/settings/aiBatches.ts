export default {
	aiBatches: {
		total: 'Permintaan untuk proses ini',
		title: 'Permintaan AI',
		description:
			'Pilih jumlah teks yang dikirim per permintaan. Pengaturan ini berlaku untuk semua proyek, dengan atau tanpa kunci API. Perubahan disimpan secara otomatis.',
		analysisTitle: 'Koreksi, referensi, dan penyusunan ulang',
		analysisDescription:
			'Ukuran yang sama digunakan untuk koreksi transkrip, deteksi referensi, dan penyusunan ulang subtitle. Tahap yang berbasis kata menggunakan batas jumlah kata yang setara.',
		translationTitle: 'Terjemahan',
		translationDescription:
			'Ukuran diatur terpisah karena terjemahan menghasilkan lebih banyak teks.',
		fewer: 'Lebih sedikit permintaan',
		more: 'Lebih banyak permintaan',
		subtitlesUnit: 'takarir per permintaan (perkiraan)',
		wordsUnit: 'kata per permintaan',
		note: 'Bagian yang lebih besar mengurangi jumlah permintaan, tetapi respons yang sangat panjang mungkin tidak lengkap atau kurang akurat. Jika ini terjadi, pilih ukuran yang lebih kecil. Ukuran terbesar mengusahakan satu permintaan jika memungkinkan. Batas panjang dan batas antarbagian tetap bisa membagi teks.',
		preview: 'Perkiraan jumlah permintaan',
		estimate:
			'Perkiraan ini dapat berubah sesuai panjang teks, jeda, dan bagian yang dilindungi. Sesuaikan ukuran di Pengaturan → Permintaan AI.'
	}
} as const;
