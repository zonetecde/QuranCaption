export const DAY = 86400000;
export const REMINDER_DELAY = 7 * DAY;

type Preferences = {
	successfulVideos: number;
	donationClosedAt: number;
	updateReminder: { version: string; until: number } | null;
	dismissedCampaigns: string[];
	testimonialUntil: number;
	reflectionUntil: number;
	hideReflectionPromptAfterExport: boolean;
};

/** Début du mois local suivant.
 * @param {number} time Date de référence en millisecondes.
 * @returns {number} Première seconde de la prochaine campagne.
 */
export function nextMonth(time: number): number {
	const date = new Date(time);
	return new Date(date.getFullYear(), date.getMonth() + 1, 1).getTime();
}

/** Évalue séparément les cartes et leurs échéances, même si la page reste ouverte.
 * @param {Preferences} prefs Préférences locales.
 * @param {object} context Campagne et offre validées pour cet appareil.
 * @param {number} now Horloge en millisecondes.
 * @returns {object} Visibilités et prochaine échéance locale.
 */
export function homePrompts(
	prefs: Preferences,
	context: { campaign?: string; version?: string },
	now = Date.now()
) {
	const { campaign, version } = context;
	const closed = prefs.donationClosedAt;
	const donationAt = closed ? Math.min(closed + REMINDER_DELAY, nextMonth(closed)) : 0;
	const reminder = prefs.updateReminder;
	const updateAt = reminder && reminder.version === version ? reminder.until : 0;
	return {
		announcement: !!campaign && !prefs.dismissedCampaigns.includes(campaign),
		update: !!version && now >= updateAt,
		donation: prefs.successfulVideos >= 1 && now >= donationAt,
		nextChange: Math.min(
			donationAt > now ? donationAt : Infinity,
			updateAt > now ? updateAt : Infinity
		)
	};
}

/** Sélectionne l'invitation du moniteur d'export.
 * @param {Preferences} prefs Préférences locales.
 * @param {object} context État de la file.
 * @param {number} now Horloge en millisecondes.
 * @returns {'reflection' | 'testimonial' | null} Invitation éligible.
 */
export function choosePrompt(
	prefs: Preferences,
	context: { reflection: boolean; success: boolean; blocked: boolean },
	now = Date.now()
) {
	if (context.blocked) return null;
	if (context.reflection && !prefs.hideReflectionPromptAfterExport && now >= prefs.reflectionUntil)
		return 'reflection';
	return context.success && prefs.successfulVideos >= 3 && now >= prefs.testimonialUntil
		? 'testimonial'
		: null;
}
