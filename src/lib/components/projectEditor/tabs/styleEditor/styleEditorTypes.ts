import type { TranslationFunctions } from '$lib/i18n/i18n-types';
import type { Style } from '$lib/classes/VideoStyle.svelte';

export type StylePanel = {
	id: string;
	icon: string;
	label: string;
	categoryIds: string[];
	order?: number;
	categoryNavigation?: boolean;
	customContent?: boolean;
};

export type StyleGroupCopyKey = Extract<keyof TranslationFunctions['style'], `group${string}`>;

export type StyleControlGroup = {
	label?: StyleGroupCopyKey;
	layerControl?: boolean;
	styles: Style[];
};

export type StyleUiCopyKey =
	| 'onScreenElements'
	| 'customElements'
	| 'noCustomElements'
	| 'noMatchingStyles'
	| 'fontControlledByMushaf'
	| StyleGroupCopyKey;
