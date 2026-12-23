export default {
	alignmentStage: {
		checking: 'Memeriksa akun Hugging Face',
		waitingServer: 'Menunggu respons server',
		preparing: 'Menyiapkan audio',
		uploading: 'Mengunggah audio',
		uploaded: 'Unggahan selesai',
		queued_gpu: 'Menunggu GPU',
		queued_cpu: 'Menunggu CPU',
		segmenting: 'Mendeteksi batas bacaan',
		transcribing: 'Mentranskripsikan bacaan',
		matching: 'Mencocokkan ayat Al-Qur’an',
		timing_words: 'Menentukan waktu setiap kata',
		building: 'Menyusun hasil',
		splitting: 'Membuat satu takarir per ayat',
		processing: 'Memproses audio'
	}
} as const;
