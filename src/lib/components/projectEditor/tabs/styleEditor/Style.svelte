<script module lang="ts">
	// Ces trois contrôles modifient la même police. Le dernier choix de l’éditeur prévaut.
	let lastFontChoice = 0;
</script>

<script lang="ts">
	import { customTextClip, resetTextOverride } from '$lib/editor/styles/textTrackStyles';
	import StyleInfo from './StyleInfo.svelte';
	import { combinePreviews, effectPreview, previewFontFamily } from './effectPreview.svelte';
	import { VideoStyle, type Style, type StyleName } from '$lib/classes/styles';
	import {
		applySubtitleCreationLayout,
		VideoStyleFactory
	} from '$lib/classes/styles/VideoStyleFactory';
	import { effectGroups, stylePeers } from '$lib/editor/styles/styleEffects';

	import {
		isSubtitleLayer,
		textClipIds,
		textSelection,
		textStyle
	} from '$lib/editor/selection/textSelection.svelte';
	import { isTextProperty } from '$lib/classes/styles/textProperties';
	import { display } from '$lib/runes/display.svelte';
	import QPCFontProvider from '$lib/services/styles/FontProvider';
	import { installResource, library } from '$lib/services/translations/translationCatalog.svelte';
	import MinimalQuranProvider from '$lib/services/quran/MinimalQuranProvider';
	import RiwayahProvider, {
		getRiwayahForFontFamily,
		isNonHafsRiwayah
	} from '$lib/services/quran/RiwayahProvider';
	import { projectTask } from '$lib/services/providers/projectTask';
	import { lineConstraint, styleLabelId } from './styleDependencies';
	import SettingLock from './SettingLock.svelte';
	import {
		activeReading,
		animationList,
		parseAnimation,
		progressiveReading
	} from '$lib/classes/styles/definitions/animations';
	import { animationName } from '$lib/editor/styles/animations';
	import { normalizeTimeMs } from '$lib/core/time';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { onDestroy, onMount, untrack } from 'svelte';
	import { slide } from 'svelte/transition';
	import { default as StyleComponent } from '$lib/components/projectEditor/tabs/styleEditor/Style.svelte';
	import toast from 'svelte-5-french-toast';
	import LL from '$lib/i18n/i18n-svelte';
	import { getStyleName, getStyleDescription } from '$lib/i18n/styleMapper';
	import { applyStyleMutation } from '$lib/services/styles/StyleMutationService';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import StyleToggle from './controls/StyleToggle.svelte';
	import AyahImageControl from './controls/AyahImageControl.svelte';
	import BracketsFontControl from './controls/BracketsFontControl.svelte';
	import BasmalaStyleControl from './controls/BasmalaStyleControl.svelte';
	import ColorControl from './controls/ColorControl.svelte';
	import DimensionControl from './controls/DimensionControl.svelte';
	import FileControl from './controls/FileControl.svelte';
	import CalligraphyControl from './controls/CalligraphyControl.svelte';
	import FontFamilyControl from './controls/FontFamilyControl.svelte';
	import NumberControl from './controls/NumberControl.svelte';
	import ReciterControl from './controls/ReciterControl.svelte';
	import SelectControl from './controls/SelectControl.svelte';
	import TextControl from './controls/TextControl.svelte';
	import { unsupportedNativeCss } from '$lib/render/nativeCss';
	import TimedRangesControl from './controls/TimedRangesControl.svelte';
	import KeyframeControls from './KeyframeControls.svelte';
	import { asDimensionValue } from './controls/utils';
	import { normalizeTimedOverlayRanges } from '$lib/services/styles/TimedOverlayRanges';
	import { editableCurves, isGlobalClipStyleId } from '$lib/classes/styles/styleRuntime';

	const NON_ANIMATABLE_STYLE_IDS = new Set([
		'video-dimension',
		'overlay-blur',
		'riwayah',
		'mushaf-style',
		'always-show',
		'background-timing',
		'show-ayah-container',
		'surah-name-always-show',
		'reciter-name-always-show'
	]);
	const NON_ANIMATABLE_STYLE_TYPES = new Set([
		'composite',
		'reciter',
		'file',
		'ayah-image',
		'time-ranges'
	]);

	/**
	 * Résout le libellé de style dans la langue active.
	 * @param {'mixedValue' | 'localOverride'} key Clé de microcopie à résoudre.
	 * @returns {string} Texte localisé.
	 */
	function getStyleUiCopy(key: 'mixedValue' | 'localOverride'): string {
		return $LL.style[key]();
	}

	let {
		style: original,
		customLayer,
		descriptionId,
		compositeId,
		target,
		disabled: disabledByParent,
		showControl = false,
		headerControl = false,
		showKeyframeControls = true,
		applyValueSimple
	}: {
		style: Style;
		customLayer?: string;
		descriptionId?: string;
		compositeId?: StyleName;
		target?: string;
		disabled: boolean;
		showControl?: boolean;
		headerControl?: boolean;
		showKeyframeControls?: boolean;
		applyValueSimple: (value: Style['value']) => void;
	} = $props();

	type StyleValue = Style['value'];
	const project = $derived(globalState.currentProject);
	const customClip = $derived(
		project && customLayer ? customTextClip(project, customLayer) : undefined
	);
	const localText = $derived(!!customClip && !!project && !!textSelection(project).localText);
	const inherited = $derived(customClip?.inheritedStyles.find((s) => s.id === original.id));
	const style = $derived(localText ? original : (inherited ?? original));

	onMount(() => {
		// Par défaut fermé
		if (!globalState.getSectionsState[style.id])
			globalState.getSectionsState[style.id] = {
				extended: false
			};
		else extended = globalState.getSectionsState[style.id].extended;
	});

	let extended = $state(false);

	/**
	 * Masque les réglages composites dont le texte ou l'effet parent est désactivé.
	 * @param {Style} subStyle Réglage composite évalué.
	 * @returns {boolean} Vrai si le réglage reste utile.
	 */
	function isCompositeControlVisible(subStyle: Style): boolean {
		if (subStyle.valueType === 'animation') return false;
		const prefix =
			style.id === 'surah-latin-text-style'
				? 'surah'
				: style.id === 'reciter-latin-text-style'
					? 'reciter'
					: undefined;
		const element = !!prefix || style.id === 'verse-number-text-style';
		const layout = isTextProperty(subStyle.id) && !(element && subStyle.id === 'opacity');
		const effect = effectGroups.some((g) => g.keys.some((k) => k === subStyle.id));
		if (!display.compact && (effect || layout)) return false;
		if (!element) return true;
		// Sur mobile, la composition et les effets restent accessibles même sans texte latin.
		if (
			prefix &&
			!effect &&
			!layout &&
			!globalState.getStyleValue('global', `${prefix}-show-latin`)
		)
			return false;
		const styles = style.value as Style[];
		if (['text-outline', 'text-outline-color'].includes(subStyle.id))
			return Boolean(
				styles.find((item) => item.id === 'outline-enable')?.getValueAt(getKeyframeCursorTime())
			);
		if (['text-glow-color', 'text-glow-blur'].includes(subStyle.id))
			return Boolean(
				styles.find((item) => item.id === 'text-glow-enable')?.getValueAt(getKeyframeCursorTime())
			);
		return true;
	}

	$effect(() => {
		globalState.getSectionsState[style.id] = {
			extended: extended
		};
	});

	$effect(() => {
		if (showControl) extended = true;
	});

	const peers = $derived(
		project && target && getManagedStylesData() ? stylePeers(project, target, style) : []
	);

	// Gestion sélection de clips
	const selectedClipIds = $derived.by(() => {
		// Pour les targets de sous-titres/traductions: sélection de sous-titres.
		if (target && target !== 'global') {
			const project = globalState.currentProject!;
			return textClipIds(
				project,
				project.kind === 'speech' && !isSubtitleLayer(project, target)
					? target.replace(/-(citation|quran)$/, '')
					: target
			);
		}
		// Les styles média globaux compatibles ciblent la sélection de clips.
		if (target === 'global' && isGlobalClipStyleId(style.id as StyleName)) {
			return globalState.selectedStyleVideos.map((clip) => clip.id);
		}
		// Les autres styles globaux restent strictement globaux.
		return [];
	});

	/**
	 * Retourne le temps entier du curseur utilisé comme position d'image clé.
	 * @returns {number} Position absolue en millisecondes.
	 */
	function getKeyframeCursorTime(): number {
		return Math.max(0, normalizeTimeMs(globalState.getTimelineState.cursorPosition));
	}

	/**
	 * Retrouve la portée standard du style lorsque celui-ci appartient à une cible vidéo.
	 * @returns {ReturnType<typeof globalState.getVideoStyle.getStylesOfTarget> | undefined} Portée gérée, si disponible.
	 */
	function getManagedStylesData():
		| ReturnType<typeof globalState.getVideoStyle.getStylesOfTarget>
		| undefined {
		const videoStyle = globalState.currentProject?.content?.videoStyle;
		if (!target || !videoStyle) return undefined;
		const styles = videoStyle.getStylesOfTarget(target);
		return styles.findStyle(style.id as StyleName) === style ? styles : undefined;
	}

	/**
	 * Retourne les images clés visibles pour la portée éditée.
	 * @returns {number[]} Positions triées en millisecondes.
	 */
	function getVisibleKeyframeTimes(): number[] {
		const styles = getManagedStylesData();
		if (styles) return styles.getKeyframeTimes(style.id as StyleName, selectedClipIds);
		return style.keyframes.map((keyframe) => keyframe.time);
	}

	/**
	 * Ajoute ou supprime l'image clé située sous le curseur.
	 * @returns {void}
	 */
	function toggleKeyframe(): void {
		const time = getKeyframeCursorTime();
		ProjectHistoryManager.track('toggle style keyframe', () => {
			const styles = getManagedStylesData();
			if (styles) {
				const id = style.id as StyleName;
				const remove = styles.hasKeyframeAt(id, time, selectedClipIds);
				for (const item of [{ styles, clips: selectedClipIds, style }, ...peers]) {
					if (remove) item.styles.removeKeyframe(id, time, item.clips);
					else if (item.clips.length) {
						for (const clip of item.clips)
							item.styles.setKeyframe(id, time, item.styles.getEffectiveValue(id, clip, time), [
								clip
							]);
					} else item.styles.setKeyframe(id, time, item.style.getValueAt(time), []);
				}
			} else if (style.hasKeyframeAt(time)) style.removeKeyframe(time);
			else {
				style.setKeyframe(time, $state.snapshot(inputValue) as StyleValue);
			}
		});
		globalState.updateVideoPreviewUI();
	}

	/**
	 * Déplace le curseur vers l'image clé précédente ou suivante.
	 * @param {'previous' | 'next'} direction Sens de navigation demandé.
	 * @returns {void}
	 */
	function seekKeyframe(direction: 'previous' | 'next'): void {
		const time = getKeyframeCursorTime();
		const times = getVisibleKeyframeTimes();
		const destination =
			direction === 'previous'
				? times.findLast((candidate) => candidate < time)
				: times.find((candidate) => candidate > time);
		if (destination === undefined) return;
		globalState.getTimelineState.cursorPosition = destination;
		globalState.getTimelineState.movePreviewTo = destination;
	}

	const keyframeTimes = $derived(() => {
		const _ = globalState.getTimelineState.cursorPosition;
		return getVisibleKeyframeTimes();
	});
	const hasKeyframeAtCursor = $derived(() => keyframeTimes().includes(getKeyframeCursorTime()));
	const hasPreviousKeyframe = $derived(() =>
		keyframeTimes().some((time) => time < getKeyframeCursorTime())
	);
	const hasNextKeyframe = $derived(() =>
		keyframeTimes().some((time) => time > getKeyframeCursorTime())
	);
	const canAnimate = $derived(
		() =>
			!NON_ANIMATABLE_STYLE_IDS.has(style.id) && !NON_ANIMATABLE_STYLE_TYPES.has(style.valueType)
	);

	function getEffectiveForSelection(): {
		value: unknown;
		mixed: boolean;
		overridden: boolean;
	} {
		if (!target) {
			return {
				value: style.getValueAt(getKeyframeCursorTime()),
				mixed: false,
				overridden: false
			};
		}

		if (selectedClipIds.length === 0) {
			const value = style.getValueAt(getKeyframeCursorTime());
			return {
				value,
				mixed: peers.some((peer) => peer.style.getValueAt(getKeyframeCursorTime()) !== value),
				overridden: false
			};
		}

		const values = selectedClipIds.map((id) =>
			globalState.getVideoStyle
				.getStylesOfTarget(target)
				.getEffectiveValue(style.id as StyleName, id, getKeyframeCursorTime())
		);
		for (const peer of peers)
			for (const clip of peer.clips)
				values.push(
					peer.styles.getEffectiveValue(style.id as StyleName, clip, getKeyframeCursorTime())
				);
		const first = values[0];
		const mixed = values.some((v) => JSON.stringify(v) !== JSON.stringify(first));
		const overridden = globalState.getVideoStyle
			.getStylesOfTarget(target)
			.hasOverrideForAny(selectedClipIds, style.id as StyleName);
		return {
			value: first,
			mixed,
			overridden:
				overridden ||
				peers.some((peer) => peer.styles.hasOverrideForAny(peer.clips, style.id as StyleName)) ||
				getVisibleKeyframeTimes().length > 0
		};
	}

	const conflict = $derived.by(() => {
		if (style.id !== 'verse-number-new-line' && style.id !== 'max-line') return;
		const styles = getManagedStylesData();
		if (!styles) return;
		const active = lineConstraint(styles, selectedClipIds, getKeyframeCursorTime());
		return active !== style.id ? active : undefined;
	});
	const guidesUnavailable = $derived(
		(style.id.startsWith('word-phonetics') || style.id.startsWith('word-translation')) &&
			isNonHafsRiwayah(globalState.getStyle('arabic', 'riwayah')?.value)
	);
	const allowLifta = $derived.by(() => {
		if (style.id !== 'font-family' || peers.length) return false;
		if (target !== (project?.kind === 'speech' ? 'arabic-quran' : 'arabic')) return false;
		const styles = getManagedStylesData();
		return (selectedClipIds.length ? selectedClipIds : [undefined]).every(
			(id) => styles?.getEffectiveValue('riwayah', id) === 'Hafs'
		);
	});
	const mushafLocked = $derived.by(() => {
		if (style.id !== 'mushaf-style') return false;
		const styles = getManagedStylesData();
		return (
			styles?.findStyle('font-family')?.value === 'Lifta Black' ||
			selectedClipIds.some((id) => styles?.getEffectiveValue('font-family', id) === 'Lifta Black')
		);
	});
	const lock = $derived.by(() => {
		if (conflict) return conflict;
		if (mushafLocked) return 'font-family';
		if (guidesUnavailable) return 'riwayah';
		if (style.id !== 'text-color') return;
		const styles = getManagedStylesData();
		if (
			styles &&
			(selectedClipIds.length ? selectedClipIds : [undefined]).some((id) =>
				animationList(parseAnimation(styles.getEffectiveValue('animation-11', id))).some(
					activeReading
				)
			)
		)
			return {
				family: 11,
				variant: progressiveReading.variant,
				name: animationName(11, progressiveReading.variant)
			};
	});
	const disabled = $derived(disabledByParent || !!lock);
	const groupedName = $derived(
		showControl &&
			(style.valueType === 'reciter' ||
				['reciter-latin-text-style', 'surah-latin-text-style'].includes(style.id))
	);

	const fontSizeLimit = $derived.by(() => {
		const project = globalState.currentProject;
		if (style.id !== 'font-size' || display.compact || !project) return;
		const selection = textSelection(project);
		if (
			selection.fontSizeLimit &&
			textStyle(project, selection.layer ?? 'arabic', 'font-size') === style
		)
			return selection.fontSizeLimit;
	});

	// Drapeaux visuels
	const isMixed = $derived(() =>
		selectedClipIds.length > 0 || peers.length ? getEffectiveForSelection().mixed : false
	);
	const isOverridden = $derived(() =>
		selectedClipIds.length > 0 ? getEffectiveForSelection().overridden : !!inherited
	);

	let inputValue: StyleValue = $state(untrack(() => style.getValueAt(getKeyframeCursorTime())));
	$effect(() => {
		const eff = getEffectiveForSelection();
		inputValue =
			guidesUnavailable && style.valueType === 'boolean' ? false : (eff.value as StyleValue);
	});

	/** @param {unknown} v Value to apply in the current selection and keyframe scope.
	 * @param {VideoStyle} [defaults] Per-layer defaults when resetting. @returns {void} */
	export function applyValue(v: unknown, defaults?: VideoStyle) {
		const result = ProjectHistoryManager.track('set style value', () => {
			const mutationResult = applyStyleMutation({
				videoStyle: globalState.getVideoStyle,
				style,
				target,
				clipIds: selectedClipIds,
				time: getKeyframeCursorTime(),
				value: v,
				applyBaseValue: style === original ? applyValueSimple : (next) => (style.value = next)
			});
			for (const peer of peers) {
				const initial = defaults
					?.getStylesOfTarget(peer.styles.target)
					.findStyle(style.id as StyleName);
				if (initial) peer.style.keyframes = [];
				const result = applyStyleMutation({
					videoStyle: globalState.getVideoStyle,
					style: peer.style,
					target: peer.styles.target,
					clipIds: peer.clips,
					time: getKeyframeCursorTime(),
					value: initial?.value ?? v,
					applyBaseValue: (next) => (peer.style.value = next)
				});
				mutationResult.refreshPreview ||= result.refreshPreview;
			}
			return mutationResult;
		});
		if (result.refreshPreview) globalState.updateVideoPreviewUI();
	}

	/** @returns {Promise<void>} Restore the factory value and clear its curve without replacing sibling properties. */
	async function reset(): Promise<void> {
		if (customClip && localText && original.id !== 'text') {
			const clip = customClip;
			ProjectHistoryManager.track('reset text override', () => resetTextOverride(clip, original));
			globalState.updateVideoPreviewUI();
			return;
		}
		if (selectedClipIds.length) return clearOverride();
		const project = globalState.currentProject!;
		const current = projectTask(project);
		const owner = style;
		const id = style.id as StyleName;
		const video = project.content.videoStyle;
		let initial: Style | undefined;
		let resetDefaults: VideoStyle | undefined;
		const selectedPeers = peers;
		if (target) {
			const edition = project.content.projectTranslation.addedTranslationEditions.find(
				(e) => e.name === target || target === e.name + '-quran' || target === e.name + '-citation'
			);
			const defaults = await VideoStyle.getDefaultVideoStyle(
				selectedPeers.length
					? project.content.projectTranslation.addedTranslationEditions
					: edition
						? [edition]
						: [],
				project.kind
			);
			resetDefaults = defaults;
			for (const peer of selectedPeers)
				applySubtitleCreationLayout(
					defaults.getStylesOfTarget(peer.styles.target),
					peer.styles.target === 'arabic' ? 'arabic' : 'translation',
					video.isPortrait(),
					project.kind
				);
			const collection = defaults.getStylesOfTarget(target);
			if (target !== 'global')
				applySubtitleCreationLayout(
					collection,
					edition ? 'translation' : 'arabic',
					video.isPortrait(),
					project.kind
				);
			initial = collection.findStyle(id);
		} else if (compositeId) {
			const defaults = await VideoStyle.getDefaultVideoStyle([], project.kind);
			const children = defaults.getStylesOfTarget('global').findStyle(compositeId)?.value;
			if (Array.isArray(children)) initial = (children as Style[]).find((child) => child.id === id);
		} else {
			const custom = VideoStyleFactory.createCustomCategory();
			initial =
				custom.getStyle(id) ??
				(custom.getCompositeStyle()?.value as Style[]).find((child) => child.id === id);
		}
		if (
			!initial ||
			!current() ||
			disposed ||
			owner !== style ||
			selectedPeers !== peers ||
			selectedClipIds.length
		)
			return;
		const value = initial.value;
		ProjectHistoryManager.track('reset style', () => {
			style.keyframes = [];
			applyValue(value, resetDefaults);
		});
		globalState.updateVideoPreviewUI();
	}
	let disposed = false;
	onDestroy(() => {
		disposed = true;
	});

	/**
	 * Charge les mêmes ressources au survol et à la sélection.
	 * @param {string} value Police, lecture ou mushaf demandé.
	 * @returns {Promise<void> | undefined} Chargement éventuel des ressources.
	 */
	function prepareFont(value: string): Promise<void> | undefined {
		const reading = style.id === 'riwayah' ? value : getRiwayahForFontFamily(value);
		if (value === 'Tajweed' && library.failures.qpc4) return installResource('qpc4');
		if (value === 'Lifta Black') return MinimalQuranProvider.prefetch();
		if (isNonHafsRiwayah(reading)) return RiwayahProvider.prefetch(reading);
		if (value === 'QPC1' || value === 'QPC2')
			return QPCFontProvider.loadLayout(value === 'QPC1' ? '1' : '2');
	}

	/**
	 * @param {string} value Police survolée dans le sélecteur.
	 * @returns {() => void} Retire uniquement cet aperçu, même si le chargement se termine plus tard.
	 */
	function previewFont(value: string): () => void {
		const scopes = [{ style, styles: getManagedStylesData(), clips: selectedClipIds }, ...peers];
		const preview = combinePreviews(scopes.map((scope) => previewFontFamily(scope, value)));
		let active = true;
		const pending = untrack(() => prepareFont(value));
		if (pending) {
			pending
				.then(() => {
					if (active) effectPreview.value = preview;
				})
				.catch((error) => console.warn('Font preview', value, error));
		} else effectPreview.value = preview;
		return () => {
			active = false;
			if (effectPreview.value === preview) effectPreview.value = undefined;
		};
	}

	/**
	 * Prépare la police avant l’action synchrone dans l’historique de la sélection courante.
	 * @param {string} value Choix demandé.
	 * @returns {Promise<void>} Fin du chargement ou abandon d’une sélection remplacée.
	 */
	async function applySelectValue(value: string): Promise<void> {
		const project = globalState.currentProject;
		if (!project || !['font-family', 'riwayah', 'mushaf-style'].includes(style.id)) {
			applyValue(value);
			return;
		}
		const choice = ++lastFontChoice;
		const isCurrent = projectTask(project);
		const selection = selectedClipIds.join(',');
		const previous = inputValue;
		const owner = style;
		try {
			const pending = prepareFont(value);
			if (pending) await pending;
		} catch (error) {
			console.error('Style resource', value, error);
			if (!disposed && choice === lastFontChoice && isCurrent())
				toast.error($LL.settings.resources.failure());
			return;
		}
		if (
			!disposed &&
			choice === lastFontChoice &&
			isCurrent() &&
			previous === inputValue &&
			owner === style &&
			selection === selectedClipIds.join(',')
		)
			applyValue(value);
	}

	/**
	 * Efface les styles différents de son parent appliqués aux clips sélectionnés
	 */
	function clearOverride() {
		if (selectedClipIds.length === 0) return;
		const styles = globalState.getVideoStyle.getStylesOfTarget(target!);
		ProjectHistoryManager.track('clear style override', () => {
			for (const item of [{ styles, clips: selectedClipIds }, ...peers]) {
				const names: StyleName[] = [style.id as StyleName];
				if (style.id === 'riwayah') names.push('font-family');
				for (const name of names) {
					item.styles.clearStyleForClips(item.clips, name);
					for (const time of item.styles.getKeyframeTimes(name, item.clips))
						item.styles.removeKeyframe(name, time, item.clips);
				}
			}
		});
		globalState.updateVideoPreviewUI();
	}

	/**
	 * Effect permettant de fermer le style si celui-ci se fait désactiver
	 */
	$effect(() => {
		if (disabled) {
			extended = false; // Si le style est désactivé, on le ferme
			return;
		}
	});

	/** Affiche la limite de texte au survol ou pendant le geste tactile. @returns {void} */
	function showSizeGuide(): void {
		if (style.id === 'width' || style.id === 'max-height')
			globalState.hoveredStylePreviewHelper = style.id as StyleName;
	}

	/** Masque le guide à la fin de l'interaction. @returns {void} */
	function hideSizeGuide(): void {
		if (globalState.hoveredStylePreviewHelper === style.id)
			globalState.hoveredStylePreviewHelper = null;
	}

	onDestroy(hideSizeGuide);

	function getStyleValue() {
		if (style.valueType === 'composite') {
			return $LL.common.details();
		} else if (style.valueType === 'reciter') {
			return globalState.currentProject!.detail.reciter || $LL.common.none();
		} else if (style.valueType === 'dimension') {
			const dimension = asDimensionValue(inputValue);
			return dimension.width + 'x' + dimension.height;
		} else if (style.valueType === 'ayah-image') {
			return inputValue ? String(inputValue) : $LL.common.none();
		} else if (style.valueType === 'time-ranges') {
			return String(normalizeTimedOverlayRanges(inputValue).length);
		} else return String(inputValue);
	}

	function getHeaderPreviewStyle() {
		return style.id === 'decorative-brackets-font-family' ? "font-family: 'QPC2BSML', serif;" : '';
	}
</script>

{#snippet resetButton()}
	{@const local = selectedClipIds.length > 0 || (localText && original.id !== 'text')}
	{#if local ? isOverridden() || isMixed() : !display.compact && (headerControl || showControl) && !['composite', 'reciter'].includes(style.valueType)}
		<button
			type="button"
			class="reset inline-flex items-center justify-center text-secondary"
			title={(local ? $LL.editor.resetOverrideSelection() : $LL.common.reset()) +
				' · ' +
				getStyleName(style.id, $LL)}
			onclick={(event) => {
				event.stopPropagation();
				void reset();
			}}
		>
			<span class="material-icons-outlined text-[15px]!">restart_alt</span>
		</button>
	{:else if local && showControl && !display.compact}
		<!-- Réserve la place du bouton pour garder le curseur fixe dès la première modification. -->
		<span aria-hidden="true" class="w-(--inspector-action-width)"></span>
	{/if}
{/snippet}

{#if headerControl}
	<div
		data-style={style.id}
		class="flex items-center gap-1"
		class:opacity-50={disabled}
		inert={disabled}
	>
		{@render resetButton()}
		<StyleToggle
			label={getStyleName(
				styleLabelId(style.id, globalState.currentProject?.kind === 'speech'),
				$LL
			)}
			checked={Boolean(inputValue)}
			mixed={isMixed()}
			{disabled}
			onChange={applyValue}
		/>
		{#if showKeyframeControls && canAnimate()}
			<KeyframeControls
				active={hasKeyframeAtCursor()}
				hasPrevious={hasPreviousKeyframe()}
				hasNext={hasNextKeyframe()}
				{disabled}
				onPrevious={() => seekKeyframe('previous')}
				onToggle={toggleKeyframe}
				onNext={() => seekKeyframe('next')}
			/>
		{/if}
	</div>
{:else}
	{@const mixed = isMixed()}
	{@const overridden = !mixed && isOverridden()}
	{@const statusByLabel = showControl && !display.compact}
	<div
		data-style={style.id}
		class={'style-control flex flex-col duration-150 ' +
			(showControl
				? 'style-control-direct '
				: 'rounded-xl overflow-hidden ' +
					(extended
						? 'bg-[var(--bg-accent)]/20 ring-1 ring-[var(--border-color)]'
						: 'hover:bg-[var(--bg-accent)]/20')) +
			(showControl
				? mixed
					? ' style-control-direct-mixed'
					: overridden
						? ' style-control-direct-overridden'
						: ''
				: mixed
					? ' border border-fuchsia-400/60'
					: overridden
						? ' border border-amber-400/60'
						: ' border border-transparent') +
			(showControl &&
			['select', 'color'].includes(style.valueType) &&
			![
				'basmala-style',
				'istiadha-style',
				'font-family',
				'surah-calligraphy-style',
				'verse-number-style'
			].includes(style.id)
				? ' inline-field '
				: '') +
			(showControl && style.valueType === 'number' ? ' style-control-number' : '') +
			(disabled ? ' opacity-50 pointer-events-none' : '')}
		inert={disabled}
		onpointerenter={showSizeGuide}
		onpointerleave={hideSizeGuide}
		onpointercancel={hideSizeGuide}
	>
		<!-- Les groupes du nom portent déjà le titre du sélecteur et de l’apparence. -->
		<div
			class:grouped-name={groupedName && !globalState.getStylesState.searchQuery}
			class={'style-heading flex items-center justify-between select-none ' +
				(showControl
					? 'style-control-direct-header '
					: 'py-1.25 px-2 ' + (extended ? 'border-b border-color ' : '')) +
				(showControl ? '' : 'cursor-pointer')}
			onclick={() => {
				if (showControl) return;
				// Impossible d'étendre un style booléen, comme on a le switch directement pour le mettre en true/false
				if (style.valueType !== 'boolean') extended = !extended;
				else applyValue(!inputValue);
			}}
		>
			<div class="flex items-center gap-2">
				<span
					class={'material-icons-outlined text-secondary ' +
						(showControl ? 'text-[18px]!' : 'text-[20px]!')}>{style.icon}</span
				>
				<span
					title={getStyleDescription(
						styleLabelId(descriptionId ?? style.id, globalState.currentProject?.kind === 'speech'),
						$LL
					)}
					class="text-sm text-primary font-medium"
					>{getStyleName(
						styleLabelId(style.id, globalState.currentProject?.kind === 'speech'),
						$LL
					)}</span
				>
				{#if statusByLabel && style.valueType !== 'boolean' && (mixed || overridden)}
					{@const status = getStyleUiCopy(mixed ? 'mixedValue' : 'localOverride')}
					<span
						title={status}
						class={['size-1.5 shrink-0 rounded-full', mixed ? 'bg-fuchsia-400' : 'bg-amber-400']}
						><span class="sr-only">{status}</span></span
					>
				{/if}
				<StyleInfo
					description={getStyleDescription(
						styleLabelId(descriptionId ?? style.id, globalState.currentProject?.kind === 'speech'),
						$LL
					)}
				/>
			</div>
			{#key selectedClipIds.length + JSON.stringify(inputValue)}
				<div class="flex items-center gap-2 text-xs text-secondary">
					{#if style.valueType === 'boolean'}
						<StyleToggle
							label={getStyleName(style.id, $LL)}
							checked={Boolean(inputValue)}
							mixed={isMixed()}
							{disabled}
							onChange={applyValue}
						/>
					{:else if !statusByLabel && (selectedClipIds.length > 0 || inherited)}
						{#if getEffectiveForSelection().mixed}
							<span
								title={getStyleUiCopy('mixedValue')}
								class="px-1.5 py-0.5 rounded bg-fuchsia-500/15 text-fuchsia-200 border border-fuchsia-400/40 flex items-center gap-1"
							>
								<span class="material-icons-outlined text-[12px]">scatter_plot</span>
								<span class:sr-only={!display.compact}>{getStyleUiCopy('mixedValue')}</span>
							</span>
						{:else if isOverridden()}
							<span
								title={getStyleUiCopy('localOverride')}
								class="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-200 border border-amber-400/40 flex items-center gap-1 cursor-auto"
							>
								<span class="material-icons-outlined text-[12px]">auto_fix_high</span>
								<span class:sr-only={!display.compact}>{getStyleUiCopy('localOverride')}</span>
							</span>
						{:else if !showControl}
							<span style={getHeaderPreviewStyle()}>{String(inputValue)}</span>
						{/if}
					{:else if !showControl}
						<span class="truncate max-w-[140px]" style={getHeaderPreviewStyle()}
							>{getStyleValue()}</span
						>
					{/if}

					{@render resetButton()}
					{#if showKeyframeControls && canAnimate()}
						<KeyframeControls
							active={hasKeyframeAtCursor()}
							curves={editableCurves(style, getManagedStylesData(), selectedClipIds)}
							hasPrevious={hasPreviousKeyframe()}
							hasNext={hasNextKeyframe()}
							{disabled}
							onPrevious={() => seekKeyframe('previous')}
							onToggle={toggleKeyframe}
							onNext={() => seekKeyframe('next')}
						/>
					{/if}
				</div>
			{/key}
		</div>

		{#if (extended || showControl) && style.valueType !== 'boolean'}
			<div class={showControl ? 'style-control-direct-body' : 'my-2 px-2'} transition:slide>
				{#if !showControl || (!groupedName && ['dimension', 'composite', 'ayah-image', 'file', 'time-ranges'].includes(style.valueType))}
					<p class="text-xs text-secondary mb-2 flex items-center gap-1">
						<span class="material-icons-outlined text-[12px]">info</span>
						{getStyleDescription(
							styleLabelId(
								descriptionId ?? style.id,
								globalState.currentProject?.kind === 'speech'
							),
							$LL
						)}
					</p>
				{/if}

				<!-- Modificateur de valeur -->
				{#if style.valueType === 'number'}
					<NumberControl {style} value={inputValue} onChange={applyValue} />
				{:else if style.valueType === 'color'}
					<ColorControl value={inputValue} onChange={applyValue} />
				{:else if style.id === 'font-family'}
					<FontFamilyControl
						value={inputValue}
						{allowLifta}
						onChange={applySelectValue}
						onPreview={previewFont}
					/>
				{:else if style.id === 'surah-calligraphy-style' || style.id === 'verse-number-style'}
					<CalligraphyControl
						surah={style.id === 'surah-calligraphy-style'}
						value={inputValue}
						onChange={applySelectValue}
					/>
				{:else if style.id === 'basmala-style' || style.id === 'istiadha-style'}
					<BasmalaStyleControl
						{style}
						value={inputValue}
						onChange={applySelectValue}
						fontFamily={style.id === 'basmala-style' ? 'Basmalah' : 'Elgharib-istieadha'}
					/>
				{:else if style.valueType === 'select'}
					<SelectControl {style} value={inputValue} onChange={applySelectValue} />
				{:else if style.valueType === 'brackets-font'}
					<BracketsFontControl {style} value={inputValue} onChange={applyValue} />
				{:else if style.valueType === 'text'}
					<TextControl
						{style}
						{target}
						value={inputValue}
						dir={style.id === 'text'
							? customClip?.getTextDirection(getKeyframeCursorTime())
							: undefined}
						onChange={applyValue}
					/>
					{#if style.id.includes('css')}
						{@const ignored = unsupportedNativeCss(
							style.id,
							String(inputValue),
							getManagedStylesData(),
							selectedClipIds[0]
						)}
						{#if ignored.length}
							<p class="mt-1 text-xs text-red-400 break-words" role="status">
								{$LL.style.unsupportedCss()}
								<bdi dir="ltr" class="font-mono">{ignored.join(', ')}</bdi>
							</p>
						{/if}
					{/if}
				{:else if style.valueType === 'time-ranges'}
					<TimedRangesControl value={inputValue} onChange={applyValue} />
				{:else if style.valueType === 'reciter'}
					<ReciterControl />
				{:else if style.valueType === 'file'}
					<FileControl value={inputValue} {disabled} onChange={applyValue} />
				{:else if style.valueType === 'ayah-image'}
					<AyahImageControl value={inputValue} {disabled} onChange={applyValue} />
				{:else if style.valueType === 'dimension'}
					<DimensionControl value={inputValue} onChange={applyValue} />
				{:else if style.valueType === 'composite'}
					<div class="style-control-list">
						{#each (style.value as Style[]).filter(isCompositeControlVisible) as subStyle (subStyle.id)}
							<StyleComponent
								style={subStyle}
								{customLayer}
								compositeId={target === 'global' ? (style.id as StyleName) : undefined}
								disabled={false}
								showControl
								applyValueSimple={(v) => {
									subStyle.value = v;
								}}
							/>
						{/each}
					</div>
				{/if}
			</div>
			{#if fontSizeLimit}
				<div class="order-2 col-span-full">
					<SettingLock
						capped
						source={fontSizeLimit === 'box' ? 'fit-text-to-box' : 'max-line'}
						reason={fontSizeLimit === 'box'
							? $LL.style.fontSizeBoxLimit()
							: $LL.style.fontSizeLineLimit({ count: fontSizeLimit.lines })}
					/>
				</div>
			{/if}
		{/if}
	</div>
{/if}
{#if lock}<SettingLock source={lock} />{/if}

<style>
	.style-heading.grouped-name {
		display: none;
	}

	.style-control-direct {
		border-bottom: 1px solid color-mix(in srgb, var(--border-color) 72%, transparent);
		background: transparent;
	}

	.style-control-direct-header {
		min-height: 2.6rem;
		padding: 0.55rem 0.15rem;
	}

	.style-control-direct-body {
		padding: 0.1rem 0.15rem 0.75rem;
	}

	.style-control-number .style-control-direct-header {
		min-height: 2.25rem;
		padding: 0.45rem 0.15rem 0.2rem;
	}

	.style-control-number .style-control-direct-body {
		padding-top: 0;
	}

	.style-control-direct-mixed,
	.style-control-direct-overridden {
		padding-inline-start: 0.4rem;
	}

	.style-control-direct-mixed {
		border-inline-start: 2px solid rgb(232 121 249 / 70%);
	}

	.style-control-direct-overridden {
		border-inline-start: 2px solid rgb(251 191 36 / 70%);
	}

	.style-control-list {
		display: flex;
		flex-direction: column;
	}

	:global(.style-control-list > .style-control-direct:last-child) {
		border-bottom: 0;
	}

	@media (width < 64rem) {
		.style-heading,
		.style-heading > div {
			flex-wrap: wrap;
			min-width: 0;
			max-width: 100%;
			row-gap: 0.25rem;
		}
		.style-heading > div + div {
			margin-inline-start: auto;
		}
		.style-heading span {
			overflow-wrap: anywhere;
			min-width: 0;
		}
	}
</style>
