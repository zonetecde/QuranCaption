export default {
	backupWarning: 'Riwayat ekspor telah disimpan, tetapi cadangannya tidak dapat diperbarui.',
	mediaInUse:
		'Media ini digunakan oleh ekspor yang sedang berjalan atau mengantre. Tunggu hingga ekspor selesai sebelum menghapus berkas.',
	indexError:
		'Riwayat ekspor tidak dapat dibaca atau disimpan. Periksa akses ke folder data dan ruang penyimpanan yang tersedia.',
	indexRecovered:
		'Riwayat ekspor dipulihkan dari salinan yang valid. Data yang rusak tetap disimpan untuk diperiksa.',
	downloadsHint: 'Semua ekspor disimpan di folder Download.',
	exportNotificationChannel: 'Ekspor video',
	exportKeepOpenCapturing: 'Biarkan Quran Caption tetap terbuka saat frame sedang diambil.',
	exportCanRunInBackground:
		'Kamu sekarang dapat meninggalkan Quran Caption; ekspor akan terus berjalan.',
	exportCompletedTapToView: 'Ekspor selesai. Ketuk untuk melihatnya.',
	exportCancelling: 'Membatalkan ekspor',
	openFile: 'Buka file',
	shareFile: 'Bagikan file',
	statePending: 'Menunggu',
	stateRecording: 'Merekam',
	stateAddingAudio: 'Menambahkan audio',
	stateProcessingBackground: 'Menyiapkan latar',
	stateRendering: 'Merender video',
	stateMerging: 'Menggabungkan file',
	stateCapturing: 'Mengambil frame',
	stateInitializing: 'Menginisialisasi',
	stateExported: 'Diekspor',
	stateError: 'Gagal',
	stateCanceled: 'Dibatalkan',
	openExportLogs: 'Buka file log ekspor',
	failedToOpenExportLogs: 'File log ekspor tidak dapat dibuka. File mungkin belum tersedia.',
	capturedFrames: 'Frame yang diambil',
	exportsMonitor: 'Monitor Ekspor',
	closeExportMonitor: 'Tutup monitor ekspor',
	exportFolderSizeLabel: 'Cache ekspor:',
	openExportFolder: 'Buka folder cache ekspor',
	failedToOpenExportFolder: 'Folder cache ekspor tidak dapat dibuka',
	clearExportCache: 'Bersihkan cache',
	exportCacheCleared: '{size} MB file ekspor sementara telah dihapus.',
	exportCacheClearIncomplete:
		'{size} MB file ekspor sementara telah dihapus. Beberapa file tidak dapat dihapus.',
	cancelExport: 'Batalkan ekspor',
	cancelExportConfirm: 'Yakin ingin membatalkan ekspor ini? Progres Anda akan hilang.',
	fileNotFound: 'File tidak ditemukan',
	exportedFileNotFound: 'File hasil ekspor tidak ditemukan. Mungkin sudah dipindah atau dihapus.',
	errorCopiedToClipboard: 'Kesalahan disalin ke papan klip',
	failedToCopyError: 'Gagal menyalin kesalahan',
	ffmpegUpdateHelp:
		'Versi FFmpeg Anda terlalu lama. Jalankan perintah berikut, lalu mulai ulang Quran Caption sepenuhnya:',
	memoryHelp:
		'Memori tidak cukup untuk mengekspor. Kurangi resolusi, hapus video latar, atau tutup aplikasi lain.'
} as const;
