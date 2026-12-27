import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { isAndroid, isWindows } from '$lib/platform/capabilities';
import { invoke } from '@tauri-apps/api/core';
import { AssetType, SourceType } from '../enums.js';
import { SerializableBase } from '../serialization/SerializableBase.js';
import { Utilities } from '$lib/core/Utilities.js';
import { exists } from '@tauri-apps/plugin-fs';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { Duration } from '../timeline/Duration';
import { WaveformService } from '$lib/services/media/WaveformService.svelte.js';
import type { UnknownRecord } from '$lib/types/common.js';
import { timelineStreams } from '../timeline/tracks/AssetTrack.svelte.js';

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

	private probeFailure: 'settings' | 'error' | undefined;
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

	/** @returns {boolean} Présence du son sur les vidéos dont les flux ont été sondés. */
	hasTimelineAudio(): boolean {
		return (
			this.type !== AssetType.Video ||
			!Array.isArray(this.metadata.timelineStreams) ||
			timelineStreams(this).some((s) => s.type === 'audio')
		);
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
		if (this.type !== AssetType.Video) return;
		if (!this.metadata.timelineStreams) await this.probeTimelineStreams();
		// Android peut annoncer 0 ms pour le conteneur alors que les flux sont horodatés.
		if (isAndroid && this.duration.isNull()) {
			const end = Math.max(0, ...timelineStreams(this).map((s) => s.startMs + s.durationMs));
			if (end > 0) this.duration = new Duration(end);
		}
	}

	/** @returns {Promise<void>} Lit les flux sans écraser les données d'un fichier remplacé. */
	private async probeTimelineStreams(): Promise<void> {
		const path = this.filePath;
		const token = this.mediaReloadToken;
		const probe = await invoke<{
			streams: { codec_type: string; start_time?: string; duration?: string }[];
			format?: { start_time?: string };
		}>('timeline_streams', { filePath: path });
		if (this.filePath !== path || this.mediaReloadToken !== token || !probe?.streams) return;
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
		const token = this.mediaReloadToken;
		this.probeFailure = undefined;
		this.durationLoadState = 'loading';
		this.durationLoadError = null;

		try {
			const durationMs = (await invoke('get_duration', {
				filePath: this.filePath
			})) as number;

			if (this.mediaReloadToken !== token) return;
			this.duration = new Duration(durationMs);
			if (this.type === AssetType.Video && (durationMs > 0 || (isAndroid && durationMs === 0)))
				await this.loadTimelineStreams();
			if (this.mediaReloadToken !== token) return;
			this.durationLoadState = 'success';
			await this.checkAudioTimestampStretch();
			if (this.mediaReloadToken !== token) return;

			if (durationMs === -1) {
				this.duration = new Duration(0);
				this.exists = false;
			}
		} catch (error) {
			if (this.mediaReloadToken !== token) return;
			this.duration = new Duration(0);
			this.durationLoadState = 'error';

			const ffprobeError = this.parseFfprobeError(error);
			AnalyticsService.diagnose('media_import', 'decode', error, {
				code: ffprobeError
					? ffprobeError.code === 'FFPROBE_EXEC_FAILED'
						? 'process_exit'
						: 'engine_unavailable'
					: undefined
			});
			if (ffprobeError) {
				this.probeFailure =
					isWindows && ffprobeError.code !== 'FFPROBE_EXEC_FAILED' ? 'settings' : 'error';
				if (this.probeFailure === 'settings') {
					this.durationLoadError = get(LL).editor.ffmpegRequired();
					return;
				}
				const message = this.getFfmpegErrorMessage(ffprobeError.code, ffprobeError.details);
				this.durationLoadError = message;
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
			const token = this.mediaReloadToken;
			const stretchMs = (await invoke('audio_timestamp_stretch_ms', {
				filePath: this.filePath
			})) as number;
			// ~500ms d'écart cumulé avant de considérer la dérive comme perceptible.
			if (this.mediaReloadToken === token) this.metadata.audioRetimeNeeded = stretchMs > 500;
		} catch (error) {
			console.warn('Unable to detect audio timestamp stretch for asset:', error);
		}
	}

	async checkExistence() {
		const path = this.filePath;
		if (!(await exists(path)) && this.filePath === path) {
			this.exists = false;
		}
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

	/** @returns {'settings'|'error'|undefined} Diagnostic de la sonde du média. */
	getProbeFailure() {
		return this.probeFailure;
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
