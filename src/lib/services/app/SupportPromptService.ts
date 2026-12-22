export const DONATION_PROMPT_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;

function parseLastClosed(lastClosedDonationPromptModal: string | Date | undefined): Date | null {
	if (!lastClosedDonationPromptModal) return null;
	const parsed =
		lastClosedDonationPromptModal instanceof Date
			? lastClosedDonationPromptModal
			: new Date(lastClosedDonationPromptModal);
	return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function shouldShowDonationPrompt(
	lastClosedDonationPromptModal: string | Date | undefined,
	now: number = Date.now()
): boolean {
	const parsed = parseLastClosed(lastClosedDonationPromptModal);
	if (!parsed) return true;

	return now - parsed.getTime() >= DONATION_PROMPT_COOLDOWN_MS;
}

export function getDonationPromptDelayMs(
	lastClosedDonationPromptModal: string | Date | undefined,
	now: number = Date.now()
): number {
	const parsed = parseLastClosed(lastClosedDonationPromptModal);
	if (!parsed) return 0;

	return Math.max(0, parsed.getTime() + DONATION_PROMPT_COOLDOWN_MS - now);
}

export const DAY = 86400000;
export type Prompt = 'announcement' | 'update' | 'donation' | 'reflection' | 'testimonial';
type Preferences = {
	successfulVideos: number;
	supportSeenAt: number;
	testimonialUntil: number;
	reflectionUntil: number;
	lastClosedDonationBanner: string;
	lastClosedDonationPromptModal: string;
	hideReflectionPromptAfterExport: boolean;
	ignoredVersion: string;
	delayedVersion: string;
	lastClosedUpdateModal: string;
};

/** Vérifie le délai commun aux sollicitations de soutien.
 * @param {Preferences} prefs Préférences locales.
 * @param {number} now Horloge en millisecondes.
 * @returns {boolean} Délai écoulé.
 */
function supportAvailable(prefs: Preferences, now: number): boolean {
	return (
		now >=
		Math.max(
			prefs.supportSeenAt || 0,
			Date.parse(prefs.lastClosedDonationBanner) || 0,
			Date.parse(prefs.lastClosedDonationPromptModal) || 0
		) +
			7 * DAY
	);
}

/** Évalue séparément les cartes de l'accueil.
 * @param {Preferences} prefs Préférences locales.
 * @param {object} context Candidats validés pour l'accueil.
 * @param {number} now Horloge en millisecondes.
 * @returns {object} Visibilité de chaque carte.
 */
export function homePrompts(
	prefs: Preferences,
	context: { announcement: boolean; version?: string; donation: boolean },
	now = Date.now()
) {
	const { announcement, version, donation } = context;
	return {
		announcement,
		update:
			!!version &&
			version !== prefs.ignoredVersion &&
			(version !== prefs.delayedVersion ||
				now >= Date.parse(prefs.lastClosedUpdateModal) + 7 * DAY),
		donation: donation && prefs.successfulVideos >= 1 && supportAvailable(prefs, now)
	};
}

/** Sélectionne une carte pour l'emplacement actif.
 * @param {Preferences} prefs Préférences locales.
 * @param {object} context Candidats validés pour cet écran.
 * @param {number} now Horloge en millisecondes.
 * @returns {Prompt | null} Carte prioritaire.
 */
export function choosePrompt(
	prefs: Preferences,
	context: { space: 'monitor'; reflection: boolean; success: boolean; blocked: boolean },
	now = Date.now()
): Prompt | null {
	if (context.blocked) return null;
	if (
		context.reflection &&
		!prefs.hideReflectionPromptAfterExport &&
		now >= (prefs.reflectionUntil || 0)
	)
		return 'reflection';
	return supportAvailable(prefs, now) &&
		context.success &&
		prefs.successfulVideos >= 3 &&
		now >= (prefs.testimonialUntil || 0) &&
		shouldShowDonationPrompt(prefs.lastClosedDonationPromptModal, now)
		? 'testimonial'
		: null;
}
