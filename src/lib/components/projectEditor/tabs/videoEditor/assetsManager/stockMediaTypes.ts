export type StockMediaSource = 'pexels' | 'pixabay' | 'pinterest';

export type StockMediaType = 'all' | 'photo' | 'video';

export interface StockMediaResult {
	id: string;
	source: StockMediaSource;
	type: 'photo' | 'video';
	previewUrl: string;
	thumbnailUrl: string;
	downloadUrl: string;
	previewVideoUrl: string;
	width: number;
	height: number;
	duration?: number;
	authorName: string;
	authorUrl: string;
	pageUrl: string;
}

/**
 * Calcule le rapport utilisé pour afficher et répartir les vignettes.
 * @param {StockMediaResult} result Média à afficher.
 * @returns {number} Rapport largeur sur hauteur de la vignette.
 */
export function stockMediaRatio(result: StockMediaResult): number {
	return Math.max(0.7, Math.min(1.5, result.width / Math.max(1, result.height)));
}

export interface StockMediaLibraryState {
	searchQuery: string;
	source: StockMediaSource;
	mediaType: StockMediaType;
	results: StockMediaResult[];
	isLoading: boolean;
	error: string | null;
	page: number;
	hasMore: boolean;
	downloadingId: string | null;
}
