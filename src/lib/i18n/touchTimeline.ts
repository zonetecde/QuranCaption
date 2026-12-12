import { derived } from 'svelte/store';
import LL from './i18n-svelte';
import type editor from './en/editor';

type TimelineLabels = { [K in keyof typeof editor.touchTimeline]: () => string };

export const touchTimeline = derived(
	LL,
	({ editor }) => Reflect.get(editor, 'touchTimeline') as TimelineLabels
);
