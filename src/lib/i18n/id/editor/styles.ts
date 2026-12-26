export default {
	textTags: {
		verse: {
			label: 'Nomor ayat',
			help: 'Nomor ayat saat ini. Saat jeda, nomor ayat sebelumnya dipakai. Sebelum tilawah dimulai, nomor ayat pertama dipakai.'
		},
		surah: { label: 'Nomor surah', help: 'Nomor surah dari 1 hingga 114.' },
		'min-range': {
			label: 'Ayat awal',
			help: 'Nomor ayat pertama dari surah ini dalam rentang ekspor saat ini.'
		},
		'max-range': {
			label: 'Ayat akhir',
			help: 'Nomor ayat terakhir dari surah ini dalam rentang ekspor saat ini.'
		},
		transliteration: {
			label: 'Nama surah',
			help: 'Nama surah dalam huruf Latin, misalnya Al-Fatihah.'
		},
		translation: {
			label: 'Terjemahan otomatis',
			help: 'Terjemahan nama surah mengikuti bahasa terjemahan proyek. Bahasa bawaan adalah Inggris.'
		},
		arabic: { label: 'Qari dalam Arab', help: 'Nama qari proyek dalam huruf Arab.' },
		reciter: { label: 'Nama qari', help: 'Nama qari proyek dalam huruf Latin.' },
		speaker: { label: 'Nama pembicara', help: 'Nama pembicara dalam huruf Latin.' },
		speakerArabic: { label: 'Pembicara dalam Arab', help: 'Nama pembicara dalam huruf Arab.' },
		id: { label: 'ID katalog', help: 'Nomor orang ini dalam katalog aplikasi.' },
		number: { label: 'Nomor ayat', help: 'Nomor ayat yang terkait dengan subtitel ini.' },
		br: { label: 'Baris baru', help: 'Lanjutkan teks pada baris baru.' },
		language: {
			label: 'Bahasa lain',
			help: 'Terjemahkan nama surah ke bahasa ini terlepas dari bahasa terjemahan proyek.'
		}
	},
	saveStylesTooltip: 'Simpan gaya dan jelajahi prasetel komunitas',
	presetsLabel: 'Prasetel',
	chooseTarget: 'Pilih target',
	subtitlesSelected: '{count} takarir dipilih. Gaya hanya diterapkan pada pilihan ini.',
	clearSelection: 'Hapus pilihan',
	visualMerge: 'Gabungkan tampilan',
	visualMergeDescription: 'Gabungkan hanya tampilan di layar.',
	arabic: 'Arab',
	translation: 'Terjemahan',
	both: 'Keduanya',
	unmergeGroup: 'Pisahkan grup',
	videoClipsSelected:
		'{count} klip media dipilih. Gaya lapisan dan bingkai video hanya diterapkan pada pilihan ini.',
	cannotEditGlobalWithSelection:
		'Gaya global tidak dapat diedit saat klip takarir dipilih. Hapus pilihan untuk mengedit gaya global.',
	customText: 'Teks khusus',
	customImage: 'Gambar khusus',
	resetOverrideSelection: 'Atur ulang penyesuaian untuk pilihan ini',
	loadingFonts: 'Memuat font...',
	errorLoadingFonts: 'Gagal memuat font: {error}',
	searchFonts: 'Cari font...',
	noFontsFound: 'Font tidak ditemukan',
	importFontFromFile: 'Impor dari file',
	fontFiles: 'File font',
	fontImportError: 'File font ini tidak dapat diimpor.',
	usePreviewCursorTime: 'Gunakan waktu kursor pratinjau',
	arabicCalligraphyUnavailable: 'Teks Arab biasa',
	presetNameLabel: 'Nama',
	presetNamePlaceholder: "Gaya Al-Qur'an sederhana",
	authorLabel: 'Pembuat',
	authorPlaceholder: 'Nama Anda',
	tagsPlaceholder: 'sederhana, takarir, tebal',
	descriptionPlaceholder: 'Jelaskan secara singkat kapan gaya ini paling cocok digunakan.',
	styleOverlaysToInclude: 'Lapisan gaya yang akan disertakan',
	likePreset: 'Sukai prasetel',
	downloadAndApply: 'Unduh dan terapkan',
	minimalQuran: "Al-Qur'an Minimal"
} as const;
