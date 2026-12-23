import { derived } from 'svelte/store';
import LL from './i18n-svelte';
import type labels from './en/settings/preferences';

type Labels = Record<keyof typeof labels.preferences, () => string>;
export const preferences = derived(
	LL,
	({ settings }) => (settings as unknown as { preferences: Labels }).preferences
);
