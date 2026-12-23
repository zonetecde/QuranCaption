import type { HomepageMessage } from '$lib/services/styles/StylePresetLibraryService';
const versionPattern = /^\d+\.\d+\.\d+$/;
/** Valide et localise une annonce sans interpréter de balisage.
 * @param {HomepageMessage|null} message Réponse API.
 * @param {string} language Langue active.
 * @param {string} platform Plateforme native.
 * @param {string|null} version Version installée.
 * @param {number} now Horloge.
 * @returns {HomepageMessage|null} Campagne applicable.
 */
export function announcement(
	message: HomepageMessage | null,
	language: string,
	platform: string,
	version: string | null,
	now = Date.now()
) {
	if (
		message?.enabled !== true ||
		typeof message.fingerprint !== 'string' ||
		!message.fingerprint.trim()
	)
		return null;
	const c = message.campaign;
	if (
		c &&
		(typeof c !== 'object' ||
			Array.isArray(c) ||
			(c.id !== undefined && (typeof c.id !== 'string' || !/^[a-zA-Z0-9._-]{0,80}$/.test(c.id))))
	)
		return null;
	if (
		(c?.startsAt && !(Date.parse(c.startsAt) <= now)) ||
		(c?.expiresAt && !(Date.parse(c.expiresAt) > now))
	)
		return null;
	if (
		c?.platforms &&
		(!Array.isArray(c.platforms) || (c.platforms.length && !c.platforms.includes(platform)))
	)
		return null;
	if (c?.minVersion || c?.maxVersion) {
		if (!version || !versionPattern.test(version)) return null;
		const compare = new Intl.Collator('en', { numeric: true });
		if (
			(c.minVersion &&
				(!versionPattern.test(c.minVersion) || compare.compare(version, c.minVersion) < 0)) ||
			(c.maxVersion &&
				(!versionPattern.test(c.maxVersion) || compare.compare(version, c.maxVersion) > 0))
		)
			return null;
	}
	const local = c?.translations?.[language];
	const title = local?.title || message.title,
		description = local?.description || message.description,
		button = local?.button || c?.button;
	if (
		typeof title !== 'string' ||
		!title.trim() ||
		title.length > 160 ||
		typeof description !== 'string' ||
		!description.trim() ||
		description.length > 2000 ||
		(button && typeof button !== 'string')
	)
		return null;
	if (
		!Array.isArray(message.imageUrls) ||
		message.imageUrls.length > 10 ||
		message.imageUrls.some((url) => typeof url !== 'string') ||
		[...message.imageUrls, message.playStoreUrl, message.qrCodeUrl].some(
			(url) =>
				url !== null &&
				(typeof url !== 'string' ||
					url.length > 2048 ||
					!/^https:\/\//i.test(url) ||
					!URL.canParse(url))
		)
	)
		return null;
	return {
		...message,
		title,
		description,
		button,
		imageUrls: [...new Set(message.imageUrls)],
		fingerprint: c?.id || message.fingerprint
	};
}
