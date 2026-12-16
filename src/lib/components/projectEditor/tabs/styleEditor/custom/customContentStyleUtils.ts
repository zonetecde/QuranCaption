import { display } from '$lib/runes/display.svelte';
import { isTextProperty } from '$lib/classes/styles/textProperties';
import type { Category, Style } from '$lib/classes/styles';
import LL from '$lib/i18n/i18n-svelte';
import { getStyleName } from '$lib/i18n/styleMapper';
import { get } from 'svelte/store';

/**
 * Indique si un style personnalisé correspond à une recherche.
 * @param {Style} style Style évalué.
 * @param {Category} category Catégorie du style.
 * @param {string} query Recherche normalisée.
 * @returns {boolean} `true` si le style correspond.
 */
export function matchesCustomStyleSearch(style: Style, category: Category, query: string): boolean {
	if (query === '' || style.id.includes(query)) return true;
	if (
		style.valueType === 'composite' &&
		Array.isArray(style.value) &&
		(style.value as Style[]).some((child) => matchesCustomStyleSearch(child, category, query))
	)
		return true;
	const LL_ = get(LL);
	return (
		style.name.toLowerCase().includes(query) ||
		getStyleName(style.id, LL_).toLowerCase().includes(query) ||
		category.name.toLowerCase().includes(query) ||
		getStyleName(category.id, LL_).toLowerCase().includes(query)
	);
}

/**
 * Retourne les styles personnalisés visibles pour une recherche.
 * @param {Category} category Catégorie à filtrer.
 * @param {string} query Recherche normalisée.
 * @returns {Style[]} Styles visibles.
 */
export function getVisibleCustomStyles(category: Category, query: string): Style[] {
	return category.styles.filter(
		(style) =>
			(display.compact || !category.id.startsWith('custom-text') || !isTextProperty(style.id)) &&
			matchesCustomStyleSearch(style, category, query)
	);
}
