import { describe, expect, it } from 'vitest';

import {
	DONATION_PROMPT_COOLDOWN_MS,
	shouldShowDonationPrompt
} from '$lib/services/app/SupportPromptService';

describe('shouldShowDonationPrompt', () => {
	it('returns true when last close timestamp is the epoch', () => {
		const now = Date.now();
		expect(shouldShowDonationPrompt(new Date(0).toISOString(), now)).toBe(true);
	});

	it('returns false when prompt was closed recently', () => {
		const now = Date.now();
		const recent = new Date(now - DONATION_PROMPT_COOLDOWN_MS + 1).toISOString();
		expect(shouldShowDonationPrompt(recent, now)).toBe(false);
	});

	it('returns true exactly at the cooldown boundary', () => {
		const now = Date.now();
		const atBoundary = new Date(now - DONATION_PROMPT_COOLDOWN_MS).toISOString();
		expect(shouldShowDonationPrompt(atBoundary, now)).toBe(true);
	});

	it('returns true when timestamp is invalid', () => {
		expect(shouldShowDonationPrompt('not-a-date', Date.now())).toBe(true);
	});

	it('accepts Date instances without forcing visibility', () => {
		const now = Date.now();
		const recent = new Date(now - DONATION_PROMPT_COOLDOWN_MS + 1);
		expect(shouldShowDonationPrompt(recent, now)).toBe(false);
	});
});

import { choosePrompt, homePrompts, DAY } from '$lib/services/app/SupportPromptService';
import { announcement } from '$lib/services/app/announcement';
import { expect as check, it as scenario } from 'vitest';
const start = Date.UTC(2026, 0, 1);
const home = { announcement: false, donation: true } as const;
const monitor = { space: 'monitor', blocked: false, reflection: false, success: true } as const;
const prefs = {
	successfulVideos: 0,
	supportSeenAt: 0,
	testimonialUntil: 0,
	reflectionUntil: 0,
	lastClosedDonationBanner: '',
	lastClosedDonationPromptModal: '',
	hideReflectionPromptAfterExport: false,
	ignoredVersion: '',
	delayedVersion: '',
	lastClosedUpdateModal: ''
};
scenario('gates support by successes and allows simultaneous home cards', () => {
	for (const successfulVideos of [0, 1, 2, 3]) {
		const ui = { ...prefs, successfulVideos };
		check(homePrompts(ui, home, start).donation).toBe(successfulVideos > 0);
		check(choosePrompt(ui, monitor, start)).toBe(successfulVideos === 3 ? 'testimonial' : null);
		check(choosePrompt(ui, { ...monitor, blocked: true }, start)).toBeNull();
		check(choosePrompt(ui, { ...monitor, reflection: true }, start)).toBe('reflection');
		check(homePrompts(ui, { ...home, version: '4.1.0', announcement: true }, start)).toEqual({
			announcement: true,
			update: true,
			donation: successfulVideos > 0
		});
	}
});
scenario('preserves exact deadlines across serialized settings', () => {
	for (const days of [14, 30]) {
		const ui = JSON.parse(
			JSON.stringify({
				...prefs,
				successfulVideos: 3,
				supportSeenAt: start,
				testimonialUntil: start + days * DAY,
				lastClosedDonationPromptModal: new Date(start).toISOString(),
				reflectionUntil: start + 7 * DAY
			})
		);
		check(homePrompts(ui, home, start + 7 * DAY - 1).donation).toBe(false);
		check(homePrompts(ui, home, start + 7 * DAY).donation).toBe(true);
		check(choosePrompt(ui, monitor, start + days * DAY - 1)).toBeNull();
		check(choosePrompt(ui, monitor, start + days * DAY)).toBe('testimonial');
		const render = { ...monitor, success: false, reflection: true };
		check(choosePrompt(ui, render, start + 7 * DAY - 1)).toBeNull();
		check(
			choosePrompt({ ...ui, hideReflectionPromptAfterExport: true }, render, start + 7 * DAY)
		).toBeNull();
		check(choosePrompt(ui, render, start + 7 * DAY)).toBe('reflection');
	}
});
scenario('scopes update reminders to a release', () => {
	const ui = {
		...prefs,
		ignoredVersion: '4.0.1',
		delayedVersion: '4.0.2',
		lastClosedUpdateModal: new Date(start).toISOString()
	};
	check(homePrompts(ui, { ...home, version: '4.0.1' }, start).update).toBe(false);
	check(homePrompts(ui, { ...home, version: '4.0.2' }, start + 7 * DAY - 1).update).toBe(false);
	check(homePrompts(ui, { ...home, version: '4.0.2' }, start + 7 * DAY).update).toBe(true);
	check(homePrompts(ui, { ...home, version: '4.0.3' }, start).update).toBe(true);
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
