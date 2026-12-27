import { openUrl } from '@tauri-apps/plugin-opener';
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(), openPath: vi.fn() }));
import DonationProgressBar, {
	donationProgress
} from '$lib/components/home/DonationProgressBar.svelte';
import { isAndroid } from '$lib/platform/capabilities';
import HomepageMessageBanner from '$lib/components/home/HomepageMessageBanner.svelte';
import SettingsPanel from '$lib/components/settings/Settings.svelte';
import { Quran } from '$lib/classes/quran/Quran';
import ExportService, { applyExportProgress } from '$lib/services/export/ExportService';
import { test, vi, expect, afterEach } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render, cleanup } from 'vitest-browser-svelte';
import { tick } from 'svelte';
import '../../../../../src/app.css';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import Settings from '$lib/classes/settings/Settings.svelte';
import ModalManager from '$lib/components/modals/ModalManager';
import HomePrompts from '$lib/components/home/HomePrompts.svelte';
import Home from '$lib/components/home/Home.svelte';
import Monitor from '$lib/components/export/ExportMonitor.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { BatchService } from '$lib/services/batch/BatchService';
import { VersionService } from '$lib/services/app/VersionService.svelte';
import { promptSession } from '$lib/services/app/promptSession.svelte';
import Exportation, { ExportState } from '$lib/classes/export/Exportation.svelte';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';
vi.mock('$lib/services/app/UserAttentionService', () => ({ notifyLongTaskCompletion: vi.fn() }));
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	globalState.userProjectsDetails = [];
	globalState.exportations = [];
	globalState.settings = undefined;
	globalState.uiState.showExportMonitor = false;
	globalState.uiState.isSettingsOpen = false;
	VersionService.latestUpdate = null;
	Object.assign(promptSession, {
		reflectionSeen: false,
		queueReflected: false,
		testimonialSeen: false,
		failed: false,
		groups: 0,
		success: false
	});
	localStorage.removeItem('v4/reflection/123');
	document.documentElement.style.removeProperty('--transition-speed');
	document.documentElement.dir = 'ltr';
	document.documentElement.className = '';
});
test('coordinates home and monitor prompts and restores a draft after completion', async () => {
	document.documentElement.style.setProperty('--transition-speed', '0s');
	await Quran.load();
	loadLocale('fr');
	setLocale('fr');
	vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
	vi.spyOn(AnalyticsService, 'track').mockImplementation(() => {});
	vi.spyOn(VersionService, 'init').mockResolvedValue(undefined);
	vi.spyOn(BatchService, 'loadUserBatchesDetails').mockResolvedValue([]);
	let campaign = { id: 'first', type: 'feature' };
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url) =>
			Response.json(
				String(url).includes('donation')
					? { currentAmount: 170, goal: 250, updatedAt: new Date().toISOString() }
					: {
							enabled: true,
							title: 'Les presets communautaires sont disponibles',
							description:
								'Prévisualisez un style sur votre vidéo avant de l’appliquer. Retrouvez la bibliothèque dans l’onglet Style.',
							imageUrls: [],
							fingerprint: 'test',
							campaign,
							playStoreUrl: 'https://qurancaption.com',
							qrCodeUrl: null
						}
			)
		)
	);
	globalState.settings = new Settings();
	const prefs = globalState.settings.persistentUiState;
	prefs.successfulVideos = 3;
	globalState.userProjectsDetails = [
		new ProjectDetail('Al-Mulk', 'Mishary Alafasy'),
		new ProjectDetail('Maryam', 'Abdul Basit')
	];
	VersionService.latestUpdate = {
		id: 'QC-4.0.2',
		version: '4.0.2',
		title: '',
		markdown: '',
		level: 'normal',
		date: '',
		summary:
			'Cette version améliore la reprise des exports et corrige le défilement dans les projets longs.'
	};
	/** Vérifie le contenu et le débordement à chaque taille. @param {string} name État. @param {number} count Nombre de cartes. @returns {Promise<void>} */
	async function capture(name: string, count = 1) {
		await vi.waitFor(() => expect(document.querySelectorAll('.prompt')).toHaveLength(count));
		for (const [width, height] of [
			[1280, 720],
			[1366, 768],
			[1440, 900],
			[1920, 1080],
			[360, 800],
			[390, 844],
			[412, 915]
		]) {
			await page.viewport(width, height);
			const language = width === 412 ? 'ar' : width === 1366 ? 'id' : width === 1920 ? 'en' : 'fr';
			loadLocale(language);
			setLocale(language);
			prefs.language = language;
			document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
			document.documentElement.className =
				width === 1366 ? 'theme-emerald-forest' : width === 412 ? 'theme-polar-ice' : '';
			await tick();
			await new Promise((resolve) => requestAnimationFrame(resolve));
			for (const node of document.querySelectorAll<HTMLElement>('.prompt')) {
				expect(node.scrollWidth, name + ' ' + width).toBeLessThanOrEqual(node.clientWidth + 1);
			}
			const news = document.querySelectorAll<HTMLElement>('.news .prompt');
			if (news.length === 2) {
				expect(news[0].offsetTop === news[1].offsetTop).toBe(width >= 1280);
			}
			if ([1280, 390, 412].includes(width))
				await page.screenshot({
					path: '__screenshots__/' + name + width + '.png',
					element: document.querySelector<HTMLElement>('.library') ?? undefined
				});
		}
	}
	const home = render(Home);
	home.container.style.height = '100vh';
	await capture('ensemble', 3);
	const donation = document.querySelector('.prompt progress');
	expect(donation).not.toBeNull();
	expect(Number(donation?.getAttribute('value'))).toBeCloseTo(68);
	expect(prefs.donationClosedAt).toBe(0);
	for (const open of [true, false]) {
		globalState.uiState.isSettingsOpen = open;
		globalState.uiState.showExportMonitor = open;
		await tick();
		expect(document.querySelector('.prompt progress')).toBe(donation);
	}
	expect(document.querySelector('.news .prompt .tag span')?.textContent).toBe('auto_awesome');
	const notes = vi.spyOn(ModalManager, 'newUpdateModal').mockResolvedValue(undefined);
	document
		.querySelector<HTMLButtonElement>(
			'.news .prompt:last-child .prompt-actions button:nth-child(2)'
		)!
		.click();
	await tick();
	expect(notes).toHaveBeenCalledWith('history', VersionService.latestUpdate);
	expect(prefs.updateReminder).toBeNull();
	expect(document.querySelectorAll('.prompt')).toHaveLength(3);
	campaign = { id: 'second', type: 'warning' };
	const feeds = vi
		.mocked(fetch)
		.mock.calls.map(([url]) => String(url))
		.filter((url) => url.includes('/homepage-message'));
	expect(feeds.map((url) => new URL(url).pathname)).toEqual([
		isAndroid ? '/v4/homepage-message/mobile' : '/v4/homepage-message'
	]);
	document.querySelector<HTMLButtonElement>('.news .dismiss')!.click();
	await capture('don-version', 2);
	expect(prefs.dismissedCampaigns).toEqual(['first']);
	document.querySelector<HTMLButtonElement>('.news .dismiss')!.click();
	await capture('don');
	expect(prefs.updateReminder?.version).toBe(
		(import.meta.env.TAURI_ENV_PLATFORM || 'windows') + ':4.0.2'
	);
	document.querySelector<HTMLButtonElement>('.dismiss')!.click();
	await tick();
	expect(document.querySelector('.prompt')).toBeNull();
	cleanup();
	VersionService.latestUpdate = {
		...VersionService.latestUpdate!,
		id: 'QC-4.0.3',
		version: '4.0.3'
	};
	render(Home).container.style.height = '100vh';
	await capture('actualites', 2);
	expect(document.querySelector('.news .tag span')?.textContent).toBe('warning');
	document
		.querySelector<HTMLButtonElement>('.news .prompt:last-child .prompt-actions button:last-child')!
		.click();
	await tick();
	expect(prefs.updateReminder?.version).toBe(
		(import.meta.env.TAURI_ENV_PLATFORM || 'windows') + ':4.0.3'
	);
	expect(document.querySelectorAll('.prompt')).toHaveLength(1);
	document.querySelector<HTMLButtonElement>('.dismiss')!.click();
	await tick();
	expect(prefs.dismissedCampaigns).toEqual(['first', 'second']);
	cleanup();
	const job = new Exportation(
		123,
		'Al-Mulk.mp4',
		'test',
		{ width: 1920, height: 1080 },
		0,
		60000,
		'67:1-5',
		ExportState.CreatingVideo,
		30,
		43
	);
	job.reflectionContext = {
		multiSurah: false,
		surahs: [
			{ surah: 67, firstAyah: 1, lastAyah: 5, ranges: [{ from: 1, to: 5 }], wholeSurah: false }
		]
	};
	globalState.exportations = [job];
	globalState.uiState.showExportMonitor = true;
	render(Monitor);
	await capture('reflexion');
	document.querySelector<HTMLButtonElement>('.prompt-actions button')!.click();
	await tick();
	const area = document.querySelector('textarea')!;
	area.value = 'Un brouillon';
	area.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	vi.spyOn(ExportService, 'saveExports').mockResolvedValue(undefined);
	vi.spyOn(ExportService, 'flushExportLogs').mockResolvedValue(undefined);
	const success = {
		exportId: 123,
		currentState: ExportState.Exported,
		progress: 100,
		currentTime: 60000
	};
	applyExportProgress(success);
	applyExportProgress(success);
	expect(prefs.successfulVideos).toBe(4);
	await tick();
	globalState.uiState.showExportMonitor = false;
	await tick();
	globalState.uiState.showExportMonitor = true;
	await tick();
	await vi.waitFor(() => expect(document.querySelector('textarea')?.value).toBe('Un brouillon'));
	await capture('redaction');
	document.querySelector<HTMLButtonElement>('.dismiss')!.click();
	await tick();
	expect(document.querySelector('.prompt')).toBeNull();
	Object.assign(promptSession, { testimonialSeen: false, queueReflected: false, success: true });
	await capture('avis');
	expect(prefs.donationClosedAt).toBeGreaterThan(0);
	document.querySelectorAll<HTMLButtonElement>('.prompt-actions button')[1].click();
	await tick();
	expect(globalState.uiState.settingsTab).toBe('review');
	expect(globalState.uiState.isSettingsOpen).toBe(true);
	render(SettingsPanel, { resolve: () => {} });
	await vi.waitFor(() => expect(document.querySelectorAll('.stars button')).toHaveLength(5));
}, 45000);

test('deduplicates requests, expires at the month boundary and rejects invalid goals and offline responses', async () => {
	await page.viewport(1440, 900);
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(new Date(2099, 0, 31, 23, 59, 59));
	const fetcher = vi
		.fn()
		.mockRejectedValueOnce(Error('offline'))
		.mockResolvedValueOnce(
			Response.json({ goal: 0, currentAmount: 0, updatedAt: new Date().toISOString() })
		)
		.mockResolvedValueOnce(
			Response.json({ goal: 250, currentAmount: 250, updatedAt: new Date().toISOString() })
		);
	vi.stubGlobal('fetch', fetcher);
	await expect(donationProgress()).rejects.toThrow('offline');
	await expect(donationProgress()).rejects.toThrow();
	const first = donationProgress();
	expect(donationProgress()).toBe(first);
	await first;
	expect(donationProgress()).toBe(first);
	loadLocale('en');
	setLocale('en');
	const equal = render(DonationProgressBar);
	await vi.waitFor(() => expect(equal.container.textContent).toContain('100%'));
	expect(equal.container.textContent).toContain('Support Quran Caption');
	expect(equal.container.querySelectorAll('.actions button')).toHaveLength(3);
	cleanup();
	vi.setSystemTime(new Date(2099, 1, 1));
	fetcher.mockResolvedValueOnce(
		Response.json({ goal: 250, currentAmount: 420, updatedAt: new Date().toISOString() })
	);
	loadLocale('en');
	setLocale('en');
	const { container } = render(DonationProgressBar);
	await vi.waitFor(() => expect(container.querySelector('progress')?.value).toBe(100));
	expect(container.textContent).toContain('$420 / $250');
	expect(container.textContent).toContain('168%');
	expect(container.textContent).toContain('Support Quran Caption');
	expect(container.querySelector('.text-secondary')?.textContent).toContain('Your donations');
	await page.viewport(1024, 420);
	await page.screenshot({
		path: '__screenshots__/objectif-atteint.png',
		element: container.querySelector<HTMLElement>('.prompt')!
	});
	const buttons = container.querySelectorAll<HTMLButtonElement>('.actions button');
	expect(buttons).toHaveLength(3);
	buttons[0].click();
	buttons[1].click();
	buttons[2].click();
	expect(globalState.uiState.settingsTab).toBe('support');
	expect(globalState.uiState.isSettingsOpen).toBe(true);
	expect(vi.mocked(openUrl).mock.calls).toEqual([
		['https://www.paypal.me/rayanestaszewski'],
		['https://ko-fi.com/vzero']
	]);
	expect(fetcher).toHaveBeenCalledTimes(4);
	expect(container.querySelector('progress')).not.toBeNull();
});
test('waits for the entire speech queue, suppresses failed runs and hides the review action after feedback', async () => {
	loadLocale('en');
	setLocale('en');
	vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
	vi.spyOn(AnalyticsService, 'track').mockImplementation(() => {});
	globalState.settings = new Settings();
	const prefs = globalState.settings.persistentUiState;
	prefs.successfulVideos = 3;
	prefs.reviewSent = true;
	const job = new Exportation(
		124,
		'Speech.mp4',
		'test',
		{ width: 1920, height: 1080 },
		0,
		60000,
		'',
		ExportState.Exported,
		30,
		100
	);
	job.sourceKind = 'speech';
	globalState.exportations = [job];
	Object.assign(promptSession, { groups: 1, success: true });
	const { container } = render(Monitor);
	expect(prefs.testimonialImpressions).toBe(0);
	globalState.uiState.showExportMonitor = true;
	await tick();
	expect(container.querySelector('.prompt')).toBeNull();
	promptSession.failed = true;
	promptSession.groups = 0;
	await tick();
	expect(container.querySelector('.prompt')).toBeNull();
	promptSession.failed = false;
	await tick();
	expect(container.querySelectorAll('.prompt-actions button')).toHaveLength(2);
	await vi.waitFor(() => expect(prefs.testimonialImpressions).toBe(1));
	const closedAt = Date.now();
	container.querySelector<HTMLButtonElement>('.dismiss')!.click();
	await tick();
	expect(container.querySelector('.prompt')).toBeNull();
	expect(prefs.testimonialUntil - closedAt).toBeGreaterThanOrEqual(30 * 86400000);
});

test('renders the icon and tint of each announcement type', async () => {
	loadLocale('fr');
	setLocale('fr');
	const cases = [
		{
			type: 'announcement',
			icon: 'info',
			title: 'Un guide pour vos premiers sous-titres',
			description:
				'Découvrez comment importer une récitation, synchroniser les versets et exporter votre première vidéo.',
			button: 'Lire le guide'
		},
		{
			type: 'feature',
			icon: 'auto_awesome',
			title: 'Prévisualisez les styles de la communauté',
			description:
				'Essayez un style sur votre vidéo avant de l’appliquer. Retrouvez les créations de la communauté dans l’onglet Style.',
			button: 'Explorer les styles'
		},
		{
			type: 'warning',
			icon: 'warning',
			title: 'Vérifiez l’espace disponible avant l’export',
			description:
				'Un rendu vidéo peut nécessiter plusieurs gigaoctets temporaires. Pensez à vérifier le disque de destination.',
			button: 'Voir les recommandations'
		},
		{
			type: 'maintenance',
			icon: 'build',
			title: 'La bibliothèque de styles sera en maintenance',
			description:
				'Dimanche, de 8 h à 9 h UTC, les styles en ligne seront indisponibles. Vous pourrez continuer à monter vos projets hors ligne.',
			button: 'Consulter le calendrier'
		}
	] as const;
	for (const { type, icon, title, description, button } of cases) {
		const { container } = render(HomepageMessageBanner, {
			message: {
				enabled: true,
				title,
				description,
				button,
				playStoreUrl: 'https://qurancaption.com/',
				qrCodeUrl: null,
				imageUrls: [],
				fingerprint: type,
				updatedAt: '',
				campaign: { type }
			},
			ondismiss: vi.fn()
		});
		const card = container.querySelector<HTMLElement>('.prompt')!;
		expect(card.querySelector('.tag span')?.textContent).toBe(icon);
		const tint = type === 'warning' ? '#facc51' : type === 'feature' ? '#c6a5ff' : '#6cb6ff';
		expect(card.style.getPropertyValue('--tint')).toBe(tint);
		for (const width of [800, 390]) {
			await page.viewport(width, 820);
			container.style.padding = '12px';
			await tick();
			await document.fonts.ready;
			expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
			await page.screenshot({
				path: '__screenshots__/card-' + type + '-' + width + '.png',
				element: card
			});
		}
		cleanup();
	}
}, 30000);

test('closes the announcement preview from the backdrop, image or Escape without dismissing the card', async () => {
	loadLocale('en');
	setLocale('en');
	const ondismiss = vi.fn();
	const { container } = render(HomepageMessageBanner, {
		message: {
			enabled: true,
			title: 'Preview',
			description: '',
			button: '',
			playStoreUrl: '',
			qrCodeUrl: null,
			imageUrls: [
				'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"/>'
			],
			fingerprint: 'preview',
			updatedAt: '',
			campaign: { type: 'feature' }
		},
		ondismiss
	});
	const dialog = container.querySelector('dialog')!;
	const thumbnail = container.querySelector('img')!;
	for (const target of ['backdrop', 'image', 'Escape']) {
		await userEvent.click(thumbnail);
		expect(dialog.open).toBe(true);
		if (target === 'Escape') await userEvent.keyboard('{Escape}');
		else if (target === 'image') await userEvent.click(dialog.querySelector('img')!);
		else await userEvent.click(dialog, { position: { x: 5, y: 5 } });
		expect(dialog.open).toBe(false);
	}
	expect(ondismiss).not.toHaveBeenCalled();
});

test('refreshes campaigns, retries donations and wakes at exact deadlines on an open home', async () => {
	loadLocale('en');
	setLocale('en');
	vi.useFakeTimers({
		toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval']
	});
	const start = new Date(2100, 11, 29, 12).getTime();
	vi.setSystemTime(start);
	vi.spyOn(Settings, 'save').mockResolvedValue(undefined);
	vi.spyOn(VersionService, 'init').mockResolvedValue(undefined);
	vi.spyOn(VersionService, 'track').mockImplementation(() => {});
	globalState.settings = new Settings();
	const prefs = globalState.settings.persistentUiState;
	prefs.successfulVideos = 1;
	const offer = {
		id: 'QC-4.1.0',
		version: '4.1.0',
		level: 'normal',
		title: '',
		markdown: '',
		summary: '',
		date: ''
	} as const;
	VersionService.latestUpdate = offer;
	let enabled = true,
		id = 'first',
		offline = true;
	const api = vi.fn(async (url) => {
		if (String(url).includes('donation')) {
			if (offline) throw Error('offline');
			return Response.json({ currentAmount: 170, goal: 250, updatedAt: new Date().toISOString() });
		}
		return Response.json({
			enabled,
			title: id,
			description: 'Message',
			fingerprint: 'hash',
			imageUrls: [],
			playStoreUrl: null,
			qrCodeUrl: null,
			campaign: {
				id,
				startsAt: new Date(start + 1000).toISOString(),
				expiresAt: id === 'third' ? undefined : new Date(start + 1300000).toISOString()
			}
		});
	});
	vi.stubGlobal('fetch', api);
	render(HomePrompts);
	await vi.advanceTimersByTimeAsync(0);
	expect(document.querySelectorAll('.prompt')).toHaveLength(2);
	expect(document.querySelector('progress')).toBeNull();
	expect(document.querySelectorAll('.actions button')).toHaveLength(3);
	await vi.advanceTimersByTimeAsync(1000);
	expect(document.querySelectorAll('.prompt')).toHaveLength(3);
	document.querySelector<HTMLButtonElement>('.news .dismiss')!.click();
	await tick();
	expect(prefs.dismissedCampaigns).toEqual(['first']);
	cleanup();
	render(HomePrompts);
	await vi.advanceTimersByTimeAsync(0);
	expect(document.querySelectorAll('.prompt')).toHaveLength(2);
	expect(prefs.donationClosedAt).toBe(0);
	offline = false;
	id = 'second';
	await vi.advanceTimersByTimeAsync(300000);
	expect(document.querySelector('progress')).not.toBeNull();
	expect(document.body.textContent).toContain('second');
	enabled = false;
	await vi.advanceTimersByTimeAsync(300000);
	expect(document.body.textContent).not.toContain('second');
	enabled = true;
	await vi.advanceTimersByTimeAsync(300000);
	expect(document.body.textContent).toContain('second');
	await vi.advanceTimersByTimeAsync(399000);
	expect(document.body.textContent).not.toContain('second');
	document.querySelector<HTMLButtonElement>('.news .dismiss')!.click();
	await tick();
	const deadline = Date.now() + 7 * 86400000;
	expect(prefs.updateReminder?.until).toBe(deadline);
	expect(document.querySelectorAll('.prompt')).toHaveLength(1);
	document.querySelector<HTMLButtonElement>('.dismiss')!.click();
	await tick();
	expect(document.querySelector('.prompt')).toBeNull();
	const jan = new Date(2101, 0, 1).getTime();
	vi.setSystemTime(jan - 1);
	window.dispatchEvent(new Event('focus'));
	await tick();
	expect(document.querySelector('.prompt')).toBeNull();
	await vi.advanceTimersByTimeAsync(1);
	expect(document.querySelectorAll('.prompt')).toHaveLength(1);
	vi.setSystemTime(deadline - 1);
	window.dispatchEvent(new Event('focus'));
	await tick();
	expect(document.querySelector('.news')).toBeNull();
	await vi.advanceTimersByTimeAsync(1);
	expect(document.querySelectorAll('.prompt')).toHaveLength(2);
	document.querySelector<HTMLButtonElement>('.news .prompt-actions button:last-child')!.click();
	await tick();
	expect(prefs.updateReminder?.until).toBe(deadline + 7 * 86400000);
	expect(document.querySelector('.news')).toBeNull();
	VersionService.latestUpdate = { ...offer, id: 'QC-4.1.1', version: '4.1.1' };
	await tick();
	expect(document.querySelector('.news')?.textContent).toContain('4.1.1');
	id = 'third';
	await vi.advanceTimersByTimeAsync(300000);
	expect(document.querySelectorAll('.prompt')).toHaveLength(3);
	document.querySelector<HTMLButtonElement>('.dismiss')!.click();
	await tick();
	expect(document.querySelectorAll('.news .prompt')).toHaveLength(2);
	expect(document.querySelector('.actions')).toBeNull();
	expect(prefs.dismissedCampaigns).toEqual(['first']);
}, 30000);
