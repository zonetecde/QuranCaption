/**
 * Détermine la paire de glyphes (ouvrant/fermant) à utiliser pour les crochets décoratifs.
 * Parse la chaîne brute du style `decorative-brackets-font-family` (ex: "LM", "N O", "P/Q")
 * et retourne les deux caractères correspondants.
 *
 * @param rawPair - Valeur brute du style `decorative-brackets-font-family`.
 * @returns Un objet `{ opening, closing }` avec les glyphes ouvrant et fermant.
 */
export function getDecorativeBracketGlyphs(rawPair: string): { opening: string; closing: string } {
	// Nettoie la chaîne : supprime espaces, slashs et tirets
	const compact = rawPair.replaceAll(' ', '').replaceAll('/', '').replaceAll('-', '');
	const allowedPairs = ['LM', 'NO', 'PQ', 'RS', 'TU', 'VW', 'XY', 'Z:', '()'];

	if (allowedPairs.includes(compact) && compact.length >= 2) {
		return { opening: compact[0], closing: compact[1] };
	}

	// Paire par défaut : L et M
	return { opening: 'L', closing: 'M' };
}
