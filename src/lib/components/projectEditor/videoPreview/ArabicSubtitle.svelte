<script lang="ts">
	import { highlightCategory } from '$lib/editor/styles/styleNavigation';
	import {
		relativeMs,
		relativeTo,
		shiftWord,
		timelineMs,
		timelineMsToSeconds
	} from '$lib/core/time';
	import NativeTextEffects from './NativeTextEffects.svelte';
	import { getOverlayLayerZIndex } from '$lib/services/styles/OverlayLayerService';
	import { PredefinedSubtitleClip, SubtitleClip } from '$lib/classes';
	import { ClipWithTranslation } from '$lib/classes/timeline/clips/Clip.svelte';
	import {
		EMPTY_INLINE_STYLE_FLAGS,
		getInlineStyleCss,
		getInlineStyleFlagsForWordIndex,
		type TranslationInlineStyleFlags
	} from '$lib/classes/translations/Translation.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { mouseDrag } from '$lib/components/projectEditor/videoPreview/helpers/verticalDrag';
	import QPCFontProvider from '$lib/services/styles/FontProvider';
	import { untrack } from 'svelte';
	import type { SegmentationWordTimestamp } from '$lib/services/segmentation/AutoSegmentation';
	import {
		createPlainOverlaySegment,
		getVisibleArabicSegments as getVisibleArabicSegmentsUtil,
		isVisualMergeTargetMerged,
		type OverlayTextSegment
	} from '$lib/render/visualMergeOverlayUtils';
	import {
		type WordByWordHighlightState,
		getWordByWordHighlightState as computeWordByWordHighlightState,
		getWordByWordHighlightProgress as computeWordByWordHighlightProgress,
		getWordByWordLineBackgroundClass,
		getWordByWordVerseNumberOpacity,
		getWordByWordWordCss as buildWordByWordWordCss,
		interpolateCssColor
	} from './wordByWordHighlightUtils';
	import {
		getDecorativeBracketCss,
		getDecorativeBracketGlyphs
	} from '$lib/render/decorativeBrackets';
	import {
		getBackgroundHorizontalPaddingCss,
		getExportCaptureLayoutCss
	} from './helpers/overlayCss';
	import { resolveStyleVisibilityOpacity } from '$lib/services/styles/StyleVisualResolver';
	import SubtitleResizeHandles from './SubtitleResizeHandles.svelte';
	import SubtitleStyleContextMenu from './SubtitleStyleContextMenu.svelte';

	/**
	 * Propriétés reçues du composant parent VideoOverlay.
	 * Tout le reste (subtitle courant, styles, etc.) est dérivé
	 * directement depuis `globalState`.
	 */
	interface ArabicSubtitleProps {
		/** Opacité calculée du sous-titre arabe au temps courant. */
		subtitleOpacity: number;
		/** CSS complet généré pour la cible arabe (hors background/border). */
		css: string;
		/** CSS runtime calculé par la preview (font-size et offset non persistés). */
		runtimeLayoutCss: string;
		/** Classes Tailwind générées pour la cible arabe. */
		tailwind: string;
		/** Classes CSS d'aide visuelle (ex: surbrillance de la zone éditée). */
		helperStyles: string;
		/** Indique si on est en mode capture d'export. */
	}

	let { subtitleOpacity, css, runtimeLayoutCss, tailwind, helperStyles }: ArabicSubtitleProps =
		$props();
	let styleContextMenu: SubtitleStyleContextMenu | undefined = $state();

	// =========================================================================
	// Dérivations réactives depuis globalState
	// =========================================================================

	/** Position actuelle du curseur sur la timeline. */
	let getTimelineSettings = $derived(() => {
		return globalState.currentProject!.projectEditorState.timeline;
	});

	/** Sous-titre actuellement affiché. */
	let currentSubtitle = $derived(() => {
		const _ = getTimelineSettings().cursorPosition;
		const _refresh = getTimelineSettings().previewRefreshToken;
		return untrack(() => {
			return globalState.getSubtitleTrack.getCurrentSubtitleToDisplay(
				globalState.getTimelineState.cursorPosition
			);
		});
	});

	/** Groupe de fusion visuelle actif (si le sous-titre courant est fusionné). */
	let currentVisualMergeGroup = $derived(() => {
		const subtitle = currentSubtitle();
		if (!(subtitle instanceof SubtitleClip)) return null;
		return globalState.getRecitationTrack.getVisualMergeGroupForClipId(subtitle.id);
	});

	/** Durée de fondu configurée. */
	let fadeDuration = $derived(() => {
		return globalState.getStyleValue('global', 'fade-duration') as number;
	});

	/** Durée de fondu pour la preview WBW (0 en mode export pour éviter les artefacts). */
	let wbwPreviewFadeDuration = $derived(() => {
		return fadeDuration();
	});

	/** Affiche-t-on les crochets décoratifs ? */
	let showDecorativeBrackets = $derived(() => {
		return Boolean(globalState.getStyleValue('arabic', 'show-decorative-brackets'));
	});

	let verseNumberOnNewLine = $derived(() => {
		return Boolean(globalState.getStyleValue('arabic', 'verse-number-new-line'));
	});

	/** Paire de glyphes brute pour les crochets décoratifs. */
	let decorativeBracketsGlyphPair = $derived(() => {
		return String(globalState.getStyleValue('arabic', 'decorative-brackets-font-family') || 'LM');
	});

	// =========================================================================
	// Fonctions de rendu arabe
	// =========================================================================

	/**
	 * Renvoie les glyphes ouvrant/fermant des crochets décoratifs
	 * à partir de la valeur de style configurée.
	 */
	function getBracketGlyphs(): { opening: string; closing: string } {
		return getDecorativeBracketGlyphs(decorativeBracketsGlyphPair());
	}

	/**
	 * Indique si la cible `arabic` est actuellement fusionnée visuellement.
	 */
	function isArabicMerged(): boolean {
		return isVisualMergeTargetMerged(currentVisualMergeGroup(), 'arabic');
	}

	/**
	 * Retourne le clip de référence pour les styles de la cible arabe.
	 */
	function getArabicReferenceClip(): SubtitleClip | PredefinedSubtitleClip | null {
		const subtitle = currentSubtitle();
		if (!(subtitle instanceof SubtitleClip || subtitle instanceof PredefinedSubtitleClip))
			return null;
		if (isArabicMerged()) {
			return currentVisualMergeGroup()?.firstClip ?? null;
		}
		return subtitle;
	}

	// =========================================================================
	// Génération des segments de texte arabe
	// =========================================================================

	/**
	 * Retourne le CSS `font-family` propre au verset du clip lorsque le mushaf
	 * QPC1, QPC2 ou Tajweed est actif. Chaque page du mushaf a sa propre police,
	 * donc chaque clip doit forcer la sienne via un span lors d'un merge visuel.
	 *
	 * @param subtitle - Clip Quran dont on veut la police de page.
	 * @returns Chaîne CSS `font-family: ...;` ou chaîne vide.
	 */
	function getSubtitleQpcFontCss(subtitle: SubtitleClip): string {
		const mushafStyle = String(globalState.getStyleValue('arabic', 'mushaf-style') ?? '');
		const fontFamily = String(
			globalState.getVideoStyle
				.getStylesOfTarget('arabic')
				.getEffectiveValue('font-family', subtitle.id)
		);

		if (mushafStyle === 'Tajweed') {
			const tajweedFont = QPCFontProvider.getTajweedFontNameForVerse(
				subtitle.surah,
				subtitle.verse
			);
			const qpc2Fallback = QPCFontProvider.getFontNameForVerse(subtitle.surah, subtitle.verse, '2');
			return `font-family: ${tajweedFont}, ${qpc2Fallback};`;
		}

		if (fontFamily === 'QPC1') {
			const font = QPCFontProvider.getFontNameForVerse(subtitle.surah, subtitle.verse, '1');
			return `font-family: ${font};`;
		}

		if (fontFamily === 'QPC2') {
			const font = QPCFontProvider.getFontNameForVerse(subtitle.surah, subtitle.verse, '2');
			return `font-family: ${font};`;
		}

		return '';
	}

	/**
	 * Convertit un clip en segments de texte pour l'overlay vidéo.
	 *
	 * Stratégie :
	 * 1. Clip prédéfini → texte brut.
	 * 2. Clip sans styles inline → un seul segment texte (concaténé avec le suffixe si pas de police distincte).
	 * 3. Clip avec styles inline → un segment par portion stylée.
	 *
	 * @param subtitle - Le clip à convertir en segments.
	 * @param keyPrefix - Préfixe de clé pour la stabilité du rendu.
	 * @returns Les segments de texte à afficher.
	 */
	function getArabicOverlaySegments(
		subtitle: ClipWithTranslation,
		keyPrefix: string
	): OverlayTextSegment[] {
		if (subtitle instanceof PredefinedSubtitleClip) {
			return [createPlainOverlaySegment(`${keyPrefix}-arabic`, subtitle.getText())];
		}

		const displayParts = subtitle.getArabicRenderParts('preview');
		const perClipFontCss = subtitle instanceof SubtitleClip ? getSubtitleQpcFontCss(subtitle) : '';
		const suffixFontCss = displayParts.suffixFontFamily
			? `font-family: ${displayParts.suffixFontFamily}; `
			: perClipFontCss;
		const hasInlineStyles = (subtitle.arabicInlineStyleRuns?.length ?? 0) > 0;

		if (!hasInlineStyles) {
			const segments = [
				createPlainOverlaySegment(`${keyPrefix}-arabic`, displayParts.text, perClipFontCss)
			];

			if (displayParts.suffix) {
				segments.push(
					createPlainOverlaySegment(
						`${keyPrefix}-suffix`,
						verseNumberOnNewLine() ? displayParts.suffix.trimStart() : displayParts.suffix,
						suffixFontCss + 'color: var(--verse-number-color);'
					)
				);
			}
			return segments;
		}

		// Avec styles inline : un segment par portion stylée
		const baseSegments = subtitle
			.getArabicInlineStyledSegments('preview')
			.map((segment, index) => ({
				key: `${keyPrefix}-arabic-${index}`,
				text: segment.text,
				flags: segment,
				extraCss: perClipFontCss
			}));

		if (!displayParts.suffix) return baseSegments;

		return [
			...baseSegments,
			createPlainOverlaySegment(
				`${keyPrefix}-suffix`,
				verseNumberOnNewLine() ? displayParts.suffix.trimStart() : displayParts.suffix,
				suffixFontCss + 'color: var(--verse-number-color);'
			)
		];
	}

	/**
	 * Retourne les segments arabes visibles en tenant compte de la fusion visuelle.
	 */
	function getVisibleArabicSegments(): OverlayTextSegment[] {
		const subtitle = currentSubtitle();
		return getVisibleArabicSegmentsUtil(
			subtitle instanceof ClipWithTranslation ? subtitle : null,
			currentVisualMergeGroup(),
			getArabicOverlaySegments
		);
	}

	// =========================================================================
	// Rendu Word-By-Word (WBW)
	// =========================================================================

	/** Structure de données pour le rendu WBW arabe. */
	type ArabicWordByWordRenderData = {
		words: Array<{
			text: string;
			timings: SegmentationWordTimestamp[];
			flags: TranslationInlineStyleFlags;
		}>;
		groups: Array<{
			words: Array<{
				text: string;
				timings: SegmentationWordTimestamp[];
				flags: TranslationInlineStyleFlags;
			}>;
			startWordIndex: number;
			suffix: string;
			suffixFontFamily: string | null;
			extraCss: string;
		}>;
		clipStartTimeS: number;
	};

	/**
	 * Compte le nombre de mots qui se chevauchent entre la fin
	 * d'un groupe et le début du groupe suivant.
	 *
	 * @param previousWords - Liste des mots du groupe précédent.
	 * @param currentWords - Liste des mots du groupe courant.
	 * @returns Nombre de mots en chevauchement.
	 */
	function countWordOverlap(previousWords: string[], currentWords: string[]): number {
		const maxOverlap = Math.min(previousWords.length, currentWords.length);
		for (let overlap = maxOverlap; overlap > 0; overlap--) {
			const previousTail = previousWords.slice(previousWords.length - overlap);
			const currentHead = currentWords.slice(0, overlap);
			if (previousTail.every((word, index) => word === currentHead[index])) {
				return overlap;
			}
		}
		return 0;
	}

	/**
	 * Sélectionne le timing à utiliser pour un mot dans le clip courant.
	 *
	 * Priorités :
	 * 1. Timing déjà commencé correspondant au clipId courant.
	 * 2. Timing actif (curseur dans [start, end]).
	 * 3. Dernier timing passé.
	 * 4. Timing futur du clip courant, puis premier timing disponible.
	 *
	 * @param timings - Timings disponibles pour ce mot.
	 * @param cursorTimeS - Position du curseur en secondes dans le groupe fusionné.
	 * @param currentClipId - ID du clip courant (pour le matching prioritaire).
	 * @returns Le timing sélectionné, ou `null` si aucun.
	 */
	function selectWordTimingForCurrentClip(
		timings: SegmentationWordTimestamp[],
		cursorTimeS: number,
		currentClipId: number | null
	): SegmentationWordTimestamp | null {
		const validTimings = timings.filter(
			(timing): timing is SegmentationWordTimestamp => timing !== undefined && timing !== null
		);
		if (validTimings.length === 0) return null;

		const currentClipTiming =
			currentClipId === null
				? undefined
				: validTimings.find(
						(timing) =>
							(timing as SegmentationWordTimestamp & { clipId?: number }).clipId === currentClipId
					);
		if (currentClipTiming && currentClipTiming.start <= cursorTimeS) return currentClipTiming;

		// Priorité 2 : timing actif
		const activeTiming = validTimings.find(
			(word) => cursorTimeS >= word.start && cursorTimeS <= word.end
		);
		if (activeTiming) return activeTiming;

		// Priorité 3 : dernier timing passé
		const pastTimings = validTimings.filter((word) => word.start <= cursorTimeS);
		if (pastTimings.length > 0) {
			return pastTimings[pastTimings.length - 1];
		}

		// Priorité 4 : timing futur du clip courant, puis premier timing
		return currentClipTiming ?? validTimings[0];
	}

	/**
	 * Fusionne deux jeux de flags inline en donnant priorite au second.
	 * @param {TranslationInlineStyleFlags} base Flags deja presents.
	 * @param {TranslationInlineStyleFlags} override Flags a appliquer en priorite.
	 * @returns {TranslationInlineStyleFlags} Resultat fusionne.
	 */
	function mergeInlineStyleFlags(
		base: TranslationInlineStyleFlags,
		override: TranslationInlineStyleFlags
	): TranslationInlineStyleFlags {
		return {
			bold: Boolean(base.bold || override.bold),
			italic: Boolean(base.italic || override.italic),
			underline: Boolean(base.underline || override.underline),
			lineBreak: Boolean(base.lineBreak || override.lineBreak),
			color: override.color ?? base.color ?? null
		};
	}

	/**
	 * Construit les données de rendu WBW pour le sous-titre arabe courant.
	 *
	 * Gère la fusion visuelle : si le texte arabe est fusionné, on agrège
	 * les mots de tous les clips du groupe en supprimant les chevauchements.
	 *
	 * @returns Les données de rendu WBW, ou `null` si les données d'alignement
	 *          sont absentes ou si le rendu WBW n'est pas applicable.
	 */
	function buildArabicWordByWordRenderData(): ArabicWordByWordRenderData | null {
		const subtitle = currentSubtitle();
		if (!(subtitle instanceof SubtitleClip)) return null;

		const mergedGroup = currentVisualMergeGroup();
		const sourceClips = mergedGroup && isArabicMerged() ? mergedGroup.clips : [subtitle];

		const shouldUseMergedSource =
			mergedGroup &&
			isArabicMerged() &&
			mergedGroup.clips.every((clip) => (clip.alignmentMetadata?.words.length ?? 0) > 0);

		// Vérifie si le rendu WBW est possible
		if (mergedGroup && isArabicMerged() && !shouldUseMergedSource) return null;
		if (!shouldUseMergedSource && (subtitle.alignmentMetadata?.words.length ?? 0) === 0) {
			return null;
		}

		const clipStartTimeS = shouldUseMergedSource
			? timelineMsToSeconds(mergedGroup!.startTime)
			: (subtitle.alignmentMetadata?.timeFrom ?? 0);

		const words: ArabicWordByWordRenderData['words'] = [];
		const groups: ArabicWordByWordRenderData['groups'] = [];
		let totalWordCount = 0;
		let visibleWordTexts: string[] = [];

		for (const sourceClip of sourceClips) {
			const displayParts = sourceClip.getArabicRenderParts('preview');
			const visibleWords = displayParts.words ?? displayParts.text.split(/\s+/).filter(Boolean);
			const sourceWordIndexes = displayParts.sourceWordIndexes;
			const alignmentWords = sourceClip.alignmentMetadata?.words ?? [];
			const dedupedAlignmentWords = alignmentWords.filter(
				(word, index, words) =>
					!word.location ||
					words.findIndex((candidate) => candidate.location === word.location) === index
			);
			const clipOffset = shouldUseMergedSource
				? relativeTo(timelineMs(sourceClip.startTime), timelineMs(mergedGroup!.startTime))
				: relativeMs(0);
			const sourceWordCount = sourceClip.text.split(/\s+/).filter(Boolean).length;
			const inlineWordOffset = Math.max(0, sourceWordCount - visibleWords.length);

			if (visibleWords.length === 0) {
				continue;
			}

			let timingCandidates: Array<SegmentationWordTimestamp & { clipId: number }>;
			if (sourceWordIndexes) {
				if (
					sourceWordIndexes.length !== visibleWords.length ||
					sourceWordIndexes.some((indexes) => indexes.length === 0)
				) {
					return null;
				}
				const mappedTimings = sourceWordIndexes.map((indexes) => {
					const sourceTimings = indexes
						.map(
							(sourceWordIndex) =>
								dedupedAlignmentWords.find(
									(word) =>
										word.location ===
										`${sourceClip.surah}:${sourceClip.verse}:${sourceWordIndex + 1}`
								) ?? dedupedAlignmentWords[sourceWordIndex - sourceClip.startWordIndex]
						)
						.filter((word): word is SegmentationWordTimestamp => Boolean(word));
					if (sourceTimings.length === 0) return null;
					return {
						...sourceTimings[0],
						start: shiftWord(Math.min(...sourceTimings.map((word) => word.start)), clipOffset),
						end: shiftWord(Math.max(...sourceTimings.map((word) => word.end)), clipOffset),
						clipId: sourceClip.id
					};
				});
				if (mappedTimings.some((word) => word === null)) return null;
				timingCandidates = mappedTimings as Array<SegmentationWordTimestamp & { clipId: number }>;
			} else {
				const visibleWordCount = Math.min(visibleWords.length, dedupedAlignmentWords.length);
				const visibleAlignmentWords =
					visibleWordCount > 0
						? dedupedAlignmentWords.slice(dedupedAlignmentWords.length - visibleWordCount)
						: dedupedAlignmentWords.slice();
				timingCandidates = visibleAlignmentWords.map(
					(word) =>
						({
							...word,
							start: shiftWord(word.start, clipOffset),
							end: shiftWord(word.end, clipOffset),
							clipId: sourceClip.id
						}) as SegmentationWordTimestamp & { clipId: number }
				);
			}

			const inlineFlags = visibleWords.map((_, index) =>
				sourceWordIndexes
					? sourceWordIndexes[index].reduce(
							(flags, sourceWordIndex) =>
								mergeInlineStyleFlags(
									flags,
									getInlineStyleFlagsForWordIndex(
										sourceClip.arabicInlineStyleRuns,
										sourceWordIndex - sourceClip.startWordIndex
									)
								),
							getInlineStyleFlagsForWordIndex([], 0)
						)
					: getInlineStyleFlagsForWordIndex(
							sourceClip.arabicInlineStyleRuns,
							inlineWordOffset + index
						)
			);

			const overlapCount = countWordOverlap(visibleWordTexts, visibleWords);
			const clampedOverlapCount = Math.min(overlapCount, timingCandidates.length);

			// Ajoute les timings aux mots qui se chevauchent
			for (let i = 0; i < clampedOverlapCount; i++) {
				const wordEntry = words[words.length - clampedOverlapCount + i];
				if (!wordEntry) continue;
				wordEntry.timings.push(timingCandidates[i]);
				wordEntry.flags = mergeInlineStyleFlags(wordEntry.flags, inlineFlags[i]);
			}

			const groupWords: ArabicWordByWordRenderData['groups'][number]['words'] = [];
			for (let i = clampedOverlapCount; i < visibleWords.length; i++) {
				const wordEntry = {
					text: visibleWords[i],
					timings: [timingCandidates[i]],
					flags: inlineFlags[i]
				};
				words.push(wordEntry);
				groupWords.push(wordEntry);
			}

			const group = {
				words: groupWords,
				startWordIndex: totalWordCount,
				suffix: displayParts.suffix,
				suffixFontFamily: displayParts.suffixFontFamily,
				extraCss: getSubtitleQpcFontCss(sourceClip)
			};

			if (groupWords.length > 0) {
				groups.push(group);
				totalWordCount += groupWords.length;
			}
			visibleWordTexts = words.map((word) => word.text);
		}

		if (groups.length === 0) return null;

		return {
			words,
			groups,
			clipStartTimeS
		};
	}

	/** État du highlight WBW courant. */
	let currentArabicWordByWordState = $derived(() => {
		const subtitle = currentSubtitle();
		const clip = subtitle instanceof SubtitleClip ? subtitle : null;
		const arabicStyles = globalState.getVideoStyle.getStylesOfTarget('arabic');
		const renderData = buildArabicWordByWordRenderData();
		const styleReferenceClip = getArabicReferenceClip();
		const currentClipId = clip?.id ?? null;

		return computeWordByWordHighlightState({
			subtitle: clip,
			isArabicMerged: isArabicMerged(),
			mushafStyle: String(globalState.getStyleValue('arabic', 'mushaf-style') ?? 'Uthmani'),
			cursorTimeS: timelineMsToSeconds(getTimelineSettings().cursorPosition),
			// Si un groupe fusionné est actif, et que un subtitle dans ce groupe ne possède
			// pas de timing wbw, alors on enlève le rendu WBW pour tous les mots
			words:
				renderData?.words
					.map(
						(word) =>
							selectWordTimingForCurrentClip(
								word.timings,
								timelineMsToSeconds(getTimelineSettings().cursorPosition) -
									(renderData?.clipStartTimeS ?? 0),
								currentClipId
							) ?? word.timings[0]
					)
					.filter((word): word is SegmentationWordTimestamp => word !== null) ?? [],
			clipStartTimeS: renderData?.clipStartTimeS,
			baseOpacity: subtitleOpacity,
			getStyleValue: (styleId) =>
				styleReferenceClip
					? arabicStyles.getEffectiveValue(styleId as never, styleReferenceClip.id)
					: false
		});
	});

	/** Groupes de mots visibles quand le WBW est actif. */
	let currentArabicPreviewGroups = $derived(() => {
		const renderData = buildArabicWordByWordRenderData();
		if (!renderData || !currentArabicWordByWordState().enabled) return [];
		const state = currentArabicWordByWordState();
		if (!state.showCurrentWordOnly) return renderData.groups;
		if (state.activeWordIndex < 0 || state.activeWordIndex >= renderData.words.length) return [];

		return renderData.groups.flatMap((group) => {
			const localIndex = state.activeWordIndex - group.startWordIndex;
			const word = group.words[localIndex];
			if (!word) return [];

			return [
				{
					...group,
					words: [word],
					startWordIndex: state.activeWordIndex,
					suffix: localIndex === group.words.length - 1 ? group.suffix : ''
				}
			];
		});
	});

	// =========================================================================
	// Style inline (gras, italique, souligné, couleur) pour les segments
	// =========================================================================

	/**
	 * Fusionne le CSS WBW avec le CSS inline d'un mot, en laissant l'inline prioritaire.
	 * @param {number} wordIndex Index du mot dans le flux WBW courant.
	 * @param {WordByWordHighlightState} state État WBW courant.
	 * @param {number} highlightProgress Progression du highlight.
	 * @param {TranslationInlineStyleFlags} flags Flags inline du mot.
	 * @returns {string} CSS inline final.
	 */
	function getCombinedWordByWordCss(
		wordIndex: number,
		state: WordByWordHighlightState,
		highlightProgress: number,
		flags: TranslationInlineStyleFlags
	): string {
		const wbwCss = buildWordByWordWordCss(
			wordIndex,
			state,
			highlightProgress,
			wbwPreviewFadeDuration()
		);
		const inlineCss = getRevealedInlineStyleCss(wordIndex, state, highlightProgress, flags);
		return `${wbwCss} ${inlineCss}`.trim();
	}

	/**
	 * Retourne la progression de révélation du style inline d'un mot.
	 *
	 * @param {number} wordIndex Index du mot dans le flux WBW courant.
	 * @param {WordByWordHighlightState} state État WBW courant.
	 * @param {number} highlightProgress Progression WBW du mot courant.
	 * @returns {number} Progression normalisée entre 0 et 1.
	 */
	function getInlineStyleRevealProgress(
		wordIndex: number,
		state: WordByWordHighlightState,
		highlightProgress: number
	): number {
		if (!state.revealSpecificWordStyle) return 1;
		if (!state.keepSpecificWordStyleAfterReveal) {
			return wordIndex === state.activeWordIndex || wordIndex === state.activeWordIndex - 1
				? highlightProgress
				: 0;
		}
		if (state.activeWordIndex >= state.words.length || wordIndex < state.activeWordIndex) return 1;
		if (wordIndex > state.activeWordIndex) return 0;
		return highlightProgress;
	}

	/**
	 * Retourne le CSS inline visible, avec fondu pour la couleur custom.
	 *
	 * @param {number} wordIndex Index du mot dans le flux WBW courant.
	 * @param {WordByWordHighlightState} state État WBW courant.
	 * @param {number} highlightProgress Progression WBW du mot courant.
	 * @param {TranslationInlineStyleFlags} flags Flags inline persistés.
	 * @returns {string} CSS inline visible à cet instant.
	 */
	function getRevealedInlineStyleCss(
		wordIndex: number,
		state: WordByWordHighlightState,
		highlightProgress: number,
		flags: TranslationInlineStyleFlags
	): string {
		const revealProgress = getInlineStyleRevealProgress(wordIndex, state, highlightProgress);
		if (revealProgress <= 0) return getInlineStyleCss(EMPTY_INLINE_STYLE_FLAGS);
		if (!state.revealSpecificWordStyle || revealProgress >= 1 || !flags.color) {
			return getInlineStyleCss(flags);
		}

		return `${getInlineStyleCss({ ...flags, color: null })} color: ${interpolateCssColor(
			state.baseColor,
			flags.color,
			revealProgress
		)};`.trim();
	}

	// =========================================================================
	// Props dérivées pour le template
	// =========================================================================

	let arabicReferenceClip = $derived(() => getArabicReferenceClip());

	let arabicSegments = $derived(() => getVisibleArabicSegments());

	let wbwState = $derived(() => currentArabicWordByWordState());

	let bracketGlyphs = $derived(() => getBracketGlyphs());

	let isArabicSubtitleVisible = $derived(() => {
		const referenceClip = arabicReferenceClip();
		const styles = globalState.getVideoStyle.getStylesOfTarget('arabic');
		return resolveStyleVisibilityOpacity(styles, 'show-subtitles', referenceClip?.id) > 0;
	});

	let shouldForceRtlJustify = $derived(() => {
		const subtitle = currentSubtitle();
		if (!(subtitle instanceof SubtitleClip)) return false;

		const referenceClip = arabicReferenceClip();
		const styles = globalState.getVideoStyle.getStylesOfTarget('arabic');
		return (
			String(styles.getEffectiveValue('horizontal-text-alignment', referenceClip?.id)) === 'justify'
		);
	});

	/** CSS de capture qui garde le `display: block` attendu par modern-screenshot. */
	let exportCaptureLayoutCss = $derived(() => {
		if (!isArabicSubtitleVisible()) return '';

		const referenceClip = arabicReferenceClip();
		const styles = globalState.getVideoStyle.getStylesOfTarget('arabic');
		const verticalAlignment = String(
			styles.getEffectiveValue('vertical-text-alignment', referenceClip?.id)
		);

		return getExportCaptureLayoutCss(verticalAlignment);
	});

	/** Padding horizontal pour le fond du sous-titre arabe. */
	let backgroundHorizontalPaddingCss = $derived(() => {
		const referenceClip = arabicReferenceClip();
		const styles = globalState.getVideoStyle.getStylesOfTarget('arabic');
		const isBackgroundEnabled = Boolean(
			styles.getEffectiveValue('background-enable', referenceClip?.id)
		);
		const padding = Number(
			styles.getEffectiveValue('background-horizontal-padding', referenceClip?.id)
		);
		return getBackgroundHorizontalPaddingCss(isBackgroundEnabled, padding);
	});
</script>

{#if currentSubtitle()}
	<!-- Le display: block est appliqué partout pour garder la preview normale alignée avec la preview d'export. Sans cela, modern-screenshot peut décaler le dernier mot/numéro de verset. -->
	<p
		ondblclick={() => {
			highlightCategory(globalState.currentProject!, 'arabic', 'general');
			const subtitle = currentSubtitle();
			if (subtitle) globalState.openQuickTimelineEditor(subtitle.id, 'subtitle');
		}}
		oncontextmenu={(event) => void styleContextMenu?.show(event)}
		use:mouseDrag={{
			project: globalState.currentProject!,
			target: 'arabic',
			verticalStyleId: 'vertical-position',
			horizontalStyleId: 'horizontal-position'
		}}
		dir={showDecorativeBrackets() || shouldForceRtlJustify() ? 'rtl' : undefined}
		data-overlay-layer="arabic"
		style:z-index={getOverlayLayerZIndex('arabic', globalState.overlayOrder)}
		class={'arabic absolute subtitle select-none z-10 ' + tailwind + helperStyles}
		style="opacity: {wbwState().enabled
			? 1
			: subtitleOpacity}; {css}; {runtimeLayoutCss}; {backgroundHorizontalPaddingCss} white-space: pre-line; {exportCaptureLayoutCss()}"
	>
		<SubtitleResizeHandles target="arabic" />
		<SubtitleStyleContextMenu bind:this={styleContextMenu} target="arabic" />
		<NativeTextEffects {css}>
			{#if currentSubtitle() instanceof SubtitleClip || currentSubtitle() instanceof PredefinedSubtitleClip}
				{@const subtitle = currentSubtitle()}
				{@const segments = arabicSegments()}
				{@const groups = currentArabicPreviewGroups()}
				{@const state = wbwState()}
				{@const glyphs = bracketGlyphs()}
				{@const showBrackets = showDecorativeBrackets()}

				{#if showBrackets && ((state.enabled && groups.length > 0) || segments.some((segment) => segment.text.trim().length > 0))}
					{@const bracketCss = getDecorativeBracketCss()}
					<span style={bracketCss}>{glyphs.closing}</span>

					{#if state.enabled && subtitle instanceof SubtitleClip}
						<!-- Rendu WBW avec crochets décoratifs -->
						<span class="arabic-wbw-flow line-background" dir="rtl" style="unicode-bidi: isolate;">
							{#each groups as group, groupIndex (`${subtitle.id}-wbw-group-${group.startWordIndex}-${groupIndex}`)}
								<span
									class="arabic-wbw-group"
									dir="rtl"
									style="unicode-bidi: isolate; {group.extraCss}"
								>
									{#each group.words as wordEntry, i (`${subtitle.id}-wbw-preview-${group.startWordIndex + i}-${wordEntry.text}`)}
										{@const wordIndex = group.startWordIndex + i}
										{@const highlightProgress = computeWordByWordHighlightProgress(
											wordIndex,
											state,
											wbwPreviewFadeDuration()
										)}
										<span
											class={getWordByWordLineBackgroundClass(
												wordIndex,
												state,
												highlightProgress,
												wbwPreviewFadeDuration()
											)}
											style={getCombinedWordByWordCss(
												wordIndex,
												state,
												highlightProgress,
												wordEntry.flags
											)}
										>
											<span class="wbw-line-background-text">
												{wordEntry.text}
											</span>
										</span>
										{i < group.words.length - 1 && !wordEntry.flags.lineBreak ? ' ' : ''}
										{#if wordEntry.flags.lineBreak}
											<br />
										{/if}
									{/each}
									{#if group.suffix}
										{#if verseNumberOnNewLine()}<br />{/if}
										{@const lastWordIndex = group.startWordIndex + group.words.length - 1}
										{@const lastWordProgress = computeWordByWordHighlightProgress(
											lastWordIndex,
											state,
											wbwPreviewFadeDuration()
										)}
										{@const suffixOpacity = getWordByWordVerseNumberOpacity(
											lastWordIndex,
											state,
											lastWordProgress,
											wbwPreviewFadeDuration()
										)}
										{@const lastWordWbwCss = buildWordByWordWordCss(
											lastWordIndex,
											state,
											lastWordProgress,
											wbwPreviewFadeDuration(),
											state.verseNumberColor
										)}
										<span
											class="wbw-line-background-text"
											style={(group.suffixFontFamily
												? `font-family: ${group.suffixFontFamily}; `
												: '') +
												`color: var(--verse-number-color); ` +
												lastWordWbwCss +
												` opacity: ${suffixOpacity};`}
										>
											{verseNumberOnNewLine() ? group.suffix.trimStart() : group.suffix}
										</span>
									{/if}
								</span>
								{#if groupIndex < groups.length - 1}
									{' '}
								{/if}
							{/each}
						</span>
					{:else}
						<!-- Rendu standard avec crochets décoratifs -->
						{@render overlaySegmentsContent(segments)}
					{/if}

					<span style={bracketCss}>{glyphs.opening}</span>
				{:else if state.enabled && subtitle instanceof SubtitleClip}
					<!-- Rendu WBW sans crochets décoratifs -->
					<span class="arabic-wbw-flow line-background" dir="rtl" style="unicode-bidi: isolate;">
						{#each groups as group, groupIndex (`${subtitle.id}-wbw-group-${group.startWordIndex}-${groupIndex}`)}
							<span
								class="arabic-wbw-group"
								dir="rtl"
								style="unicode-bidi: isolate; {group.extraCss}"
							>
								{#each group.words as wordEntry, i (`${subtitle.id}-wbw-preview-${group.startWordIndex + i}-${wordEntry.text}`)}
									{@const wordIndex = group.startWordIndex + i}
									{@const highlightProgress = computeWordByWordHighlightProgress(
										wordIndex,
										state,
										wbwPreviewFadeDuration()
									)}
									<span
										class={getWordByWordLineBackgroundClass(
											wordIndex,
											state,
											highlightProgress,
											wbwPreviewFadeDuration()
										)}
										style={getCombinedWordByWordCss(
											wordIndex,
											state,
											highlightProgress,
											wordEntry.flags
										)}
									>
										<span class="wbw-line-background-text">
											{wordEntry.text}
										</span>
									</span>
									{i < group.words.length - 1 && !wordEntry.flags.lineBreak ? ' ' : ''}
									{#if wordEntry.flags.lineBreak}
										<br />
									{/if}
								{/each}
								{#if group.suffix}
									{#if verseNumberOnNewLine()}<br />{/if}
									{@const lastWordIndex = group.startWordIndex + group.words.length - 1}
									{@const lastWordProgress = computeWordByWordHighlightProgress(
										lastWordIndex,
										state,
										wbwPreviewFadeDuration()
									)}
									{@const suffixOpacity = getWordByWordVerseNumberOpacity(
										lastWordIndex,
										state,
										lastWordProgress,
										wbwPreviewFadeDuration()
									)}
									{@const lastWordWbwCss = buildWordByWordWordCss(
										lastWordIndex,
										state,
										lastWordProgress,
										wbwPreviewFadeDuration(),
										state.verseNumberColor
									)}
									<span
										class="wbw-line-background-text"
										style={(group.suffixFontFamily
											? `font-family: ${group.suffixFontFamily}; `
											: '') +
											`color: var(--verse-number-color); ` +
											lastWordWbwCss +
											` opacity: ${suffixOpacity};`}
									>
										{verseNumberOnNewLine() ? group.suffix.trimStart() : group.suffix}
									</span>
								{/if}
							</span>
							{#if groupIndex < groups.length - 1}
								{' '}
							{/if}
						{/each}
					</span>
				{:else}
					<!-- Fallback standard : rendu arabe sans WBW -->
					{@render overlaySegmentsContent(segments)}
				{/if}
			{/if}
		</NativeTextEffects>
	</p>
{/if}

{#snippet overlaySegmentsContent(segments: OverlayTextSegment[])}
	<span class="translation-inline-flow line-background">
		{#each segments as segment (segment.key)}
			{#if verseNumberOnNewLine() && segment.key.endsWith('-suffix')}<br />{/if}
			{@const segmentStyle = `${getInlineStyleCss(segment.flags)} ${segment.extraCss ?? ''}`.trim()}
			{#if segmentStyle}
				<span style={segmentStyle}>{segment.text}</span>
			{:else}
				{segment.text}
			{/if}
			{#if segment.flags.lineBreak}
				<br />
			{/if}
		{/each}
	</span>
{/snippet}
