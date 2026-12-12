/**
 * Vérifie le chargement de la WebView et le parcours de rendu depuis le DMG.
 * @param {{dir: string, metal: boolean, audio: boolean}} options Ressources du runner.
 * @returns {Promise<void>} Transmission du résultat à Tauri.
 */
async ({ dir, metal, audio }) => {
	/** @type {typeof import('@tauri-apps/api/core').invoke} */
	const invoke = Reflect.get(window, '__TAURI_INTERNALS__').invoke;
	/** @typedef {{error: string, presented: number, playing: boolean, time: number}} PreviewStatus */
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
	/** Décrit une source de la séquence de test. @param {string} name Fichier. @returns {object} Clip. */
	const clip = (name) => ({
		path: dir + '/' + name,
		start: 0,
		end: 3,
		offset: 0,
		image: false,
		repeat: false,
		volume: 0.6,
		zoom: 1
	});
	const media = {
		videos: [clip('fond.mp4')],
		front: clip('incrustation.mp4'),
		audios: [clip('fond.mp4')],
		duration: 3,
		transition: 'none',
		transitionMs: 0,
		fade: {}
	};
	const settings = {
		enabled: true,
		values: [
			[0, 1, 0, 0.24],
			[0.08, 0.8, 1, 1],
			[0, 0, 0, 0]
		]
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
		checks.push('WKWebView');
		if ((await invoke('render_progress', { exportId: 'mac-test' })) !== 0) throw new Error('IPC');
		checks.push('IPC');
		if (metal) {
			// Dégage la surface sous la page d'accueil, comme dans la zone vidéo de l'éditeur.
			document.documentElement.style.setProperty('background', 'transparent', 'important');
			document.body.style.setProperty('background', 'transparent', 'important');
			document.body.style.opacity = '0';
			const d = devicePixelRatio;
			const size = [innerWidth, innerHeight].map((x) => Math.round(x * d));
			const rect = [0, 0, 640 * d, 360 * d];
			await preview('view', { view: { size, rect, clip: rect }, settings });
			await preview('load', {
				media: { ...media, audios: audio ? media.audios : [] },
				captions,
				revision: 1,
				time: 0
			});
			await waitFor((s) => s.presented === 1);
			checks.push('Metal/preview');
			await sleep(500);
			await invoke('plugin:event|emit', { event: 'qc-macos-frame', payload: null });
			await preview('toggle');
			await waitFor((s) => s.playing && s.time > 0.25);
			await preview('toggle');
			await waitFor((s) => !s.playing);
			checks.push(audio ? 'video+audio' : 'video');
			await preview('seek', { time: 1.75, revision: 2 });
			await waitFor((s) => s.presented === 2 && Math.abs(s.time - 1.75) < 0.01);
			checks.push('pause/seek');
			await preview('stop');
			// Même témoin que le premier DMG, puis lignes RGBA rembourrées et dernière trame impaire.
			for (const { file, width, height, frames } of [
				{ file: 'résultat.mp4', width: 640, height: 360, frames: 48 },
				{ file: 'padded.mp4', width: 1080, height: 608, frames: 49 }
			]) {
				await invoke('render_project', {
					media,
					captions: [{ ...captions[0], output: [width, height] }],
					settings,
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
		}
	} catch (e) {
		error = String(e);
	}
	await invoke('plugin:event|emit', {
		event: 'qc-macos-result',
		payload: { checks, error, metal, audio }
	});
};
