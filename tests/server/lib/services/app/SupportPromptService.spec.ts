import { expect as check, it as scenario } from 'vitest';
import { choosePrompt, DAY, homePrompts } from '$lib/services/app/SupportPromptService';
import { announcement } from '$lib/services/app/announcement';
const start = new Date(2026, 0, 1).getTime();
const home = { campaign: 'first', version: 'windows:4.0.1' };
const monitor = { blocked: false, reflection: false, success: true };
const prefs = {
	successfulVideos: 0,
	donationClosedAt: 0,
	updateReminder: null,
	dismissedCampaigns: [],
	testimonialUntil: 0,
	reflectionUntil: 0,
	hideReflectionPromptAfterExport: false
};
scenario('keeps the home cards independent of all export prompts', () => {
	for (const successfulVideos of [0, 1, 2, 3]) {
		const ui = { ...prefs, successfulVideos };
		check(homePrompts(ui, home, start)).toMatchObject({
			donation: successfulVideos >= 1,
			announcement: true,
			update: true
		});
		check(choosePrompt({ ...ui, donationClosedAt: start }, monitor, start)).toBe(
			successfulVideos === 3 ? 'testimonial' : null
		);
		check(choosePrompt(ui, { ...monitor, blocked: true }, start)).toBeNull();
		const render = { ...monitor, reflection: true, success: false };
		check(
			choosePrompt({ ...ui, donationClosedAt: start, testimonialUntil: start + DAY }, render, start)
		).toBe('reflection');
		check(choosePrompt({ ...ui, hideReflectionPromptAfterExport: true }, render, start)).toBeNull();
		check(choosePrompt({ ...ui, reflectionUntil: start + DAY }, render, start)).toBeNull();
		check(
			homePrompts(
				{ ...ui, testimonialUntil: start + DAY, reflectionUntil: start + DAY },
				home,
				start
			).donation
		).toBe(successfulVideos >= 1);
	}
});
scenario('respects review deadlines and a new release bypasses the previous reminder', () => {
	for (const days of [7, 14, 30]) {
		const ui = { ...prefs, successfulVideos: 3, testimonialUntil: start + days * DAY };
		check(choosePrompt(ui, monitor, ui.testimonialUntil - 1)).toBeNull();
		check(choosePrompt(ui, monitor, ui.testimonialUntil)).toBe('testimonial');
	}
	const ui = {
		...prefs,
		successfulVideos: 1,
		updateReminder: { version: home.version, until: start + 7 * DAY }
	};
	check(homePrompts(ui, home, start + 7 * DAY - 1)).toMatchObject({
		update: false,
		announcement: true,
		donation: true
	});
	check(homePrompts(ui, home, start + 7 * DAY).update).toBe(true);
	check(homePrompts(ui, { ...home, version: 'windows:4.0.2' }, start + 2 * DAY).update).toBe(true);
	check(homePrompts(ui, {}, start).update).toBe(false);
});
scenario('validates campaign schedules, identity, links and targeting', () => {
	const m = {
		enabled: true,
		title: 'A',
		description: 'B',
		playStoreUrl: null,
		qrCodeUrl: null,
		imageUrls: [],
		updatedAt: '',
		fingerprint: 'hash',
		campaign: {
			id: 'stable',
			platforms: ['windows'],
			expiresAt: new Date(start + 1).toISOString(),
			minVersion: '4.0.9',
			translations: { fr: { title: 'Titre' } }
		}
	};
	check(announcement(m, 'fr', 'windows', '4.0.10', start)).toMatchObject({
		title: 'Titre',
		fingerprint: 'stable'
	});
	check(announcement(m, 'en', 'windows', '4.0.10', start + 1)).toBeNull();
	check(announcement(m, 'fr', 'android', '4.0.10', start)).toBeNull();
	check(
		announcement({ ...m, playStoreUrl: 'javascript:void(0)' }, 'en', 'windows', '4.0.10', start)
	).toBeNull();
});
