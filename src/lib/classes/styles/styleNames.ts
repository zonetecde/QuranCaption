import type subtitles from './definitions/styles';
import type globalStyles from './definitions/globalStyles';
import type customText from './definitions/customText';
import type { customTextStyles as composites } from './definitions/compositeStyles';
/** Valeurs possibles pour les catégories de l'éditeur de styles. */
export type StyleCategoryName =
	| 'text'
	| 'positioning'
	| 'background'
	| 'shadow'
	| 'outline'
	| 'border'
	| 'line-background'
	| 'effects'
	| 'word-by-word-highlight'
	| 'general'
	| 'overlay'
	| 'video-frame'
	| 'audio-visualizer'
	| 'surah-name'
	| 'reciter-name'
	| 'verse-number'
	| 'ayah-container'
	| 'creator-text';

type CategoryDefinition =
	| (typeof subtitles)[number]
	| (typeof globalStyles)[number]
	| typeof customText;

/** Identifiers follow the editable catalog, including nested text properties. */
export type StyleName =
	| CategoryDefinition['styles'][number]['id']
	| (typeof composites)[number]['id'];
