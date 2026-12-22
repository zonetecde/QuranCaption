import { videoEncoding } from '../export/videoEncoding';
import { sanitizeBatchExportFileName } from './BatchExportService';
import type { Project } from '$lib/classes/project/Project';
import type { BatchVariant, BatchProjectItem } from '$lib/classes/project/Batch';
import type { VideoStyleFileData } from '$lib/classes/styles';
import { autoMatch, importStylePreset } from '../styles/StylePresetApplicationService';
import { layerFlags, toggleLayer } from '../styles/OverlayLayerService';
import { renderPresetPreview } from '../styles/renderPresetPreview';
import { presetCoverTimes } from '../styles/presetScene';
export type Matching = {
	mode: 'matchAuto' | 'matchKeep' | 'matchCustom';
	choices: Record<string, string>;
};
/** @param {Project} project Destination. @param {VideoStyleFileData} data Preset.
 * @param {Matching} matching Affectations communes. @returns {Record<string,string>} Affectations de ce projet. */
export function assignments(
	project: Project,
	data: VideoStyleFileData,
	matching: Matching
): Record<string, string> {
	const map = autoMatch(project.content, data);
	if (matching.mode !== 'matchAuto')
		for (const name of Object.keys(map)) {
			const choice = matching.choices[name];
			map[name] =
				matching.mode === 'matchCustom' && data.translations.some((t) => t.name === choice)
					? choice
					: '';
		}
	return map;
}
/** @param {Project} project Document chargé hors éditeur. @param {VideoStyleFileData} data Données vérifiées.
 * @param {Matching} matching Mode commun. @returns {Promise<void>} Application avec les mêmes protections que l'éditeur. */
export async function applyAppearance(
	project: Project,
	data: VideoStyleFileData,
	matching: Matching
): Promise<void> {
	const pairs = assignments(project, data, matching);
	if (!(await importStylePreset(project, data, undefined, pairs))) throw new Error('STALE_PRESET');
	if (data.groups.includes('layers') && data.textVisibility) {
		for (const [name, source] of Object.entries({ arabic: 'arabic', ...pairs })) {
			const visible = data.textVisibility[source];
			if (!source || typeof visible !== 'boolean') continue;
			const flags = layerFlags(project.content, name);
			if (Boolean(flags.hidden) === visible) {
				if (flags.locked) throw Error('LOCKED ' + name);
				toggleLayer(project.content, name, 'hidden');
			}
		}
	}
}
/** @param {Project} project Copie de travail. @param {BatchVariant} variant Sortie. @returns {Promise<void>} Surcharge sans sauvegarde. */
export async function overlay(project: Project, variant: BatchVariant): Promise<void> {
	if (
		(variant.width != null || variant.height != null) &&
		![variant.width, variant.height].every(
			(n) => n && Number.isInteger(n) && n >= 2 && n <= 8192 && n % 2 === 0
		)
	)
		throw Error('INVALID_DIMENSIONS');
	if (variant.preset) await applyAppearance(project, variant.preset, variant.matching);
	const { content } = project;
	if (variant.editions !== null) {
		const names = [
			'arabic',
			...content.projectTranslation.addedTranslationEditions.map((e) => e.name)
		];
		for (const name of variant.editions)
			if (!names.includes(name)) throw new Error('MISSING_EDITION ' + name);
		for (const name of names) {
			const flags = layerFlags(content, name);
			if (Boolean(flags.hidden) !== variant.editions.includes(name)) continue;
			if (flags.locked) throw new Error('LOCKED ' + name);
			toggleLayer(content, name, 'hidden');
		}
	}
	const opts = project.projectEditorState.export;
	if (variant.codec) opts.videoCodec = variant.codec;
	if (variant.bitrate != null) opts.bitrate = variant.bitrate;
	if (variant.fps) opts.fps = variant.fps;
	const invalid = videoEncoding(opts, opts.videoCodec).invalid;
	if (invalid) throw Error('EXPORT_SETTINGS_INVALID ' + invalid);
	if (variant.width && variant.height)
		content.videoStyle
			.getStylesOfTarget('global')
			.setStyle('video-dimension', { width: variant.width, height: variant.height });
}
/** @param {BatchProjectItem} item Projet. @param {string[]} editions Éditions visibles.
 * @returns {string[]} Motifs propres à la sortie. */
export function issues(item: BatchProjectItem, editions: string[]): string[] {
	const reasons = item.segmentation.status === 'needs_review' ? ['segmentationNeedsReview'] : [];
	for (const name of editions)
		if (name !== 'arabic' && !item.translations[name]?.status.endsWith('verified'))
			reasons.push(name);
	return reasons;
}
/** @param {Project} project Document de prévisualisation. @param {AbortSignal} signal Annulation. @returns {Promise<string>} URL temporaire. */
export async function preview(project: Project, signal: AbortSignal): Promise<string> {
	const ids = new Set(project.content.timeline.tracks.flatMap((t) => t.clips.map((c) => c.id)));
	const blob = await renderPresetPreview(project, presetCoverTimes(project)[0] ?? 0, ids, signal);
	signal.throwIfAborted();
	return URL.createObjectURL(blob);
}
/** @param {BatchProjectItem} item Projet cible. @param {BatchVariant} v Sortie configurée.
 * @returns {string} Nom résolu sans extension. */
export function variantName(item: BatchProjectItem, v: BatchVariant): string {
	return sanitizeBatchExportFileName(
		v.pattern
			.replaceAll('{name}', item.projectName)
			.replaceAll('{variant}', v.name)
			.replaceAll('{n}', String(item.order))
			.replaceAll('{reciter}', item.reciter)
			.replaceAll('{speaker}', item.reciter)
	);
}
