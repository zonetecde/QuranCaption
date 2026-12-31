import { invoke } from '@tauri-apps/api/core';
import { relaunch } from '@tauri-apps/plugin-process';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Update } from '@tauri-apps/plugin-updater';
import { get } from 'svelte/store';
import { locale } from '$lib/i18n/i18n-svelte';
import { getAppVersion, getUpdateTarget, isAndroid } from '$lib/platform/capabilities';
import { AnalyticsService } from './AnalyticsService';
import { classifyFailure } from './analyticsDiagnostics';

export const playStoreUrl = 'https://play.google.com/store/apps/details?id=com.qurancaption';

export interface ReleaseEntry {
	id: string;
	version: string;
	title: string;
	summary: string;
	markdown: string;
	level: 'normal' | 'important' | 'critical';
	date: string;
	versionCode?: number;
}

type CheckState = 'idle' | 'checking' | 'ready' | 'unavailable' | 'playUnavailable';
type InstallState = 'idle' | 'authorizing' | 'downloading' | 'installing' | 'done' | 'error';
type Failure = 'authorization' | 'manifest' | 'download' | 'install' | 'store' | 'restart';
type ReleaseResponse = { update: ReleaseEntry | null; history: ReleaseEntry[] };
type UpdateMetadata = Pick<
	ConstructorParameters<typeof Update>[0],
	'rid' | 'currentVersion' | 'version'
>;
const versionPattern = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;

/**
 * Checks the V4 release contract before consuming editorial content or version codes.
 * @param {unknown} value Entry received from the API.
 * @returns {boolean} Whether the entry is usable.
 */
function isRelease(value: unknown): value is ReleaseEntry {
	if (!value || typeof value !== 'object') return false;
	const entry = value as Partial<ReleaseEntry>;
	return (
		typeof entry.id === 'string' &&
		!/^TEST-/i.test(entry.id) &&
		/^[\w.-]{1,100}$/.test(entry.id) &&
		typeof entry.version === 'string' &&
		versionPattern.test(entry.version) &&
		typeof entry.title === 'string' &&
		typeof entry.summary === 'string' &&
		typeof entry.markdown === 'string' &&
		typeof entry.date === 'string' &&
		(entry.level === 'normal' || entry.level === 'important' || entry.level === 'critical') &&
		(entry.versionCode === undefined ||
			(Number.isSafeInteger(entry.versionCode) && entry.versionCode > 0))
	);
}

/**
 * Compares three-component release numbers.
 * @param {string} a Candidate version.
 * @param {string} b Installed version.
 * @returns {number} Positive if the candidate is newer.
 */
function compareVersions(a: string, b: string): number {
	const left = a.split('.').map(Number);
	const right = b.split('.').map(Number);
	return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

/**
 * Retries only known transient reads, never validation, installation or authorization.
 * @template T
 * @param {() => Promise<T>} read Native updater read.
 * @returns {Promise<T>} Result of the first successful attempt.
 */
async function retryRead<T>(read: () => Promise<T>): Promise<T> {
	for (let attempt = 0; ; attempt++) {
		try {
			return await read();
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			if (
				attempt >= 2 ||
				!/^(?:Manifest timeout \(30s\)|Manifest connection failed|`?Download request failed with status: (?:408|502|503|504)\b.*)$/i.test(
					message
				)
			)
				throw error;
			await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
		}
	}
}

class UpdateService {
	currentVersion: string | null = $state(null);
	latestUpdate: ReleaseEntry | null = $state(null);
	history: ReleaseEntry[] = $state([]);
	updatesBehind = $derived.by(() => {
		const latest = this.latestUpdate?.version;
		if (!latest) return 0;
		const versions = new Set([latest]);
		// Google Play can offer an earlier release than the newest one in the history.
		const installed = this.currentVersion;
		if (installed) {
			for (const { version } of this.history) {
				if (compareVersions(version, installed) > 0 && compareVersions(version, latest) < 0)
					versions.add(version);
			}
		}
		return versions.size;
	});
	updateLevel = $derived(
		this.latestUpdate?.level === 'normal' && this.updatesBehind >= 3
			? 'important'
			: this.latestUpdate?.level
	);
	checkState: CheckState = $state('idle');
	updateState: InstallState = $state('idle');
	updateError: Failure | null = $state(null);
	desktopFailure = $state<{ version: string; url: string; detail: string } | null>(null);
	downloadedBytes = $state(0);
	totalBytes = $state(0);
	#lastCheck = 0;
	#lastLanguage = '';
	#request = 0;

	getAppVersion = getAppVersion;

	/** @returns {Promise<void>} Checks the native target when the home result needs refreshing. */
	async init(): Promise<void> {
		if (
			this.checkState === 'checking' ||
			(Date.now() - this.#lastCheck < 300_000 && this.#lastLanguage === get(locale))
		)
			return;
		await this.checkForUpdates();
	}

	/**
	 * Queries authorized releases for the native target and the version that Play actually offers.
	 * @param {boolean} history Request the available release history.
	 * @param {boolean} propagate Preserve the cause for a desktop installation failure.
	 * @returns {Promise<ReleaseResponse | null>} The current result, or null if unavailable.
	 */
	async checkForUpdates(history = false, propagate = false): Promise<ReleaseResponse | null> {
		const request = ++this.#request;
		const language = get(locale) || 'en';
		this.#lastLanguage = language;
		this.#lastCheck = Date.now();
		this.checkState = 'checking';
		try {
			const [target, version] = await Promise.all([
				getUpdateTarget(),
				this.currentVersion || this.getAppVersion()
			]);
			this.currentVersion = version;
			if (
				!target ||
				!['windows', 'macos', 'linux', 'android'].includes(target.platform) ||
				!['x86_64', 'aarch64'].includes(target.arch) ||
				!versionPattern.test(version)
			) {
				throw new Error('Unsupported update target');
			}

			const playCode =
				target.platform === 'android'
					? await invoke<number | null>('play_update_code').catch(() => undefined)
					: undefined;
			const params = new URLSearchParams({
				platform: target.platform,
				arch: target.arch,
				version,
				lang: language
			});
			if (playCode && Number.isSafeInteger(playCode) && playCode > (target.androidVersionCode ?? 0))
				params.set('playCode', String(playCode));

			const path = history ? '/v4/updates/history' : '/v4/updates';
			const response = await fetch('https://api.qurancaption.com' + path + '?' + params, {
				cache: 'no-store',
				redirect: 'error',
				signal: AbortSignal.timeout(6000)
			});
			if (!response.ok) throw new Error('Update service unavailable HTTP ' + response.status);
			const data = (await response.json()) as Partial<ReleaseResponse>;
			if (
				!Array.isArray(data?.history) ||
				!data.history.every(isRelease) ||
				(data.update !== null && !isRelease(data.update))
			) {
				throw new Error('Invalid update response');
			}
			const update =
				data.update &&
				compareVersions(data.update.version, version) > 0 &&
				(target.platform !== 'android' ||
					(params.has('playCode') && data.update.versionCode === playCode))
					? data.update
					: null;
			if (request !== this.#request) return null;
			const detected = update && this.latestUpdate?.id !== update.id;
			this.latestUpdate = update;
			if (detected) this.track('detected', update);
			this.history = data.history;
			this.checkState =
				target.platform === 'android' && playCode === undefined ? 'playUnavailable' : 'ready';
			return { update, history: data.history };
		} catch (error) {
			if (request === this.#request) {
				if (!propagate) AnalyticsService.diagnose('update', 'request', error);
				this.latestUpdate = null;
				this.history = [];
				this.checkState = 'unavailable';
			}
			if (propagate) throw error;
			return null;
		}
	}

	/**
	 * Records an interaction with a release without sending notes, labels or raw errors.
	 * @param {'detected' | 'card_viewed' | 'notes_opened' | 'postponed' | 'dismissed' | 'started' | 'failed'} action Interaction type.
	 * @param {ReleaseEntry} entry Release concerned.
	 * @param {Failure} [error] Classified failure.
	 * @returns {void}
	 */
	track(
		action:
			| 'detected'
			| 'card_viewed'
			| 'notes_opened'
			| 'postponed'
			| 'dismissed'
			| 'started'
			| 'failed',
		entry: ReleaseEntry,
		error?: Failure
	): void {
		AnalyticsService.track('app_update_' + action, {
			release_id: entry.id,
			target_version: entry.version,
			offered_version: this.latestUpdate?.version,
			method: isAndroid ? 'play' : 'desktop',
			error_category: error
		});
	}

	/**
	 * Starts the authorized Play action or performs a signed Tauri update after checking authorization again.
	 * @param {ReleaseEntry} entry Version the user selected.
	 * @returns {Promise<void>} Resolves after opening Play or ending the desktop update operation.
	 */
	async startUpdate(entry: ReleaseEntry): Promise<void> {
		if (!['idle', 'error'].includes(this.updateState)) return;
		this.updateState = 'authorizing';
		this.updateError = null;
		this.desktopFailure = null;
		this.downloadedBytes = this.totalBytes = 0;
		let update: Update | undefined;
		let stage: Failure = 'authorization';

		/** @returns {Promise<void>} Confirms the same release and Android code are still offered. */
		const authorize = async (): Promise<void> => {
			const current = (await this.checkForUpdates(false, !isAndroid))?.update;
			if (
				current?.id !== entry.id ||
				current.version !== entry.version ||
				current.versionCode !== entry.versionCode
			)
				throw new Error('Update is no longer available');
		};

		try {
			await authorize();
			this.track('started', entry);
			if (isAndroid) {
				stage = 'store';
				await openUrl(playStoreUrl);
				this.updateState = 'idle';
				return;
			}

			stage = 'manifest';
			const metadata = await retryRead(() =>
				invoke<UpdateMetadata | null>('check_qc_update', {
					tag: 'QC-' + entry.version
				})
			);
			if (!metadata) throw new Error('Missing update manifest');
			update = new Update({ ...metadata, rawJson: {} });
			if (update.version !== entry.version) throw new Error('Invalid manifest');
			stage = 'download';
			this.updateState = 'downloading';
			const installer = update;
			await retryRead(() => {
				this.downloadedBytes = this.totalBytes = 0;
				return installer.download((event) => {
					if (event.event === 'Started') this.totalBytes = event.data.contentLength ?? 0;
					if (event.event === 'Progress') this.downloadedBytes += event.data.chunkLength;
				});
			});
			this.updateState = 'authorizing';
			stage = 'authorization';
			await authorize();
			stage = 'install';
			const { prepareWindowClose } = await import('$lib/editor/session/saveBeforeLeave');
			if (!(await prepareWindowClose())) {
				this.updateState = 'idle';
				return;
			}
			stage = 'authorization';
			await authorize();
			stage = 'install';
			// Windows exits from the native installer. macOS and Linux return after replacing the app.
			this.updateState = 'installing';
			await update.install();
			this.updateState = 'done';
			stage = 'restart';
			await relaunch();
		} catch (error) {
			if (isAndroid) AnalyticsService.diagnose('update', stage, error);
			else this.recordFailure(entry.version, stage, error);
			this.updateError = stage;
			this.updateState = 'error';
			this.track('failed', entry, stage);
		} finally {
			await update?.close().catch(() => {});
		}
	}

	/**
	 * Keeps only known messages and numeric codes, excluding paths, URLs and credentials.
	 * @param {string} version Originally proposed version.
	 * @param {Failure} stage Failed operation.
	 * @param {unknown} error Native or browser rejection.
	 * @returns {void}
	 */
	private recordFailure(version: string, stage: Failure, error: unknown): void {
		if (!versionPattern.test(version)) return;
		const message = error instanceof Error ? error.message : String(error);
		const http = message.match(/^\x60?Download request failed with status: ([45]\d\d)\b/)?.[1];
		const fields = classifyFailure(error, { httpStatus: http ? Number(http) : undefined });
		const known = [
			'Manifest timeout (30s)',
			'Manifest connection failed',
			'Invalid manifest JSON',
			'Missing manifest target',
			'Manifest unavailable',
			'Manifest check failed',
			'Missing update manifest',
			'Invalid manifest',
			'Unexpected desktop update manifest',
			'Update is no longer available'
		];
		const reason = known.includes(message)
			? message
			: /signature|minisign/i.test(message)
				? 'Signature verification failed'
				: (fields?.diagnostic_code ?? 'unknown');
		const detail = [
			stage,
			reason,
			fields?.http_status && 'HTTP ' + fields.http_status,
			fields?.os_code && 'OS ' + fields.os_code
		]
			.filter(Boolean)
			.join(' / ');
		this.desktopFailure = {
			version,
			detail: 'QC-' + version + ' / ' + detail,
			url: 'https://github.com/zonetecde/QuranCaption/releases/tag/QC-' + version
		};
		AnalyticsService.diagnose(
			'update',
			stage,
			fields?.os_code ? reason + ' (os error ' + fields.os_code + ')' : reason,
			{
				code: reason === 'Signature verification failed' ? 'integrity' : fields?.diagnostic_code,
				httpStatus: fields?.http_status
			}
		);
	}

	/** @returns {Promise<void>} Restarts again when the installed package could not relaunch the app. */
	async retryRestart(): Promise<void> {
		this.updateState = 'done';
		try {
			await relaunch();
		} catch (error) {
			if (this.desktopFailure) this.recordFailure(this.desktopFailure.version, 'restart', error);
			this.updateState = 'error';
		}
	}

	/**
	 * Formats the bytes actually reported by the updater.
	 * @param {number} bytes Byte count.
	 * @returns {string} Human-readable size.
	 */
	formatBytes(bytes: number): string {
		const units = ['B', 'KB', 'MB', 'GB'];
		const index =
			bytes > 0 ? Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024))) : 0;
		return Number((bytes / Math.pow(1024, index)).toFixed(1)) + ' ' + units[index];
	}
}

export const VersionService = new UpdateService();
