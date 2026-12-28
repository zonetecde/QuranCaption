import { readFile, stat } from '@tauri-apps/plugin-fs';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import QPC from '$lib/services/styles/FontProvider';
import { parseAnimation } from '$lib/classes/styles/definitions/animations';
import type { nativeMedia } from '$lib/render/nativeProject';
import { sampleCurve } from '$lib/core/keyframes';
import { interpolateKeyframeColor } from '$lib/classes/styles/styleRuntime';
import type { Layer, nativeCaptions } from '$lib/render/nativeCaptions';
import type { FrameGeometry } from '$lib/components/projectEditor/videoPreview/helpers/previewGeometry';

export type Media = ReturnType<typeof nativeMedia>;
export type Captions = ReturnType<typeof nativeCaptions>;
const nativeSources = new Set<string>();
type Clip = Media['videos'][number] | Media['audios'][number];

/** Attend la première image ou la fin du déplacement, sans bloquer la file de lecture.
 * @param {HTMLMediaElement} element Source locale.
 * @param {string} event Événement attendu.
 * @returns {Promise<void>} Rejet en cas d'erreur de décodage.
 */
function waitFor(element: HTMLMediaElement, event: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(fail, element.muted && event === 'loadeddata' ? 3500 : 15000);
		/** Libère les écouteurs de cette attente. @returns {void} */
		function clear() {
			clearTimeout(timer);
			element.removeEventListener(event, ready);
			element.removeEventListener('error', fail);
		}
		/** Signale la disponibilité du média. @returns {void} */
		function ready() {
			clear();
			resolve();
		}
		/** Transmet le diagnostic de WebKit. @returns {void} */
		function fail() {
			clear();
			reject(Error(element.error?.message || 'iOS media timeout: ' + event));
		}
		element.addEventListener(event, ready);
		element.addEventListener('error', fail);
	});
}

/** Partage le même canevas pour la prévisualisation et la vidéo enregistrée. */
export class IOSScene {
	readonly canvas = document.createElement('canvas');
	private readonly ctx = this.canvas.getContext('2d')!;
	private readonly elements = new Map<string, HTMLVideoElement | HTMLImageElement>();
	private readonly envelopes = new WeakMap<NonNullable<Media['visualizer']>, Map<string, string>>();
	media?: Media;
	captions: Captions = [];

	/** WebKit compose la même onde dans la prévisualisation et la vidéo enregistrée sur iOS.
	 * @param {NonNullable<Media['visualizer']>} wave Sources sonores et pics à 100 Hz.
	 * @param {Layer} row Réglages du calque. @param {number} time Temps en secondes.
	 * @param {number} w Largeur du projet. @param {number} h Hauteur du projet.
	 * @param {FrameGeometry['layers']} layers Calques sélectionnables.
	 * @returns {void} */
	private drawVisualizer(
		wave: NonNullable<Media['visualizer']>,
		row: Layer,
		time: number,
		w: number,
		h: number,
		layers: FrameGeometry['layers']
	) {
		const styles = { ...row.styles };
		for (const [id, curve] of Object.entries(row.curves ?? {}))
			styles[id] = sampleCurve(
				curve.map(([time, value, easing]) => ({ time, value, easing })),
				time * 1000,
				styles[id],
				interpolateKeyframeColor
			);
		const opacity = Number(styles['audio-visualizer-opacity']) / 100;
		if (!styles['audio-visualizer-enable'] || opacity <= 0) return;
		let sources = this.envelopes.get(wave);
		if (!sources) {
			sources = new Map(Object.entries(wave.peaks).map(([path, data]) => [path, atob(data)]));
			this.envelopes.set(wave, sources);
		}
		const levels = new Float32Array(421);
		for (const clip of wave.clips) {
			if (clip.start > time + 2.1) break;
			if (clip.end <= time - 2.1) continue;
			const data = sources.get(clip.path);
			if (!data) continue;
			const { volume, fadeIn, fadeOut, fadeInCurve, fadeOutCurve } = clip.appearance;
			const start = 'editStart' in clip ? clip.editStart : clip.start;
			const end = 'editEnd' in clip ? clip.editEnd : clip.end;
			for (let i = 0; i < levels.length; i++) {
				const t = time + (i - 210) / 100;
				if (t < clip.start || t >= clip.end) continue;
				const ms = (t - start) * 1000;
				const a = fadeIn ? Math.min(1, Math.max(0, ms / fadeIn)) : 1;
				const b = fadeOut ? Math.min(1, Math.max(0, ((end - t) * 1000) / fadeOut)) : 1;
				let gain = Math.min(
					a + (fadeInCurve / 100) * a * (1 - a),
					b + (fadeOutCurve / 100) * b * (1 - b)
				);
				gain *= (typeof volume === 'number' ? volume : sampleCurve(volume, ms, 100)) / 100;
				if ('audioTransitions' in clip) {
					for (const { startMs, endMs, curve, incoming, effect } of clip.audioTransitions) {
						const u = Math.max(0, Math.min(1, (t * 1000 - startMs) / (endMs - startMs)));
						const v = 1 - u;
						const f = u * (3 * v * (v * curve[0] + u * curve[1]) + u * u);
						const level = incoming ? f : 1 - f;
						gain *=
							effect === 'cross-fade-plus-3db'
								? Math.sin((level * Math.PI) / 2)
								: effect === 'cross-fade-minus-3db'
									? level ** 1.5
									: level;
					}
				}
				const pos = (t - clip.start + clip.offset) * 100;
				const j = Math.floor(pos);
				const from = data.charCodeAt(clip.repeat ? j % data.length : j) || 0;
				const to = data.charCodeAt(clip.repeat ? (j + 1) % data.length : j + 1) || 0;
				levels[i] += ((from + (to - from) * (pos - j)) * gain) / 255;
			}
		}

		/** @param {string} key Suffixe du réglage. @returns {number} Valeur animée. */
		const value = (key: string) => Number(styles['audio-visualizer-' + key]);
		const ctx = this.ctx;
		const circle = value('circle');
		const count = Math.min(180, Math.max(8, Math.round(value('count'))));
		const width = (w * value('width')) / 100;
		const step = (width * (circle ? Math.PI : 1)) / count;
		const bar = step * (1 - value('gap') / 100);
		const smooth = Math.min(10, Math.max(0, Math.round(value('smoothing') / 20)));
		const span = Math.min(400, Math.max(20, value('window') / 10)) * (value('reverse') ? -1 : 1);
		const height = (h * value('height')) / 100;
		const extent = value('mirror') ? 0.5 : 1;
		const radius = width / 2 + height * extent;
		const box: [number, number, number, number] = circle
			? [-radius, -radius, 2 * radius, 2 * radius]
			: [-width / 2, -height * extent, width, height];
		const x = (w * value('x')) / 100;
		const y = (h * value('y')) / 100;
		const angle = (value('rotation') * Math.PI) / 180;
		const a = Math.cos(angle),
			b = Math.sin(angle);
		layers.push({
			id: row.id,
			frame: box,
			ink: box,
			transform: [a, b, -b, a, x, y],
			opacity,
			collisionY: 0,
			background: null
		});
		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(angle);
		ctx.globalAlpha = opacity;
		for (let i = 0; i < count; i++) {
			const t = i / (count - 1);
			const pos = 210 + (t - 0.5) * span;
			let sum = 0;
			for (let j = -smooth; j <= smooth; j++) {
				const k = Math.floor(pos + j);
				sum += levels[k] + (levels[Math.ceil(pos + j)] - levels[k]) * (pos + j - k);
			}
			const level = Math.min(
				100,
				Math.max(value('floor'), (sum * value('gain')) / (2 * smooth + 1))
			);
			const length = (height * level) / 100;
			if (circle && i) ctx.rotate((2 * Math.PI) / count);
			if (!length) continue;
			const x = circle ? 0 : (i + 0.5) * step - width / 2;
			const y = (circle ? -width / 2 : 0) - length * extent;
			ctx.fillStyle = interpolateKeyframeColor(
				String(styles['audio-visualizer-color']),
				String(styles['audio-visualizer-end-color']),
				t
			);
			ctx.beginPath();
			ctx.roundRect(
				x - bar / 2,
				y,
				bar,
				length,
				(Math.min(bar, length) * value('roundness')) / 200
			);
			ctx.fill();
		}
		ctx.restore();
	}

	/** Libère les décodeurs quand un média disparaît ou que la vue se ferme. @returns {void} */
	dispose() {
		for (const element of this.elements.values()) {
			if (element instanceof HTMLVideoElement) element.pause();
			if (element.src.startsWith('blob:')) URL.revokeObjectURL(element.src);
			element.remove();
			element.removeAttribute('src');
			if (element instanceof HTMLVideoElement) element.load();
		}
		this.elements.clear();
	}

	/** Ouvre seulement les sources présentes à l'instant courant.
	 * @param {Clip} clip Occurrence dans la timeline.
	 * @param {number} position Instant dans la source en secondes.
	 * @returns {Promise<HTMLImageElement | HTMLVideoElement>} Élément prêt pour le rendu.
	 */
	private async source(clip: Clip, position: number): Promise<HTMLVideoElement | HTMLImageElement> {
		if (!clip.image && nativeSources.has(clip.path)) {
			const bytes = await invoke<ArrayBuffer>('get_ios_frame', {
				filePath: clip.path,
				ms: Math.floor(position * 1000),
				size: Math.max(this.canvas.width, this.canvas.height)
			});
			const image = new Image();
			image.src = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
			try {
				await image.decode();
				return image;
			} finally {
				URL.revokeObjectURL(image.src);
			}
		}
		const key = String(clip.id);
		const existing = this.elements.get(key);
		if (existing) return existing;
		// Les petits MP4 passent par une URL locale pour permettre le décodage hors ligne dans WebKit.
		let url = convertFileSrc(clip.path);
		if (/\.mp4$/i.test(clip.path) && (await stat(clip.path)).size <= 16 * 1024 * 1024) {
			const bytes = await readFile(clip.path);
			url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: 'video/mp4' }));
		}
		if (clip.image) {
			const image = new Image();
			image.crossOrigin = 'anonymous';
			image.src = url;
			await image.decode();
			this.elements.set(key, image);
			return image;
		}
		const video = document.createElement('video');
		video.playsInline = true;
		video.crossOrigin = 'anonymous';
		video.muted = true;
		video.preload = 'auto';
		video.style.cssText =
			'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
		video.setAttribute('aria-hidden', 'true');
		document.body.append(video);
		try {
			const ready = waitFor(video, 'loadeddata');
			video.src = url;
			video.load();
			// WebKit peut ignorer le préchargement tant que la lecture n'est pas amorcée.
			void video.play().catch(() => {});
			await ready;
			video.pause();
		} catch (error) {
			video.pause();
			video.remove();
			video.removeAttribute('src');
			video.load();
			if (url.startsWith('blob:')) URL.revokeObjectURL(url);
			nativeSources.add(clip.path);
			return this.source(clip, position);
		}
		this.elements.set(key, video);
		return video;
	}

	/** Compose les pistes actives puis dessine les sous-titres dans le repère du projet.
	 * @param {number} time Curseur en secondes.
	 * @param {boolean} playing Lecture continue.
	 * @param {number} speed Vitesse du lecteur.
	 * @returns {Promise<FrameGeometry>} Boîtes des textes affichés.
	 */
	async draw(time: number, playing: boolean, speed = 1): Promise<FrameGeometry> {
		const { width, height } = this.canvas;
		const ctx = this.ctx;
		const active = new Set<HTMLVideoElement | HTMLImageElement>();
		const media = this.media;
		const frames: { source: HTMLVideoElement | HTMLImageElement; clip: Clip }[] = [];
		if (media) {
			for (const clip of media.videos) {
				if (time < clip.start || time >= clip.end) continue;
				const offset = clip.offset + time - clip.start;
				const source = await this.source(clip, offset);
				active.add(source);
				if (source instanceof HTMLVideoElement) {
					const position = clip.repeat ? offset % source.duration : offset;
					source.loop = clip.repeat;
					source.playbackRate = speed;

					if (!playing) source.pause();
					if (Math.abs(source.currentTime - position) > (playing ? 0.15 : 0.001)) {
						source.currentTime = Math.min(position, source.duration);
						if (source.seeking) await waitFor(source, 'seeked');
					}
					if (playing && source.paused && position < source.duration) await source.play();
				}
				frames.push({ source, clip });
			}
		}
		for (const [key, element] of this.elements) {
			if (active.has(element)) continue;
			if (element instanceof HTMLVideoElement) element.pause();
			if (element.src.startsWith('blob:')) URL.revokeObjectURL(element.src);
			element.remove();
			this.elements.delete(key);
		}
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, width, height);
		for (const { source, clip } of frames) {
			const [w, h] =
				source instanceof HTMLVideoElement
					? [source.videoWidth, source.videoHeight]
					: [source.naturalWidth, source.naturalHeight];
			if (!w || !h) continue;
			const fit = Math.max(width / w, height / h);
			const settings = clip.appearance.settings;
			ctx.save();
			ctx.translate(width / 2, height / 2);
			if (settings) {
				if (typeof settings.opacity === 'number') ctx.globalAlpha = settings.opacity / 100;
				if (typeof settings.rotation === 'number') ctx.rotate((settings.rotation * Math.PI) / 180);
				if (typeof settings.zoomX === 'number' && typeof settings.zoomY === 'number')
					ctx.scale(settings.zoomX / 100, settings.zoomY / 100);
			}
			ctx.drawImage(source, (-w * fit) / 2, (-h * fit) / 2, w * fit, h * fit);
			ctx.restore();
		}
		const ms = time * 1000;
		const scene = this.captions.find((c) => c.start <= ms && ms < c.end);
		const layers: FrameGeometry['layers'] = [];
		if (!scene) return { width, height, layers };
		const [w, h] = scene.size;
		ctx.save();
		ctx.scale(width / w, height / h);
		for (const row of scene.rows) {
			if (row.id === 'audio-visualizer' && media?.visualizer) {
				this.drawVisualizer(media.visualizer, row, time, w, h, layers);
				continue;
			}
			const s = row.styles;
			const text = row.runs
				.map((r) => r.text)
				.join('')
				.trim();
			if (!text) continue;
			let alpha =
				Number(s.opacity ?? 1) * Number(s['group-opacity'] ?? 1) * Number(s['show-subtitles'] ?? 1);
			let dx = 0,
				dy = 0;
			let scale = Number(s.scale ?? 100) / 100;
			let angle = (Number(s.rotation ?? 0) * Math.PI) / 180;
			const [start, end] = row.ranges?.[0] ?? [scene.start, scene.end];
			for (const [key, elapsed] of [
				['animation-0', ms - start],
				['animation-1', end - ms]
			] as const) {
				const animation = parseAnimation(s[key]);
				if (!animation || animation.enabled === false || !animation.duration) continue;
				const t = Math.max(0, Math.min(1, (elapsed - (animation.delay ?? 0)) / animation.duration));
				const distance = (1 - t) * (animation.intensity ?? 1) * (animation.reverse ? -1 : 1);
				const variant = animation.variant;
				if (variant >= 1 && variant <= 7) {
					if ([1, 2, 5, 6].includes(variant)) dx += distance * w * (variant === 2 ? -1 : 1);
					if (variant === 3 || variant === 5) dy += distance * h;
					if (variant === 4) dy -= distance * h;
					if (variant === 6) dy -= h * 0.25 * (animation.intensity ?? 1) * Math.sin(Math.PI * t);
					if (variant === 7) dy += h * distance * (1 - 0.45 * Math.abs(Math.sin(3 * Math.PI * t)));
					alpha *= Math.min(1, 5 * t);
				} else {
					if (variant === 8) scale *= Math.max(0.01, 1 - 0.7 * Math.abs(distance));
					if (variant === 9) scale *= 1 + 1.4 * Math.abs(distance);
					if (variant === 11) angle -= distance * 0.87;
					alpha *= t;
				}
			}
			const loop = parseAnimation(s['animation-2']);
			if (loop && loop.enabled !== false) {
				const phase =
					(2 * Math.PI * (ms - start) * (loop.repeat ?? 1)) / (loop.duration || end - start || 1);
				const strength = loop.intensity ?? 1;
				const wave = Math.sin(phase) * strength;
				if (loop.variant === 0) scale *= 1 + 0.0225 * strength * (1 - Math.cos(phase));
				if (loop.variant === 1) dy -= 15 * wave;
				if (loop.variant === 2) dx += 28 * wave;
				if (loop.variant === 3) {
					dx += 17 * Math.cos(phase) * strength;
					dy += 14 * wave;
				}
				if (loop.variant === 5) angle += 0.055 * wave;
			}
			const size = Number(s['font-size']) || 40;
			ctx.save();
			const x = w / 2 + Number(s['horizontal-position'] || 0);
			let y = h / 2 + Number(s['vertical-position'] || 0);
			// Même réserve verticale que dans le rendu natif des noms et de leur calligraphie.
			const gap = Number(s['label-gap'] ?? 0);
			if (row.id === 'surah-name:arabic' || row.id === 'reciter-name:arabic') {
				const label = scene.rows.find((other) => row.id === other.id + ':arabic');
				const height = label ? Number(label.styles['font-size'] || 40) * 1.25 : 0;
				y -= (height + gap) / 2;
			} else if (row.id === 'surah-name' || row.id === 'reciter-name') {
				const height = s['plain-name'] ? 155 : 1.5 * Number(s['calligraphy-size'] ?? 0);
				y += (height + gap) / 2;
			}
			ctx.translate(x + dx, y + dy);
			ctx.rotate(angle);
			ctx.scale(scale, scale);
			ctx.translate(-x, -y);
			const family =
				row.runs.find((r) => r.font && r.font !== 'QPC2BSML')?.font ||
				String(s['font-family'] || 'Helvetica');
			QPC.loadEditorPages(family);
			const families = family.split(', ');
			for (const name of ['qc-markers', 'qc-elgharib']) {
				if (family !== name && row.runs.some((run) => run.font === name)) families.push(name);
			}
			for (const name of families) {
				const pending = QPC.fontLoadPromises.get(name);
				if (pending) await pending;
			}
			ctx.font = size + 'px "' + families.join('", "') + '", sans-serif';
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.direction = row.id === 'arabic' ? 'rtl' : 'ltr';
			ctx.globalAlpha = alpha;
			ctx.fillStyle = String(s['text-color'] || '#fff');
			const lines = text.split('\n');
			const span = Math.min(
				w * 0.94,
				Math.max(...lines.map((line) => ctx.measureText(line).width))
			);
			const lineHeight = size * 1.25;
			const top = y - (lines.length * lineHeight) / 2;
			lines.forEach((line, i) => ctx.fillText(line, x, top + (i + 0.5) * lineHeight, w * 0.94));
			const box: [number, number, number, number] = [
				x - span / 2,
				top,
				span,
				lines.length * lineHeight
			];
			ctx.restore();
			const a = scale * Math.cos(angle),
				b = scale * Math.sin(angle);
			layers.push({
				id: row.id,
				frame: box,
				ink: box,
				transform: [a, b, -b, a, x + dx - a * x + b * y, y + dy - b * x - a * y],
				opacity: alpha,
				collisionY: 0,
				background: null
			});
		}
		ctx.restore();
		return { width: w, height: h, layers };
	}
}
