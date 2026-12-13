import SpeakersManager from '$lib/classes/Speaker';
import { localLibrary, syncLibrary } from '$lib/services/translationCatalog.svelte';
import { Quran } from '$lib/classes/Quran';
import RecitersManager from '$lib/classes/Reciter';
import { loadSurahNameTranslations } from '$lib/services/QuranTextTagResolver.svelte';
import Settings from '$lib/classes/Settings.svelte';
import ModalManager from '$lib/components/modals/ModalManager';
import ExportService from '$lib/services/ExportService';
import QPCFontProvider from '$lib/services/FontProvider';
import { loadAllLocales } from '$lib/i18n/i18n-util.sync';
import { i18nObject } from '$lib/i18n/i18n-util';

import { AnalyticsService } from '$lib/services/AnalyticsService';
import { initializeClassRegistry } from '$lib/classes/ClassRegistry';

export const prerender = true;
export const ssr = false;

initializeClassRegistry();

const embedded = typeof window !== 'undefined' && window.parent !== window;

// Initialize PostHog on the main application surface
export const load = async () => {
	if (!embedded) {
		void AnalyticsService.init();
		AnalyticsService.trackAppOpened();
	}
	// Les deux surfaces de rendu doivent résoudre les mêmes noms dès la première image.
	await Promise.all([
		Settings.load(),
		RecitersManager.loadReciters(),
		SpeakersManager.loadSpeakers(),
		loadSurahNameTranslations()
	]);
};

// Load all i18n locales at startup
loadAllLocales();

// Load le Qur'an au démarrage de l'application
Quran.load();

QPCFontProvider.loadImportedFonts();

// Charge les exports
if (!embedded) ExportService.loadExports();

// Le catalogue du disque est prêt avant la première interaction. Le réseau reste facultatif.
if (!embedded && location.pathname !== '/exporter') {
	void localLibrary()
		.then(() => {
			void syncLibrary();
			void QPCFontProvider.loadLayout().catch(console.warn);
			window.setInterval(() => void syncLibrary(), 24 * 60 * 60 * 1000);
		})
		.catch(console.warn);
}

// main.ts ou entrypoint
window.addEventListener('error', (event) => {
	event.preventDefault();
	showErrorDialog(event.error);
});

window.addEventListener('unhandledrejection', (event) => {
	console.error(event);
	// event.preventDefault();
	// showErrorDialog(event.reason as Error);
});

function showErrorDialog(error: Error) {
	console.error(error);

	const L = i18nObject('en'); // fallback to English for error cases

	ModalManager.errorModal(
		L.common.unexpectedError(),
		L.common.sorryErrorMessage(),
		JSON.stringify(error, Object.getOwnPropertyNames(error), 2)
	);

	if (import.meta.env.PROD) {
		AnalyticsService.trackError(error);
	}
}
