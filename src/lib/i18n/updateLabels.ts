import { derived } from 'svelte/store';
import LL from './i18n-svelte';
import type updates from './en/home/updates';

type UpdateLabel =
	| 'checkForUpdates'
	| 'updateHistory'
	| 'noReleaseNotes'
	| 'upToDate'
	| 'checkUnavailable'
	| 'playUnavailable'
	| 'openGooglePlay'
	| 'updateTo'
	| 'restartUpdate'
	| 'importantUpdate'
	| 'criticalUpdate';

export const updateLabels = derived(
	LL,
	({ home }) =>
		home as typeof home &
			Record<UpdateLabel & keyof typeof updates, () => string> & {
				versionsBehind: (args: { count: number }) => string;
			}
);
