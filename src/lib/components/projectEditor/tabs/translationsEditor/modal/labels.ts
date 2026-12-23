import { derived } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';
export const labels = derived(LL, ({ translations }) => translations.catalog);
