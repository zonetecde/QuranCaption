import { derived } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';
import type library from '$lib/i18n/en/style/library';

type Labels = Record<keyof typeof library.studio, () => string>;
export const studioLabels = derived(
	LL,
	({ style }) => (style as unknown as { studio: Labels }).studio
);
