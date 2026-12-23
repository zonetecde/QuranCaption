import { derived } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';
import type translations from '$lib/i18n/en/editor/translations';

type Labels = Record<keyof typeof translations.translationDesk, () => string>;
export const labels = derived(
	LL,
	({ editor }) => (editor as unknown as { translationDesk: Labels }).translationDesk
);
export const statuses = derived(
	LL,
	({ editor, translations, status }): Record<string, string> => ({
		'to translate': status.toTranslate(),
		'ai translated': translations.aiTranslatedStatus(),
		'to review': editor.toReview(),
		'ai error': editor.aiError(),
		error: editor.errorStatus(),
		'ai trimmed': editor.aiTrimmed(),
		'automatically trimmed': editor.automaticallyTrimmed(),
		community: editor.translationDesk.communityStatus(),
		fetched: editor.fetched(),
		reviewed: editor.reviewed(),
		'completed by default': editor.completedByDefault(),
		undefined: editor.undefinedStatus()
	})
);
