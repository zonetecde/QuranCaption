import { invoke } from '@tauri-apps/api/core';
import { isMobile } from '$lib/platform/capabilities';
import { appDataDir, dataDir, join } from '@tauri-apps/api/path';
import { exists, readTextFile } from '@tauri-apps/plugin-fs';
import Settings, { type SavedVideoStylePreset } from '$lib/classes/settings/Settings.svelte';
import { VideoStyle } from '$lib/classes/styles/VideoStyle.svelte';
import { readStyles, readText, saveText } from '$lib/classes/styles/styleDocument';
import { globals, prune, pruneLocal, resolution } from '$lib/services/styles/presetFiles';
import { isLocale } from '$lib/i18n/i18n-util';
import { WBW_TRANSLATION_LANGUAGES } from '$lib/services/translations/WbwTranslationService';
import { isAIReasoningMode } from '$lib/services/ai/AIReasoning';
import {
	normalizeAiBatchSize,
	ANALYSIS_BATCH_SIZES,
	TRANSLATION_BATCH_SIZES
} from '$lib/services/ai/AiBatchSettings';
import { transitionCatalog, validTrackTransition } from '$lib/core/transitions';
import { validAnimation } from '$lib/classes/styles/definitions/animations';
import { effectGroups } from '$lib/editor/styles/styleEffects';
import { validClipParameters } from '$lib/core/clipParameters';
import { block, imageAdjustments } from './convert';

type Fields = Record<string, unknown>;
type LegacyPreset = Omit<SavedVideoStylePreset, 'data'> & {
	data: {
		videoStyle: {
			styles: { target: string; categories: { styles: Parameters<typeof block>[0] }[] }[];
		};
		customClips?: {
			type: string;
			id: number;
			startTime: number;
			endTime: number;
			category: { styles: Parameters<typeof block>[0] };
		}[];
		overlayLayerOrder?: string[];
	};
};

/** @param {LegacyPreset} old Modèle local V3.
 * @param {boolean} [minbar] Bibliothèque locale de discours.
 * @returns {SavedVideoStylePreset} Préréglage natif validé, sans références à un ancien projet. */
function preset(old: LegacyPreset, minbar = false): SavedVideoStylePreset {
	const { id, name, createdAt, updatedAt, communityPresetId } = old;
	if (!Number.isSafeInteger(id) || typeof name !== 'string') throw Error('Invalid preset');
	const video = new VideoStyle();
	video.styles = readStyles(
		{
			styles: old.data.videoStyle.styles.map((row) => ({
				target: row.target,
				...block(row.categories.flatMap((c) => c.styles))
			}))
		},
		true
	);
	const data = video.exportStylesData(new Set());
	if (minbar) data.product = 'minbar-caption-v4';
	data.overlayLayerOrder = old.data.overlayLayerOrder ?? [];
	const images: Record<string, unknown>[] = [];
	for (const clip of old.data.customClips ?? []) {
		const { type, id, startTime, endTime } = clip;
		data.duration = Math.max(data.duration, endTime);
		if (minbar && type === 'Custom Image') {
			const { values } = block(clip.category.styles);
			const filePath = String(values.filepath);
			const path = filePath.replaceAll('\\', '/');
			const adjustments = imageAdjustments(values, resolution(data));
			if (
				/^(?:[a-z]:)?\/(?!\/)[^:]+\.(png|jpe?g|webp|gif|bmp)$/i.test(path) &&
				!path.split('/').includes('..') &&
				Number.isSafeInteger(id) &&
				Number.isFinite(startTime) &&
				startTime >= 0 &&
				Number.isFinite(endTime) &&
				endTime > startTime &&
				validClipParameters(adjustments)
			)
				images.push({
					id,
					trackId: id,
					filePath,
					startTime,
					endTime,
					adjustments,
					timing: values['always-show'] ? 'entire' : 'original'
				});
			continue;
		}
		if (type !== 'Custom Text') throw Error('Invalid preset clip');
		data.customClips.push({
			type,
			id,
			startTime,
			endTime,
			timing: 'original',
			adjustments: {},
			category: saveText(readText(block(clip.category.styles), true))
		});
	}
	pruneLocal(data, undefined, true);
	// Les chemins privés restent locaux et ne font pas partie du manifeste portable.
	if (images.length) data.imageClips = images;
	return {
		id,
		name,
		createdAt,
		updatedAt,
		communityPresetId: typeof communityPresetId === 'string' ? communityPresetId : undefined,
		resolution: resolution(data),
		data
	};
}

/** @param {Settings} settings Préférences actives V4. @param {Fields} old Paramètres de la racine V3.
 * @returns {number} Nombre de préréglages incompatibles. Les choix V4 personnalisés restent prioritaires. */
export function mergeSettings(settings: Settings, old: Fields): number {
	const defaults = new Settings();
	const uiKeys = new Set(
		'projectCardView homeSortProperty homeSortAscending homeExplorerVisible showWaveforms previewSnapping transcriptFontSize videoExportFolder androidExportFolder wbwTranslationLanguage styleLibraryDeviceId showAntiCollisionNotice subtitlesPlaybackControlsCollapsed desktopNotificationsEnabled hideReflectionPromptAfterExport themeIntensity dimmedModalBackdrop editorPanelScalePercent theme'.split(
			' '
		)
	);
	const ui = settings.persistentUiState;
	const source = old.persistentUiState as Fields | undefined;
	const ai = settings.aiTranslationSettings;
	const prev = old.aiTranslationSettings as Fields | undefined;
	const endpoint =
		(typeof prev?.textAiApiEndpoint === 'string' && prev.textAiApiEndpoint.trim()) ||
		defaults.aiTranslationSettings.textAiApiEndpoint;
	// Une clé ne doit jamais être envoyée à l’URL d’un autre fournisseur.
	let trustedEndpoint = false;
	try {
		const url = new URL(endpoint);
		trustedEndpoint =
			!url.username &&
			!url.password &&
			(url.protocol === 'https:' ||
				(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)));
	} catch {
		/* Une adresse invalide exclut également sa clé. */
	}
	const sameProvider =
		trustedEndpoint &&
		(prev?.textAiApiEndpoint == null || typeof prev.textAiApiEndpoint === 'string') &&
		!ai.openAiApiKey &&
		(ai.textAiApiEndpoint == null ||
			ai.textAiApiEndpoint === defaults.aiTranslationSettings.textAiApiEndpoint ||
			ai.textAiApiEndpoint === endpoint);
	const allowed: Record<string, readonly string[]> = {
		projectCardView: ['grid', 'list'],
		homeSortProperty: ['updatedAt', 'createdAt', 'name', 'reciter', 'duration', 'surah'],
		theme: [
			'default',
			'emerald-forest',
			'polar-ice',
			'desert-gold',
			'vintage-paper',
			'oled-stealth',
			'ethereal-glass',
			'minimal-zen',
			'inverted-minimal-zen'
		],
		wbwTranslationLanguage: WBW_TRANSLATION_LANGUAGES.map((l) => l.code),
		mode: ['api', 'local'],
		cloudModel: ['Base', 'Large'],
		device: ['GPU', 'CPU'],
		riwayah: ['hafs', 'warsh', 'qalun', 'shuba'],
		advancedTrimReasoningEffort: ['none', 'low', 'medium', 'high'],
		activeModalTab: ['advanced', 'manual'],
		projectTranslationIslamicTerms: ['translated', 'both', 'transliterated'],
		provider: ['groq', 'elevenlabs'],
		batchSizeMode: ['auto', 'fixed'],
		videoCodec: ['h264', 'h265'],
		performanceProfile: ['balanced', 'max_quality'],
		quranCaptionPromotionPosition: ['start', 'end'],
		subtitleFormat: ['SRT', 'VTT'],
		arabicTextFormat: ['Plain', 'V1', 'V2'],
		audio: Object.keys(transitionCatalog).filter(
			(k) => transitionCatalog[k as keyof typeof transitionCatalog].kind === 'audio'
		),
		video: Object.keys(transitionCatalog).filter(
			(k) => transitionCatalog[k as keyof typeof transitionCatalog].kind === 'video'
		)
	};
	for (const section of [
		'persistentUiState',
		'autoSegmentationSettings',
		'aiTranslationSettings',
		'speechToTextSettings',
		'defaultValuesSettings',
		'exportSettings',
		'subtitleExportSettings',
		'transitionSettings'
	] as const) {
		const data = old[section] as Fields | undefined;
		if (!data || typeof data !== 'object') continue;
		const target = settings[section] as Fields;
		for (const [key, base] of Object.entries(defaults[section])) {
			if (typeof base === 'object' || (target[key] !== undefined && target[key] !== base)) continue;
			if (section === 'persistentUiState' && !uiKeys.has(key)) continue;
			if (
				!sameProvider &&
				[
					'openAiApiKey',
					'textAiApiEndpoint',
					'advancedTrimModel',
					'advancedTrimReasoningEffort'
				].includes(key)
			)
				continue;
			let v = data[key];
			if (key === 'textAiApiEndpoint') v = endpoint;
			if (key === 'performanceProfile' && v === 'fastest') v = 'balanced';
			if (key === 'performanceProfile' && v === 'low_cpu') v = 'max_quality';
			if ((key === 'padLeftMs' || key === 'padRightMs') && v == null) v = data.padMs;
			if (typeof v !== typeof base || (typeof v === 'string' && !v.trim())) continue;
			if (allowed[key] && !allowed[key].includes(String(v))) continue;
			if (key === 'projectTranslationReasoningMode' && !isAIReasoningMode(v)) continue;
			if (typeof v === 'number') {
				if (!Number.isFinite(v)) continue;
				if (key === 'editorPanelScalePercent') {
					if (v < -60 || v > 0 || v % 5 !== 0) continue;
				} else if (v < 0) continue;
				if (key === 'themeIntensity' && (v < 20 || v > 100)) continue;
				if (key === 'transcriptFontSize' && (v < 12 || v > 32)) continue;
				if (key === 'parallelCaptureWorkers' && (!Number.isInteger(v) || v < 1 || v > 8)) continue;
				if (
					[
						'batchSize',
						'transcriptionBatchSeconds',
						'maxWords',
						'maxDuration',
						'durationSeconds'
					].includes(key) &&
					v <= 0
				)
					continue;
				if (key === 'analysisBatchSize')
					v = normalizeAiBatchSize(
						v,
						ANALYSIS_BATCH_SIZES,
						defaults.aiTranslationSettings.analysisBatchSize
					);
				if (key === 'projectTranslationBatchWords')
					v = normalizeAiBatchSize(
						v,
						TRANSLATION_BATCH_SIZES,
						defaults.aiTranslationSettings.projectTranslationBatchWords
					);
			}
			target[key] = v;
		}
	}
	if (
		!ui.hasSelectedLanguage &&
		ui.language === defaults.persistentUiState.language &&
		typeof source?.language === 'string' &&
		isLocale(source.language)
	) {
		ui.language = source.language;
		ui.hasSelectedLanguage = true;
	}
	const layout = source?.projectEditorLayout as Fields | undefined;
	for (const [key, base] of Object.entries(defaults.persistentUiState.projectEditorLayout)) {
		const prop = key as keyof typeof ui.projectEditorLayout;
		const value = layout?.[key];
		if (
			typeof value === 'number' &&
			Number.isFinite(value) &&
			value >= 0 &&
			ui.projectEditorLayout[prop] === base
		)
			Object.assign(ui.projectEditorLayout, { [key]: value });
	}
	for (const key of ['includedTarget', 'exportVerseNumbers'] as const) {
		const values = (old.subtitleExportSettings as Fields | undefined)?.[key];
		if (!values || typeof values !== 'object' || Array.isArray(values)) continue;
		const current = settings.subtitleExportSettings[key];
		for (const [name, value] of Object.entries(values)) {
			if (
				typeof value === 'boolean' &&
				!(name in Object.prototype) &&
				name !== 'prototype' &&
				(!Object.hasOwn(current, name) ||
					current[name] === defaults.subtitleExportSettings[key][name])
			)
				current[name] = value;
		}
	}
	const subtitles = old.subtitleExportSettings as Fields | undefined;
	if (typeof subtitles?.exportArabicAyahParentheses === 'boolean')
		settings.subtitleExportSettings.exportArabicAyahParentheses ??=
			subtitles.exportArabicAyahParentheses;
	const transitions = old.transitionSettings as Fields | undefined;
	if (Array.isArray(transitions?.presets))
		for (const item of transitions.presets) {
			if (
				typeof item?.id !== 'string' ||
				typeof item.name !== 'string' ||
				settings.transitionSettings.presets.some((p) => p.id === item.id)
			)
				continue;
			const { id, name, effect, alignment, duration, settings: options, curve } = item;
			const transition = { id, name, effect, alignment, duration, settings: options, curve };
			if (validTrackTransition({ ...transition, outgoingId: 0, incomingId: 1 }))
				settings.transitionSettings.presets.push(transition);
		}
	for (const key of ['effectPresets', 'animationPresets'] as const) {
		const items = old[key];
		if (!Array.isArray(items)) continue;
		for (const item of items) {
			if (
				typeof item?.id !== 'string' ||
				typeof item.name !== 'string' ||
				settings[key].some((p) => p.id === item.id)
			)
				continue;
			const { id, name, thumbnail, values, category, look, animations } = item;
			const effects = key === 'effectPresets' ? values : look;
			if (!effects || typeof effects !== 'object' || Array.isArray(effects)) continue;
			const groups =
				key === 'effectPresets'
					? effectGroups.filter((g) => g.category === category)
					: effectGroups;
			const keys = new Set<string>(groups.flatMap((g) => g.keys));
			if (!groups.length || Object.keys(effects).some((k) => !keys.has(k))) continue;
			if (
				thumbnail &&
				![thumbnail.arabic, thumbnail.latin].every(
					(v) => typeof v === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(v)
				)
			)
				continue;
			try {
				readStyles({ styles: [{ target: 'arabic', values: effects }] }, true);
			} catch {
				continue;
			}
			if (key === 'effectPresets') {
				if (thumbnail) settings.effectPresets.push({ id, name, category, values, thumbnail });
			} else if (
				animations &&
				typeof animations === 'object' &&
				Object.entries(animations).every(([slot, a]) =>
					validAnimation('animation-' + slot, JSON.stringify(a))
				)
			) {
				settings.animationPresets.push({ id, name, animations, look, thumbnail });
			}
		}
	}
	for (const [target, items] of [
		[settings.animationFavorites, old.animationFavorites],
		[settings.transitionSettings.favorites, transitions?.favorites]
	] as const) {
		if (Array.isArray(items))
			for (const item of items)
				if (typeof item === 'string' && !target.includes(item)) target.push(item);
	}
	if (Array.isArray(source?.stockFavorites))
		for (const item of source.stockFavorites) {
			if (
				!item ||
				typeof item.id !== 'string' ||
				!['pixabay', 'pexels', 'pinterest'].includes(item.source) ||
				!['video', 'photo'].includes(item.type) ||
				!(item.width > 0 && item.height > 0)
			)
				continue;
			if (
				[
					'previewUrl',
					'thumbnailUrl',
					'downloadUrl',
					'previewVideoUrl',
					'authorUrl',
					'pageUrl'
				].some((k) => item[k] && !/^https:\/\//i.test(item[k]))
			)
				continue;
			if (!ui.stockFavorites.some((f) => f.id === item.id && f.source === item.source))
				ui.stockFavorites.push(item);
		}
	return mergePresets(settings, old);
}

/** @param {Settings} settings Bibliothèque locale V4.
 * @param {Fields} old Paramètres de l’application source.
 * @param {boolean} [minbar] Importe les préréglages de discours sans reprendre les préférences.
 * @returns {number} Nombre de préréglages incompatibles. */
function mergePresets(settings: Settings, old: Fields, minbar = false) {
	let skipped = 0;
	const ids = new Map(settings.savedVideoStylePresets.map((p) => [p.id, p.data.product]));
	if (Array.isArray(old.savedVideoStylePresets))
		for (const item of old.savedVideoStylePresets) {
			try {
				const saved = preset(item, minbar);
				// Deux applications indépendantes pouvaient attribuer le même identifiant.
				if (minbar && ids.get(saved.id) === 'quran-caption-v4') saved.id = -saved.id;
				if (ids.has(saved.id)) continue;
				settings.savedVideoStylePresets.push(saved);
				ids.set(saved.id, saved.data.product);
			} catch {
				skipped++;
			}
		}
	return skipped;
}

/** @param {string} [folder] Dossier de l’ancienne application Minbar sur ordinateur.
 * @returns {Promise<object | undefined>} Paramètres V3 locaux sans métadonnées de classes. */
async function readLegacySettings(folder?: string) {
	const root = folder ? await join(await dataDir(), folder) : await appDataDir();
	const path = await join(root, 'settings.json');
	if (!(await exists(path))) return;
	const old = JSON.parse(await readTextFile(path), (k, v) =>
		['__className', '__proto__', 'prototype', 'constructor'].includes(k) ? undefined : v
	);
	if (!old || typeof old !== 'object' || Array.isArray(old)) return;
	return old;
}

/** @param {Settings} settings Préférences V4.
 * @returns {Promise<{previous: SavedVideoStylePreset[], next: SavedVideoStylePreset[]} | undefined>} Décors perdus lors de la migration 4.0.0. */
export async function presetRepairs(settings: Settings) {
	if (!settings.legacyPresetRepairPending || !settings.legacySettingsImported) return;
	const originals: LegacyPreset[] = (await readLegacySettings())?.savedVideoStylePresets;
	if (!Array.isArray(originals)) return;
	const previous = settings.savedVideoStylePresets;
	const key = 'overlay-custom-css';
	const next = previous.map((item) => {
		const source = originals.find((p) => p?.id === item.id && p.createdAt === item.createdAt);
		if (!source) return item;
		try {
			const fixed = preset(source).data;
			const css = globals(fixed)[key];
			if (typeof css !== 'string' || !/background-image\s*:/i.test(css)) return item;
			// Reproduire le filtrage de la 4.0.0 pour épargner les décors retouchés.
			const damaged = globals(prune(fixed))[key];
			if (css === damaged || globals(item.data)[key] !== damaged) return item;
			const data = JSON.parse(JSON.stringify(item.data));
			globals(data)[key] = css;
			return { ...item, data };
		} catch {
			return item;
		}
	});
	if (next.some((item, i) => item !== previous[i])) return { previous, next };
}

/** @param {Settings} settings Instance chargée dans la fenêtre principale.
 * @returns {Promise<void>} Reprise locale unique, indépendante du transfert des projets. */
export async function migrateSettings(settings: Settings) {
	if (settings.legacySettingsImported) return;
	try {
		let completeRead = true;
		const [old, ...minbar] = await Promise.all(
			[undefined, ...(isMobile ? [] : ['com.minbarcaption', 'com.minbarstudio'])].map((folder) =>
				readLegacySettings(folder).catch(() => {
					// Réessayer au prochain lancement sans bloquer les autres bibliothèques.
					completeRead = false;
					console.warn('Impossible de lire les paramètres V3.', folder ?? 'Quran Caption');
				})
			)
		);
		if (!old && !minbar.some((source) => source?.savedVideoStylePresets?.length)) return;
		let skipped = old ? mergeSettings(settings, old) : 0;
		for (const source of minbar) if (source) skipped += mergePresets(settings, source, true);
		if (skipped) console.warn('Préréglages V3 non compatibles', skipped);
		if (old) {
			const token = [
				old.autoSegmentationSettings?.hfToken,
				old.aiTranscriptionSettings?.hfToken
			].find((t) => typeof t === 'string' && t.trim().startsWith('hf_'));
			const complete = await invoke<boolean>('migrate_v3_accounts', {
				hfToken: typeof token === 'string' ? token.trim() : ''
			}).catch(() => false);
			if (!complete) console.warn('Certains comptes V3 nécessitent une reconnexion.');
		}
		settings.legacySettingsImported = completeRead;
		await Settings.save();
	} catch {
		settings.legacySettingsImported = false;
		// Les erreurs de lecture JSON peuvent inclure des fragments du fichier confidentiel.
		console.warn('Impossible de reprendre les paramètres V3.');
	}
}
