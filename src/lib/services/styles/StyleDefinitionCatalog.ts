import globalStyles from '$lib/classes/styles/definitions/globalStyles';
import subtitles from '$lib/classes/styles/definitions/styles';
import text from '$lib/classes/styles/definitions/customText';
import image from '$lib/classes/styles/definitions/customImage';
import composites from '$lib/classes/styles/definitions/compositeStyles';
import type { Category, Style } from '$lib/classes/styles';

export type RawStyleDefinition = Partial<Style> & { id: string };
export type RawCategoryDefinition = Omit<Partial<Category>, 'styles'> & {
	id: string;
	styles?: RawStyleDefinition[];
};

/** @param {'global'|'subtitle'} target Famille de propriétés.
 * @returns {Promise<RawCategoryDefinition[]>} Copie indépendante pour la session.
 */
export async function loadStyleCategoryDefinitions(
	target: 'global' | 'subtitle'
): Promise<RawCategoryDefinition[]> {
	return structuredClone(target === 'global' ? globalStyles : subtitles);
}

/** @param {'text'|'image'} type Contenu du clip. @returns {Promise<RawCategoryDefinition>} Définition indépendante. */
export async function loadCustomStyleCategoryDefinition(
	type: 'text' | 'image'
): Promise<RawCategoryDefinition> {
	return structuredClone(type === 'text' ? text : image);
}

/** @returns {Promise<RawStyleDefinition[]>} Propriétés de texte imbriquées. */
export async function loadCompositeStyleDefinitions(): Promise<RawStyleDefinition[]> {
	return structuredClone(composites);
}
