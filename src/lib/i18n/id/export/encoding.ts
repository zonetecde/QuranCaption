export default {
	exportPerformance: 'Performa export',
	chooseCpuUsage:
		'Pilih profil yang sesuai dengan tujuan Anda: test cepat, final export lebih bersih, atau CPU lebih ringan.',
	videoCodec: 'Kodek video',
	h264Compatibility: 'H.264 - kompatibilitas terbaik',
	h265SmallerFiles: 'H.265 / HEVC - file lebih kecil',
	videoCodecDescription:
		'H.265 dapat mengurangi ukuran file, tetapi H.264 tetap menjadi opsi paling kompatibel. Ekspor transparan menggunakan kodeknya sendiri.',
	parallelCaptureWorkers: 'Jumlah proses penangkapan paralel',
	fastest: 'Paling cepat',
	balanced: 'Seimbang',
	balancedDescription:
		'Memakai encoding GPU agar ekspor lebih cepat, tetapi dapat menyebabkan sedikit distorsi visual.',
	lowCpu: 'Kualitas maksimal',
	lowCpuDescription:
		'Menjamin kualitas terbaik dengan software encoding hanya melalui CPU, tetapi proses ekspornya lebih lambat.',
	fileNotFound: 'File tidak ditemukan',
	exportedFileNotFound: 'File hasil export tidak ditemukan. Mungkin sudah dipindah atau dihapus.',
	overwriteExistingVideo:
		'Video hasil export dengan nama yang sama sudah ada. File itu akan ditimpa. Lanjut?'
} as const;
