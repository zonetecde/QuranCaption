import { cameraTargets } from '$lib/services/styles/OverlayLayerService';
import { presetElements } from '$lib/services/styles/StylePresetApplicationService';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { remove, mkdir, writeFile } from '@tauri-apps/plugin-fs';
import { v4Path } from '$lib/platform/appData';
import type { VideoStyleFileData } from '$lib/classes/styles';
import { presetProduct } from '$lib/classes/styles/VideoStylePresetSerializer';
import { coverImage, presetCoverTimes, presetScene } from '$lib/services/styles/presetScene';
import { editorSignal } from '$lib/editor/session/projectSession';
import {
	globals,
	personal,
	prune,
	packPreset,
	materialize
} from '$lib/services/styles/presetFiles';
import { importStyles } from './importActions';
import { projectTask } from '$lib/services/providers/projectTask';
import { globalState } from '$lib/runes/globalState.svelte';
import ModalManager from '$lib/components/modals/ModalManager';
import Settings, { type SavedVideoStylePreset } from '$lib/classes/settings/Settings.svelte';
import ExportFileService from '$lib/services/export/ExportFileService';
import {
	buildLocalPreset,
	buildStyleData,
	getCurrentResolution,
	getExportFileName
} from './presetUtils';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';

let writing = false;

/** @param {SavedVideoStylePreset[]} previous Liste observée avant les opérations asynchrones.
 * @param {SavedVideoStylePreset[]} next Remplacement complet.
 * @returns {Promise<void>} Publie uniquement après confirmation du disque. */
export async function persistPresets(
	previous: SavedVideoStylePreset[],
	next: SavedVideoStylePreset[]
) {
	const settings = globalState.settings;
	if (writing || !settings || settings.savedVideoStylePresets !== previous)
		throw Error(get(LL).common.retry());
	writing = true;
	try {
		await Settings.save(next);
		if (settings.savedVideoStylePresets === previous) settings.savedVideoStylePresets = next;
		for (const { thumbnail } of previous)
			if (thumbnail && !next.some((p) => p.thumbnail === thumbnail))
				await discardThumbnail(thumbnail);
	} finally {
		writing = false;
	}
}

/** @param {string} path Miniature créée par l’application. @returns {Promise<void>} Retire uniquement les fichiers privés inutilisés. */
export async function discardThumbnail(path: string) {
	const name = path.split(/[\\/]/).pop()!;
	if (
		!/^[a-f0-9-]{36}\.jpg$/.test(name) ||
		globalState.settings?.savedVideoStylePresets.some((p) => p.thumbnail === path)
	)
		return;
	try {
		if (path === (await v4Path('preset-thumbnails', name))) await remove(path);
	} catch (e) {
		console.warn(e);
	}
}

/**
 * Insère ou remplace un preset local dans les paramètres.
 *
 * @param {SavedVideoStylePreset} preset Preset à stocker.
 * @returns {Promise<SavedVideoStylePreset | null>} Preset sauvegardé, ou null après annulation.
 */
export async function storeLocalPreset(
	preset: SavedVideoStylePreset
): Promise<SavedVideoStylePreset | null> {
	const settings = globalState.settings ?? new Settings();
	const owner = globalState.currentProject;
	if (!owner || presetProduct(owner.kind) !== preset.data.product) return null;
	if (!globalState.settings) globalState.settings = settings;

	// Cherche un preset existant avec le même nom ou le même communityPresetId
	const existingIndex = settings.savedVideoStylePresets.findIndex(
		(item) =>
			item.data.product === preset.data.product &&
			(preset.communityPresetId
				? item.communityPresetId === preset.communityPresetId
				: !item.communityPresetId &&
					item.name.trim().toLowerCase() === preset.name.trim().toLowerCase())
	);
	const previous = settings.savedVideoStylePresets;
	const nextPresets = [...settings.savedVideoStylePresets];

	if (existingIndex !== -1) {
		const confirmed = await ModalManager.confirmModal(
			get(LL).editor.overwriteConfirm({ name: preset.name }),
			false
		);
		if (
			!confirmed ||
			owner !== globalState.currentProject ||
			settings.savedVideoStylePresets[existingIndex]?.id !== nextPresets[existingIndex].id
		)
			return null;

		// Conserve l'id et la date de création du preset existant
		const existing = nextPresets[existingIndex];
		nextPresets.splice(existingIndex, 1, {
			...preset,
			id: existing.id,
			createdAt: existing.createdAt
		});
	} else {
		nextPresets.unshift(preset);
	}

	await persistPresets(previous, nextPresets);
	return nextPresets[existingIndex === -1 ? 0 : existingIndex];
}

/**
 * Sauvegarde les styles du projet courant en tant que preset local.
 *
 * @param {string} name Nom du preset.
 * @param {Set<number>} includedClipIds IDs des clips customs à inclure.
 * @param {VideoStyleFileData} [selection] Données préparées et autonomes.
 * @param {string} [thumbnail] Miniature privée.
 * @returns {Promise<boolean>} Sauvegarde confirmée.
 */
export async function savePreset(
	name: string,
	includedClipIds: Set<number>,
	selection?: VideoStyleFileData,
	thumbnail?: string
): Promise<boolean> {
	const project = globalState.currentProject;
	const item = buildLocalPreset(name.trim(), includedClipIds);
	if (selection) {
		selection.sourceProjectId = project?.detail.id;
		item.data = selection;
	}
	item.thumbnail = thumbnail;
	const stored = await storeLocalPreset(item).finally(async () => {
		if (thumbnail) await discardThumbnail(thumbnail);
	});
	if (!stored || !project || project !== globalState.currentProject) return false;
	project.projectEditorState.stylesEditor.activeLocalPresetId = stored.id;
	AnalyticsService.trackStylePresetSaved({
		source: 'local',
		resolution: getCurrentResolution(),
		custom_clip_count: includedClipIds.size
	});

	toast.success(get(LL).style.stylePresetSaved());
	return true;
}

/**
 * Met à jour le preset local sélectionné avec les styles et clips personnalisés actuels.
 * @returns {Promise<void>} Résolution après la sauvegarde du preset existant.
 */
export async function updatePreset(): Promise<void> {
	const settings = globalState.settings;
	const preset = settings?.savedVideoStylePresets.find(
		(item) => item.id === globalState.getStylesState.activeLocalPresetId
	);
	if (!settings || !preset) return;

	const project = globalState.currentProject;
	if (!project || preset.communityPresetId || preset.data.product !== presetProduct(project.kind))
		return;
	const current = projectTask(project);
	const previous = settings.savedVideoStylePresets;
	const old = preset.data;
	// Les identifiants locaux d’un autre montage pourraient désigner des éléments privés sans rapport.
	const selected = new Map(
		presetElements(project.content, old)
			.flat()
			.flatMap(({ raw, match }) => (match ? [[match.clip.id, raw] as const] : []))
	);
	const includedClipIds = new Set(selected.keys());
	const captured = buildStyleData(includedClipIds);
	captured.key = old.key;
	captured.groups = old.groups;
	if (
		!personal(globals(old)['ayah-container-image']) &&
		personal(globals(captured)['ayah-container-image'])
	) {
		delete globals(captured)['ayah-container-image'];
		delete globals(captured)['show-ayah-container'];
	}
	const layers = new Map<string, string>();
	for (const c of [...captured.customClips, ...(captured.imageClips ?? [])]) {
		const previous = selected.get(Number(c.id))!;
		layers.set('custom:' + c.id, 'custom:' + previous.id);
		c.id = previous.id;
		c.timing = previous.timing;
	}
	captured.overlayLayerOrder = captured.overlayLayerOrder?.map((id) => layers.get(id) ?? id);
	if (captured.camera) captured.camera = cameraTargets(captured.camera, layers);
	const { data: portable, files } = await packPreset(prune(captured));
	const data = await materialize(portable, async (key) => files.get(key)!);
	data.sourceProjectId = old.sourceProjectId;
	if (!current()) return;
	let thumbnail = preset.thumbnail;
	const signal = editorSignal(project);
	if (thumbnail && signal) {
		const { project: scene } = await presetScene(project, data, {}, signal, true);
		const image = await coverImage(
			scene,
			presetCoverTimes(project)[0] ?? globalState.getTimelineState.cursorPosition,
			signal
		);
		if (!current()) return;
		thumbnail = await saveThumbnail(image);
	}
	if (!current()) {
		if (thumbnail && thumbnail !== preset.thumbnail) await discardThumbnail(thumbnail);
		return;
	}
	const resolution = getCurrentResolution();
	await persistPresets(
		previous,
		previous.map((item) =>
			item.id === preset.id
				? { ...item, data, thumbnail, resolution, updatedAt: new Date().toISOString() }
				: item
		)
	).finally(async () => {
		if (thumbnail && thumbnail !== preset.thumbnail) await discardThumbnail(thumbnail);
	});
	toast.success(get(LL).style.stylePresetSaved());
}

/**
 * Applique un preset local sauvegardé au projet courant.
 *
 * @param {SavedVideoStylePreset} preset Preset local à appliquer.
 * @returns {Promise<void>}
 */
export async function applyPreset(preset: SavedVideoStylePreset): Promise<void> {
	const project = globalState.currentProject;
	if (!project) return;
	const current = projectTask(project);
	const confirmed = await ModalManager.confirmModal(
		get(LL).editor.overwriteStylesConfirm({ name: preset.name }),
		false
	);
	if (!confirmed || !current()) return;

	if (!(await importStyles(project, preset.data, preset.id))) return;
	if (project !== globalState.currentProject) return;
	AnalyticsService.trackStylePresetApplied({
		source: preset.communityPresetId ? 'community_cached' : 'local',
		resolution: getCurrentResolution()
	});
	toast.success(get(LL).style.stylePresetApplied());
}

/**
 * Supprime un preset local sauvegardé.
 *
 * @param {SavedVideoStylePreset} preset Preset local à supprimer.
 * @returns {Promise<void>}
 */
export async function deletePreset(preset: SavedVideoStylePreset): Promise<void> {
	const confirmed = await ModalManager.confirmModal(
		get(LL).modals.deleteItem({ name: preset.name }),
		false
	);
	if (!confirmed || !globalState.settings) return;

	const previous = globalState.settings.savedVideoStylePresets;
	await persistPresets(
		previous,
		previous.filter((item) => item.id !== preset.id)
	);
	if (globalState.currentProject?.projectEditorState.stylesEditor.activeLocalPresetId === preset.id)
		globalState.getStylesState.activeLocalPresetId = null;
	toast.success(get(LL).style.stylePresetDeleted());
}

/**
 * @param {SavedVideoStylePreset[]} previous Bibliothèque avant génération.
 * @param {SavedVideoStylePreset[]} missing Préréglages sans miniature locale.
 * @param {Function} progress Nombre de tentatives terminées.
 * @returns {Promise<number>} Nombre de miniatures enregistrées, sans modifier les projets.
 */
export async function fillPresetThumbnails(
	previous: SavedVideoStylePreset[],
	missing: SavedVideoStylePreset[],
	progress: (done: number) => void
) {
	const next = previous.slice();
	const saved: string[] = [];
	const signal = new AbortController().signal;
	for (const [i, item] of missing.entries()) {
		const index = previous.indexOf(item);
		if (index < 0) continue;
		try {
			const kind = item.data.product === presetProduct('speech') ? 'speech' : 'recitation';
			const content = await ProjectContent.getDefaultProjectContent(kind);
			const detail = new ProjectDetail('', '', undefined, undefined, null, null, kind);
			const track = content.timeline.getSubtitleTrack();
			if (kind === 'speech') track.clips = [new SpeechClip(0, 5000, 'Quran Caption')];
			else
				track.clips = [
					new SubtitleClip(
						0,
						5000,
						1,
						2,
						0,
						3,
						'ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ',
						[],
						true,
						true
					)
				];
			const { project } = await presetScene(new Project(detail, content), item.data, {}, signal);
			const thumbnail = await saveThumbnail(await coverImage(project, 2500, signal, true));
			saved.push(thumbnail);
			next[index] = { ...item, thumbnail };
		} catch {
			// Une ressource indisponible ne doit pas bloquer les autres préréglages.
		}
		progress(i + 1);
	}
	if (saved.length) {
		try {
			await persistPresets(previous, next);
		} catch (error) {
			await Promise.all(saved.map(discardThumbnail));
			throw error;
		}
	}
	return saved.length;
}

/** @param {Blob} image Miniature fixe. @returns {Promise<string>} Chemin privé durable. */
export async function saveThumbnail(image: Blob) {
	const dir = await v4Path('preset-thumbnails');
	await mkdir(dir, { recursive: true });
	const path = await v4Path('preset-thumbnails', crypto.randomUUID() + '.jpg');
	await writeFile(path, new Uint8Array(await image.arrayBuffer()));
	return path;
}

/** @param {string} name Nom du preset. @param {VideoStyleFileData} source Contenu choisi. @returns {Promise<void>} Fichier de transport autonome. */
export async function exportPortable(name: string, source: VideoStyleFileData) {
	const { data, files } = await packPreset(source);
	const embedded: Record<string, string> = {};
	for (const [key, bytes] of files) {
		let binary = '';
		for (let i = 0; i < bytes.length; i += 32768)
			binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
		embedded[key] = btoa(binary);
	}
	await ExportFileService.saveTextFile(
		getExportFileName(name),
		JSON.stringify({ ...data, files: embedded }),
		'Styles'
	);
	toast.success(get(LL).style.styleJsonExported());
}
