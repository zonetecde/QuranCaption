import type { Locales } from './i18n-types';

export const languageOptions: { value: Locales; label: string; flag: string }[] = [
	{ value: 'en', label: 'English', flag: '🇬🇧' },
	{ value: 'fr', label: 'Français', flag: '🇫🇷' },
	{ value: 'ar', label: 'العربية', flag: '🇸🇦' },
	{ value: 'id', label: 'Bahasa Indonesia', flag: '🇮🇩' }
];

/** Affiche l’auteur entre parenthèses lorsque la langue est connue.
 * @param {string} [language] Langue affichée.
 * @param {string} [author] Auteur ou titre de l’édition.
 * @returns {string} Libellé de la traduction.
 */
export function editionLabel(language?: string, author?: string): string {
	return language && author ? language + ' (' + author + ')' : language || author || '';
}
