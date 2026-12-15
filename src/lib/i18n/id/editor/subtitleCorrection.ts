export default {
	subtitleCorrection: {
		convertArabicPhonetics: 'Ubah transkripsi fonetik bahasa Arab menjadi tulisan Arab',
		convertArabicPhoneticsDescription:
			'Ubah hanya kalimat atau klausa yang benar-benar berbahasa Arab. Pertahankan tulisan asli untuk kata tunggal, nama, dan ungkapan yang muncul dalam kalimat berbahasa lain.',
		warningsTitle: 'Bagian transkripsi yang perlu diperiksa',
		warningsDescription:
			'Setiap bagian berisi perkiraan terbaik AI berdasarkan konteks, meskipun belum pasti. Dengarkan, edit jika perlu, lalu konfirmasikan. Takarir ini tetap berwarna kuning dan ditandai untuk ditinjau setelah Anda menerapkan usulan atau menutup jendela ini.',
		confirmCorrection: 'Konfirmasi koreksi',
		warningText: 'Perkiraan berdasarkan konteks — perlu diperiksa',
		title: 'Koreksi kesalahan transkripsi',
		description:
			'Temukan kesalahan transkripsi yang jelas, lalu dengarkan dan pilih bagian yang perlu dikoreksi.',
		start: 'Cari kemungkinan kesalahan',
		analyzing: 'Memeriksa transkripsi dan konteks',
		introTitle: 'Tinjau kembali transkripsimu',
		introDescription:
			'AI membaca takarir sesuai konteks, menyarankan koreksi untuk kesalahan yang jelas, dan selalu mengusulkan rekonstruksi bagian yang tidak jelas untuk ditinjau.',
		conservative: 'Hanya kesalahan yang jelas',
		conservativeDescription:
			'Jika ada keraguan, AI akan mempertahankan ungkapan yang tidak biasa, dialek, nama, dan pilihan gaya bahasa.',
		reviewTitle: 'Tinjau koreksi',
		reviewDescription: 'Bandingkan setiap saran dan dengarkan rekaman asli sebelum menyetujuinya.',
		listen: 'Putar audio takarir',
		pause: 'Jeda audio takarir',
		listenHint: 'Pemutaran berhenti di akhir subtitle.',
		noAudio: 'Tidak ada audio di linimasa untuk takarir ini.',
		original: 'Transkripsi asli',
		corrected: 'Saran koreksi',
		select: 'Pilih koreksi',
		selected: 'Koreksi terpilih',
		apply: 'Terapkan koreksi terpilih',
		applyAll: 'Terapkan semua koreksi',
		noResults: 'Tidak ditemukan kesalahan transkripsi yang jelas',
		noResultsDescription: 'Tidak ada usulan perubahan. Takarir tetap sama.',
		complete: 'Koreksi diterapkan. Kamu bisa membatalkan perubahan ini.',
		notice:
			'AI hanya menggunakan teks untuk menyarankan perubahan. Dengarkan audio untuk memastikan kata yang diucapkan.',
		preserved:
			'Waktu takarir dan terjemahan yang ada dipertahankan. Waktu per kata dipertahankan jika satu kata diganti dengan satu kata lainnya. Jika tidak, penyelarasan kata akan diatur ulang.',
		skipped:
			'Takarir dengan beberapa bagian, kutipan, ayat Al-Quran, gaya khusus, pemetaan kata, atau penggabungan visual dilindungi.',
		keyRequired: 'Tambahkan kunci API di pengaturan AI teks untuk mencari kesalahan transkripsi.',
		noText: 'Tidak ditemukan teks takarir yang bisa diedit.',
		requestError: 'Permintaan ke AI teks gagal. Periksa kunci, endpoint, model, dan kuota akunmu.',
		invalidResponse: 'Koreksi dari AI tidak valid. Tidak ada perubahan yang diterapkan.',
		sourceChanged:
			'Proyek atau takarir telah berubah. Jalankan analisis lagi sebelum menerapkan koreksi.',
		invalidSelection: 'Pilih koreksi yang valid dari hasil analisis saat ini.'
	}
} as const;
