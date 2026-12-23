import { SerializableBase } from '../serialization/SerializableBase.js';
import { Category } from './Category.svelte.js';
import { Style } from './Style.svelte.js';
import { StylesData } from './StylesData.svelte.js';
import { VideoStyle } from './VideoStyle.svelte.js';

export { Category, Style, StylesData, VideoStyle };
export type * from './types.js';

SerializableBase.registerChildClass(VideoStyle, 'styles', StylesData);
SerializableBase.registerChildClass(StylesData, 'categories', Category);
SerializableBase.registerChildClass(Category, 'styles', Style);
