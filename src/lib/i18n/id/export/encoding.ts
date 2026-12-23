export default {
	exportPerformance: 'Performa ekspor',
	chooseCpuUsage:
		'Pilih profil yang sesuai dengan tujuan Anda: uji cepat, hasil akhir yang lebih jernih, atau beban CPU yang lebih ringan.',
	videoCodec: 'Kodek video',
	h264Compatibility: 'H.264 - kompatibilitas terbaik',
	h265SmallerFiles: 'H.265 / HEVC - file lebih kecil',
	videoCodecDescription:
		'H.265 dapat mengurangi ukuran file, tetapi H.264 tetap menjadi opsi paling kompatibel. Ekspor transparan menggunakan kodeknya sendiri.',
	balanced: 'Seimbang',
	balancedDescription:
		'Memakai encoding GPU agar ekspor lebih cepat, tetapi dapat menyebabkan sedikit distorsi visual.',
	lowCpu: 'Kualitas maksimal',
	lowCpuDescription:
		'Menjamin kualitas terbaik dengan software encoding hanya melalui CPU, tetapi proses ekspornya lebih lambat.',
	overwriteExistingVideo:
		'Video hasil ekspor dengan nama yang sama sudah ada. File itu akan ditimpa. Lanjut?'
} as const;
