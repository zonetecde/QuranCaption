import type { Style } from '$lib/classes/styles';

export type StyleControlValue = Style['value'];
export type ApplyStyleControlValue = (value: StyleControlValue) => void;
