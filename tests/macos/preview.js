/**
 * Vérifie le chargement de la WebView et le parcours de rendu depuis le DMG.
 * @param {{dir: string, metal: boolean, audio: boolean, linux?: boolean, reopen?: boolean}} options Ressources du runner.
 * @returns {Promise<void>} Transmission du résultat à Tauri.
 */
async ({ dir, metal, audio, linux, reopen }) => {
	/** @type {typeof import('@tauri-apps/api/core').invoke} */
	const invoke = Reflect.get(window, '__TAURI_INTERNALS__').invoke;
	/** @typedef {{error: string, presented: number, geometryId: number, sampleUs: number, geometry?: {layers: {id:string}[]}, playing: boolean, time: number}} PreviewStatus */
	const checks = [];
	/** Patiente entre deux lectures IPC. @param {number} ms Délai. @returns {Promise<void>} */
	const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	/** Pilote le lecteur V4. @param {string} action Commande. @param {object} data Charge utile. @returns {Promise<PreviewStatus>} */
	const preview = (action, data = {}) => invoke('native_preview', { request: { action, ...data } });
	/** Attend un état effectif du lecteur. @param {(state: PreviewStatus) => boolean} ready Critère. @returns {Promise<PreviewStatus>} État reçu. */
	async function waitFor(ready) {
		for (let i = 0; i < 300; i++) {
			const state = await preview('status');
			if (state.error) throw new Error(state.error);
			if (ready(state)) return state;
			await sleep(50);
		}
		throw new Error('Délai du lecteur dépassé');
	}
	/** Décrit une occurrence V4.
	 * @param {string} name Fichier.
	 * @param {number} track Piste vidéo, ou -1 pour la piste audio.
	 * @returns {{path:string} & Record<string, unknown>} Clip avec ses réglages de composition.
	 */
	const clip = (name, track) => ({
		id: track + 2,
		track: Math.max(0, track),
		path: dir + '/' + name,
		start: 0,
		end: 3,
		offset: 0,
		image: false,
		repeat: false,
		appearance: {
			volume: 60,
			balance: 0,
			fadeIn: 0,
			fadeOut: 0,
			settings:
				track < 0
					? undefined
					: {
							trackId: track + 1,
							x: 0,
							y: 0,
							zoomX: 100,
							zoomY: 100,
							anchorX: 50,
							anchorY: 50,
							rotation: 0,
							opacity: 100,
							top: 0,
							left: 0,
							right: 0,
							bottom: 0,
							flipX: false,
							flipY: false,
							fill: false,
							zoom: 1,
							chroma: track === 1,
							color: [0, 1, 0],
							tolerance: 24,
							softness: 8,
							spill: 80
						}
		}
	});
	const media = {
		fps: 24,
		videos: [clip('fond.mp4', 0), clip('incrustation.mp4', 1)],
		audios: [clip('fond.mp4', -1)],
		duration: 3
	};
	/**
	 * Positionne une ligne de texte dans la vidéo.
	 * @param {string} id Identifiant. @param {string} font Famille. @param {string} text Contenu.
	 * @param {number} y Décalage vertical. @returns {object} Ligne du moteur natif.
	 */
	const row = (id, font, text, y) => ({
		id,
		subtitle: true,
		styles: {
			'font-family': font,
			'text-color': '#ffffff',
			'font-size': 40,
			'vertical-position': y
		},
		runs: [{ text }],
		ranges: [[0, 1550]]
	});
	const captions = [
		{
			start: 0,
			end: 3000,
			fps: 24,
			size: [640, 360],
			output: [640, 360],
			rows: [
				{ id: 'global' },
				row('arabic', 'Hafs', 'الْحَمْدُ لِلَّهِ', -47),
				row('fr', 'Helvetica Neue', 'Louange à Allah', 48)
			]
		}
	];
	let error = '';
	try {
		for (let i = 0; i < 150 && !document.body.innerText.trim(); i++) await sleep(100);
		if (!document.body.innerText.trim()) throw new Error('Interface vide');
		checks.push(linux ? 'WebKitGTK' : 'WKWebView');
		if ((await invoke('render_progress', { exportId: 'mac-test' })) !== 0) throw new Error('IPC');
		checks.push('IPC');
		if (linux) {
			const session = Reflect.get(window, 'qcLinuxSession');
			if (!session) throw new Error('Session hook');
			await session(dir, reopen);
			checks.push(reopen ? 'reopen projects/settings' : 'save projects/settings');
		}
		if (metal || (linux && !reopen)) {
			// Dégage la surface sous la page d'accueil, comme dans la zone vidéo de l'éditeur.
			document.documentElement.style.setProperty('background', 'transparent', 'important');
			document.body.style.setProperty('background', 'transparent', 'important');
			document.body.style.opacity = '0';
			const d = devicePixelRatio;
			const size = [innerWidth, innerHeight].map((x) => Math.round(x * d));
			const rect = [0, 0, 640 * d, 360 * d];
			await preview('view', { view: { size, rect, clip: rect }, viewRevision: 1 });
			await preview('load', {
				media: { ...media, audios: audio ? media.audios : [] },
				captions,
				revision: 1,
				time: 0
			});
			const first = await waitFor((s) => s.presented === 1);
			if (!first.geometry?.layers.some(({ id }) => id === 'arabic') || first.sampleUs !== 0)
				throw new Error('Géométrie initiale');
			if ((await preview('status', { knownGeometry: first.geometryId })).geometry)
				throw new Error('Géométrie renvoyée sans changement');
			checks.push(linux ? 'Vulkan/preview' : 'Metal/preview');
			await sleep(500);
			if (linux) {
				const bytes = await invoke('preview_frame');
				const width = new DataView(bytes).getUint32(0, true);
				const image = new ImageData(new Uint8ClampedArray(bytes, 4), width);
				const canvas = document.createElement('canvas');
				canvas.width = width;
				canvas.height = image.height;
				const context = canvas.getContext('2d');
				if (!context) throw new Error('Canvas');
				context.putImageData(image, 0, 0);
				const red = context.getImageData(65 * d, 65 * d, 1, 1).data;
				const blue = context.getImageData(580 * d, 40 * d, 1, 1).data;
				if (red[0] < 160 || red[1] > 90 || blue[2] < 160 || blue[0] > 90)
					throw new Error('Composition RGBA');
				checks.push('Canvas pixels');
			} else await invoke('plugin:event|emit', { event: 'qc-macos-frame', payload: null });
			await preview('toggle');
			await waitFor((s) => s.playing && s.time > 0.25);
			await preview('toggle');
			await waitFor((s) => !s.playing);
			checks.push(audio ? 'video+audio' : 'video');
			await preview('seek', { time: 1.75, revision: 2 });
			const seek = await waitFor((s) => s.presented === 2 && Math.abs(s.time - 1.75) < 0.01);
			// Les deux pistes vidéo restent visibles après la fin des deux sous-titres.
			const visible = seek.geometry?.layers
				.map(({ id }) => id)
				.sort()
				.join(',');
			if (seek.sampleUs !== 1_750_000 || visible !== 'track:1,track:2')
				throw new Error('Géométrie après le saut ' + seek.sampleUs + ' ' + visible);
			checks.push('pause/seek');
			await preview('stop');
			// Même témoin que le premier DMG, puis lignes RGBA rembourrées et dernière trame impaire.
			for (const { file, width, height, frames } of [
				{ file: 'résultat.mp4', width: 640, height: 360, frames: 48 },
				{ file: 'padded.mp4', width: 1080, height: 608, frames: 49 }
			]) {
				await invoke('reserve_export_media', {
					exportId: 'mac-test',
					paths: media.videos.map(({ path }) => path),
					destination: dir + '/' + file
				});
				await invoke('render_project', {
					media,
					captions: [{ ...captions[0], output: [width, height] }],
					exportId: 'mac-test',
					output: {
						path: dir + '/' + file,
						fps: 24,
						ranges: [{ start: 250, end: 250 + (frames * 1000) / 24 }],
						codec: 'h264',
						profile: 'balanced',
						overwrite: false,
						alpha: false
					}
				});
			}
			checks.push('MP4');
			if (linux) {
				const jpeg = new Uint8Array(
					await invoke('render_preset_preview', {
						media,
						caption: captions[0],
						timeMs: 500
					})
				);
				if (jpeg[0] !== 255 || jpeg[1] !== 216) throw new Error('JPEG');
				checks.push('JPEG');
				await invoke('prepare_recitation_engine');
				if (!(await invoke('recitation_engine_word_alignment_available'))) throw new Error('QRTT');
				const plan = {
					fps: 24,
					videos: [],
					duration: 60,
					audios: [{ ...clip('recitation.mp3', -1), end: 60 }]
				};
				const result = await invoke('segment_quran_audio_local', { plan });
				const verse = result.segments.find(
					/** @param {{ref_from: string}} s Passage reconnu. @returns {boolean} Verset cible. */
					(s) => s.ref_from === '1:2:1'
				);
				if (verse?.words.length !== 4) throw new Error('Local segmentation');
				checks.push('local segmentation');
				const words = ['1:2:1', '1:2:2', '1:2:3', '1:2:4'];
				const aligned = await invoke('align_quran_words_local', {
					plan,
					words,
					startMs: verse.time_from * 1000,
					endMs: verse.time_to * 1000
				});
				for (const [i, location] of words.entries()) {
					const word = aligned.words[i];
					if (word.location !== location || !(word.end > word.start)) throw new Error('WBW');
				}
				checks.push('word timings');
			}
		}
	} catch (e) {
		error = String(e);
	}
	await invoke('plugin:event|emit', {
		event: 'qc-macos-result',
		payload: { checks, error, metal, audio }
	});
};
