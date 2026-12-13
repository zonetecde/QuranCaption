import type { TranslationLanguageData } from '$lib/services/QdcTranslationService';
import { getChineseMetadataLanguage } from '$lib/services/ChineseTranslationHelper';
import type { Edition } from '$lib/classes/Edition';

// Seules les métadonnées publiques des éditions sont partagées entre documents.
export const translationCatalog = $state({
	availableTranslations: {} as Record<string, TranslationLanguageData>,
	qdcAvailableTranslations: {} as Record<string, TranslationLanguageData>,

	/** @param {string} author Auteur recherché. @returns {Edition | null} Édition du catalogue. */
	getEditionFromAuthor(author: string): Edition | null {
		for (const translationsMap of [this.availableTranslations, this.qdcAvailableTranslations]) {
			for (const lang of Object.keys(translationsMap)) {
				const edition = translationsMap[lang].translations.find((e) => e.author === author);
				if (edition) return edition;
			}
		}
		return null;
	},

	/**
	 * Récupère les métadonnées de traduction pour une langue donnée.
	 * @param {string} language La langue pour laquelle récupérer les métadonnées de traduction.
	 * @returns {TranslationLanguageData | null} Les métadonnées de traduction pour la langue spécifiée.
	 */
	getTranslationMetadata(language: string): TranslationLanguageData | null {
		const metadataLanguage = getChineseMetadataLanguage(language);
		const exactMatch =
			this.availableTranslations[metadataLanguage] ??
			this.qdcAvailableTranslations[metadataLanguage];
		if (exactMatch) return exactMatch;

		const normalizedLanguage = metadataLanguage.trim().toLowerCase();
		for (const translationsMap of [this.availableTranslations, this.qdcAvailableTranslations]) {
			for (const [key, value] of Object.entries(translationsMap)) {
				if (key.trim().toLowerCase() === normalizedLanguage) {
					return value;
				}
			}
		}

		// Utilise les métadonnées de traduction en anglais comme solution de repli
		const englishFallback =
			this.availableTranslations['English'] ?? this.qdcAvailableTranslations['English'];
		if (englishFallback) return englishFallback;

		for (const translationsMap of [this.availableTranslations, this.qdcAvailableTranslations]) {
			const firstValue = Object.values(translationsMap)[0];
			if (firstValue) return firstValue;
		}

		return null;
	}
});
