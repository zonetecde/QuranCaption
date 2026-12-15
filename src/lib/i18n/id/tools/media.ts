export default {
	mediaSpeed: 'Ubah kecepatan media',
	mediaSpeedDescription: 'Perlambat atau percepat aset audio atau video, atau klip di lini masa.',
	mediaSpeedScale: '−3: 3× lebih lambat · 0: normal · +3: 3× lebih cepat',
	mediaSpeedHint:
		'File baru ditambahkan ke aset. Klip yang dipilih di lini masa menggunakannya dan durasinya disesuaikan.',
	mediaSpeedAdaptSubtitles: 'Sesuaikan takarir dengan durasi audio yang baru',
	mediaSpeedSuccess: 'Media dengan kecepatan baru ditambahkan ke proyek.',
	mediaSpeedFailed: 'Gagal mengubah kecepatan media: {error}',
	assetTrimmer: 'Pemangkas aset',
	trimmerDescription: 'Potong aset audio atau video tanpa memengaruhi file asli',
	selectAsset: 'PILIH ASET',
	chooseAudioOrVideo: 'Pilih berkas audio atau video...',
	startTime: 'WAKTU MULAI',
	endTime: 'WAKTU SELESAI',
	totalDurationToTrim: 'Total durasi yang akan dipangkas:',
	trimAsset: 'Pangkas aset',
	pleaseSelectAsset: 'Pilih aset dulu',
	startTimeMustBeLess: 'Waktu mulai harus lebih kecil dari waktu selesai',
	endTimeExceedsDuration: 'Waktu selesai melebihi durasi aset',
	assetTrimmedSuccess: 'Aset berhasil dipotong! Versi hasil trim sudah ditambahkan ke project.',
	failedToTrim: 'Gagal memotong aset: {error}'
} as const;
