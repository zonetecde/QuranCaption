import { animationList, parseAnimation } from '$lib/classes/styles/definitions/animations';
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
import { globalState } from '$lib/runes/globalState.svelte';
import { isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { ClipWithTranslation, type Clip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechTranslation, VerseTranslation } from '$lib/classes/translations/Translation.svelte';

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

/** @param {EffectScope} [scope] For animations, require timings on each affected subtitle.
 * @returns {'arabic'|'translation'|null} Missing timing source for this target. */
export function getWordByWordHintTarget(scope?: EffectScope): 'arabic' | 'translation' | null {
	if (scope) {
		if (!scope.styles) return null;
		const track = scope.project.content.timeline.getSubtitleTrack();
		const selected = scope.clips.length ? new Set(scope.clips) : undefined;
		const affected = track.clips.filter(
			(c) => (!selected || selected.has(c.id)) && isTimedSubtitle(c)
		);
		if (
			!affected.length ||
			affected.some(
				(c) =>
					isTimedSubtitle(c) && (c.needsWbwTimestampReview || !c.alignmentMetadata?.words.length)
			)
		)
			return 'arabic';
		if (scope.layer !== 'arabic' && !affected.every((c) => hasMapping(c, scope.layer)))
			return 'translation';
		return null;
	}
	const target = globalState.getStylesState.currentSelection;
	if (target === 'arabic' && !globalState.getSubtitleTrack.hasWordByWordTimestamps())
		return 'arabic';
	if (
		target === 'translation' &&
		!globalState.getSubtitleTrack.clips.some((c) =>
			hasMapping(c, globalState.getStylesState.currentSelectionTranslation)
		)
	) {
		return 'translation';
	}
	return null;
}

/** @param {Clip} clip Source clip. @param {string} target Translation edition.
 * @returns {boolean} Whether a word range is mapped for this edition. */
function hasMapping(clip: Clip, target: string): boolean {
	if (!(clip instanceof ClipWithTranslation)) return false;
	const translation = clip.translations?.[target];
	if (translation instanceof SpeechTranslation)
		return Object.values(translation.parts).some((part) => part.wbwRanges?.length);
	return translation instanceof VerseTranslation && translation.wbwRanges.length > 0;
}

/**
 * Évalue les prérequis du contrôle sur toutes les cibles de la sélection.
 * @param {string} target Cible des styles.
 * @param {string} category Catégorie affichée.
 * @param {string} id Identifiant du contrôle.
 * @param {(key:string)=>unknown[]} values Valeurs effectives des clips sélectionnés.
 * @param {boolean} missingWordTimings Le mode mot à mot manque de données.
 * @returns {boolean} Vrai si le contrôle doit être masqué ou désactivé.
 */
export function isStyleInactive(
	target: string,
	category: string,
	id: string,
	values: (key: string) => unknown[],
	missingWordTimings: boolean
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
			'verse-number-color',
			'verse-number-new-line',
			'verse-number-format',
			'verse-number-position',
			'verse-number-numeral-system'
		].includes(id) &&
		!isFeatureEnabled('show-verse-number')
	)
		return true;

	if (category === 'general' && id === 'spacing') return !isFeatureEnabled('anti-collision');

	if (category === 'video-frame')
		return id !== 'video-frame-enable' && !isFeatureEnabled('video-frame-enable');
	if (category === 'overlay') {
		if (id !== 'overlay-enable' && !isFeatureEnabled('overlay-enable')) return true;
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
			['surah-calligraphy-style', 'surah-size'].includes(id) &&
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
		if (id === 'reciter-size' && !isFeatureEnabled('reciter-show-arabic')) return true;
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
		if (['time-ranges'].includes(id) && isFeatureEnabled('always-show')) return true;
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

	if (category === 'word-by-word-highlight') {
		if (id === 'wbw-enable') return false;
		if (missingWordTimings || !isFeatureEnabled('wbw-enable')) return true;
		if (id === 'wbw-color' || id === 'wbw-underline-thickness') {
			const variants = id === 'wbw-color' ? [0, 1, 2, 3, 7] : [2];
			if (
				values('animation-11').some((value) => {
					const animation = parseAnimation(value);
					return animationList(animation).some(
						(item) => item.enabled !== false && variants.includes(item.variant)
					);
				})
			)
				return false;
		}

		if (
			isFeatureEnabled('wbw-show-current-word-only') &&
			![
				'wbw-show-current-word-only',
				'wbw-current-word-custom-css',
				'enable-wbw-current-word-opacity',
				'wbw-current-word-opacity',
				'enable-wbw-line-background',
				'wbw-line-background-color',
				'wbw-line-background-position',
				'wbw-line-background-height',
				'wbw-line-background-padding'
			].includes(id)
		)
			return true;

		if (id === 'wbw-current-word-opacity') {
			return !isFeatureEnabled('enable-wbw-current-word-opacity');
		}
		if (id === 'wbw-color') {
			return !isFeatureEnabled('enable-wbw-highlight') && !isFeatureEnabled('enable-wbw-underline');
		}
		if (id === 'wbw-persist-color') {
			return ![
				'enable-wbw-highlight',
				'enable-wbw-underline',
				'enable-wbw-glow',
				'enable-wbw-background',
				'enable-wbw-line-background',
				'enable-wbw-current-word-opacity'
			].some((styleId) => isFeatureEnabled(styleId));
		}
		if (id === 'wbw-bg-color') return !isFeatureEnabled('enable-wbw-background');
		if (
			[
				'wbw-line-background-color',
				'wbw-line-background-position',
				'wbw-line-background-height',
				'wbw-line-background-padding'
			].includes(id)
		) {
			return !isFeatureEnabled('enable-wbw-line-background');
		}
		if (id === 'wbw-underline-thickness') {
			return !isFeatureEnabled('enable-wbw-underline');
		}
		if (['wbw-glow-color', 'wbw-glow-blur'].includes(id)) {
			return !isFeatureEnabled('enable-wbw-glow');
		}
		if (id === 'wbw-always-show-verse-number') {
			return !isFeatureEnabled('wbw-reveal-on-recitation');
		}
		if (id === 'wbw-keep-specific-word-style') {
			return !isFeatureEnabled('wbw-reveal-specific-word-style');
		}
	}

	return false;
}

/**
 * Affiche le vocabulaire du discours pour les contrôles du calque de nom partagé.
 * @param {string} id Identifiant du contrôle ou de la catégorie.
 * @param {boolean} speech Indique que le projet est un discours.
 * @returns {string} Clé du catalogue de langue.
 */
export function styleLabelId(id: string, speech: boolean): string {
	if (id === 'video-frame') return 'video-frame-enable';
	if (!speech) return id;
	return id === 'reciter-name-time-ranges' ? 'time-ranges' : id.replace('reciter-', 'speaker-');
}

/** @param {EffectGroup} group Catégorie. @returns {StyleName[]} Contrôles secondaires. */
export function advancedEffects(group: EffectGroup): StyleName[] {
	if (group.category === 'background')
		return ['background-horizontal-padding', 'always-show', 'time-ranges', 'background-css'];
	if (group.category === 'word-by-word-highlight')
		return [
			'wbw-reveal-specific-word-style',
			'wbw-keep-specific-word-style',
			'wbw-current-word-custom-css'
		];
	return [];
}

/** @param {string} layer Cible. @param {string} key Propriété. @returns {boolean} Disponible dans cette langue. */
export function supportsEffectKey(layer: string, key: string): boolean {
	return (
		layer === 'arabic' ||
		!['wbw-show-current-word-only', 'wbw-always-show-verse-number'].includes(key)
	);
}

/** @param {EffectScope} scope Sélection. @param {string} query Recherche normalisée.
 * @param {TranslationFunctions} labels Libellés. @returns {Array} Propriétés accessibles dans la bibliothèque. */
export function effectResults(scope: EffectScope, query: string, labels: TranslationFunctions) {
	if (!query) return [];
	return availableEffects(scope).flatMap((group) =>
		[...new Set([...group.keys, ...advancedEffects(group)])].flatMap((key) => {
			if (!supportsEffectKey(scope.layer, key)) return [];
			const style = property(scope, key);
			if (!style) return [];
			const name = getStyleName(key, labels);
			const text = [name, style.name, key, key.replaceAll('-', ' ')].join(' ').toLocaleLowerCase();
			return text.includes(query) ? [{ group, key, name }] : [];
		})
	);
}
