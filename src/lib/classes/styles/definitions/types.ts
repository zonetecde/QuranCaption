import type { StyleCategoryUiMetadata, StyleValueType } from '../types';
import type { TimedOverlayRange } from '$lib/services/styles/TimedOverlayRanges';

export type PropertyDefinition = {
	id: string;
	name: string;
	description: string;
	icon: string;
} & (
	| {
			valueType: 'number' | 'time';
			value: number;
			valueMin?: number;
			valueMax?: number;
			step?: number;
	  }
	| { valueType: 'boolean'; value: boolean }
	| { valueType: 'dimension'; value: { width: number; height: number } }
	| { valueType: 'time-ranges'; value: TimedOverlayRange[] }
	| { valueType: 'select'; value: string; options: string[] }
	| {
			valueType: Exclude<
				StyleValueType,
				'number' | 'time' | 'boolean' | 'dimension' | 'time-ranges' | 'select'
			>;
			value: string;
			options?: string[];
	  }
);
export type CategoryDefinition = {
	id: string;
	name: string;
	description: string;
	icon: string;
	ui?: StyleCategoryUiMetadata;
	styles: PropertyDefinition[];
};
