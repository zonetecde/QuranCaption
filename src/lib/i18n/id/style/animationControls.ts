export default {
	animationControls: {
		title: 'Animasi',
		mix: 'Kombinasi',
		enterHint: 'Pilih cara subtitel muncul di layar.',
		loopHint: 'Animasi ini berulang selama subtitel tampil di layar.',
		outHint: 'Pilih cara subtitel menghilang dari layar.',
		effectsHint: 'Animasikan efek subtitel seperti bayangan, garis tepi, dan cahaya.',
		wholeSubtitle: 'Gema teks',
		echoColors: 'Warna salinan',
		echoSize: 'Ukuran salinan',
		echoOpacity: 'Opasitas salinan',
		echoX: 'Pergeseran horizontal',
		echoY: 'Pergeseran vertikal',
		echoSizeHelp: '100% mengikuti ukuran teks asli.',
		echoOpacityHelp: 'Atur visibilitas salinan di belakang subtitel.',
		echoXHelp: 'Geser salinan secara horizontal dalam persentase ukuran huruf.',
		echoYHelp: 'Geser salinan secara vertikal dalam persentase ukuran huruf.',
		sceneHint:
			'Pilih tampilan penuh dalam mode global untuk menyertakan efek layar bersama teks Arab dan terjemahannya.',
		mixHint: 'Preset ini menggabungkan beberapa animasi yang siap digunakan.',
		enter: 'Masuk',
		out: 'Keluar',
		loop: 'Berulang',
		motion: 'Gerakan',
		scale: 'Skala dan rotasi',
		reveal: 'Penyingkapan',
		light: 'Cahaya dan kata',
		only: 'Terapkan animasi saja',
		full: 'Terapkan tampilan lengkap',
		replace: 'Mengganti',
		active: 'Animasi aktif',
		empty: 'Pilih preset dari pustaka',
		inherit: 'Gunakan animasi global',
		ms: 'md',
		clipShort: 'Klip',
		ayahShort: 'Ayat',
		wordShort: 'Kata',
		timing: 'Waktu',
		noMatches: 'Tidak ada animasi atau pengaturan yang cocok dengan pencarian Anda.',
		search: 'Cari animasi dan pengaturan',
		sync: 'Sinkronisasi',
		fixed: 'Durasi tetap',
		clip: 'Durasi klip',
		ayah: 'Durasi ayat',
		word: 'Waktu kata',
		wholeAyah: 'Sekali per ayat',
		duration: 'Durasi',
		delay: 'Jeda',
		endDelay: 'Sebelum akhir',
		repeat: 'Siklus',
		continuous: 'Terus-menerus',
		pingPong: 'Bolak-balik',
		direction: 'Arah',
		textDirection: 'Arah teks',
		ltr: 'Kiri ke kanan',
		rtl: 'Kanan ke kiri',
		reverse: 'Balik',
		intensity: 'Intensitas',
		distance: 'Jarak',
		easing: 'Percepatan',
		linear: 'Linear',
		easeIn: 'Awal lambat',
		easeOut: 'Akhir lambat',
		easeInOut: 'Awal dan akhir lambat',
		bezier: 'Bézier kustom',
		origin: 'Titik asal',
		unit: 'Animasikan per',
		block: 'Blok',
		line: 'Baris',
		words: 'Kata',
		stagger: 'Selang',
		fadeIn: 'Durasi muncul',
		fadeOut: 'Durasi memudar',
		glowFadeOut: 'Pendar memudar',
		clipFadeOut: 'Pudar di akhir klip',
		moveDuration: 'Durasi perpindahan',
		fadeInHelp:
			'Waktu yang dibutuhkan efek untuk muncul. Kapsul tetap terlihat di antara kata yang dibaca tanpa jeda. Atur ke 0 agar langsung muncul.',
		fadeOutHelp:
			'Durasi efek memudar sebelum kata berakhir. Kapsul memudar sebelum jeda atau saat kata terakhir berakhir. Atur ke 0 agar langsung hilang.',
		glowFadeOutHelp:
			'Durasi pendar memudar setelah setiap kata. Atur ke 0 agar pendar langsung hilang.',
		clipFadeOutHelp:
			'Efek yang terkumpul memudar di akhir takarir. Atur ke 0 agar efek tetap terlihat hingga klip berakhir.',
		moveDurationHelp:
			'Waktu yang dibutuhkan kapsul untuk bergeser ke kata berikutnya, termasuk saat berganti baris. Atur ke 0 agar langsung berpindah.',
		syncHelp:
			'Durasi tetap memakai waktu yang dipilih. Klip mencakup satu klip. Ayat mencakup semua klip dalam satu ayat. Waktu kata mengikuti penanda waktu bacaan.',
		durationHelp:
			'Durasi animasi dalam milidetik. 500 ms sama dengan setengah detik. Dalam mode terus-menerus, ini durasi satu siklus.',
		delayHelp: 'Waktu tunggu dalam milidetik sejak awal sebelum animasi dimulai.',
		endDelayHelp:
			'Animasi keluar selesai sekian milidetik sebelum akhir. Teks tetap tersembunyi selama sisa waktu.',
		wholeAyahHelp:
			'Putar animasi masuk pada klip pertama ayat atau animasi keluar pada klip terakhir, meski ayat terbagi menjadi beberapa klip.',
		repeatHelp:
			'Jumlah pengulangan dalam waktu yang tersedia. Dua siklus dalam empat detik masing-masing berlangsung dua detik.',
		continuousHelp: 'Ulangi animasi hingga akhir. Durasi mengatur panjang setiap siklus.',
		pingPongHelp:
			'Setiap siklus bergerak maju lalu mundur. Dalam siklus dua detik, tiap arah berlangsung satu detik.',
		directionHelp:
			'Pilih arah gerak efek. Arah teks mengikuti arah baca, dari kanan ke kiri untuk bahasa Arab.',
		reverseHelp: 'Balik arah gerakan atau urutan animasi baris atau kata, tergantung efeknya.',
		intensityHelp: 'Atur kekuatan efek. Nilai 100% memakai kekuatan asli.',
		distanceHelp:
			'Jarak gerak teks. Nilai 100% memakai jarak bawaan dan 50% menguranginya menjadi setengah.',
		easingHelp:
			'Atur perubahan kecepatan animasi. Linear menjaga kecepatan tetap. Gerakan juga bisa melambat di awal, di akhir, atau keduanya.',
		unitHelp:
			'Animasikan seluruh teks sebagai satu blok, per baris, atau per kata. Pengaturan waktu menentukan kapan tiap bagian bergerak.',
		staggerHelp:
			'Geser waktu gerak antarbaris atau antarkata. Pada 0% semua bergerak bersama. Pada 50% bagian terakhir bergeser setengah siklus dari bagian pertama.',
		originHelp:
			'Pilih pusat rotasi atau perubahan ukuran teks. Pilih titik tengah agar bagian tengah tetap di tempat.',
		firstPointHelp:
			'Titik kontrol pertama membentuk awal kurva. X menunjukkan waktu dan Y menunjukkan kemajuan, dari 0 hingga 1.',
		secondPointHelp:
			'Titik kontrol kedua membentuk akhir kurva. X menunjukkan waktu dan Y menunjukkan kemajuan, dari 0 hingga 1.',
		scheduleHelp:
			'Klik atau seret pada trek untuk menelusuri video. Seret pegangan untuk mengatur awal atau akhir animasi.',
		schedule: 'Ikhtisar waktu',
		custom: 'Kombinasi saya',
		animation: 'Animasi',
		missing: 'Memerlukan penanda waktu kata',
		incompatible: 'Tidak tersedia untuk lapisan ini',
		play: 'Pratinjau',
		disabled: 'Dinonaktifkan',
		enabled: 'Diaktifkan'
	}
};
