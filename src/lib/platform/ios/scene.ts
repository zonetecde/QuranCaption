import { readFile, stat } from '@tauri-apps/plugin-fs';
import { convertFileSrc } from '@tauri-apps/api/core';
import { parseAnimation } from '$lib/classes/styles/definitions/animations';
import type { nativeMedia } from '$lib/render/nativeProject';
import type { nativeCaptions } from '$lib/render/nativeCaptions';
import type { FrameGeometry } from '$lib/components/projectEditor/videoPreview/helpers/previewGeometry';

export type Media = ReturnType<typeof nativeMedia>;
export type Captions = ReturnType<typeof nativeCaptions>;
type Clip = Media['videos'][number] | Media['audios'][number];

/** Attend la première image ou la fin du déplacement, sans bloquer la file de lecture.
 * @param {HTMLMediaElement} element Source locale.
 * @param {string} event Événement attendu.
 * @returns {Promise<void>} Rejet en cas d'erreur de décodage.
 */
function waitFor(element: HTMLMediaElement, event: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(fail, 15000);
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
	media?: Media;
	captions: Captions = [];
	audio?: { context: AudioContext; destination: MediaStreamAudioDestinationNode };

	/** Libère les décodeurs quand un média disparaît ou que la vue se ferme. @returns {void} */
	dispose() {
		for (const element of this.elements.values()) {
			if (element instanceof HTMLVideoElement) element.pause();
			if (element.src.startsWith('blob:')) URL.revokeObjectURL(element.src);
			element.removeAttribute('src');
			if (element instanceof HTMLVideoElement) element.load();
		}
		this.elements.clear();
		void this.audio?.context.close();
		this.audio = undefined;
	}

	/** Ouvre seulement les sources présentes à l'instant courant.
	 * @param {Clip} clip Occurrence dans la timeline.
	 * @param {boolean} audio Son de la piste audio séparée.
	 * @returns {Promise<HTMLImageElement | HTMLVideoElement>} Élément prêt pour le rendu.
	 */
	private async source(clip: Clip, audio: boolean) {
		const key = (audio ? 'a' : 'v') + clip.id;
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
		video.muted = !audio;
		video.preload = 'auto';
		video.src = url;
		try {
			await waitFor(video, 'loadeddata');
		} catch (error) {
			if (url.startsWith('blob:')) URL.revokeObjectURL(url);
			throw error;
		}
		if (audio && this.audio) {
			this.audio.context.createMediaElementSource(video).connect(this.audio.destination);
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
			for (const clips of [media.videos, media.audios]) {
				const audio = clips === media.audios;
				for (const clip of clips) {
					if (time < clip.start || time >= clip.end) continue;
					const source = await this.source(clip, audio);
					active.add(source);
					if (source instanceof HTMLVideoElement) {
						const offset = clip.offset + time - clip.start;
						const position = clip.repeat ? offset % source.duration : offset;
						source.loop = clip.repeat;
						source.playbackRate = speed;
						if (audio && typeof clip.appearance.volume === 'number')
							source.volume = Math.min(1, Math.max(0, clip.appearance.volume / 100));
						if (!playing) source.pause();
						if (Math.abs(source.currentTime - position) > (playing ? 0.15 : 0.001)) {
							source.currentTime = Math.min(position, source.duration);
							if (source.seeking) await waitFor(source, 'seeked');
						}
						if (playing && source.paused && position < source.duration) await source.play();
					}
					if (!audio) frames.push({ source, clip });
				}
			}
		}
		for (const [key, element] of this.elements) {
			if (active.has(element)) continue;
			if (element instanceof HTMLVideoElement) element.pause();
			if (element.src.startsWith('blob:')) URL.revokeObjectURL(element.src);
			this.elements.delete(key);
		}
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, width, height);
		for (const { source, clip } of frames) {
			const [w, h] = source instanceof HTMLVideoElement
				? [source.videoWidth, source.videoHeight]
				: [source.naturalWidth, source.naturalHeight];
			if (!w || !h) continue;
			const fit = Math.max(width / w, height / h);
			const settings = clip.appearance.settings;
			ctx.save();
			ctx.translate(width / 2, height / 2);
			if (settings) {
				if (typeof settings.opacity === 'number') ctx.globalAlpha = settings.opacity / 100;
				if (typeof settings.rotation === 'number') ctx.rotate(settings.rotation * Math.PI / 180);
				if (typeof settings.zoomX === 'number' && typeof settings.zoomY === 'number')
					ctx.scale(settings.zoomX / 100, settings.zoomY / 100);
			}
			ctx.drawImage(source, -w * fit / 2, -h * fit / 2, w * fit, h * fit);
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
			const s = row.styles;
			const text = row.runs.map((r) => r.text).join('').trim();
			if (!text) continue;
			let alpha = 1;
			const [start, end] = row.ranges?.[0] ?? [scene.start, scene.end];
			for (const [key, elapsed] of [['animation-0', ms - start], ['animation-1', end - ms]] as const) {
				const animation = parseAnimation(s[key]);
				if (animation && animation.enabled !== false && animation.duration)
					alpha *= Math.max(0, Math.min(1, elapsed / animation.duration));
			}
			const size = Number(s['font-size']) || 40;
			const x = w / 2 + Number(s['horizontal-position'] || 0);
			const y = h / 2 + Number(s['vertical-position'] || 0);
			ctx.font = size + 'px "' + (s['font-family'] || 'Helvetica') + '", sans-serif';
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.direction = row.id === 'arabic' ? 'rtl' : 'ltr';
			ctx.globalAlpha = alpha;
			ctx.fillStyle = String(s['text-color'] || '#fff');
			const lines = text.split('\n');
			const span = Math.min(w * 0.94, Math.max(...lines.map((line) => ctx.measureText(line).width)));
			const lineHeight = size * 1.25;
			const top = y - lines.length * lineHeight / 2;
			lines.forEach((line, i) => ctx.fillText(line, x, top + (i + 0.5) * lineHeight, w * 0.94));
			const box: [number, number, number, number] = [x - span / 2, top, span, lines.length * lineHeight];
			layers.push({ id: row.id, frame: box, ink: box, transform: [1, 0, 0, 1, 0, 0], opacity: alpha, collisionY: 0, background: null });
		}
		ctx.restore();
		return { width: w, height: h, layers };
	}
}
