import { derived } from 'svelte/store';
import LL from './i18n-svelte';
import type donation from './en/donation';
export const promptLabels = derived(
	LL,
	({ donation: labels }) => labels as unknown as Record<keyof typeof donation, () => string>
);
