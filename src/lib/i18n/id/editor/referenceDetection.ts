export default {
	referenceDetection: {
		title: 'Deteksi kutipan dan ayat Al-Qur’an',
		description: 'Tinjau saran AI sebelum menambahkan kutipan dan ayat Al-Quran.',
		quran: 'Kutipan Al-Qur’an',
		citations: 'Kutipan lain',
		start: 'Cari kutipan',
		analyzing: 'Menganalisis kutipan dan konteks',
		apply: 'Terapkan anotasi terpilih',
		applyAll: 'Terapkan semua anotasi yang terdeteksi',
		before: 'Sebelum',
		after: 'Sesudah',
		confirmed: 'Dikonfirmasi',
		uncertain: 'Perlu ditinjau',
		rejected: 'Ditolak',
		noResults: 'Tidak ditemukan kutipan.',
		preview: 'Pratinjau takarir',
		proposals: 'Usulan',
		selectProposal: 'Pilih usulan',
		complete: 'Anotasi diterapkan. Kamu bisa membatalkan perubahan ini.',
		notice:
			'AI menilai konteks, dapat menolak kecocokan ayat yang ditemukan secara lokal, dan dapat menemukan kecocokan baru. Ungkapan keagamaan sehari-hari tidak otomatis dianggap sebagai kutipan Al-Qur’an. Deteksi kutipan ucapan seseorang tidak memastikan kebenaran sumbernya.',
		preserved:
			'Waktu takarir, jeda kosong, dan anotasi yang ada tetap dipertahankan. Periksa terjemahan teks yang terbelah oleh anotasi baru.',
		skipped: 'Bagian dengan gaya khusus atau pemetaan kata dilindungi.',
		keyRequired: 'Tambahkan kunci API di pengaturan AI teks untuk mendeteksi kutipan.',
		chooseCategory: 'Pilih setidaknya satu kategori kutipan.',
		noText: 'Tidak ditemukan teks takarir yang bisa diedit.',
		corpusError: 'Gagal memuat teks Al-Qur’an. Coba lagi atau nonaktifkan deteksi ayat.',
		requestError: 'Permintaan ke AI teks gagal. Periksa kunci, endpoint, model, dan kuota akunmu.',
		invalidResponse:
			'AI mengembalikan rentang kutipan yang tidak valid atau melewatkan penilaian salah satu calon kutipan. Tidak ada perubahan yang diterapkan.',
		sourceChanged:
			'Proyek atau takarir telah berubah. Jalankan deteksi lagi sebelum menerapkan anotasi.',
		unverifiedQuran:
			'Referensi Al-Qur’an ini tidak cocok dengan kata-kata dalam transkripsi sehingga tidak bisa diterapkan secara otomatis.',
		overlappingProposal:
			'Rentang ini bertumpang tindih dengan usulan lain yang sudah dikonfirmasi. Tinjau secara manual.',
		invalidSelection:
			'Hanya usulan yang sudah dikonfirmasi dan tidak bertumpang tindih yang bisa diterapkan.'
	}
} as const;
