import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { isAndroid } from '$lib/platform/capabilities';
import * as env from '$app/env/public';
import Settings from '$lib/classes/settings/Settings.svelte';
import type { VideoStyleFileData } from '$lib/classes/styles';
import { globalState } from '$lib/runes/globalState.svelte';

const DEFAULT_STYLE_LIBRARY_API_BASE_URL = 'https://api.qurancaption.com';

export type CommunityPresetOrientation = 'landscape' | 'portrait' | 'square';
export type CommunityPresetSort = 'newest' | 'most_downloaded' | 'most_liked';

export type CommunityStylePreset = {
	product: VideoStyleFileData['product'];
	id: string;
	name: string;
	authorName: string;
	description: string;
	tags: string[];
	resolution: { width: number; height: number };
	orientation: CommunityPresetOrientation;
	previewUrl: string;
	downloadCount: number;
	likeCount: number;
	createdAt: string;
	updatedAt: string;
};

export type CommunityPresetTag = {
	name: string;
	count: number;
};

export type HomepageMessage = {
	campaign?: {
		id?: string;
		type?: 'announcement' | 'feature' | 'warning' | 'maintenance';
		startsAt?: string;
		expiresAt?: string;
		platforms?: string[];
		minVersion?: string;
		maxVersion?: string;
		button?: string;
		translations?: Record<string, { title?: string; description?: string; button?: string }>;
	};
	enabled: boolean;
	title: string;
	description: string;
	playStoreUrl: string | null;
	qrCodeUrl: string | null;
	imageUrls: string[];
	fingerprint: string;
	updatedAt: string;
};

export type CommunityPresetListParams = {
	search?: string;
	tag?: string;
	orientation?: CommunityPresetOrientation | 'all';
	sort?: CommunityPresetSort;
	limit?: number;
	cursor?: string;
};

export type PublishCommunityPresetParams = {
	name: string;
	authorName: string;
	description?: string;
	tags?: string[];
	resolution: { width: number; height: number };
	style: VideoStyleFileData;
	preview: Blob;
	files: Map<string, Uint8Array>;
	signal?: AbortSignal;
};

/**
 * Returns the configured style library API base URL.
 *
 * @returns {string} Base URL without a trailing slash.
 */
function getApiBaseUrl(): string {
	return (
		env.PUBLIC_STYLE_LIBRARY_API_BASE_URL?.trim() || DEFAULT_STYLE_LIBRARY_API_BASE_URL
	).replace(/\/+$/, '');
}

/**
 * Builds a style library API URL.
 *
 * @param {string} path API path starting with a slash.
 * @returns {URL} Absolute API URL.
 */
export function buildApiUrl(path: string): URL {
	return new URL(`${getApiBaseUrl()}${path}`);
}

/**
 * Selects the V4 community library for the open project.
 * @param {string} path Library path starting with a slash.
 * @returns {URL} Absolute API URL.
 */
function buildCommunityUrl(path: string): URL {
	const product =
		globalState.currentProject?.kind === 'speech' ? 'minbar-caption-v4' : 'quran-caption-v4';
	return buildApiUrl(`/products/${product}${path}`);
}

/**
 * Throws an actionable error for non-2xx API responses.
 *
 * @param {Response} response Fetch response.
 * @returns {Promise<void>}
 */
async function assertOk(response: Response): Promise<void> {
	if (response.ok) return;
	AnalyticsService.diagnose('preset', 'request', undefined, { httpStatus: response.status });
	let message = `Style library API returned ${response.status}.`;
	try {
		const body = (await response.json()) as { error?: string };
		if (body.error) message = body.error;
	} catch {
		// Keep the status-based message when the response is not JSON.
	}
	throw new Error(message);
}

/**
 * Lists public community style presets.
 *
 * @param {CommunityPresetListParams} params Query filters and pagination.
 * @param {AbortSignal} [signal] Cancel a superseded search.
 * @returns {Promise<object>} Results and the cursor for the next page, if any.
 */
export async function listCommunityPresets(
	params: CommunityPresetListParams = {},
	signal?: AbortSignal
): Promise<{ items: CommunityStylePreset[]; nextCursor: string | null }> {
	const url = buildCommunityUrl('/presets');
	if (params.search?.trim()) url.searchParams.set('search', params.search.trim());
	if (params.tag?.trim()) url.searchParams.set('tag', params.tag.trim());
	if (params.orientation && params.orientation !== 'all') {
		url.searchParams.set('orientation', params.orientation);
	}
	if (params.sort) url.searchParams.set('sort', params.sort);
	url.searchParams.set('limit', String(params.limit ?? 100));
	if (params.cursor) url.searchParams.set('cursor', params.cursor);

	const response = await fetch(url, { signal });
	await assertOk(response);
	const data = (await response.json()) as {
		presets: CommunityStylePreset[];
		nextCursor: string | null;
	};
	if (!Array.isArray(data.presets)) throw Error('Invalid preset page');
	return {
		nextCursor: data.nextCursor,
		items: data.presets.map((preset) => ({
			...preset,
			previewUrl: url.origin + url.pathname + '/' + encodeURIComponent(preset.id) + '/preview'
		}))
	};
}

/**
 * Downloads an import-compatible style preset payload.
 *
 * @param {string} id Community preset id.
 * @param {AbortSignal} [signal] Cancel a superseded selection.
 * @returns {Promise<VideoStyleFileData>} Style data ready for importStylePreset.
 */
export async function getCommunityPresetStyle(
	id: string,
	signal?: AbortSignal
): Promise<VideoStyleFileData> {
	const response = await fetch(buildCommunityUrl(`/presets/${encodeURIComponent(id)}/style`), {
		signal
	});
	await assertOk(response);
	return (await response.json()) as VideoStyleFileData;
}

/**
 * Likes a community preset for one anonymous device.
 *
 * @param {string} id Community preset id.
 * @param {string} deviceId Stable anonymous device id.
 * @returns {Promise<{ likeCount: number; liked: boolean }>} Updated like state.
 */
export async function likeCommunityPreset(
	id: string,
	deviceId: string
): Promise<{ likeCount: number; liked: boolean }> {
	const response = await fetch(buildCommunityUrl(`/presets/${encodeURIComponent(id)}/like`), {
		method: 'POST',
		headers: {
			'X-Style-Library-Device-Id': deviceId
		}
	});
	await assertOk(response);
	return (await response.json()) as { likeCount: number; liked: boolean };
}

/**
 * Loads popular community preset tags.
 *
 * @returns {Promise<CommunityPresetTag[]>} Popular tag list.
 */
export async function getPopularTags(): Promise<CommunityPresetTag[]> {
	const url = buildCommunityUrl('/tags/popular');
	url.searchParams.set('limit', '24');
	const response = await fetch(url);
	await assertOk(response);
	const data = (await response.json()) as { tags?: CommunityPresetTag[] };
	return Array.isArray(data.tags) ? data.tags : [];
}

/**
 * Loads the current message displayed on the application homepage.
 *
 * @returns {Promise<HomepageMessage>} Current homepage message, which may be empty.
 */
export async function getHomepageMessage(): Promise<HomepageMessage> {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), 5000);
	try {
		const path = isAndroid ? '/v4/homepage-message/mobile' : '/v4/homepage-message';
		const response = await fetch(buildApiUrl(path), {
			signal: controller.signal
		});
		await assertOk(response);
		return (await response.json()) as HomepageMessage;
	} finally {
		clearTimeout(timeout);
	}
}

/**
 * Publishes the current style preset to the community library.
 *
 * @param {PublishCommunityPresetParams} params Preset metadata, style JSON, and preview image.
 * @returns {Promise<CommunityStylePreset>} Created community preset metadata.
 */
export async function publishCommunityPreset(
	params: PublishCommunityPresetParams
): Promise<CommunityStylePreset> {
	const form = new FormData();
	form.append('name', params.name);
	form.append('authorName', params.authorName);
	form.append('description', params.description ?? '');
	form.append('tags', JSON.stringify(params.tags ?? []));
	form.append('resolution', JSON.stringify(params.resolution));
	form.append(
		'style',
		new Blob([JSON.stringify(params.style)], { type: 'application/json' }),
		'style.json'
	);
	form.append('preview', params.preview, 'preview.jpg');
	for (const [name, bytes] of params.files)
		form.append(name, new Blob([Uint8Array.from(bytes)]), name);

	const response = await fetch(buildCommunityUrl('/presets'), {
		method: 'POST',
		body: form,
		signal: params.signal
	});
	await assertOk(response);
	return (await response.json()) as CommunityStylePreset;
}

/**
 * Returns a persistent anonymous device id for community interactions.
 *
 * @returns {Promise<string>} Stable anonymous device id.
 */
export async function getStyleLibraryDeviceId(): Promise<string> {
	const settings = globalState.settings ?? new Settings();
	if (!globalState.settings) globalState.settings = settings;

	if (!settings.persistentUiState.styleLibraryDeviceId) {
		settings.persistentUiState.styleLibraryDeviceId =
			globalThis.crypto?.randomUUID?.() ??
			`qc-${Date.now()}-${Math.random().toString(36).slice(2)}`;
		await Settings.save();
	}

	return settings.persistentUiState.styleLibraryDeviceId;
}

/** @param {CommunityStylePreset} preset Catalogue propriétaire. @param {string} file Référence vérifiée. @param {AbortSignal} signal Annulation. @returns {Promise<Uint8Array>} Fichier non partagé avec un autre produit. */
export async function presetFile(preset: CommunityStylePreset, file: string, signal: AbortSignal) {
	const response = await fetch(
		buildApiUrl(
			'/products/' +
				preset.product +
				'/presets/' +
				encodeURIComponent(preset.id) +
				'/' +
				encodeURIComponent(file)
		),
		{ signal }
	);
	await assertOk(response);
	return new Uint8Array(await response.arrayBuffer());
}

/** @param {CommunityStylePreset} preset Preset acquis ou signalé. @param {'acquire'|'report'} action Événement idempotent. @returns {Promise<void>} Confirmation serveur. */
export async function presetEvent(preset: CommunityStylePreset, action: 'acquire' | 'report') {
	const url = buildApiUrl(
		'/products/' + preset.product + '/presets/' + encodeURIComponent(preset.id) + '/' + action
	);
	await assertOk(
		await fetch(url, {
			method: 'POST',
			headers: { 'X-Style-Library-Device-Id': await getStyleLibraryDeviceId() }
		})
	);
}
