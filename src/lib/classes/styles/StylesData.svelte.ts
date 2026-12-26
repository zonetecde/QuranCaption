import { normalizeTimeMs } from '$lib/core/time';
import { editDocument, projectOf, editorSignal } from '$lib/editor/session/projectSession';
import { SerializableBase } from '../serialization/SerializableBase';
import type { RawCategoryDefinition } from '$lib/services/styles/StyleDefinitionCatalog';
import { Category } from './Category.svelte';
import { Style } from './Style.svelte';
import { styleLookupCache, isGlobalClipStyleId, resolvePreviewKeyframeValue } from './styleRuntime';
import type { StyleKeyframe, StyleName, StyleOverrideValue } from './types';
import { StyleOverrideService, type StyleOverrideContext } from './StyleOverrideService';

export class StylesData extends SerializableBase {
	categories: Category[] = $state([]);
	target: 'global' | 'arabic' | string = $state('');

	// Overrides spécifiques aux clips sélectionnés
	overrides: { [clipId: number]: { [styleId in StyleName]?: StyleOverrideValue } } = $state({});
	quickPresets: Record<number, Record<string, NonNullable<Style['quickPreset']>>> = $state({});
	overrideKeyframes: {
		[clipId: number]: { [styleId in StyleName]?: StyleKeyframe[] };
	} = $state({});

	/**
	 * Initialise les styles d'une cible et normalise leurs catégories.
	 * @param {'global' | 'arabic' | string} target Cible à laquelle les styles s'appliquent.
	 * @param {Array<Category | RawCategoryDefinition>} categories Catégories initiales.
	 */
	constructor(
		target: 'global' | 'arabic' | string,
		categories: Array<Category | RawCategoryDefinition> = []
	) {
		super();
		this.target = target;
		// S'assurer que chaque élément passé est bien une instance de Category
		// (les JSON importés depuis les fichiers contiennent seulement les attributs)
		this.categories = (categories || []).map((c) => (c instanceof Category ? c : new Category(c)));
	}

	/** @returns {number} Instant de l'éditeur de cette collection, zéro hors affichage. */
	private previewTime(): number {
		const project = projectOf(this);
		return project && editorSignal(project)
			? (project.projectEditorState?.timeline.cursorPosition ?? 0)
			: 0;
	}

	/** @param {StyleName} id Propriété. @param {number} [clipId] Clip courant.
	 * @returns {StyleKeyframe[]} Courbe locale, sinon globale en l'absence de surcharge. */
	getEffectiveKeyframes(id: StyleName, clipId?: number): StyleKeyframe[] {
		if (clipId !== undefined && (this.target !== 'global' || isGlobalClipStyleId(id))) {
			const keys = this.overrideKeyframes[clipId]?.[id];
			if (keys?.length) return keys;
			if (this.overrides[clipId]?.[id] !== undefined) return [];
		}
		return this.findStyle(id)?.keyframes ?? [];
	}

	/**
	 * Définit la valeur d'un style
	 * @param {StyleName} styleId L'ID du style à modifier.
	 * @param {Style['value']} value La nouvelle valeur à appliquer.
	 * @returns {void}
	 */
	setStyle(styleId: StyleName, value: Style['value']): void {
		editDocument(this, 'set style', () => {
			// Trouve le style
			const style = this.findStyle(styleId);
			if (style) {
				style.value = value;
				styleLookupCache.delete(this);
			}
		});
	}

	/**
	 * Trouve un style par son ID
	 * @param {StyleName} styleId L'ID du style à trouver.
	 * @returns {Style | undefined} Style correspondant ou `undefined` s'il n'est pas trouvé.
	 */
	findStyle(styleId: StyleName): Style | undefined {
		let cache = styleLookupCache.get(this);
		if (!cache) {
			cache = new Map();
			styleLookupCache.set(this, cache);
		}

		const cachedStyle = cache.get(styleId);
		if (cachedStyle) return cachedStyle;

		for (const category of this.categories) {
			const style = category.styles.find((s) => s.id === styleId);
			if (style) {
				cache.set(styleId, style);
				return style;
			}
		}
		return undefined;
	}

	/** Ajoute ou remplace une image clé. @param {StyleName} styleId Style animé. @param {number} time Position en millisecondes. @param {Style['value']} value Valeur active. @param {number[]} clipIds Clips ciblés. @returns {void} */
	setKeyframe(
		styleId: StyleName,
		time: number,
		value: Style['value'],
		clipIds: number[] = []
	): void {
		StyleOverrideService.setKeyframe(this.getOverrideContext(), styleId, time, value, clipIds);
	}

	/** Retourne les temps des images clés. @param {StyleName} styleId Style inspecté. @param {number[]} clipIds Clips ciblés. @returns {number[]} Temps triés. */
	getKeyframeTimes(styleId: StyleName, clipIds: number[] = []): number[] {
		return StyleOverrideService.getKeyframeTimes(this.getOverrideContext(), styleId, clipIds);
	}

	/** Collecte toutes les images clés de la cible. @returns {number[]} Temps triés. */
	getAllKeyframeTimes(): number[] {
		return StyleOverrideService.getAllKeyframeTimes(this.getOverrideContext());
	}

	/** Vérifie la présence d'une image clé. @param {StyleName} styleId Style inspecté. @param {number} time Position. @param {number[]} clipIds Clips ciblés. @returns {boolean} Résultat du contrôle. */
	hasKeyframeAt(styleId: StyleName, time: number, clipIds: number[] = []): boolean {
		return this.getKeyframeTimes(styleId, clipIds).includes(Math.max(0, normalizeTimeMs(time)));
	}

	/** Supprime une image clé. @param {StyleName} styleId Style modifié. @param {number} time Position. @param {number[]} clipIds Clips ciblés. @returns {void} */
	removeKeyframe(styleId: StyleName, time: number, clipIds: number[] = []): void {
		StyleOverrideService.removeKeyframe(this.getOverrideContext(), styleId, time, clipIds);
	}

	/** Définit un override pour plusieurs clips. @param {number[]} clipIds Clips ciblés. @param {StyleName} styleId Style modifié. @param {StyleOverrideValue} value Valeur locale. @returns {void} */
	setStyleForClips(clipIds: number[], styleId: StyleName, value: StyleOverrideValue): void {
		editDocument(this, 'set clip style override', () => {
			StyleOverrideService.setStyleForClips(this.getOverrideContext(), clipIds, styleId, value);
		});
	}

	/** Supprime un override de plusieurs clips. @param {number[]} clipIds Clips ciblés. @param {StyleName} styleId Style nettoyé. @returns {void} */
	clearStyleForClips(clipIds: number[], styleId: StyleName): void {
		editDocument(this, 'clear clip style override', () => {
			StyleOverrideService.clearStyleForClips(this.getOverrideContext(), clipIds, styleId);
		});
	}

	/** @param {StyleName} styleId Propriété. @param {number} [clipId] Clip courant.
	 * @param {number} [time] Temps absolu. @returns {string|number|boolean} Valeur animée ou statique. */
	getEffectiveValue(styleId: StyleName, clipId?: number, time?: number): string | number | boolean {
		const style = this.findStyle(styleId);
		if (!style) return '';
		// Une police locale ne doit pas changer le mushaf des autres sous-titres.
		if (styleId === 'mushaf-style' && clipId !== undefined) {
			const font = this.overrides[clipId]?.['font-family'];
			if (font === 'Lifta Black') return 'Minimal Quran';
			if (
				(font === 'QPC1' || font === 'QPC2') &&
				this.findStyle('font-family')?.value === 'Lifta Black'
			)
				return 'Uthmani';
		}
		const override =
			clipId !== undefined && (this.target !== 'global' || isGlobalClipStyleId(styleId))
				? this.overrides[clipId]?.[styleId]
				: undefined;
		const keys = this.getEffectiveKeyframes(styleId, clipId);
		const base = override ?? style.value;
		return (
			keys.length
				? resolvePreviewKeyframeValue(style, keys, time ?? this.previewTime(), base)
				: base
		) as string | number | boolean;
	}

	/** @param {StyleName} styleId Visibilité. @param {number} [clipId] Clip courant.
	 * @param {number} [time] Temps absolu. @returns {number} Opacité discrète. */
	getEffectiveVisibilityOpacity(styleId: StyleName, clipId?: number, time?: number): number {
		return this.getEffectiveValue(styleId, clipId, time) ? 1 : 0;
	}

	/** Vérifie un override sur plusieurs clips. @param {number[]} clipIds Clips ciblés. @param {StyleName} styleId Style recherché. @returns {boolean} Résultat du contrôle. */
	hasOverrideForAny(clipIds: number[], styleId: StyleName): boolean {
		return StyleOverrideService.hasOverrideForAny(this.getOverrideContext(), clipIds, styleId);
	}

	/** Vérifie les personnalisations d'un clip. @param {number} clipId Clip ciblé. @returns {boolean} Résultat du contrôle. */
	hasAnyOverrideForClip(clipId: number): boolean {
		return StyleOverrideService.hasAnyOverrideForClip(this.getOverrideContext(), clipId);
	}

	/** Construit le contexte non propriétaire utilisé par le service d'overrides. @returns {StyleOverrideContext} Références vers l'état courant. */
	private getOverrideContext(): StyleOverrideContext {
		return {
			target: this.target,
			categories: this.categories,
			overrides: this.overrides,
			overrideKeyframes: this.overrideKeyframes,
			findStyle: this.findStyle.bind(this)
		};
	}

	/**
	 * Get - et créer si nécessaire - les styles composites pour un style donné
	 * @param {StyleName} compositeStyleId L'identifiant du style composite.
	 * @returns {Style[]} Styles internes du composite.
	 */
	getCompositeStyles(compositeStyleId: StyleName): Style[] {
		// Try catch au cas où le style composite n'a toujours pas été créé
		const style = this.findStyle(compositeStyleId);

		if (style) {
			if (style.value instanceof Array) return style.value as Style[];
			// Style par défaut non encore créé si on arrive là.
		}

		// Si non trouvé, alors cherche parmis les textes composites des customs text
		return projectOf(this)?.content.videoStyle.getCustomTextCompositeStyles(compositeStyleId) ?? [];
	}
}
