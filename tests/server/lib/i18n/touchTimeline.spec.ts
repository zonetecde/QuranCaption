import { get } from 'svelte/store';
import { afterEach, expect, it } from 'vitest';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { locales } from '$lib/i18n/i18n-util';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { formatTimelineError, touchTimeline } from '$lib/i18n/touchTimeline';

afterEach(() => {
	loadLocale('en');
	setLocale('en');
});

it.each(locales)('explains native timeline resource limits in %s', (locale) => {
	loadLocale(locale);
	setLocale(locale);
	const labels = get(touchTimeline);
	const message = labels.resourceLimit();
	expect(message).not.toBe('');
	expect(formatTimelineError('Error: MULTITRACK_RESOURCE_LIMIT', labels)).toBe(message);
	expect(formatTimelineError('Native decode failed', labels)).toBe('Native decode failed');
});
