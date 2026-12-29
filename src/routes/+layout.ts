import { isTauri } from '@tauri-apps/api/core';
import { globalState } from '$lib/runes/globalState.svelte';
import SpeakersManager from '$lib/classes/project/Speaker';
import { syncLibrary } from '$lib/services/translations/translationCatalog.svelte';
import { loadHafsSmart } from '$lib/services/quran/hafsSmart';
import { Quran } from '$lib/classes/quran/Quran';
import RecitersManager from '$lib/classes/quran/Reciter';
import { loadSurahNameTranslations } from '$lib/services/quran/QuranTextTagResolver.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import ModalManager from '$lib/components/modals/ModalManager';
import ExportService from '$lib/services/export/ExportService';
import QPCFontProvider from '$lib/services/styles/FontProvider';
import { loadAllLocales } from '$lib/i18n/i18n-util.sync';
import { i18nObject } from '$lib/i18n/i18n-util';

import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';

export const prerender = true;
export const ssr = false;

if (import.meta.env.VITE_IOS_SMOKE === '1' && import.meta.env.TAURI_ENV_PLATFORM === 'ios') {
	/** Conserve les erreurs de démarrage avant le montage de l'éditeur sur simulateur.
	 * @param {unknown} reason Erreur non interceptée.
	 * @returns {Promise<void>} Diagnostic joint aux captures.
	 */
	async function report(reason: unknown) {
		const { writeTextFile, BaseDirectory } = await import('@tauri-apps/plugin-fs');
		await writeTextFile('ios-boot.log', String(reason) + '\n' + (reason as Error)?.stack + '\n', {
			baseDir: BaseDirectory.Document,
			append: true
		}).catch(console.error);
	}
	window.addEventListener('error', (event) => void report(event.error));
	window.addEventListener('unhandledrejection', (event) => void report(event.reason));
}

initializeClassRegistry();

let exportsLoaded = false;
const embedded = typeof window !== 'undefined' && window.parent !== window;

// Initialize PostHog on the main application surface
export const load = async () => {
	if (!embedded) {
		void AnalyticsService.init();
		AnalyticsService.trackAppOpened();
	}
	// Les deux surfaces de rendu doivent résoudre les mêmes noms dès la première image.
	await Promise.all([
		!embedded && location.pathname !== '/exporter' && loadHafsSmart().catch(console.warn),
		Settings.load(),
		RecitersManager.loadReciters(),
		SpeakersManager.loadSpeakers(),
		loadSurahNameTranslations()
	]).catch((error) => {
		AnalyticsService.diagnose('startup', 'initialize', error);
		throw error;
	});
	if (!embedded && location.pathname !== '/exporter' && !exportsLoaded) {
		exportsLoaded = true;
		if (isTauri() && globalState.settings && !globalState.settings.legacySettingsImported) {
			const { migrateSettings } = await import('$lib/services/project/migration/settings');
			await migrateSettings(globalState.settings);
		}
		await ExportService.loadExports().catch((error) => {
			AnalyticsService.diagnose('export_history', 'read', error);
			console.error(error);
		});
	}
};

// Load all i18n locales at startup
loadAllLocales();

// Load le Qur'an au démarrage de l'application
Quran.load();

QPCFontProvider.loadImportedFonts();

// La première synchronisation est gérée par l’écran d’accueil.
if (!embedded && location.pathname !== '/exporter')
	window.setInterval(() => void syncLibrary(), 24 * 60 * 60 * 1000);

let errorDialogOpen = false;
window.addEventListener('error', (event) => {
	event.preventDefault();
	const error = event.error ?? event.message;
	if (import.meta.env.PROD)
		AnalyticsService.trackError(error, 'exception', event.lineno, event.colno, event.filename);
	// Le navigateur reporte ces mesures à l’image suivante, sans exception applicative.
	if (
		event.error == null &&
		(event.message === 'ResizeObserver loop completed with undelivered notifications.' ||
			event.message === 'ResizeObserver loop limit exceeded')
	)
		return;
	console.error(error);
	if (!errorDialogOpen) void showErrorDialog(error);
});

window.addEventListener('unhandledrejection', (event) => {
	console.error(event);
	if (import.meta.env.PROD) AnalyticsService.trackError(event.reason, 'rejection');
});

/**
 * @param {unknown} error Première erreur de la série.
 * @returns {Promise<void>} Autorise une nouvelle alerte à la fermeture de la précédente.
 */
async function showErrorDialog(error: unknown): Promise<void> {
	errorDialogOpen = true;
	let details = '';
	try {
		if (error != null) details = JSON.stringify(error, Object.getOwnPropertyNames(error), 2);
	} catch {
		// Circular objects cannot be displayed as JSON.
	}

	try {
		const L = i18nObject('en'); // fallback to English for error cases
		await ModalManager.errorModal(
			L.common.unexpectedError(),
			L.common.sorryErrorMessage(),
			details
		);
	} finally {
		errorDialogOpen = false;
	}
}
