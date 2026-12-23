import { derived } from 'svelte/store';
import LL from './i18n-svelte';
import type wordTiming from './en/editor/wordTiming';

type Labels = {
	[K in keyof typeof wordTiming.wordTimingWorkspace]: K extends 'marks'
		? (params: { count: number; total: number }) => string
		: K extends 'wordProgress'
			? (params: { index: number; total: number }) => string
			: K extends 'instruction' | 'startHint'
				? (params: { key: string }) => string
				: () => string;
};

export const wordTimingLabels = derived(
	LL,
	({ editor }) => (editor as unknown as { wordTimingWorkspace: Labels }).wordTimingWorkspace
);
