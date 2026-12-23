export default {
	shiftAllSubtitles: 'Geser semua takarir',
	mergeAllSubtitles: 'Gabungkan semua takarir',
	mergeVerseScope: 'Cakupan penggabungan',
	mergeSameVerse: 'Hanya dalam ayat yang sama',
	mergeAcrossVerses: 'Lintas ayat',
	importSrtTranslation: 'Impor terjemahan SRT',
	srtFileFilter: 'File takarir SRT',
	srtImportSuccess: '"{fileName}" berhasil diimpor dan dicocokkan dengan {count} takarir project.',
	srtImportError: 'Terjemahan SRT tidak dapat diimpor.',
	srtNoSubtitles: 'Proyek ini tidak memiliki takarir Al-Qur’an untuk diterjemahkan.',
	srtNoMatches: 'Tidak ada takarir SRT yang cocok dengan proyek ini.',
	shiftDescription: 'Geser semua takarir maju atau mundur dalam waktu',
	shiftBody:
		'Geser semua takarir maju atau mundur dengan jumlah tertentu. Gunakan nilai positif untuk geser ke kanan, nilai negatif untuk geser ke kiri.',
	backward: 'Mundur (Kiri)',
	forward: 'Maju (Kanan)',
	shiftAmount: 'Jumlah pergeseran',
	applyFromTime: 'Terapkan mulai waktu (detik)',
	usePlayhead: 'Gunakan playhead',
	subtitlesBeforeTimeStay:
		'Takarir yang mulai sebelum waktu ini tidak akan bergeser. Hanya takarir pada atau setelah waktu ini yang akan digeser.',
	readyToApply: 'Siap menerapkan perubahan.',
	applyShift: 'Terapkan pergeseran',
	enterValidShiftAmount: 'Masukkan jumlah pergeseran yang valid.',
	subtitlesShifted: 'Takarir digeser {amount} {unit} ke arah {direction}{scope}.',
	selectAyahRange: 'Pilih Rentang Ayat',
	selectAyahRangeDescription: 'Simpan hanya rentang ayat Al-Qur’an yang dipilih',
	ayahsAvailable: ' ayat',
	selectAyahRangeHint: 'Pilih ayat pertama dan terakhir yang ingin dipertahankan.',
	cropToAyahRange: 'Potong ke Rentang Ayat',
	cropToAyahRangeConfirm:
		'Audio dan video akan dipotong ke {range}. Takarir dan elemen linimasa di luar rentang ayat ini akan dihapus. Lanjutkan?',
	noQuranSubtitlesToCrop: 'Tidak ada takarir Al-Qur’an yang tersedia untuk dipotong.',
	noAyahRangeSelected: 'Pilih minimal satu ayat untuk dipertahankan.',
	ayahRangeCropSuccess: 'Proyek berhasil dipotong ke rentang ayat yang dipilih.',
	shiftPreview:
		'Takarir yang akan digeser: {count} dari {total}. Pastikan tidak ada yang dimulai sebelum 0:00.'
} as const;
