import { derived } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';
import type library from '$lib/i18n/en/style/library';

type Labels = {
	[K in keyof typeof library.wordStyles]: K extends 'lockedBy' | 'cappedBy'
		? (args: { setting: string }) => string
		: () => string;
};
export const wordLabels = derived(
	LL,
	({ style }) => (style as unknown as { wordStyles: Labels }).wordStyles
);
