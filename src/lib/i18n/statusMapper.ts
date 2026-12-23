import type { Status } from '$lib/classes/project/Status';
import type { TranslationFunctions } from './i18n-types';

/**
 * Retourne le libellé i18n correspondant au statut.
 * @param {Status} status - Le statut à traduire.
 * @param {TranslationFunctions} LL - Les fonctions de traduction.
 * @returns {string} Le libellé traduit, ou le statut brut si non trouvé.
 */
export function getStatusLabel(status: Status, LL: TranslationFunctions): string {
	const keyMap: Record<string, keyof TranslationFunctions['status']> = {
		'Not Set': 'notSet',
		'To Caption': 'toCaption',
		'To Translate': 'toTranslate',
		'To Review': 'toReview',
		'To Export': 'toExport',
		Exported: 'exported'
	};
	const key = keyMap[status.status];
	return key ? LL.status[key]() : status.status;
}
