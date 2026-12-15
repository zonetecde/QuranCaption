import type { Interval } from '$lib/core/tracks';
import {
	firstFrameAtOrAfter,
	frameRate,
	frameTime,
	timelineMs,
	timelineMsToSeconds,
	toMs,
	wordTimeMs
} from '$lib/core/time';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { speechContent, speechReferences } from './speechCaptions';
import {
	CustomClip,
	PredefinedSubtitleClip,
	SubtitleClip,
	getForcedFontForPredefinedSubtitle
} from '$lib/classes/timeline/clips/Clip.svelte';
import {
	getInlineStyleFlagsForWordIndex,
	tokenizeTranslationText,
	VerseTranslation,
	type TranslationInlineStyleFlags
} from '$lib/classes/translations/Translation.svelte';
import type { StyleName } from '$lib/classes/styles';
import { VerseRange } from '$lib/classes/quran/VerseRange.svelte';
import { TrackType } from '$lib/classes/enums';
import { type Project } from '$lib/classes/project/Project';
import { applyNativeCss } from './nativeCss';
import { videoSchedule } from './nativeProject';
import {
	getOverlayLayerOrder,
	getOverlayLayerZIndex
} from '$lib/services/styles/OverlayLayerService';
import { isWordByWordVisualEnabled } from '$lib/services/styles/StyleVisualResolver';
import { getTimedOverlayRanges } from '$lib/services/styles/TimedOverlayRanges';
import { getRiwayahFontFamily, isNonHafsRiwayah } from '$lib/services/quran/RiwayahProvider';
import QPC from '$lib/services/styles/FontProvider';
import { getDecorativeBracketGlyphs } from './decorativeBrackets';
import {
	getMergedClipsWithoutWordOverlap,
	isVisualMergeTargetMerged,
	hasSharedMergedTranslation
} from './visualMergeOverlayUtils';
import { nativeDecorations, type SceneSource } from './nativeDecorations';

type CaptionSource = SceneSource & {
	references?: ReturnType<typeof speechReferences>;
	schedule: ReturnType<typeof videoSchedule>;
};

type Subtitle = SubtitleClip | PredefinedSubtitleClip;
export type Values = Record<string, unknown>;
export type Run = Partial<TranslationInlineStyleFlags> & {
	part?: string;
	text: string;
	font?: string;
	verse?: boolean;
	words?: number[];
};
export type Layer = {
	id: string;
	z: number;
	styles: Values;
	runs: Run[];
	ranges?: number[][];
	background?: number[][];
	times?: number[][];
	subtitle?: boolean;
	changes?: Record<string, unknown[]>;
};

/** Résout les polices par page sans charger les fichiers dans la WebView pour l'export.
 * @param {Subtitle} clip Clip V3. @param {Values} s Valeurs effectives.
 * @returns {string} Nom demandé au cache Rust.
 */
function family(clip: Subtitle, s: Values): string {
	const name = String(s['font-family']);
	if (clip instanceof PredefinedSubtitleClip) {
		const type = clip.predefinedSubtitleType;
		const prefix = type === 'Basmala' ? 'basmala' : type === "Isti'adha" ? 'istiadha' : '';
		if (prefix && s[prefix + '-style'] !== 'current-font') {
			s['scale'] = s[prefix + '-scale'];
			s['letter-spacing'] = 0;
			return prefix === 'basmala' ? 'Basmalah' : 'Elgharib-istieadha';
		}
		return (
			getForcedFontForPredefinedSubtitle(type, name) ??
			(['QPC1', 'QPC2'].includes(name) ? name + 'BSML' : name)
		);
	}
	if (isNonHafsRiwayah(s.riwayah)) return getRiwayahFontFamily(s.riwayah);
	if (s['mushaf-style'] === 'Indopak') return 'IndoPak';
	if (s['mushaf-style'] === 'Tajweed')
		return (
			QPC.getTajweedFontNameForVerse(clip.surah, clip.verse) +
			', ' +
			QPC.getFontNameForVerse(clip.surah, clip.verse, '2')
		);
	return name === 'QPC1' || name === 'QPC2'
		? QPC.getFontNameForVerse(clip.surah, clip.verse, name === 'QPC1' ? '1' : '2')
		: name;
}

/** Conserve les indices coraniques et les correspondances des traductions à travers les fusions.
 * @param {SceneSource} sourceRevision Révision de la scène.
 * @param {Layer} row Calque à compléter. @param {Subtitle[]} clips Sources visibles.
 * @param {number} time Temps média. @param {boolean} shared Traduction commune à plusieurs clips.
 * @returns {void} Segments avec temps absolus en ms.
 */
function content(
	sourceRevision: SceneSource,
	row: Layer,
	clips: Subtitle[],
	time: number,
	shared = false
): void {
	const { id, styles: s, runs } = row;
	const { videoStyle } = sourceRevision.project.content;
	const { fade } = sourceRevision;
	const arabicStyles = videoStyle.getStylesOfTarget('arabic');
	const arabic = id === 'arabic';
	const timed =
		!shared &&
		isWordByWordVisualEnabled((k) => s[k] as string | boolean | number) &&
		clips.every((c) => c instanceof SubtitleClip && c.alignmentMetadata?.words.length);
	const times: number[][] = [];
	const brackets =
		arabic && s['show-decorative-brackets']
			? getDecorativeBracketGlyphs(String(s['decorative-brackets-font-family']))
			: null;
	if (brackets) runs.push({ text: brackets.closing, font: 'QPC2BSML' });
	for (const [index, c] of clips.entries()) {
		const font = arabic ? family(c, s) : undefined;
		if (c instanceof PredefinedSubtitleClip) {
			const text = arabic ? c.getText(time, arabicStyles, fade) : c.translations[id]?.getText();
			if (text) runs.push({ text, font });
			continue;
		}
		const source = c.alignmentMetadata;
		const originS =
			clips.length > 1 || !source ? timelineMsToSeconds(c.startTime) : source.timeFrom;
		const words = source?.words ?? [];
		const base = times.length;
		if (arabic) {
			const parts = c.getArabicRenderParts('preview', time, arabicStyles, fade);
			const visible = parts.words ?? parts.text.split(/\s+/).filter(Boolean);
			const unique = words.filter(
				(w, i) => !w.location || words.findIndex((other) => other.location === w.location) === i
			);
			const skip = Math.max(0, c.text.split(/\s+/).filter(Boolean).length - visible.length);
			for (const [i, text] of visible.entries()) {
				const indexes = parts.sourceWordIndexes?.[i]?.map((n) => n - c.startWordIndex) ?? [
					i + skip
				];
				const flags = getInlineStyleFlagsForWordIndex(c.arabicInlineStyleRuns, indexes[0]);
				const timing = parts.sourceWordIndexes
					? indexes
							.map(
								(n) =>
									unique.find(
										(w) => w.location === c.surah + ':' + c.verse + ':' + (c.startWordIndex + n + 1)
									) ?? unique[n]
							)
							.filter(Boolean)
					: [unique[i + Math.max(0, unique.length - visible.length)]].filter(Boolean);
				if (i || index) runs.push({ text: ' ', font });
				const run: Run = { text, font, ...flags };
				if (timed && timing.length) {
					run.words = [times.length];
					times.push([
						wordTimeMs(originS, Math.min(...timing.map((w) => w.start))),
						wordTimeMs(originS, Math.max(...timing.map((w) => w.end)))
					]);
				}
				runs.push(run);
			}
			if (parts.suffix)
				runs.push({
					text: s['verse-number-new-line'] ? '\n' + parts.suffix.trimStart() : parts.suffix,
					verse: true,
					font: parts.suffixFontFamily ?? font,
					words: times.length > base ? [times.length - 1] : []
				});
		} else {
			const tr = c.translations[id];
			if (!tr) continue;
			if (index && !runs.at(-1)?.text.endsWith('—') && !/[\u3040-\u9fff]/u.test(tr.text))
				runs.push({ text: ' ' });
			if (!(tr instanceof VerseTranslation)) {
				runs.push({ text: tr.getText() });
				continue;
			}
			const { prefix, suffix } = tr.getFormattedTextParts(id, c, time, videoStyle, fade);
			if (prefix) runs.push({ text: prefix, verse: true });
			const ranges = timed
				? tr.getNormalizedWbwRanges(c.text.split(' ').filter(Boolean).length)
				: [];
			if (ranges.length) {
				const links = new Map<number, number>();
				for (const i of [...new Set(ranges.map((r) => r.arabicWordIndex))].sort((a, b) => a - b)) {
					const w = words[i];
					if (!w) continue;
					links.set(i, times.length);
					times.push([wordTimeMs(originS, w.start), wordTimeMs(originS, w.end)]);
				}
				for (const token of tokenizeTranslationText(tr.text)) {
					const i = token.wordIndex;
					if (i === null) {
						runs.push({ text: token.text });
						continue;
					}
					runs.push({
						text: token.text,
						...getInlineStyleFlagsForWordIndex(tr.inlineStyleRuns ?? [], i),
						words: ranges
							.filter(
								(r) => i >= r.startUnitIndex && i <= r.endUnitIndex && links.has(r.arabicWordIndex)
							)
							.map((r) => links.get(r.arabicWordIndex)!)
					});
				}
			} else runs.push(...tr.getInlineStyledSegments());
			if (suffix) runs.push({ text: suffix, verse: true });
		}
	}
	if (brackets) runs.push({ text: brackets.opening, font: 'QPC2BSML' });
	if (times.length) row.times = times;
}

/** Lit les déclarations simples avec le même service que les contrôles V3.
 * @param {SceneSource} source Révision de la scène.
 * @param {string} target Cible. @param {number|undefined} clip Référence. @param {number} time Temps absolu.
 * @returns {Values} Déclarations résolues, sans données de l'éditeur.
 */
function values(
	source: SceneSource,
	target: string,
	clip: number | undefined,
	time: number
): Values {
	const styles = source.project.content.videoStyle.getStylesOfTarget(target);
	const result: Values = {};
	for (const category of styles.categories)
		for (const item of category.styles) {
			const k = item.id as StyleName;
			if (item.valueType === 'composite' || k.startsWith('reactive-')) continue;
			if (
				target === 'global' &&
				!/^(overlay-|background-overlay-|fade-duration|anti-collision|spacing|video-frame-)/.test(k)
			)
				continue;
			result[k] =
				k === 'show-subtitles' || k === 'overlay-enable' || k === 'video-frame-enable'
					? styles.getEffectiveVisibilityOpacity(k, clip, time, source.fade)
					: styles.getEffectiveValue(k, clip, time, source.fade);
		}
	return result;
}

/** Prépare les calques visibles entre deux événements du projet, indépendamment du curseur.
 * @param {CaptionSource} source Révision de la scène.
 * @param {number} time Temps absolu. @param {Subtitle|undefined} active Sous-titre affiché.
 * @param {Subtitle|undefined} bg Clip de fond. @param {string[]} targets Cibles.
 * @param {number[]} size Résolution logique. @returns {Layer[]} Calques triés par profondeur.
 */
function layers(
	source: CaptionSource,
	time: number,
	active: Subtitle | SpeechClip | undefined,
	bg: Subtitle | SpeechClip | undefined,
	targets: string[],
	size: number[]
): Layer[] {
	const group =
		(active instanceof SubtitleClip || active instanceof SpeechClip) && active.visualMergeGroupId
			? source.subtitles.getVisualMergeGroupForClipId(active.id)
			: null;
	const rows: Layer[] = nativeDecorations(source, time, active, size[0], size[1]);
	for (const id of targets) {
		const merged = group && isVisualMergeTargetMerged(group, id) ? group : null;
		const ref = merged?.firstClip ?? active;
		const s = values(source, id, ref?.id ?? bg?.id, time);

		const row: Layer = { id, styles: s, z: source.z(id), runs: [], subtitle: true };
		if (
			(s['background-enable'] || s['border-enable']) &&
			(s['always-show'] || !source.project.content.timeline.getCustomClipTrack()?.hidden)
		) {
			// StyleCssGenerator ne produit de règle que pour le sélecteur hexadécimal.
			// Un fond déclaré via CSS est appliqué ensuite, avec son propre canal alpha.
			if (!String(s['background-color']).startsWith('#')) s['background-color'] = 'transparent';
			row.background = s['always-show']
				? []
				: getTimedOverlayRanges(
						s['time-ranges'],
						Number(s['time-appearance']),
						Number(s['time-disappearance'])
					).map((r) => [r.startTime, r.endTime]);
			// Une liste vide est réservée au fond permanent dans le moteur natif.
			if (!s['always-show'] && !row.background.length) delete row.background;
		}
		if (ref && (id === 'arabic' || ref.translations[id])) {
			const range = merged ?? ref;
			row.ranges = [[range.startTime, range.endTime]];
			if (ref instanceof SpeechClip && source.references) {
				const clips = merged?.clips.filter(
					(clip): clip is SpeechClip => clip instanceof SpeechClip
				) ?? [ref];
				speechContent(source, row, clips, source.references, time);
			} else if (!(ref instanceof SpeechClip)) {
				const sources = merged
					? getMergedClipsWithoutWordOverlap(
							merged.clips.filter((clip): clip is SubtitleClip => clip instanceof SubtitleClip)
						)
					: undefined;
				const shared = !!sources && id !== 'arabic' && hasSharedMergedTranslation(sources, id);
				content(
					source,
					row,
					sources ? (shared ? sources.slice(-1) : sources) : [ref],
					time,
					shared
				);
			}
		}
		if (row.runs.length || row.background) rows.push(row);
	}
	const { schedule } = source;

	const media = schedule.findLast(
		({ clip, start, end }) => time >= start && (time < end || clip.loopUntilAudioEnd || end === 0)
	)?.clip;
	const styles = values(source, 'global', media?.id, time);
	rows.push({ id: 'global', z: -1, runs: [], styles });
	if (
		styles['video-frame-enable'] ||
		source.project.content.videoStyle.getStylesOfTarget('global').findStyle('video-frame-enable')
			?.keyframes.length
	)
		rows.push({
			id: 'video-frame',
			z: styles['video-frame-content-above'] ? 0 : source.z('video-frame'),
			runs: [],
			styles
		});
	for (const row of rows) applyNativeCss(row, size);
	// Le SVG de fond est un décor plein cadre, sous les textes et leurs boîtes.
	delete styles['overlay-custom-css'];
	if (styles['overlay-svg']) {
		rows.push({
			id: 'overlay-svg',
			z: -2,
			runs: [],
			styles: {
				bitmap: styles['overlay-svg'],
				stretch: true,
				opacity: Number(styles['overlay-enable']) * Number(styles['overlay-opacity'] ?? 1)
			}
		});
		delete styles['overlay-svg'];
	}
	return rows.sort((a, b) => a.z - b.z);
}

/** Fige le montage sans lire les éléments HTML. Les changements continus de couleur et
 * d'opacité sont échantillonnés uniquement pendant les transitions par le résolveur de styles.
 * @param {Project} project Révision à afficher.
 * @param {number} fps Cadence d’échantillonnage des animations.
 * @param {[number, number]} [range] Fenêtre de prévisualisation en millisecondes.
 * @param {Interval} [bounds] Plage du montage utilisée pour les références affichées.
 * @returns {object[]} Intervalles et valeurs des propriétés animées à la cadence du moteur.
 */
export function nativeCaptions(
	project: Project,
	fps = 30,
	range?: [number, number],
	bounds?: Interval
) {
	const rate = frameRate(fps);
	const { videoStyle: video, timeline, projectTranslation } = project.content;
	const schedule = videoSchedule(project);
	const subtitles = timeline.getSubtitleTrack();
	const global = video.getStylesOfTarget('global');
	const dim = global.findStyle('video-dimension')!.value as { width: number; height: number };
	const ratio = dim.width / dim.height;
	const size =
		Math.abs(ratio - 16 / 9) < 0.01
			? [1920, 1080]
			: ratio > 16 / 9
				? [1920, Math.round(1920 / ratio)]
				: [Math.round(1080 * ratio), 1080];
	const targets = [
		...(subtitles.hidden ? [] : ['arabic']),
		...projectTranslation.addedTranslationEditions
			.map((e) => e.name)
			.filter((id) => !timeline.translations[id]?.hidden && video.doesTargetStyleExist(id))
	];
	const subs = (subtitles.clips as import('$lib/classes/timeline/clips/Clip.svelte').Clip[])
		.filter(
			(c): c is Subtitle | SpeechClip =>
				c instanceof SpeechClip || c instanceof SubtitleClip || c instanceof PredefinedSubtitleClip
		)
		.sort((a, b) => a.startTime - b.startTime);
	const custom = timeline.tracks
		.filter((t) => t.type === TrackType.CustomClip && !t.hidden)
		.flatMap((t) => t.clips.filter((c): c is CustomClip => c instanceof CustomClip));
	const fade = Number(global.findStyle('fade-duration')?.value ?? 0);
	const order = getOverlayLayerOrder(project.content);
	const source: CaptionSource = {
		project,
		references:
			project.kind === 'speech'
				? speechReferences(subs.filter((clip): clip is SpeechClip => clip instanceof SpeechClip))
				: undefined,
		subtitles,
		schedule,
		custom,
		fade,
		bounds: VerseRange.getVerseRangeFromClips(
			subs.filter((c): c is SubtitleClip => c instanceof SubtitleClip),
			bounds?.startTime ?? 0,
			bounds?.endTime || Infinity
		),
		/** Résout la profondeur du calque dans cette scène.
		 * @param {string} id Identifiant du calque.
		 * @returns {number} Profondeur native.
		 */
		z(id) {
			return getOverlayLayerZIndex(id, order);
		}
	};
	const frames = [
		...new Set(
			[
				...(project.kind === 'speech'
					? targets.flatMap((id) => [id, id + '-quran', id + '-citation'])
					: targets),
				'global'
			]
				.flatMap((id) => video.getStylesOfTarget(id).getAllKeyframeTimes())
				.concat(
					custom.flatMap((c) =>
						c instanceof CustomClip ? (c.category?.getAllKeyframeTimes() ?? []) : []
					)
				)
		)
	];
	const cuts = [
		...new Set([
			0,
			...timeline.tracks.flatMap((t) => t.clips.flatMap((c) => [c.startTime, c.endTime])),
			...schedule.flatMap(({ start, end }) => [start, end]),
			...frames.flatMap((t) => [Math.max(0, t - fade), t])
		])
	].sort((a, b) => a - b);
	let cursor = 0;
	// Conserve les bornes réelles des clips pour les fondus et le surlignage mot par mot.
	const firstCut = range
		? Math.max(
				0,
				cuts.findLastIndex((t) => t <= range[0])
			)
		: 0;
	const limit = range ? cuts.findIndex((t) => t >= range[1]) : -1;
	return cuts.slice(firstCut, limit < 0 ? undefined : limit).map((start, i) => {
		const end = cuts[firstCut + i + 1] ?? 2147483647;
		while (cursor + 1 < subs.length && subs[cursor + 1].startTime <= start) cursor++;
		const bg = subs[cursor];
		const active = bg && start >= bg.startTime && start < bg.endTime ? bg : undefined;
		const rows = layers(source, start, active, bg, targets, size);
		if (frames.some((t) => start >= t - fade && start < t)) {
			const first = firstFrameAtOrAfter(timelineMs(start), rate);
			const limit = firstFrameAtOrAfter(timelineMs(end), rate);
			for (let n = first; n < limit; n++) {
				const next = layers(source, toMs(frameTime(n, rate)), active, bg, targets, size);
				for (const item of next) {
					const row = rows.find((r) => r.id === item.id);
					if (!row) continue;
					for (const [name, value] of Object.entries(item.styles)) {
						if (typeof value === 'object' || (value === row.styles[name] && !row.changes?.[name]))
							continue;
						row.changes ??= {};
						(row.changes[name] ??= [])[n - first] = value;
					}
				}
			}
		}
		return {
			start,
			end,
			size,
			output: [dim.width, dim.height],
			...rate,
			rows
		};
	});
}
