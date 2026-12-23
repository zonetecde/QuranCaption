import { Clip } from '../clips/Clip.svelte.js';
import { SerializableBase } from '../../serialization/SerializableBase.js';
import { Track } from './Track.svelte.js';

export { Track };
export { AssetTrack } from './AssetTrack.svelte.js';
export {
	SubtitleTrack,
	type VisualMergeGroup,
	type VisualMergeSelection
} from './SubtitleTrack.svelte.js';
export { CustomTextTrack } from './CustomTextTrack.svelte.js';

// Enregistre les classes enfants pour la désérialisation automatique
SerializableBase.registerChildClass(Track, 'clips', Clip);
