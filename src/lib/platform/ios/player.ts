import { invoke } from '@tauri-apps/api/core';
import { IOSScene, type Media, type Captions } from './scene';

type Update = {
	media?: Media;
	captions?: Captions;
	time?: number;
	speed?: number;
	auditionEnd?: number;
	auditionSkips?: [number, number][];
	view?: { rect: number[] };
	revision?: number;
	viewRevision?: number;
	composition?: { clips: Record<number, Media['videos'][number]['appearance']> };
};

/** Conserve le protocole de transport de l'éditeur avec les décodeurs WebKit. */
export class IOSPlayer extends IOSScene {
	private hasAudio = false;

	/** Libère les pistes sonores si cette vue est en lecture. @returns {void} */
	override dispose() {
		if (this.hasAudio) void invoke('play_ios_audio', { clips: [] }).catch(console.error);
		this.hasAudio = false;
		super.dispose();
	}

	private seconds = 0;
	private speed = 1;
	private clock = performance.now();
	private playing = false;
	private end?: number;
	private skips: [number, number][] = [];
	private revision = 0;
	private viewRevision = 0;
	private frame = 0;
	private dirty = true;
	private geometry?: Awaited<ReturnType<IOSScene['draw']>>;

	/** Traite les commandes dans la file sérialisée de NativePreview.
	 * @param {string} action Commande du lecteur.
	 * @param {Update} data Scène ou réglage.
	 * @returns {Promise<object>} État de la dernière image présentée.
	 */
	async send(action: string, data: Update = {}) {
		const now = performance.now();
		if (this.playing) this.seconds += ((now - this.clock) * this.speed) / 1000;
		this.clock = now;
		if (data.media) {
			this.dispose();
			this.media = data.media;
		}
		if (data.view) {
			this.canvas.width = Math.max(1, data.view.rect[2]);
			this.canvas.height = Math.max(1, data.view.rect[3]);
		}
		if (data.composition && this.media) {
			for (const clip of [
				...this.media.videos,
				...(this.media.visualizer?.clips ?? this.media.audios)
			]) {
				const appearance = data.composition.clips[clip.id];
				if (appearance) clip.appearance = appearance;
			}
		}
		if (data.captions) this.captions = data.captions;
		this.revision = data.revision ?? this.revision;
		this.viewRevision = data.viewRevision ?? this.viewRevision;
		this.seconds = data.time ?? this.seconds;
		this.speed = data.speed ?? this.speed;
		if (action === 'toggle') this.playing = !this.playing;
		if (action === 'play' || data.auditionEnd != null) this.playing = true;
		if (['stop', 'pause-at', 'pause-audition'].includes(action)) this.playing = false;
		if (data.time != null || !this.playing) {
			this.end = data.auditionEnd;
			this.skips = data.auditionSkips ?? [];
		}
		while (this.playing && this.skips.length && this.seconds >= this.skips[0][0]) {
			this.seconds = Math.max(this.seconds, this.skips.shift()![1]);
		}
		const duration = this.media?.playbackDuration ?? this.media?.duration ?? 0;
		if (this.playing && this.seconds >= (this.end ?? duration)) {
			this.seconds = this.end ?? duration;
			this.playing = false;
			this.dirty = true;
		}
		if (action === 'stop') {
			this.dispose();
			this.media = undefined;
		} else if (this.dirty || action !== 'status' || this.playing) {
			this.geometry = await this.draw(this.seconds, this.playing, this.speed);
			const clips = this.playing
				? (this.media?.audios
						.filter((c) => c.start <= this.seconds && this.seconds < c.end)
						.map((c) => ({
							id: String(c.id),
							path: c.path,
							offset: c.offset + this.seconds - c.start,
							volume: typeof c.appearance.volume === 'number' ? c.appearance.volume / 100 : 1,
							rate: this.speed
						})) ?? [])
				: [];
			if (clips.length || this.hasAudio) {
				this.hasAudio = !!clips.length;
				await invoke('play_ios_audio', { clips });
			}
			this.frame++;
			this.dirty = false;
		}
		return {
			error: '',
			duration,
			time: this.seconds,
			playing: this.playing,
			presented: this.revision,
			viewRevision: this.viewRevision,
			sampleUs: Math.round(this.seconds * 1e6),
			presentation: this.frame,
			geometryId: this.frame,
			geometry: this.geometry
		};
	}
}
