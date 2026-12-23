import { derived } from 'svelte/store';
import LL from './i18n-svelte';
import type presets from './en/style/presets';

type Labels = {
	[K in keyof typeof presets.studioPresets]: K extends 'warning'
		? (params: { preset: string; project: string }) => string
		: () => string;
};

export const studioPresets = derived(
	LL,
	({ style }) => (style as unknown as { studioPresets: Labels }).studioPresets
);
