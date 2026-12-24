import { derived } from 'svelte/store';
import LL from './i18n-svelte';

type LocalTimingLabels = {
	localTimingTitle: () => string;
	localTimingDetails: () => string;
	autoTimeSubtitles: () => string;
	localTimingReading: () => string;
	localWordReadings: () => string;
	localTimingUpdate: () => string;
	localTimingData: (args: { size: string }) => string;
	localTimingReplace: () => string;
	restoreWordTimings: () => string;
	localTimingFetch: () => string;
	computeMissingTimings: () => string;
};

export const localTimingLabels = derived(
	LL,
	({ editor }) => editor as typeof editor & LocalTimingLabels
);
