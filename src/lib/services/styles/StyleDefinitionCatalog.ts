import globalStyles from '$lib/classes/styles/definitions/globalStyles';
import subtitles from '$lib/classes/styles/definitions/styles';
import text from '$lib/classes/styles/definitions/customText';
import composites, { customTextStyles } from '$lib/classes/styles/definitions/compositeStyles';
import type { Category, Style } from '$lib/classes/styles';

export type RawStyleDefinition = Partial<Style> & { id: string };
export type RawCategoryDefinition = Omit<Partial<Category>, 'styles'> & {
	id: string;
	styles?: RawStyleDefinition[];
};

/** @param {'global'|'subtitle'} target Famille de propriétés.
 * @returns {RawCategoryDefinition[]} Copie indépendante pour la session.
 */
export function loadStyleCategoryDefinitions(
	target: 'global' | 'subtitle'
): RawCategoryDefinition[] {
	return structuredClone(target === 'global' ? globalStyles : subtitles);
}

/** @returns {RawCategoryDefinition} Définition indépendante. */
export function loadCustomStyleCategoryDefinition(): RawCategoryDefinition {
	return structuredClone(text);
}

/** @param {boolean} [custom] Inclure les propriétés propres aux textes libres.
 * @returns {RawStyleDefinition[]} Propriétés de texte imbriquées. */
export function loadCompositeStyleDefinitions(custom = false): RawStyleDefinition[] {
	return structuredClone(custom ? customTextStyles : composites);
}
