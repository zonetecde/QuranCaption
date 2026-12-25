import type {
	CommunityPresetOrientation,
	CommunityPresetSort,
	CommunityPresetTag,
	CommunityStylePreset
} from '$lib/services/styles/StylePresetLibraryService';

export type {
	CommunityPresetOrientation,
	CommunityPresetSort,
	CommunityPresetTag,
	CommunityStylePreset
};

/** État réactif complet de la librairie de presets (stocké dans globalState.presetLibrary). */
export type PresetLibraryState = {
	publishMode: boolean;
	preview?: import('$lib/classes/project/Project').Project;
	publication?: import('$lib/classes/styles').VideoStyleFileData;
	previewLabel?: string;
	previewHint?: string;
	previewMode?: 'hover' | 'apply';
	autoPreview?: boolean;
	mine?: boolean;

	// Navigation communauté
	communitySearchQuery: string;
	selectedTag: string;
	selectedOrientation: CommunityPresetOrientation | 'all';
	selectedSort: CommunityPresetSort;
	nextCursor?: string | null;
	communityPresets: CommunityStylePreset[];
	popularTags: CommunityPresetTag[];
	isLoadingCommunity: boolean;
	communityError: string | null;
	downloadingPresetId: string | null;
	likingPresetId: string | null;
	likedPresetIds: Set<string>;

	// Publication
	publishName: string;
	publishAuthorName: string;
	publishDescription: string;
	publishTags: string;

	// Presets locaux
	localSearchQuery: string;
};

export type Card =
	| CommunityStylePreset
	| import('$lib/classes/settings/Settings.svelte').SavedVideoStylePreset;
