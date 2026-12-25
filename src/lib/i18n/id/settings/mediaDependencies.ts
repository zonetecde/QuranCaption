export default {
	mediaDependencies: {
		title: 'Alat media',
		description:
			'Pasang alat yang Anda perlukan. Alat tetap tersedia setelah Quran Caption diperbarui.',
		media: 'Diperlukan untuk pratinjau, impor, pemrosesan audio, dan ekspor video.',
		youtube: 'Opsional. Mengunduh audio dan video dari situs yang didukung.',
		runtime: 'Opsional. Unduhan YouTube menggunakan Deno atau instalasi Node.js yang kompatibel.',
		checking: 'Memeriksa alat media…',
		install: 'Pasang',
		repair: 'Perbaiki',
		update: 'Perbarui',
		recheck: 'Deteksi ulang',
		checkUpdates: 'Periksa pembaruan',
		noUpdates: 'Alat media yang terpasang sudah mutakhir.',
		requiredForYouTube: 'Pasang alat media dan komponen YouTube untuk mengunduh dari situs ini.',
		state: {
			installed: 'Terpasang',
			detected: 'Terdeteksi di perangkat ini',
			missing: 'Belum tersedia',
			incompatible: 'Tidak kompatibel atau rusak'
		},
		phase: {
			downloading: 'Mengunduh…',
			verifying: 'Memeriksa integritas…',
			extracting: 'Mengekstrak…',
			testing: 'Menguji instalasi…'
		},
		skip: 'Lanjutkan tanpa menginstal',
		skipWarning:
			'Pratinjau, impor, pemrosesan audio, dan ekspor mungkin tidak tersedia hingga Anda memasang alat media di Pengaturan.',
		error: {
			unavailable: 'Pemasangan alat media tidak tersedia di perangkat ini.',
			busy: 'Komponen ini sedang dipasang.',
			catalogue_changed: 'Katalog berubah. Periksa versi dan coba lagi.',
			network: 'Unduhan tidak dapat diselesaikan. Periksa koneksi Anda dan coba lagi.',
			verification: 'Pemeriksaan integritas gagal. Coba unduh kembali.',
			installation: 'Pemasangan gagal. Lihat detail di bawah.'
		}
	}
} as const;
