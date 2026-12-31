import type { TranslationFunctions } from '$lib/i18n/i18n-types';
import { getStyleName } from '$lib/i18n/styleMapper';
import {
	availableEffects,
	property,
	type EffectScope,
	type EffectGroup
} from '$lib/editor/styles/styleEffects';
import type { StyleName } from '$lib/classes/styles';
import type { StylesData } from '$lib/classes/styles/StylesData.svelte';
import { needsWordTiming } from '$lib/services/segmentation/review';
import { isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { ClipWithTranslation, type Clip } from '$lib/classes/timeline/clips/Clip.svelte';
import {
	tokenizeTranslationText,
	SpeechTranslation,
	VerseTranslation
} from '$lib/classes/translations/Translation.svelte';

/**
 * @param {StylesData} styles Styles de la cible.
 * @param {number[]} clips Clips sélectionnés, ou liste vide en mode global.
 * @param {number} time Position de lecture en millisecondes.
 * @returns {'max-line' | 'verse-number-new-line' | undefined} Réglage prioritaire pour la sélection.
 */
export function lineConstraint(styles: StylesData, clips: number[], time: number) {
	if (styles.target !== 'arabic') return;
	const scope = clips.length ? clips : [undefined];
	// Allow clearing the line limit even when a mixed selection contains both settings.
	if (scope.some((id) => styles.getEffectiveValue('max-line', id, time) !== 'Infinite'))
		return 'max-line';
	if (
		scope.some(
			(id) =>
				styles.getEffectiveValue('show-verse-number', id, time) &&
				styles.getEffectiveValue('verse-number-new-line', id, time)
		)
	)
		return 'verse-number-new-line';
}

/** @param {EffectScope} scope For animations, require timings on each affected subtitle.
 * @returns {'arabic'|'translation'|null} Missing timing source for this target. */
export function getWordByWordHintTarget(scope: EffectScope): 'arabic' | 'translation' | null {
	if (!scope.styles) return null;
	const track = scope.project.content.timeline.getSubtitleTrack();
	const selected = scope.clips.length ? new Set(scope.clips) : undefined;
	const affected = track.clips.filter(
		(c) => (!selected || selected.has(c.id)) && isTimedSubtitle(c)
	);
	if (
		!affected.length ||
		affected.some((c) => isTimedSubtitle(c) && needsWordTiming(scope.project, c))
	)
		return 'arabic';
	if (scope.layer !== 'arabic' && !affected.every((c) => hasMapping(c, scope.layer)))
		return 'translation';
	return null;
}

/** @param {Clip} clip Source clip. @param {string} target Translation edition.
 * @returns {boolean} Whether a word range is mapped for this edition. */
export function hasMapping(clip: Clip, target: string): boolean {
	if (!(clip instanceof ClipWithTranslation)) return false;
	const translation = clip.translations?.[target];
	if (translation instanceof SpeechTranslation)
		return Object.values(translation.parts).some((part) => part.wbwRanges?.length);
	return translation instanceof VerseTranslation && translation.wbwRanges.length > 0;
}

/**
 * @param {Clip} clip Source clip.
 * @param {string} target Translation edition.
 * @returns {string[] | null} Unlinked phrases, an empty list for no links, or null for full coverage.
 */
export function cameraMappingGaps(clip: Clip, target: string): string[] | null {
	if (!(clip instanceof ClipWithTranslation)) return [];
	const tr = clip.translations?.[target];
	if (!(tr instanceof VerseTranslation)) return hasMapping(clip, target) ? null : [];
	const ranges = tr.getNormalizedWbwRanges(clip.text.split(' ').filter(Boolean).length);
	if (!ranges.length) return [];
	const words = tokenizeTranslationText(tr.text).filter((t) => t.isWord);
	const gaps: string[] = [];
	let next = 0;
	for (const r of ranges.sort((a, b) => a.startUnitIndex - b.startUnitIndex)) {
		if (r.startUnitIndex > next)
			gaps.push(
				words
					.slice(next, r.startUnitIndex)
					.map((w) => w.text)
					.join(' ')
			);
		next = Math.max(next, r.endUnitIndex + 1);
	}
	if (next < words.length)
		gaps.push(
			words
				.slice(next)
				.map((w) => w.text)
				.join(' ')
		);
	return gaps.length ? gaps : null;
}

/** @param {Clip} clip Source clip. @param {string} target Translation edition.
 * @returns {boolean} Whether a reading repeats words or jumps across the translated sentence. */
export function hasDiscontinuousMapping(clip: Clip, target: string): boolean {
	if (!(clip instanceof ClipWithTranslation)) return false;
	const tr = clip.translations?.[target];
	const parts =
		tr instanceof SpeechTranslation
			? Object.values(tr.parts)
			: tr instanceof VerseTranslation
				? [tr]
				: [];
	return parts.some((part) => {
		const ranges = [...(part?.wbwRanges ?? [])].sort(
			(a, b) => a.arabicWordIndex - b.arabicWordIndex || a.startUnitIndex - b.startUnitIndex
		);
		let end = -1;
		for (const [i, range] of ranges.entries()) {
			const same = i > 0 && ranges[i - 1].arabicWordIndex === range.arabicWordIndex;
			if (range.startUnitIndex > end + 1 || (!same && range.startUnitIndex <= end)) return true;
			end = Math.max(end, range.endUnitIndex);
		}
		return false;
	});
}

/**
 * Évalue les prérequis du contrôle sur toutes les cibles de la sélection.
 * @param {string} target Cible des styles.
 * @param {string} category Catégorie affichée.
 * @param {string} id Identifiant du contrôle.
 * @param {(key:string)=>unknown[]} values Valeurs effectives des clips sélectionnés.
 * @returns {boolean} Vrai si le contrôle doit être masqué ou désactivé.
 */
export function isStyleInactive(
	target: string,
	category: string,
	id: string,
	values: (key: string) => unknown[]
): boolean {
	/** Une sélection mixte doit garder ses contrôles.
	 * @param {string} key Identifiant du prérequis.
	 * @returns {boolean} Au moins un clip l'active.
	 */
	const isFeatureEnabled = (key: string) => values(key).some(Boolean);
	if (target !== 'global' && id !== 'show-subtitles' && !isFeatureEnabled('show-subtitles')) {
		return true;
	}

	if (
		target !== 'global' &&
		[
			'verse-number-style',
			'verse-number-use-text-color',
			'verse-number-use-translation-color',
			'verse-number-color',
			'verse-number-new-line',
			'verse-number-keep-with-word',
			'verse-number-format',
			'verse-number-position',
			'verse-number-numeral-system'
		].includes(id) &&
		!isFeatureEnabled('show-verse-number')
	)
		return true;

	if (id === 'verse-number-keep-with-word') return values('verse-number-new-line').every(Boolean);

	if (id === 'verse-number-color')
		return values(
			target === 'arabic' || target === 'arabic-quran'
				? 'verse-number-use-text-color'
				: 'verse-number-use-translation-color'
		).every(Boolean);

	if (id.startsWith('word-translation-')) return !isFeatureEnabled('word-translation');
	if (id.startsWith('word-phonetics-')) return !isFeatureEnabled('word-phonetics');

	if (category === 'general' && id === 'spacing') return !isFeatureEnabled('anti-collision');

	if (category === 'audio-visualizer')
		return id !== 'audio-visualizer-enable' && !isFeatureEnabled('audio-visualizer-enable');
	if (category === 'video-frame')
		return id !== 'video-frame-enable' && !isFeatureEnabled('video-frame-enable');
	if (category === 'overlay') {
		if (id !== 'overlay-enable' && id !== 'overlay-zones' && !isFeatureEnabled('overlay-enable'))
			return true;
		const overlayModes = values('background-overlay-mode').map(String);
		if (
			[
				'background-overlay-fade-intensity',
				'background-overlay-fade-coverage',
				'background-overlay-fade-softness',
				'background-overlay-fade-curve',
				'background-overlay-fade-invert',
				'background-overlay-fade-position-x',
				'background-overlay-fade-position-y',
				'background-overlay-fade-width',
				'background-overlay-fade-height'
			].includes(id) &&
			overlayModes.every((value) => value === 'uniform')
		)
			return true;
		if (
			['background-overlay-fade-position-x', 'background-overlay-fade-position-y'].includes(id) &&
			overlayModes.every((value) => value !== 'fade-vignette')
		)
			return true;
		if (
			['background-overlay-fade-width', 'background-overlay-fade-height'].includes(id) &&
			overlayModes.every(
				(value) =>
					value !== 'fade-vignette' &&
					value !== 'fade-four-corners' &&
					!['fade-top-left', 'fade-top-right', 'fade-bottom-left', 'fade-bottom-right'].includes(
						value
					)
			)
		)
			return true;
	}

	if (category === 'surah-name') {
		if (id !== 'show-surah-name' && !isFeatureEnabled('show-surah-name')) return true;
		if (['surah-name-time-ranges'].includes(id) && isFeatureEnabled('surah-name-always-show'))
			return true;
		if (
			[
				'surah-calligraphy-style',
				'surah-size',
				'surah-arabic-opacity',
				'surah-arabic-color'
			].includes(id) &&
			!isFeatureEnabled('surah-show-arabic')
		)
			return true;
		if (
			['surah-name-format', 'surah-latin-spacing'].includes(id) &&
			!isFeatureEnabled('surah-show-latin')
		)
			return true;
		if (
			id === 'surah-latin-text-style' &&
			!isFeatureEnabled('surah-show-arabic') &&
			!isFeatureEnabled('surah-show-latin')
		)
			return true;
	}

	if (category === 'reciter-name') {
		if (
			id !== 'show-reciter-name' &&
			id !== 'reciter-name' &&
			!isFeatureEnabled('show-reciter-name')
		)
			return true;
		if (['reciter-name-time-ranges'].includes(id) && isFeatureEnabled('reciter-name-always-show'))
			return true;
		if (
			['reciter-size', 'reciter-arabic-opacity', 'reciter-arabic-color'].includes(id) &&
			!isFeatureEnabled('reciter-show-arabic')
		)
			return true;
		if (
			['reciter-name-format', 'reciter-latin-spacing'].includes(id) &&
			!isFeatureEnabled('reciter-show-latin')
		)
			return true;
		if (
			id === 'reciter-latin-text-style' &&
			!isFeatureEnabled('reciter-show-arabic') &&
			!isFeatureEnabled('reciter-show-latin')
		)
			return true;
	}

	if (category === 'ayah-container') {
		if (id !== 'show-ayah-container' && !isFeatureEnabled('show-ayah-container')) return true;
		if (id !== 'ayah-container-image' && !isFeatureEnabled('ayah-container-image')) return true;
		if (['ayah-container-time-ranges'].includes(id) && isFeatureEnabled('always-show')) return true;
	}

	if (category === 'verse-number') {
		return id !== 'show-verse-number' && !isFeatureEnabled('show-verse-number');
	}

	if (category === 'background') {
		if (
			!['background-enable', 'max-height', 'width'].includes(id) &&
			!isFeatureEnabled('background-enable')
		)
			return true;
		if (id === 'time-ranges' && !values('background-timing').includes('custom-timing')) return true;
	}

	const categoryEnablers: Record<string, string> = {
		border: 'border-enable',
		shadow: 'shadow-enable',
		outline: 'outline-enable',
		'text-glow': 'text-glow-enable',
		'text-neon': 'text-neon-enable',
		'line-background': 'line-background-enable'
	};
	const enabler = categoryEnablers[category];
	if (enabler && id !== enabler && !isFeatureEnabled(enabler)) return true;

	return false;
}

/**
 * Affiche le vocabulaire du discours pour les contrôles du calque de nom partagé.
 * @param {string} id Identifiant du contrôle ou de la catégorie.
 * @param {boolean} speech Indique que le projet est un discours.
 * @returns {string} Clé du catalogue de langue.
 */
export function styleLabelId(id: string, speech: boolean): string {
	if (id === 'surah-arabic-opacity' || id === 'reciter-arabic-opacity') return 'opacity';
	if (id === 'surah-arabic-color' || id === 'reciter-arabic-color') return 'text-color';
	if (id === 'video-frame' || id === 'audio-visualizer') return id + '-enable';
	if (!speech) return id;
	return id === 'reciter-name-time-ranges' ? 'time-ranges' : id.replace('reciter-', 'speaker-');
}

/** @param {EffectGroup} group Catégorie. @returns {{timing: StyleName[], advanced: StyleName[]}} Contrôles secondaires. */
export function advancedEffects(group: EffectGroup): {
	timing: StyleName[];
	advanced: StyleName[];
} {
	if (group.category === 'line-background') return { timing: ['line-background-3d'], advanced: [] };
	return group.category === 'background'
		? {
				timing: ['background-timing', 'time-ranges'],
				advanced: ['background-horizontal-padding', 'background-css']
			}
		: { timing: [], advanced: [] };
}

/** @param {EffectScope} scope Sélection. @param {string} query Recherche normalisée.
 * @param {TranslationFunctions} labels Libellés. @returns {Array} Propriétés accessibles dans la bibliothèque. */
export function effectResults(scope: EffectScope, query: string, labels: TranslationFunctions) {
	if (!query) return [];
	return availableEffects(scope)
		.filter((g) => g.category !== 'word-by-word-highlight')
		.flatMap((group) => {
			const { timing, advanced } = advancedEffects(group);
			return [...new Set([...group.keys, ...timing, ...advanced])].flatMap((key) => {
				const style = property(scope, key);
				if (!style) return [];
				const name = getStyleName(key, labels);
				const text = [name, style.name, key, key.replaceAll('-', ' ')]
					.join(' ')
					.toLocaleLowerCase();
				return text.includes(query) ? [{ group, key, name }] : [];
			});
		});
}
