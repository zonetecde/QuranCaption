import { derived } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';
import type transcript from '$lib/i18n/en/editor/transcript';

type Labels = Record<keyof typeof transcript.speechComposer, () => string>;
export const speech = derived(
	LL,
	({ editor }) => (editor as unknown as { speechComposer: Labels }).speechComposer
);
