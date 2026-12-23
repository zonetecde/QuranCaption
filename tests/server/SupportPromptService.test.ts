import { expect, it } from 'vitest';
import { DAY, homePrompts } from '$lib/services/app/SupportPromptService';

const start = new Date(2026, 11, 1).getTime();
const prefs = {
	successfulVideos: 1,
	donationClosedAt: 0,
	updateReminder: null,
	dismissedCampaigns: [],
	testimonialUntil: 0,
	reflectionUntil: 0,
	hideReflectionPromptAfterExport: false
};
it('keeps the first successful export eligible across impressions and restarts', () => {
	const state = { ...prefs, supportSeenAt: start, ignoredVersion: 'windows:4.0.1' };
	for (const now of [start, start + 1, start + DAY]) {
		expect(homePrompts(state, { version: 'windows:4.0.1' }, now)).toMatchObject({
			donation: true,
			update: true
		});
	}
	expect(homePrompts(JSON.parse(JSON.stringify(state)), {}, start + DAY).donation).toBe(true);
});
it('ends an explicit dismissal at exactly seven days or the next local month', () => {
	for (const [closed, deadline] of [
		[start, start + 7 * DAY],
		[new Date(2026, 11, 29, 18).getTime(), new Date(2027, 0, 1).getTime()]
	]) {
		const ui = { ...prefs, donationClosedAt: closed };
		expect(homePrompts(ui, {}, closed)).toMatchObject({ donation: false, nextChange: deadline });
		expect(homePrompts(ui, {}, deadline - 1).donation).toBe(false);
		expect(homePrompts(ui, {}, deadline).donation).toBe(true);
		expect(homePrompts(ui, {}, deadline + 1).donation).toBe(true);
	}
});
