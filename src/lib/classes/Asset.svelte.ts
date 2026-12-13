import toast from 'svelte-5-french-toast';
import { projectTask } from '$lib/services/providers/projectTask';
import { isWindows } from '$lib/platform/capabilities';
import { invoke } from '@tauri-apps/api/core';
import { AssetType, SourceType, TrackType } from './enums.js';
import { SerializableBase } from './misc/SerializableBase.js';
import { Utilities } from './misc/Utilities.js';
import { openPath } from '@tauri-apps/plugin-opener';
import { exists } from '@tauri-apps/plugin-fs';
import { globalState } from '$lib/runes/main.svelte.js';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { AssetClip } from './Clip.svelte';
import { Duration } from './Duration';
import ModalManager from '$lib/components/modals/ModalManager.js';
import { WaveformService } from '$lib/services/WaveformService.svelte.js';
import { getProjectSession } from '$lib/editor/projectSession';
import type { UnknownRecord } from '$lib/types/common.js';
import type { Project } from './Project.js';
import type { AssetTrack } from './Track.svelte.js';
import { DEFAULT_IMAGE_CLIP_DURATION_MS, timelineStreams } from './tracks/AssetTrack.svelte.js';

type DurationLoadState = 'idle' | 'loading' | 'success' | 'error';

export class Asset extends SerializableBase {
	id: number = $state(0);
	fileName: string = $state('');
	filePath: string = $state('');
	type: AssetType = $state(AssetType.Unknown);
	duration: Duration = $state(new Duration(0));
	exists: boolean = $state(true);
	sourceUrl?: string = $state(undefined);
	sourceType: SourceType = $state(SourceType.Local);
	metadata: UnknownRecord = $state({});
	durationLoadState: DurationLoadState = $state('idle');
	durationLoadError: string | null = $state(null);
	mediaReloadToken: number = $state(0);

	/** Promesse résolue quand la durée est chargée (null si pas de chargement nécessaire). */
	private durationPromise: Promise<void> | null = null;

	constructor(
		filePath: string = '',
		sourceUrl?: string,
		sourceType: SourceType = SourceType.Local,
		metadata: UnknownRecord = {}
	) {
		super();

		// Si l'arg est undefined (cas de désérialisation)
		if (!filePath) {
			return;
		}

		this.id = Utilities.randomId();
		this.exists = true;

		this.filePath = this.normalizeFilePath(filePath);

		if (sourceUrl) {
			this.sourceUrl = sourceUrl;
			this.sourceType = sourceType;
		} else {
			this.sourceType = SourceType.Local;
		}

		this.metadata = metadata;

		const fileName = this.getFileName(this.filePath);

		this.fileName = fileName;

		const extension = this.getFileExtension();
		this.type = this.getAssetType(extension);

		this.duration = new Duration(0);

		if (this.type === AssetType.Audio || this.type === AssetType.Video) {
			this.durationPromise = this.initializeDuration();
		}
	}

	/**
	 * Attend que la durée du media soit chargée (nécessaire avant d'ajouter à la timeline).
	 * @returns {Promise<void>}
	 */
	async ensureDurationLoaded(): Promise<void> {
		if (this.durationPromise) {
			await this.durationPromise;
		}
	}

	/**
	 * Ajoute l'asset à la timeline.
	 * @param {boolean} asVideo Ajouter en tant que piste vidéo.
	 * @param {boolean} asAudio Ajouter en tant que piste audio.
	 * @param {boolean} skipDimensionPrompt Si true, ne demande pas la confirmation pour adapter les dimensions.
	 * @param {number | undefined} startTime Position explicite en millisecondes, si l'emplacement est libre.
	 * @returns {Promise<void>}
	 */
	async addToTimeline(
		asVideo: boolean,
		asAudio: boolean,
		skipDimensionPrompt = false,
		startTime?: number
	) {
		const project = globalState.currentProject;
		if (!project) return;
		await Asset.addToEditorTimeline(
			project,
			[{ asset: this, asVideo, asAudio }],
			skipDimensionPrompt,
			startTime
		);
	}

	/**
	 * Prépare les confirmations avant une seule commande d'insertion. La position
	 * au curseur concerne un seul média, une sélection s'ajoute à la suite.
	 * @param {Project} project Projet affiché lors de la demande.
	 * @param {Array<{asset:Asset,asVideo:boolean,asAudio:boolean}>} items Flux prêts à insérer.
	 * @param {boolean} [skipDimensionPrompt] Adapter automatiquement les dimensions.
	 * @param {number} [startTime] Position au curseur en millisecondes.
	 * @returns {Promise<void>} Fin de l'insertion ou abandon si la sélection est périmée.
	 */
	static async addToEditorTimeline(
		project: Project,
		items: { asset: Asset; asVideo: boolean; asAudio: boolean }[],
		skipDimensionPrompt = false,
		startTime?: number
	): Promise<void> {
		if (!items.length || project !== globalState.currentProject) return;
		const valid = projectTask(project);
		if (!valid()) return;
		const { timeline } = project.content;
		items = items
			.map((item) => ({ ...item, asAudio: item.asAudio && item.asset.hasTimelineAudio() }))
			.filter((item) => item.asAudio || item.asVideo);
		if (!items.length) return;
		const firstVideo = items.find((item) => item.asVideo)?.asset;
		const videoTrack = firstVideo
			? (timeline.getMediaTrack(TrackType.Video) as AssetTrack)
			: undefined;
		const audioTrack = items.some((item) => item.asAudio)
			? (timeline.getMediaTrack(TrackType.Audio) as AssetTrack)
			: undefined;
		if (
			startTime === undefined &&
			[videoTrack, audioTrack].some((track) =>
				track?.clips.some((clip) => clip instanceof AssetClip && clip.loopUntilAudioEnd)
			)
		) {
			ModalManager.errorModal(
				get(LL).editor.clipAdditionError(),
				get(LL).editor.cannotAddMoreClips()
			);
			return;
		}
		if (audioTrack?.locked || videoTrack?.locked) return;
		const previousAudioCount = audioTrack?.clips.length ?? 0;
		let imageAsFullBackground = true;
		const { asset } = items[0];
		const endTime =
			(startTime ?? 0) +
			(asset.type === AssetType.Image ? DEFAULT_IMAGE_CLIP_DURATION_MS : asset.duration.ms);
		if (startTime !== undefined) {
			if (
				items.length !== 1 ||
				[audioTrack, videoTrack].some(
					(track) =>
						track &&
						(track.getClipsInRange(startTime, endTime).length ||
							track.clips.some((clip) => clip instanceof AssetClip && clip.loopUntilAudioEnd))
				)
			) {
				const message = Reflect.get(get(LL).editor, 'cannotAddAssetAtCursor') as () => string;
				ModalManager.errorModal(get(LL).editor.clipAdditionError(), message());
				return;
			}
		} else if (firstVideo?.type === AssetType.Image && videoTrack?.clips.length === 0) {
			const message = Reflect.get(
				get(LL).editor,
				'setImageAsFullBackgroundConfirm'
			) as () => string;
			imageAsFullBackground = await ModalManager.confirmModal(message(), true);
			if (!valid()) return;
		}

		let dimensions: { width: number; height: number } | undefined;
		let prompted = false;
		if (
			videoTrack &&
			(skipDimensionPrompt || !project.projectEditorState.hasAnsweredVideoDimensionPrompt) &&
			!videoTrack.clips.some((clip) => clip instanceof AssetClip && clip.loopUntilAudioEnd)
		) {
			for (const item of items) {
				if (!item.asVideo || item.asset.type !== AssetType.Video) continue;
				const size = await invoke<{ width: number; height: number }>('get_video_dimensions', {
					filePath: item.asset.filePath
				});
				if (!valid()) return;
				if (!size || size.width <= 0 || size.height <= 0) continue;
				const current = globalState.getStyle('global', 'video-dimension').value as {
					width: number;
					height: number;
				};
				if (current.width === size.width && current.height === size.height) continue;
				prompted = !skipDimensionPrompt;
				if (
					skipDimensionPrompt ||
					(await ModalManager.confirmModal(
						get(LL).editor.setDimensionsMatchVideo({
							width: String(size.width),
							height: String(size.height)
						}),
						true
					))
				)
					dimensions = size;
				break;
			}
		}
		if (!valid()) return;
		const { history } = getProjectSession(project);
		history.track(startTime === undefined ? 'append media' : 'add asset at cursor', () => {
			for (const item of items) {
				if (item.asset.type === AssetType.Image && item.asVideo && startTime === undefined) {
					videoTrack!.addAsset(item.asset, imageAsFullBackground);
					continue;
				}
				item.asset.insertStreams(
					item.asVideo ? videoTrack : undefined,
					item.asAudio ? audioTrack : undefined,
					startTime,
					imageAsFullBackground
				);
			}
			if (prompted) project.projectEditorState.hasAnsweredVideoDimensionPrompt = true;
			if (dimensions)
				globalState.getStyle('global', 'video-dimension').value = {
					width: dimensions.width,
					height: dimensions.height
				};
		});
		if (
			startTime === undefined &&
			audioTrack &&
			previousAudioCount < 2 &&
			audioTrack.clips.length >= 2
		) {
			const overlapHint = Reflect.get(get(LL).editor, 'audioOverlapHint') as () => string;
			toast(overlapHint(), { icon: '💡', duration: 6000, position: 'bottom-left' });
		}
		globalState.updateVideoPreviewUI();
	}

	/**
	 * Ajoute l'asset aux pistes d'un projet explicite en une seule opération sans effet d'interface.
	 * @param {Project} project Projet à modifier en arrière-plan.
	 * @param {boolean} asVideo Ajouter sur la piste vidéo.
	 * @param {boolean} asAudio Ajouter sur la piste audio.
	 * @returns {Promise<void>} Promesse résolue après l'ajout et l'adaptation des dimensions.
	 */
	async addToProjectTimeline(project: Project, asVideo: boolean, asAudio: boolean): Promise<void> {
		const timeline = project.content.timeline;
		const videoTrack = asVideo
			? (timeline.getMediaTrack(TrackType.Video) as AssetTrack)
			: undefined;
		const audioTrack = asAudio
			? (timeline.getMediaTrack(TrackType.Audio) as AssetTrack)
			: undefined;
		const valid = projectTask(project, true);
		const dimensions =
			asVideo && this.type === AssetType.Video
				? await invoke<{ width: number; height: number }>('get_video_dimensions', {
						filePath: this.filePath
					})
				: undefined;
		if (!valid()) throw new DOMException('Stale asset import', 'AbortError');
		getProjectSession(project).history.track('append media', () => {
			this.insertStreams(videoTrack, this.hasTimelineAudio() ? audioTrack : undefined);
			if (dimensions && dimensions.width > 0 && dimensions.height > 0) {
				const style = project.content.videoStyle
					.getStylesOfTarget('global')
					.findStyle('video-dimension');
				if (style) style.value = { width: dimensions.width, height: dimensions.height };
			}
		});
	}

	/** @returns {boolean} Présence du son sur les vidéos dont les flux ont été sondés. */
	hasTimelineAudio(): boolean {
		return (
			this.type !== AssetType.Video ||
			!Array.isArray(this.metadata.timelineStreams) ||
			timelineStreams(this).some((s) => s.type === 'audio')
		);
	}

	/** Ajoute les flux du menu et des lots dans la transaction de l'appelant.
	 * @param {AssetTrack} [video] Destination vidéo.
	 * @param {AssetTrack} [audio] Destination audio.
	 * @param {number} [time] Position commune ou fin de la séquence.
	 * @param {boolean} [background] Étendre l'image au projet.
	 * @returns {void} */
	private insertStreams(
		video?: AssetTrack,
		audio?: AssetTrack,
		time?: number,
		background = true
	): void {
		const tracks = [video, audio].filter((track): track is AssetTrack => !!track);
		const streams = timelineStreams(this);
		const link = video && audio ? Utilities.randomId() : null;
		const added = tracks.map((track) => {
			if (track.locked || track.addAssetHeadless(this, background) !== 'added') {
				const key = track.type === TrackType.Video ? 'errorVideoTrack' : 'errorAudioTrack';
				throw new Error(Reflect.get(get(LL).batch, key)());
			}
			return { track, clip: track.clips.at(-1) as AssetClip };
		});
		const origin = time ?? Math.max(0, ...added.map(({ clip }) => clip.startTime));
		for (const { track, clip } of added) {
			const stream = streams.find((s) => s.type === (track === video ? 'video' : 'audio'));
			clip.startTime = origin + (stream?.startMs ?? 0);
			clip.sourceStartTime = stream?.sourceStartMs ?? stream?.startMs ?? 0;
			if (time !== undefined || this.type !== AssetType.Image)
				clip.duration = stream?.durationMs ?? this.duration.ms;
			clip.endTime = clip.startTime + clip.duration;
			clip.linkId = link;
			clip.streamPair = link !== null;
			if (time !== undefined) track.clips.sort((a, b) => a.startTime - b.startTime);
		}
	}

	private normalizeFilePath(filePath: string): string {
		if (/^[a-z][a-z\d+.-]*:\/\//i.test(filePath)) return filePath;

		// Nettoie le chemin en supprimant les doubles slashes et normalise les séparateurs
		let normalized = filePath.replace(/\\/g, '/');

		// Supprime les doubles slashes sauf pour les protocoles (://)
		normalized = normalized.replace(/\/+/g, '/');

		// Gère le cas spécial des chemins UNC Windows (\\server\share -> //server/share)
		if (filePath.startsWith('\\\\')) {
			normalized = '//' + normalized.substring(1);
		}

		return normalized;
	}

	/** Décrit les flux de la vidéo sur une origine commune, y compris les décalages de démultiplexage.
	 * @returns {Promise<void>} Métadonnées propres au fichier analysé.
	 */
	async loadTimelineStreams(): Promise<void> {
		if (this.type !== AssetType.Video || this.metadata.timelineStreams) return;
		const path = this.filePath;
		const probe = await invoke<{
			streams: { codec_type: string; start_time?: string; duration?: string }[];
			format?: { start_time?: string };
		}>('timeline_streams', { filePath: path });
		if (this.filePath !== path || !probe?.streams) return;
		const streams = probe.streams.filter(
			(s) => s.codec_type === 'video' || s.codec_type === 'audio'
		);
		const start = Number(probe.format?.start_time);
		const origin = Number.isFinite(start)
			? start
			: Math.min(...streams.map((s) => Number(s.start_time) || 0));
		this.metadata.timelineStreams = streams.map((s) => {
			const startMs = Math.max(0, Math.round(((Number(s.start_time) || 0) - origin) * 1000));
			return {
				type: s.codec_type,
				startMs,
				sourceStartMs: startMs,
				durationMs: Math.round(Number(s.duration) * 1000) || Math.max(0, this.duration.ms - startMs)
			};
		});
	}

	private async initializeDuration() {
		this.durationLoadState = 'loading';
		this.durationLoadError = null;

		try {
			const durationMs = (await invoke('get_duration', {
				filePath: this.filePath
			})) as number;

			this.duration = new Duration(durationMs);
			if (this.type === AssetType.Video && durationMs > 0) await this.loadTimelineStreams();
			this.durationLoadState = 'success';
			await this.checkAudioTimestampStretch();

			if (durationMs === -1) {
				this.duration = new Duration(0);
				this.exists = false;
			}
		} catch (error) {
			this.duration = new Duration(0);
			this.durationLoadState = 'error';

			const ffprobeError = this.parseFfprobeError(error);
			if (ffprobeError) {
				if (isWindows && ffprobeError.code !== 'FFPROBE_EXEC_FAILED') {
					this.durationLoadError = get(LL).editor.ffmpegRequired();
					if (this.metadata.suppressUiEffects !== true) {
						await ModalManager.mediaDependenciesSettings();
					}
					return;
				}
				const message = this.getFfmpegErrorMessage(ffprobeError.code, ffprobeError.details);
				this.durationLoadError = message;
				if (this.metadata.suppressUiEffects !== true) {
					await this.showMissingFfmpegModal(message);
				}
			} else {
				this.durationLoadError = 'Unable to retrieve media duration. Please check the logs.';
				console.error('Unable to retrieve media duration', error);
			}
		}
	}

	/**
	 * Détecte un éventuel "étirement" des timestamps audio (PTS plus longs que le
	 * contenu réel décodé) et mémorise le résultat dans les métadonnées, afin que
	 * l'auto-segmentation puisse re-timer l'audio plus tard — y compris dans une
	 * session ultérieure. Silencieux : aucune action n'est prise ici, le re-timing
	 * a lieu au moment d'une auto-segmentation.
	 * @returns {Promise<void>}
	 */
	private async checkAudioTimestampStretch(): Promise<void> {
		if (this.type !== AssetType.Audio && this.type !== AssetType.Video) return;
		// Déjà corrigé, ou déjà détecté précédemment : rien à refaire.
		if (this.metadata.audioRetimeDone === true) return;
		if (typeof this.metadata.audioRetimeNeeded === 'boolean') return;

		try {
			const stretchMs = (await invoke('audio_timestamp_stretch_ms', {
				filePath: this.filePath
			})) as number;
			// ~500ms d'écart cumulé avant de considérer la dérive comme perceptible.
			this.metadata.audioRetimeNeeded = stretchMs > 500;
		} catch (error) {
			console.warn('Unable to detect audio timestamp stretch for asset:', error);
		}
	}

	async checkExistence() {
		if (!(await exists(this.filePath))) {
			this.exists = false;
		}
	}

	async openParentDirectory() {
		let parentDir = this.getParentDirectory();
		const userAgent = navigator?.userAgent?.toLowerCase() ?? '';
		// Windows Explorer handles paths with forward slashes incorrectly when opening a directory via the opener plugin.
		// It often defaults to the Documents folder or times out.
		// We force backslashes for Windows to ensure the correct directory opens immediately.
		if (userAgent.includes('win')) {
			parentDir = parentDir.replace(/\//g, '\\');
		}
		await openPath(parentDir);
	}

	getFileNameWithoutExtension(): string {
		const filenames = this.fileName.split('.');
		if (filenames.length > 1) {
			return filenames.slice(0, -1).join('.');
		}
		return this.fileName;
	}

	getParentDirectory(): string {
		// Normalise le chemin d'abord
		const normalized = this.normalizeFilePath(this.filePath);

		// Trouve le dernier séparateur
		const lastSeparatorIndex = normalized.lastIndexOf('/');

		if (lastSeparatorIndex === -1) {
			// Pas de séparateur trouvé, retourne le répertoire courant
			return '.';
		}

		// Cas spécial pour les chemins racine
		if (lastSeparatorIndex === 0) {
			// Chemin Unix/Linux racine (ex: /file.txt -> /)
			return '/';
		}

		// Cas spécial pour les chemins Windows avec lettre de lecteur
		if (lastSeparatorIndex === 2 && normalized.charAt(1) === ':') {
			// Chemin Windows racine (ex: C:/file.txt -> C:/)
			return normalized.substring(0, 3);
		}

		// Cas spécial pour les chemins UNC
		if (normalized.startsWith('//')) {
			const parts = normalized.split('/');
			if (parts.length <= 4) {
				// Chemin UNC racine (ex: //server/share/file.txt -> //server/share)
				return parts.slice(0, 4).join('/');
			}
		}

		// Cas général.
		return normalized.substring(0, lastSeparatorIndex);
	}

	updateFilePath(element: string) {
		const oldPath = this.filePath;
		this.filePath = this.normalizeFilePath(element);
		WaveformService.clearCache(oldPath);
		this.exists = true;
		this.reloadMedia();
	}

	/**
	 * Force les lecteurs et caches à oublier le fichier média courant.
	 * @returns {void}
	 */
	reloadMedia() {
		WaveformService.clearCache(this.filePath);
		this.mediaReloadToken++;
		delete this.metadata.timelineStreams;
		delete this.metadata.audioRetimeNeeded;
		delete this.metadata.audioRetimeDone;
		if (this.type === AssetType.Audio || this.type === AssetType.Video) {
			this.duration = new Duration(0);
			this.durationLoadState = 'idle';
			this.durationLoadError = null;
			this.durationPromise = this.initializeDuration();
		}
	}

	private getFileName(filePath: string): string {
		const normalized = this.normalizeFilePath(filePath);
		const parts = normalized.split('/');

		if (parts.length > 0) {
			return parts[parts.length - 1];
		}
		return '';
	}

	getFileExtension(): string {
		const parts = this.fileName.split('.');
		if (parts.length > 1) {
			return parts[parts.length - 1].toLowerCase();
		}
		return '';
	}

	getAssetType(extension: string): AssetType {
		switch (extension) {
			case 'mp4':
			case 'avi':
			case 'mov':
			case 'mkv':
			case 'flv':
			case 'webm':
				return AssetType.Video;
			case 'mp3':
			case 'aac':
			case 'ogg':
			case 'flac':
			case 'm4a':
			case 'opus':
			case 'wav':
				return AssetType.Audio;
			case 'png':
			case 'jpg':
			case 'jpeg':
			case 'gif':
			case 'bmp':
			case 'webp':
				return AssetType.Image;
			default:
				return AssetType.Unknown;
		}
	}

	isDurationLoading(): boolean {
		return this.durationLoadState === 'loading';
	}

	hasDurationLoadError(): boolean {
		return this.durationLoadState === 'error';
	}

	getDurationLoadErrorMessage(): string | null {
		return this.durationLoadError;
	}

	private extractErrorMessage(error: unknown): string {
		if (typeof error === 'string') {
			return error;
		}

		if (error && typeof error === 'object' && 'message' in error) {
			const maybeError = error as { message?: unknown };
			if (typeof maybeError.message === 'string') {
				return maybeError.message;
			}
		}

		return String(error ?? '');
	}

	/**
	 * Parses FFprobe errors.
	 * @param error The error object to parse.
	 * @returns An object containing the error code and optional details.
	 */
	private parseFfprobeError(error: unknown): { code: string; details?: string } | null {
		const rawMessage = this.extractErrorMessage(error);
		const message = rawMessage.toUpperCase();

		if (message.includes('FFPROBE_NOT_FOUND')) {
			return { code: 'FFPROBE_NOT_FOUND' };
		}

		if (message.includes('FFPROBE_NOT_EXECUTABLE')) {
			const details = rawMessage.split(':').slice(1).join(':').trim();
			return { code: 'FFPROBE_NOT_EXECUTABLE', details: details || undefined };
		}

		if (message.includes('FFPROBE_EXEC_FAILED:')) {
			const marker = 'FFPROBE_EXEC_FAILED:';
			const index = rawMessage.toUpperCase().indexOf(marker);
			const details = index >= 0 ? rawMessage.substring(index + marker.length).trim() : '';
			return { code: 'FFPROBE_EXEC_FAILED', details: details || undefined };
		}

		return null;
	}

	/**
	 * Generates a user-friendly error message based on FFprobe error codes and details.
	 * @param code The error code to include in the message.
	 * @param details Optional additional details about the error.
	 * @returns A user-friendly error message.
	 */
	private getFfmpegErrorMessage(code: string, details?: string): string {
		const instructions = this.getFfmpegInstallInstructions();

		if (code === 'FFPROBE_NOT_FOUND') {
			return `FFprobe could not be found. QuranCaption needs FFmpeg (ffmpeg + ffprobe).\n\n${instructions}`;
		}

		if (code === 'FFPROBE_NOT_EXECUTABLE') {
			return `FFprobe was found but could not be executed.${details ? `\nReason: ${details}` : ''}\n\nTry reinstalling FFmpeg for your CPU architecture and remove macOS quarantine if needed.\n\n${instructions}`;
		}

		return `FFprobe execution failed.${details ? `\nReason: ${details}` : ''}\n\n${instructions}`;
	}

	private async showMissingFfmpegModal(message: string): Promise<void> {
		await ModalManager.errorModal(get(LL).editor.ffmpegRequired(), message);
	}

	private getFfmpegInstallInstructions(): string {
		const userAgent = navigator?.userAgent?.toLowerCase() ?? '';

		if (userAgent.includes('mac')) {
			return 'macOS: install with Homebrew using `brew install ffmpeg`, which also provides ffprobe.';
		}

		if (userAgent.includes('linux')) {
			return 'Linux: install via your distribution package manager (e.g. `sudo apt install ffmpeg`, `sudo dnf install ffmpeg`, or `sudo pacman -S ffmpeg`) and ensure ffmpeg/ffprobe are on your PATH.';
		}

		return 'Install the official FFmpeg build for your platform from https://ffmpeg.org/download.html and add both ffmpeg and ffprobe to your PATH.';
	}
}

// Enregistre les classes enfants pour la désérialisation automatique
SerializableBase.registerChildClass(Asset, 'duration', Duration);
