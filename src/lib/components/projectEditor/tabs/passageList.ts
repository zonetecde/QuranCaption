/** @param {number} count Nombre de mots. @param {number} minimum Seuil inclusif. @returns {boolean} Passage visible. */
export function meetsMinimum(count: number, minimum: number): boolean {
	return !minimum || count >= minimum;
}
/** @param {string} value Texte arabe ou traduction. @returns {string} Clé de recherche sans diacritiques. */
export function passageKey(value: string): string {
	return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}
