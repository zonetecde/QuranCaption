import type { Project } from '$lib/classes/project/Project';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip, isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { SubtitleContentFactory } from '$lib/classes/timeline/tracks/subtitles/SubtitleContentFactory';
import {
	VerseTranslation,
	getTranslationTrimUnits,
	sliceTranslationTrimUnits
} from '$lib/classes/translations/Translation.svelte';
import { readCamera, readEnvironment } from '$lib/core/cameraMotion';
import { validScreen, type ScreenEffect } from '$lib/core/screenEffects';
import { cameraConflicts } from '$lib/services/styles/OverlayLayerService';
import { readProjectFile, type ProjectFile } from '$lib/core/document';
import { encodeProject } from '$lib/editor/session/projectFile';
import { writable } from '$lib/editor/session/taskLocks';
import { getProjectSession, projectChanged } from '$lib/editor/session/projectSession';
import { retimeSubtitleStyles } from '$lib/editor/timeline/timelineStyles';
import { coverage, translationRows, comparableRange } from '$lib/editor/translations/coverage';
import { refreshSegmentationContextFromTrack } from '$lib/services/segmentation/context';
import { projectTask } from '$lib/services/providers/projectTask';
import { admissible, type Change } from './aiContract';
import { documentChanges } from './projectPatch';

export type Difference = {
	target: string;
	key: string;
	before: unknown;
	after: unknown;
	clip?: number;
	json?: boolean;
};

/** @param {string[]} words Mots dans l’ordre de lecture. @param {unknown} links Liens manuels. @param {number} count Taille automatique.
 * @returns {string} Même priorité des chaînes manuelles que dans le rendu caméra. */
function groups(words: string[], links: unknown, count: number): string {
	const joined = new Set(Array.isArray(links) ? links : []);
	const parts: string[] = [];
	for (let i = 0; i < words.length; ) {
		const start = i++;
		if (joined.has(i)) while (i < words.length && joined.has(i)) i++;
		else while (i < words.length && i - start < count && !joined.has(i + 1)) i++;
		parts.push(words.slice(start, i).join(' '));
	}
	return parts.join(' | ');
}

/** @param {Project} project Projet actif. @param {ReturnType<typeof documentChanges>['ranges']} ranges Redécoupages validés.
 * @param {Difference[]} diffs Récapitulatif. @param {Array<()=>void>} edits Écritures préparées.
 * @returns {void} Reconstruit les passages uniquement à partir des mots et repères existants. */
function prepareSegments(
	project: Project,
	ranges: ReturnType<typeof documentChanges>['ranges'],
	diffs: Difference[],
	edits: Array<() => void>
): void {
	if (project.kind !== 'recitation' || !writable(project, undefined, false, true))
		throw Error('locked');
	const { timeline, videoStyle, projectTranslation } = project.content;
	const track = timeline.getRecitationTrack();
	for (const { ids, ends, links } of ranges) {
		const index = track.clips.findIndex((c) => c.id === ids[0]);
		const rows = track.clips
			.slice(index, index + ids.length)
			.filter((c): c is SubtitleClip => c instanceof SubtitleClip);
		if (rows.length !== ids.length) throw Error('segments');
		const first = rows[0],
			last = rows.at(-1)!;
		if (
			projectTranslation.addedTranslationEditions.some(
				(e) => project.content.layerFlags[e.name]?.locked
			)
		)
			throw Error('locked');
		if (rows.length === ends.length && rows.every((c, i) => c.endWordIndex === ends[i])) continue;
		// Une fusion ne doit ni écraser un style local différent ni chevaucher un autre segment.
		if (
			rows.some(
				(c, i) =>
					i > 0 &&
					(c.startTime < rows[i - 1].endTime - 1 ||
						videoStyle.styles.some(
							(s) => s.overrides[c.id] || s.overrideKeyframes[c.id] || s.quickPresets[c.id]
						))
			)
		)
			throw Error('incompatible segments');
		const words = rows.flatMap((c) => {
			const text = c.text.split(' ');
			if (text.length !== c.alignmentMetadata!.words.length) throw Error('words');
			return c.alignmentMetadata!.words.map((w, i) => {
				if (w.location !== c.getVerseKey() + ':' + (c.startWordIndex + i + 1))
					throw Error('location');
				return {
					text: text[i],
					word: c.wbwTranslation[i],
					timing: { ...w, start: w.start + c.startTime / 1000, end: w.end + c.startTime / 1000 }
				};
			});
		});
		const result = ends.map((end, j) => {
			const start = j ? ends[j - 1] + 1 : first.startWordIndex;
			const span = words.slice(start - first.startWordIndex, end - first.startWordIndex + 1);
			const startTime = j ? Math.round(span[0].timing.start * 1000) : first.startTime;
			const endTime =
				j === ends.length - 1
					? last.endTime
					: Math.round(words[end - first.startWordIndex + 1].timing.start * 1000);
			if (endTime - startTime < 100) throw Error('boundary');
			const part = first.cloneWithTimes(startTime, endTime);
			if (!j) part.id = first.id;
			part.audioClipId = first.audioClipId;
			part.startWordIndex = start;
			part.endWordIndex = end;
			part.isLastWordsOfVerse = last.isLastWordsOfVerse && end === last.endWordIndex;
			part.isFullVerse = start === 0 && part.isLastWordsOfVerse;
			part.text = span.map((w) => w.text).join(' ');
			part.wbwTranslation = span.map((w) => w.word);
			part.alignmentMetadata = {
				...first.alignmentMetadata!,
				refFrom: span[0].timing.location,
				refTo: span.at(-1)!.timing.location,
				timeFrom: startTime / 1000,
				timeTo: endTime / 1000,
				matchedText: part.text,
				words: span.map(({ timing: w }) => ({
					...w,
					start: Math.max(0, w.start - startTime / 1000),
					end: Math.min(w.end, endTime / 1000) - startTime / 1000
				}))
			};
			const sources = rows.filter((c) => c.startWordIndex <= end && c.endWordIndex >= start);
			SubtitleContentFactory.retainWords(part, sources[0], sources[1]);
			part.wordLinks = links.filter((i) => i > start && i <= end).map((i) => i - start);
			part.bookmarked = sources.some((c) => c.bookmarked);
			part.wbwTimestampsManuallyEdited = sources.some((c) => c.wbwTimestampsManuallyEdited);
			if (sources.length > 2 && sources.some((c) => c.arabicInlineStyleRuns.length))
				throw Error('styles');
			for (const [edition, t] of Object.entries(part.translations)) {
				const original = projectTranslation.versesTranslations[edition]?.[first.getVerseKey()];
				const texts = sources.map((c) => c.translations[edition]);
				if (
					!(t instanceof VerseTranslation) ||
					texts.some((x) => !(x instanceof VerseTranslation) || x.manuallyEdited)
				)
					throw Error('manual');
				if (sources.length > 1) {
					const spans = texts as VerseTranslation[];
					if (
						!original ||
						spans.some(
							(x) =>
								x.inlineStyleRuns.length ||
								x.wbwRanges.length ||
								!comparableRange(x, original, getTranslationTrimUnits(original).length)
						)
					)
						throw Error('translation');
					t.selectRange(
						original,
						Math.min(...spans.map((x) => x.startWordIndex)),
						Math.max(...spans.map((x) => x.endWordIndex))
					);
				}
				t.status = 'to review';
			}
			return part;
		});
		diffs.push({
			target: 'arabic',
			key: 'regroup',
			clip: first.id,
			before: rows.map((c) => c.text).join(' | '),
			after: result.map((c) => c.text).join(' | ')
		});
		for (const { name } of projectTranslation.addedTranslationEditions) {
			const before = rows.map((c) => c.translations[name]?.text),
				after = result.map((c) => c.translations[name]?.text);
			if (
				JSON.stringify(before) !== JSON.stringify(after) ||
				rows.some((c) => c.translations[name]?.status !== 'to review')
			)
				diffs.push({ target: name, key: 'regroup', clip: first.id, before, after });
		}
		edits.push(() => {
			const i = track.clips.findIndex((c) => c.id === first.id);
			if (i < 0 || !ids.every((id, j) => track.clips[i + j]?.id === id)) throw Error('stale');
			track.clips.splice(i, rows.length, ...result);
			for (const right of result.slice(1)) retimeSubtitleStyles(first, 0, right);
			retimeSubtitleStyles(result[0]);
		});
	}
	if (edits.length)
		edits.push(() => {
			refreshSegmentationContextFromTrack(true, project);
			project.detail.updateVideoDetailAttributes(timeline);
			for (const edition of projectTranslation.addedTranslationEditions)
				projectTranslation.updateProjectPercentage(project, edition);
		});
}

/** @param {Project} project Projet ouvert ou aperçu. @param {Change[]} changes Patchs adressés par identifiants.
 * @returns {{diffs:Difference[],apply:()=>void,previewCopy:()=>Project}} Plan éphémère pour la révision courante. */
export function prepareDocument(project: Project, changes: Change[]) {
	if (!admissible(changes, 0)) throw Error('changes');
	const file = encodeProject(project);
	const validated = documentChanges(file, JSON.parse(JSON.stringify(changes)), true);
	if (validated.fields.length) readProjectFile(file, project.kind);
	const plan = bindDocumentEdits(project, file, validated);
	return {
		diffs: plan.diffs,
		apply: plan.apply,
		/** @returns {Project} Rejoue les changements validés sur une copie de la même révision. */
		previewCopy() {
			if (!plan.current()) throw Error('stale');
			const scene = project.clone();
			if (plan.diffs.length) {
				// Les valeurs mutables de l’aperçu ne sont jamais partagées avec le plan du projet.
				bindDocumentEdits(scene, file, {
					fields: structuredClone(validated.fields),
					ranges: validated.ranges
				}).apply();
			}
			return scene;
		}
	};
}

/** @param {Project} project Instance qui recevra les écritures. @param {ProjectFile} file Copie JSON validée.
 * @param {ReturnType<typeof documentChanges>} validated Champs et plages déjà validés.
 * @returns {{diffs:Difference[],apply:()=>void,current:()=>boolean}} Plan lié aux instances de ce projet. */
function bindDocumentEdits(
	project: Project,
	file: ProjectFile,
	{ fields, ranges }: ReturnType<typeof documentChanges>
) {
	const current = projectTask(project);
	const { timeline, videoStyle, projectTranslation } = project.content;
	const diffs: Difference[] = [];
	const edits: Array<() => void> = [];
	if (fields.length) {
		const subtitles = timeline.getSubtitleTrack().clips;
		const byId = new Map(
			timeline.tracks.flatMap((track) =>
				track.clips.map((clip) => [clip.id, { clip, track }] as const)
			)
		);
		const translated = new Map<string, Map<number, SubtitleClip>>();
		for (const { target, path, before, after } of fields) {
			const [kind, id] = target.split(':');
			const hit = kind === 'clip' ? byId.get(Number(id)) : undefined;
			const clip = hit?.clip;
			const track = hit?.track ?? timeline.tracks.find((t) => t.id === Number(id));
			const [key, edition] = path;
			if (key === 'content' && edition !== 'timeline') {
				const stack = file.content[edition];
				if (edition === 'environment') {
					const environment = readEnvironment(stack);
					if (
						JSON.stringify(environment) !== JSON.stringify(stack) ||
						cameraConflicts(project.content, { environment }).length
					)
						throw Error('environment');
				} else if (edition === 'cameraMotion') {
					const cameraMotion = readCamera(stack);
					if (
						JSON.stringify(cameraMotion) !== JSON.stringify(stack) ||
						cameraConflicts(project.content, { cameraMotion }).length
					)
						throw Error('camera');
				} else if (!validScreen((stack as Record<string, ScreenEffect>)[path[2]]))
					throw Error('effect');
				const obj = path.slice(1, -1).reduce<object>((o, k) => Reflect.get(o, k), project.content);
				diffs.push({ target: 'global', key: path.slice(1).join('/'), before, after, json: true });
				edits.push(() => {
					if (!Reflect.set(obj, path.at(-1)!, after)) throw Error('write');
				});
				continue;
			}
			if (
				track?.type === 'Subtitle' &&
				!writable(project, key === 'translations' ? edition : undefined, false, true)
			)
				throw Error('locked');
			if (track?.type === 'Audio' && !writable(project, undefined, true, true))
				throw Error('audio');
			if (key === 'translations') {
				const item = projectTranslation.addedTranslationEditions.find((e) => e.name === edition);
				if (!item) throw Error('edition');
				if (clip instanceof SpeechClip && path[2] === 'parts' && typeof after === 'string') {
					const translation = clip.translations[edition];
					const part = translation.textPart(path[3]);
					diffs.push({ target: edition, key: 'text', before, after, clip: clip.id });
					edits.push(() => {
						if (
							!writable(project, edition, false, true) ||
							track?.locked ||
							timeline.translations[edition]?.locked ||
							project.content.layerFlags[edition]?.locked
						)
							throw Error('locked');
						part.text = after;
						delete part.inlineStyleRuns;
						delete part.wbwRanges;
						translation.manuallyEdited = true;
						const filled = projectTranslation.hasSpeechTranslation(item, clip, translation);
						translation.updateStatus(filled ? 'to review' : 'to translate', item, project);
					});
					continue;
				}
				if (!(clip instanceof SubtitleClip)) throw Error('clip');
				const old = clip.translations[edition];
				if (!(old instanceof VerseTranslation)) throw Error('edition');
				const replacements = translated.get(edition) ?? new Map<number, SubtitleClip>();
				translated.set(edition, replacements);
				if (replacements.has(clip.id)) continue;
				const draft = clip.cloneWithTimes(clip.startTime, clip.endTime);
				const next = draft.translations[edition] as VerseTranslation;
				const source = projectTranslation.versesTranslations[edition]?.[clip.getVerseKey()];
				const related = fields.filter(
					(f) => f.target === target && f.path[0] === key && f.path[1] === edition
				);
				/** @param {string} k Propriété de la traduction. @returns {import('./projectPatch').PatchField|undefined} Écriture demandée. */
				const getField = (k: string) => related.find((f) => f.path[2] === k);
				const text = getField('text')?.after;
				const from = getField('startWordIndex')?.after;
				const to = getField('endWordIndex')?.after;
				if (text !== undefined || from !== undefined || to !== undefined) {
					if (!source) throw Error('source');
					const span = new VerseTranslation(
						typeof text === 'string' ? text : old.text,
						'to review'
					);
					span.startWordIndex = old.startWordIndex;
					if (from === undefined && to === undefined) span.tryRecalculateTranslationIndexes(source);
					const start = Number(
						from ?? (to === undefined ? span.startWordIndex : old.startWordIndex)
					);
					const end = Number(to ?? (from === undefined ? span.endWordIndex : old.endWordIndex));
					const exact = sliceTranslationTrimUnits(source, start, end);
					if (
						!exact ||
						end < start ||
						end >= getTranslationTrimUnits(source).length ||
						(text !== undefined && exact !== String(text).trim().replace(/\s+/gu, ' '))
					)
						throw Error('excerpt');
					next.selectRange(source, start, end);
					next.status = 'ai trimmed';
					next.reviewReason = '';
					next.manuallyEdited = false;
					diffs.push({
						target: edition,
						key: 'excerpt',
						before: old.text,
						after: next.text,
						clip: clip.id
					});
				}
				for (const k of ['inlineStyleRuns', 'wbwRanges'] as const) {
					const field = getField(k);
					if (field) Reflect.set(next, k, field.after);
					if (JSON.stringify(old[k]) !== JSON.stringify(next[k]))
						diffs.push({
							target: edition,
							key: k,
							before: old[k],
							after: next[k],
							clip: clip.id,
							json: true
						});
				}
				const ranges = next.getNormalizedWbwRanges(clip.endWordIndex - clip.startWordIndex + 1);
				if (
					next.wbwRanges.length !== ranges.length ||
					next.wbwRanges.some((r, i) => {
						const normalized = ranges[i];
						return (
							r.startUnitIndex !== normalized.startUnitIndex ||
							r.endUnitIndex !== normalized.endUnitIndex ||
							r.arabicWordIndex !== normalized.arabicWordIndex
						);
					})
				)
					throw Error('mapping');
				replacements.set(clip.id, draft);
				edits.push(() => {
					clip.translations[edition] = next;
				});
				continue;
			}
			const dest =
				target === 'document' ? (key === 'detail' ? project.detail : timeline) : (clip ?? track);
			if (!dest) throw Error('target');
			const label =
				target === 'document'
					? 'project'
					: clip && isTimedSubtitle(clip)
						? 'arabic'
						: track?.name || track?.type || 'project';
			const ref = clip && isTimedSubtitle(clip) ? clip.id : undefined;
			if (key === 'wordLinks' && clip && isTimedSubtitle(clip)) {
				const text = clip.text.trim().split(/\s+/u);
				const raw = videoStyle
					.getStylesOfTarget('arabic')
					.getEffectiveValue('animation-13', clip.id);
				const scene = typeof raw === 'string' && raw ? JSON.parse(raw) : null;
				const count = scene?.camera?.rhythm === 3 ? (scene.camera.count ?? 2) : 1;
				const a = groups(text, before, count),
					b = groups(text, after, count);
				diffs.push({ target: label, key, clip: ref, before: a, after: b });
				if (a === b || text.length !== clip.alignmentMetadata?.words.length)
					diffs.push({
						target: label,
						key,
						clip: ref,
						before: before ?? [],
						after: after ?? [],
						json: true
					});
			} else
				diffs.push({ target: label, key: path.join('/'), clip: ref, before, after, json: true });
			edits.push(() => {
				if (!Reflect.set(dest, path.at(-1)!, after)) throw Error('write');
			});
		}
		if (translated.size) {
			const rows = translationRows(subtitles);
			for (const [edition, replacements] of translated) {
				const item = projectTranslation.addedTranslationEditions.find((e) => e.name === edition)!;
				for (const { parts, part, clip } of rows) {
					if (
						part !== parts.length ||
						!(clip instanceof SubtitleClip) ||
						!parts.some((c) => replacements.has(c.id))
					)
						continue;
					const source = projectTranslation.versesTranslations[edition]?.[clip.getVerseKey()];
					const updated = parts.map((c) => replacements.get(c.id) ?? c);
					if (
						!source ||
						coverage(updated, item, source).length ||
						updated.some(
							(c) =>
								!comparableRange(
									c.translations[edition] as VerseTranslation,
									source,
									getTranslationTrimUnits(source).length
								)
						)
					)
						throw Error('coverage');
				}
				edits.push(() => projectTranslation.updateProjectPercentage(project, item));
			}
		}
	}
	if (ranges.length) prepareSegments(project, ranges, diffs, edits);
	return {
		diffs,
		current,
		/** @returns {void} Annule toute la transaction si le document final est invalide. */
		apply() {
			if (!current()) throw Error('stale');
			getProjectSession(project).history.track('community AI', () => {
				for (const edit of edits) edit();
				encodeProject(project);
			});
			projectChanged(project, 'clips');
		}
	};
}
