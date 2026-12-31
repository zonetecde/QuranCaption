import type { Destination } from './catalogue';

// Les synonymes désignent une intention, jamais une action à exécuter.
const aliases: Record<string, string> = {
	'motion:shake':
		'camera shake trembler tremblement secouer secousse vibration vibrer video shaky jitter tremor guncang goyang getar kamera bergoyang mengguncang اهتزاز هز رج الكاميرا الفيديو',
	'style:custom-text-direction':
		'rtl ltr left to right right to left arabic reversed text sens de lecture texte arabe inversé droite gauche arah tulisan kanan kiri من اليمين إلى اليسار نص معكوس',
	'style:font-size':
		'grossir grandir agrandir augmenter reduire diminuer taille ecriture texte police plus grand petit sous titres bigger smaller enlarge shrink resize font text size perbesar memperbesar kecil ukuran teks huruf تكبير تصغير حجم الخط النص الكتابة',
	'editor.nativePreview.key':
		'chroma key chromakey remove green screen background enlever supprimer detourer incrustation fond vert bleu effacer arriere plan kunci kroma hapus latar belakang layar hijau إزالة حذف الخلفية الخضراء كروما الشاشة',
	'screen:rain':
		'rain rainfall weather raining drops tomber pluie pleuvoir meteo gouttes effet hujan turun efek مطر امطار نزول المطر تأثير',
	'editor.localTimingTitle':
		'local aligner update qrtt classic letter timing madd mise à jour aligneur local lettres moteur classique perbarui penyelaras lokal huruf تحديث المحاذاة المحلية توقيت الحروف',
	'editor.autoSegment':
		'segmentation automatique segmenter aligner decouper automatiquement versets audio synchroniser synchro ayat auto split verses automatically subtitles timing alignment quran qrtt qud fill silence gaps combler les silences isi jeda hening ملء فترات الصمت segmentasi otomatis potong ayat تقسيم الايات تلقائيا تقطيع مزامنة التلاوة',
	'editor.captionDesk.gaps':
		'mark missing words verses gaps skipped omissions red mots versets manquants oubliés marquer rouge كلمة كلمات آيات مفقودة ناقصة أحمر kata ayat hilang merah',
	'editor.captionDesk.wbw':
		'wbw word by word mot par mot chronometrage horodatage synchroniser timing timestamps perkata per kata waktu توقيت كلمة بكلمة الكلمات',
	'effect:word-by-word-highlight':
		'wbw karaoke surligner surbrillance mot par mot highlight word by word تمييز الكلمات كلمة بكلمة sorot kata',
	'settings.preferences.telemetry':
		'privacy data sharing confidentialité partage données privées privasi data berbagi خصوصية مشاركة البيانات',
	'export.shareTranslationSplits':
		'community translation sharing partage traductions communauté désactiver envoi kontribusi terjemahan komunitas مشاركة تقطيع الترجمة مع المجتمع',
	'export.desk.resolution':
		'quality video export change resolution pixels hd 1080p 720p 4k qualite changer rendu taille dimensions nettete flou kualitas ubah resolusi ekspor فيديو جودة دقة تغيير تصدير',
	'editor.translationDesk.trim':
		'trim translation translations ai trimming traductions decouper decoupage traduction ia ajuster rogner potong terjemahan otomatis تقسيم قص الترجمة بالذكاء الاصطناعي',
	'home.migration.entry':
		'migration v3 v4 restore recover migrate old projects remettre retrouver restaurer anciens projets importer recuperer transfert migrasi proyek lama pulihkan استرجاع استعادة نقل المشاريع القديمة',
	'editor.speechToText.title':
		'transcrire parole audio transcription automatique voix discours sous titres speech to text stt asr whisper auto captions transkripsi suara ucapan تفريغ الصوت تحويل الكلام نص',
	'editor.speechToText.tashkeelTitle':
		'harakat voyelles accents vocaliser diacritics تشكيل الحركات',
	'translations.addTranslation': 'ajouter traduire translate add terjemahan tambah اضافة ترجمة لغة',
	'editor.translationDesk.link': 'wbw mapping lier mot par mot associer ربط الكلمات',
	'editor.aiWbwTranslationAssistant':
		'wbw translation traduire mot par mot word kata ترجمة كلمة بكلمة',
	'style:font-family': 'police ecriture typographie typeface font family خط jenis huruf',
	'style:text-color': 'couleur texte font color warna tulisan لون النص الخط',
	'style:video-dimension':
		'ratio portrait paysage vertical horizontal square format taille canvas dimensions aspect 9 16 مقاس ابعاد الفيديو ukuran orientasi',
	'style:word-phonetics':
		'transliteration translitteration prononciation phonetique latin fonetik نطق',
	'style:riwayah': 'riwaya warsh hafs qiraat recitation رواية ورش حفص',
	'style:overlay-opacity':
		'assombrir fond filtre voile darken background dim opacite تعتيم الخلفية gelap',
	'style:anti-collision': 'chevauchement superposition overlap subtitles collision تداخل النصوص',
	'tools.assetTrimmer': 'trim couper decouper raccourcir audio video son potong قص الصوت',
	'tools.mediaSpeed':
		'speed accelerate slow motion ralentir accelerer vitesse modifier kecepatan تسريع ابطاء',
	'tools.audioEffects': 'ameliorer son audio effects تنظيف الصوت',
	'tools.normalizeAudio':
		'normalize all audio clips loudness track volume normaliser piste sonie trek audio توحيد جهارة الصوت',
	'tools.denoise': 'noise removal denoise bruit souffle nettoyage supprimer ضوضاء kebisingan',
	'tools.echo': 'echo صدى gema',
	'tools.reverb': 'reverberation reverb',
	'tools.hifzRepetition':
		'memorisation apprendre repeter boucle memorization repeat repetition حفظ تكرار hafalan ulang',
	'tools.shiftAllSubtitles':
		'offset retard avance synchroniser decaler desynchronisation delay geser تأخير تقديم',
	'editor.workspaceMedia.link': 'youtube url importer telecharger download lien unduh رابط يوتيوب',
	'editor.stockMedia':
		'pexels pinterest pixabay banques images wallpapers background fonds arriere plan خلفيات صور',
	'editor.showTikTokOverlay': 'tiktok shorts reels safe zone marges',
	'export:subtitles': 'srt vtt json exporter sous titres captions subtitle file traductions',
	'exporterMonitor.history':
		'recover video export recovery file récupérer vidéo export fichier de secours استرجاع فيديو التصدير pulihkan video ekspor',
	'exporterMonitor.youtubeGenerate':
		'youtube title description ai titre ia judul deskripsi عنوان وصف يوتيوب',
	'export:chapters': 'youtube timestamps chapitres horodatage فصول',
	'export:thumbnail': 'miniature couverture vignette youtube cover صورة مصغرة',
	'export.desk.fps': 'framerate frame rate images seconde fluidite ips frequence اطارات',
	'export.desk.rate': 'bitrate debit compression poids fichier kbps mbps',
	'export.exportWithoutBackground':
		'transparent transparency alpha sans fond png mov webm شفافية خلفية شفافة transparan',
	'export.oneVideoPerVerse':
		'bulk individual verses ayah batch lot versets séparés آية آيات منفصلة ayat terpisah',
	'export.oneVideoPerSubtitle':
		'bulk individual captions batch lot sous titres séparés مقاطع منفصلة takarir terpisah',
	'export.videoCodec': 'codec h264 h265 hevc avc mp4 encoder encodage',
	'export.meaningRangeMode': 'sens meaning clips passages shorts extraits ia',
	'settings.shortcuts':
		'touches clavier keyboard hotkeys raccourcis اختصارات لوحة المفاتيح pintasan',
	'setting:theme:language':
		'langue language anglais francais arabic indonesien bahasa ubah اللغة تغيير',
	'setting:default-values:renderer': 'cpu warp vulkan logiciel compatibility',
	'setting:theme:themes':
		'theme sombre clair apparence nuit mode dark light night gelap فاتح داكن مظهر',
	'setting:ai-key:api-key': 'cle ia chatgpt openai gemini token api مفتاح',
	'settings.exportAllProjects':
		'backup save sauvegarde projets sauvegarder archiver نسخة احتياطية cadangan',
	'home.newProject': 'creer nouveau projet create new project بدء مشروع جديد buat proyek',
	'home.searchProject': 'chercher verset passage find ayah ctrl f بحث اية',
	'editor.manualAi.community': 'assistant dotty aide help chatbot chat مساعد'
};

const ignore = new Set(
	'le la les l des de du d un une mon ma mes ton ta tes sa son ses je voudrais veux comment faire obtenir peux peut puis est ce que quoi est il pouvoir mettre mon tu nous besoin en pour en par sur dans avec a the my how can i do want need would like where should could find get please to make a an by on in of for with is and me please cara saya ingin mau bisa untuk di dan yang dari bagaimana كيف في من على و عن اريد ان يمكنني اين'.split(
		' '
	)
);

/** @param {string} value Libellé ou requête. @returns {string} Forme comparable, y compris les variantes arabes. */
function normalize(value: string): string {
	return value
		.normalize('NFKD')
		.toLowerCase()
		.replace(/[\p{M}ـ]/gu, '')
		.replace(/[أإآٱ]/g, 'ا')
		.replace(/ى/g, 'ي')
		.replace(/ة/g, 'ه')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.replace(/(^| )ال(?=\p{Script=Arabic}{3})/gu, '$1')
		.trim();
}

const rows = [new Uint8Array(43), new Uint8Array(43), new Uint8Array(43)];

/** @param {string} word Mot saisi. @param {string} term Mot du catalogue. @returns {number} Proximité entre 0 et 1. */
function similarity(word: string, term: string): number {
	if (word === term) return 1;
	if (term.startsWith(word)) return 0.88;
	if (word.length >= 4 && term.includes(word)) return 0.72;
	const limit = word.length >= 7 ? 2 : 1;
	if (
		word.length < 4 ||
		word.length > 40 ||
		term.length < 3 ||
		Math.abs(word.length - term.length) > limit
	)
		return 0;
	// Distance d'édition bornée, avec inversion de deux lettres voisines.
	let prev = rows[0],
		older = rows[1],
		row = rows[2];
	for (let j = 0; j <= term.length; j++) prev[j] = j;
	for (let i = 1; i <= word.length; i++) {
		row[0] = i;
		let min = i;
		for (let j = 1; j <= term.length; j++) {
			let cost = Math.min(
				row[j - 1] + 1,
				prev[j] + 1,
				prev[j - 1] + Number(word[i - 1] !== term[j - 1])
			);
			if (i > 1 && j > 1 && word[i - 1] === term[j - 2] && word[i - 2] === term[j - 1])
				cost = Math.min(cost, older[j - 2] + 1);
			row[j] = cost;
			min = Math.min(min, cost);
		}
		if (min > limit) return 0;
		const swap = older;
		older = prev;
		prev = row;
		row = swap;
	}
	return prev[term.length] <= limit ? 0.81 - 0.12 * prev[term.length] : 0;
}

/** @param {Destination[]} local Destinations affichées. @param {Destination[]} english Même catalogue en anglais.
 * @returns {Map<string, number[]>} Paires position/poids pour chaque mot, calculées une seule fois. */
export function indexWords(local: Destination[], english: Destination[]) {
	const index = new Map<string, number[]>();
	local.forEach((entry, i) => {
		const en = english[i];
		const weights = new Map<string, number>();
		for (const [value, weight] of [
			[entry.path.concat(en.path).join(' '), 4],
			[entry.keywords + ' ' + en.keywords, 3],
			[[entry.caption, en.caption].join(' '), 5],
			[aliases[entry.id] ?? '', 16],
			[entry.title + ' ' + en.title, 12]
		] as const)
			for (const term of normalize(value).split(' ')) {
				if (term && !ignore.has(term)) weights.set(term, Math.max(weight, weights.get(term) ?? 0));
			}
		for (const [word, weight] of weights) {
			if (!index.has(word)) index.set(word, []);
			index.get(word)!.push(i, weight);
		}
	});
	return index;
}

/** @param {string} query Saisie libre. @param {Destination[]} entries Catalogue actif.
 * @param {Map<string,number[]>} index Index bilingue. @param {string} [context] Espace actif.
 * @returns {Destination[]} Résultats classés, sans requête réseau. */
export function rank(
	query: string,
	entries: Destination[],
	index: Map<string, number[]>,
	context?: string
): Destination[] {
	const phrase = normalize(query);
	const words = [...new Set(phrase.split(' ').filter((w) => w && !ignore.has(w)))].slice(0, 12);
	if (!words.length) return [];
	const scores = new Float32Array(entries.length),
		count = new Uint8Array(entries.length);
	for (const word of words) {
		const best = new Float32Array(entries.length);
		for (const [term, hits] of index) {
			const score = similarity(word, term);
			if (!score) continue;
			for (let j = 0; j < hits.length; j += 2) {
				const i = hits[j];
				best[i] = Math.max(best[i], score * hits[j + 1]);
			}
		}
		best.forEach((score, i) => {
			if (score) {
				scores[i] += score;
				count[i]++;
			}
		});
	}
	return entries
		.flatMap((entry, i) => {
			if (count[i] < Math.ceil(words.length * 0.5) || scores[i] < 5) return [];
			const title = normalize(entry.title);
			const exact = title === phrase || (entry.caption && normalize(entry.caption) === phrase);
			const bonus =
				entry.id === 'editor.captionDesk.wbw' && phrase === 'wbw'
					? 7
					: exact && !entry.title.includes('%')
						? 12
						: title.startsWith(phrase)
							? 3
							: 0;
			const score =
				(scores[i] * count[i]) / words.length +
				bonus +
				Number(entry.area === context) -
				(entry.group === 'shortcut' || entry.group === 'composite' ? 3 : 0);
			return [{ entry, score }];
		})
		.sort((a, b) => b.score - a.score)
		.slice(0, 60)
		.filter((hit, _, all) => hit.score >= all[0].score * 0.32)
		.map((hit) => hit.entry);
}
