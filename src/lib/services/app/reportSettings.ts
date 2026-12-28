import { get } from 'svelte/store';
import { renderDiagnostics } from './analyticsDiagnostics';
import type Settings from '$lib/classes/settings/Settings.svelte';

/** @param {string} key Nom de propriété ou de paramètre d’URL. @returns {boolean} Donnée d’authentification ou identifiant privé. */
function isCredential(key: string): boolean {
	return /(?:apiKeys?|token|^tokens|(?:auth|access|refresh)Tokens|password|secret|privateKey|authorization|credentials?|cookie|(?:device|user|account|client|session|installation|private)Id)$/i.test(
		key.replace(/[-_]/g, '')
	);
}

/** @param {Settings} settings Préférences actives. @returns {Blob} Paramètres enregistrables sans les données d’authentification. */
export function reportSettings(settings: Settings): Blob {
	const snapshot = settings.toJSON();
	const diagnostics = get(renderDiagnostics);
	if (diagnostics) snapshot.renderDiagnostics = diagnostics;
	const json = JSON.stringify(snapshot, (key, value) => {
		if (isCredential(key)) return undefined;
		if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || !URL.canParse(value))
			return value;

		const url = new URL(value);
		const secrets = [...url.searchParams.keys()].filter(
			(name) => isCredential(name) || /^(key|signature|sig)$/i.test(name)
		);
		if (!url.username && !url.password && !secrets.length) return value;
		url.username = url.password = '';
		for (const name of secrets) url.searchParams.delete(name);
		return url.href;
	});
	return new Blob([json], { type: 'application/json' });
}
