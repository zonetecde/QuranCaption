export default {
	hifzRepetition: 'Pengulangan hafalan',
	hifzDescription: 'Ulang takarir yang sudah ada dan membuat audio yang sesuai',
	hifzBody:
		'Ubah takarir menjadi trek Hifz yang dapat disesuaikan dengan pengulangan standar atau terkait.',
	standardSequence: 'Pengulangan standar',
	standardSequenceHelp:
		'Mengulang setiap ayat atau takarir terpilih secara terpisah sesuai jumlah pengulangan.',
	linkedSequence: 'Terkait / kumulatif',
	linkedSequenceDescription:
		'Membuat transisi seperti V1, V1+V2, V2, V2+V3. Jumlah, ukuran grup, dan pemutaran penuh dapat diatur.',
	individualRepeatCount: 'Pengulangan tiap blok individual',
	individualRepeatCountHelp: 'Jumlah pemutaran setiap blok ayat atau takarir individual.',
	firstLastRepeatCount: 'Pertama / terakhir',
	firstLastRepeatCountHelp: 'Jumlah pengulangan untuk blok individual pertama dan terakhir.',
	linkedBlockSize: 'Ukuran terkait',
	linkedBlockSizeHelp: 'Jumlah blok berurutan yang digabungkan dalam setiap transisi terkait.',
	linkedRepeatCount: 'Pengulangan terkait',
	linkedRepeatCountHelp: 'Jumlah pemutaran setiap grup terkait.',
	playFullAtStart: 'Urutan penuh di awal',
	playFullAtStartHelp: 'Memutar semua takarir yang disertakan sekali sebelum urutan latihan.',
	playFullAtEnd: 'Urutan penuh di akhir',
	playFullAtEndHelp: 'Memutar semua takarir yang disertakan sekali setelah urutan latihan.',
	pauseBetweenRepeats: 'Jeda antar pengulangan blok yang sama',
	pauseBetweenRepeatsHelp:
		'Menambahkan keheningan antar pengulangan blok yang sama, sebanding dengan durasinya.',
	pauseBetweenGroups: 'Jeda antar blok',
	pauseBetweenGroupsHelp:
		'Menambahkan keheningan setelah setiap blok atau grup terkait, sebanding dengan durasinya.',
	repetitionSelection: 'Takarir dalam pengulangan latihan',
	repetitionSelectionDescription:
		'Item yang tidak dicentang tidak dilatih. Mode standar memutarnya sekali; mode terkait hanya menyertakannya dalam pemutaran penuh yang diaktifkan.',
	repeatEachVerse: 'Ulangi setiap ayat',
	repeatEachSubtitle: 'Ulangi setiap takarir',
	generatingHifzAudio: 'Sedang membuat audio Hifz...',
	repeatCount: 'Jumlah pengulangan',
	silenceDescription: 'Setiap jeda adalah pengali durasi blok (0 menonaktifkannya).',
	keepVisualMerges: 'Pertahankan visual merge',
	keepSubtitlesVisible: 'Tetap tampilkan takarir saat jeda',
	stretchCompleteSubtitles: 'Bentangkan takarir penuh ke seluruh siklus pengulangan',
	noAudioFoundSilentHifz: 'Tidak ada audio ditemukan. Trek Hifz tanpa suara akan dibuat.',
	addSubtitlesBeforeHifz: 'Tambahkan takarir sebelum membuat trek Hifz.',
	generateHifz: 'Buat latihan hafalan',
	hifzTrackGenerated: 'Trek Hifz berhasil dibuat dengan {count} subtitle.',
	hifzConfirmationMessage:
		'Ini akan membuat trek baru dengan takarir berulang. Takarir yang sudah ada tidak akan diubah.',
	keepVisualMergesHint:
		'Pertahankan penggabungan teks Arab dan terjemahan jika kelompok dapat diulang dengan aman.',
	keepSubtitlesVisibleHint:
		'Tampilkan takarir selama jeda setelahnya. Nonaktifkan untuk memberi ruang kosong di antara pengulangan.',
	stretchCompleteSubtitlesHint:
		'Tampilkan satu takarir sepanjang pengulangan jika dapat digabung. Tidak berlaku untuk potongan ayat atau ayat yang terbagi dalam beberapa takarir.'
} as const;
