import { chooseOption } from '../../../../select';
import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, expect, it, vi } from 'vitest';
import { emit } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import StockMediaCard from '$lib/components/projectEditor/tabs/videoEditor/assetsManager/StockMediaCard.svelte';
import StockMediaLibrary from '$lib/components/projectEditor/tabs/videoEditor/assetsManager/StockMediaLibrary.svelte';
import type { StockMediaSource } from '$lib/components/projectEditor/tabs/videoEditor/assetsManager/stockMediaTypes';
import Settings from '$lib/classes/settings/Settings.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';

vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
	invoke: vi.fn()
}));

vi.mock('@tauri-apps/api/event', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/event')>()),
	emit: vi.fn(async () => undefined),
	listen: async () => vi.fn()
}));

const originalSettings = globalState.settings;
const originalLibrary = globalState.stockMediaLibrary;

afterEach(() => {
	cleanup();
	globalState.settings = originalSettings;
	globalState.stockMediaLibrary = originalLibrary;
	vi.unstubAllGlobals();
	vi.resetAllMocks();
});

it.each<StockMediaSource>(['pinterest', 'pixabay', 'pexels'])(
	'fills consecutive batches and reuses cached %s pages after changing filters',
	async (source) => {
		loadLocale('en');
		setLocale('en');
		const settings = new Settings();

		globalState.settings = settings;
		globalState.stockMediaLibrary = {
			...originalLibrary,
			source,
			mediaType: 'video',
			searchQuery: ''
		};
		let releaseSecondPage!: () => void;
		const secondPage = new Promise<void>((resolve) => {
			releaseSecondPage = resolve;
		});
		const resultsFor = async (page: number) => {
			if (page === 2) await secondPage;
			return {
				results: Array.from({ length: page === 3 ? 5 : 30 }, (_, index) => ({
					id: `${page}-${index}`,
					source,
					type: 'video',
					width: page === 1 && index >= 23 ? 640 : 1080,
					height: page === 1 && index >= 10 && index < 16 ? 720 : 1920,
					duration: page === 1 && index >= 16 && index < 23 ? 10 : 20
				})),
				hasMore: page < 3,
				pinterestBookmarks: source === 'pinterest' && page < 3 ? [null, `after-${page}`] : undefined
			};
		};
		vi.mocked(invoke).mockImplementation(async (_command, args) =>
			resultsFor(Number(args && 'page' in args ? args.page : 0))
		);
		const request = vi.fn(async (url: URL) =>
			Response.json(await resultsFor(Number(url.searchParams.get('page'))))
		);
		vi.stubGlobal('fetch', request);
		const component = render(StockMediaLibrary, { active: true });
		const library = globalState.stockMediaLibrary;
		await expect.poll(() => library.results.length).toBe(30);
		await component.getByRole('button', { name: 'Type', exact: true }).click();
		await chooseOption(
			component.getByRole('button', { name: 'Orientation' }).element(),
			'portrait'
		);
		await expect.poll(() => library.results.length).toBe(24);
		expect(library.isLoading).toBe(true);
		releaseSecondPage();
		await expect.poll(() => library.results.at(-1)?.id).toBe('2-5');
		await chooseOption(component.getByRole('button', { name: 'Duration' }).element(), 'medium');
		await expect.poll(() => library.results.at(-1)?.id).toBe('2-12');
		await chooseOption(component.getByRole('button', { name: 'Resolution' }).element(), '1080');
		await expect.poll(() => library.results.at(-1)?.id).toBe('2-19');
		expect(source === 'pinterest' ? invoke : request).toHaveBeenCalledTimes(2);

		const list = component
			.getByRole('searchbox')
			.element()
			.closest<HTMLElement>('.overflow-y-auto')!;
		list.style.maxHeight = '240px';
		list.style.overflowY = 'auto';
		list.scrollTop = list.scrollHeight - list.clientHeight - 10;
		list.dispatchEvent(new Event('scroll'));
		expect(library.page).toBe(2);
		expect(library.isLoading).toBe(false);
		list.dispatchEvent(
			source === 'pixabay'
				? new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true })
				: new WheelEvent('wheel', { deltaY: 100, bubbles: true })
		);
		list.scrollTop = list.scrollHeight;
		list.dispatchEvent(new Event('scroll'));
		await expect.poll(() => library.results.length).toBe(45);
		expect(library.results[30].id).toBe('2-20');
		expect(library.hasMore).toBe(false);
		await expect
			.element(component.getByText("You've reached the end of the results."))
			.toBeVisible();
		if (source === 'pinterest') {
			expect(invoke).toHaveBeenLastCalledWith(
				'search_stock_media',
				expect.objectContaining({
					source,
					page: 3,
					query: '',
					pinterestBookmarks: [null, 'after-2']
				})
			);
			expect(request).not.toHaveBeenCalled();
		} else {
			const url = request.mock.calls.at(-1)![0];
			expect(url.pathname).toBe('/stock-media/search');
			expect(Object.fromEntries(url.searchParams)).toEqual({
				source,
				page: '3',
				query: 'mountain landscape',
				mediaType: 'video'
			});
			expect(invoke).not.toHaveBeenCalled();
		}
	}
);

it.each<StockMediaSource>(['pexels', 'pixabay', 'pinterest'])(
	'bounds sparse %s searches and resumes from cached pages',
	async (source) => {
		loadLocale('en');
		setLocale('en');
		globalState.settings = new Settings();
		globalState.stockMediaLibrary = {
			...originalLibrary,
			source,
			mediaType: 'video',
			searchQuery: ''
		};
		const lib = globalState.stockMediaLibrary;
		const pages: number[] = [];
		/** Simule 120 pages sans carré. @param {number} page Page demandée. @returns {object} Page brute. */
		function response(page: number) {
			pages.push(page);
			return {
				results: [
					{ id: String(Math.min(page, 5)), source, type: 'video', width: 1920, height: 1080 }
				],
				hasMore: page < 120,
				pinterestBookmarks: source === 'pinterest' ? [null, String(page)] : undefined
			};
		}
		vi.mocked(invoke).mockImplementation(async (_, args) =>
			response(Number(args && 'page' in args && args.page))
		);
		vi.stubGlobal('fetch', async (url: URL) =>
			Response.json(response(Number(url.searchParams.get('page'))))
		);
		const ui = render(StockMediaLibrary, { active: true });
		await expect.poll(() => lib.isLoading).toBe(false);
		expect(pages).toEqual([1, 2, 3, 4, 5]);
		expect(lib.results).toHaveLength(5);
		await ui.getByRole('button', { name: 'Next', exact: true }).click();
		await expect.poll(() => lib.isLoading).toBe(false);
		expect(pages).toHaveLength(8);
		expect(lib.results).toHaveLength(5);
		await ui.getByRole('button', { name: 'Type', exact: true }).click();
		await chooseOption(ui.getByRole('button', { name: 'Orientation' }).element(), 'square');
		await expect.poll(() => lib.isLoading).toBe(false);
		expect(pages).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
		expect(lib.results).toHaveLength(0);
		expect(document.body.textContent).not.toContain('No results found');
		const list = ui.getByRole('searchbox').element().closest('.overflow-y-auto')!;
		list.dispatchEvent(new Event('scroll'));
		expect(lib.isLoading).toBe(false);
		await ui.getByRole('button', { name: 'Continue' }).click();
		await expect.poll(() => lib.page).toBe(14);
		expect(pages).toHaveLength(14);
	}
);

it('counts both Pinterest cursors, deduplicates results and stops at exhaustion', async () => {
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
	globalState.stockMediaLibrary = {
		...originalLibrary,
		source: 'pinterest',
		mediaType: 'all',
		searchQuery: ''
	};
	const lib = globalState.stockMediaLibrary;
	const item = { id: 'item', source: 'pinterest', type: 'video', width: 1920, height: 1080 };
	vi.mocked(invoke).mockImplementation(async (_, args) => {
		const page = Number(args && 'page' in args && args.page);
		return {
			results: [item],
			hasMore: page < 3,
			pinterestBookmarks: page < 3 ? ['photo' + page, 'video' + page] : [null, null]
		};
	});
	const ui = render(StockMediaLibrary, { active: true });
	await expect.poll(() => lib.page).toBe(2);
	expect(lib.results).toHaveLength(1);
	expect(invoke).toHaveBeenCalledTimes(2);
	await ui.getByRole('button', { name: 'Next', exact: true }).click();
	await expect.poll(() => lib.hasMore).toBe(false);
	expect(lib.results).toHaveLength(1);
	expect(invoke).toHaveBeenLastCalledWith(
		'search_stock_media',
		expect.objectContaining({ pinterestBookmarks: ['photo2', 'video2'] })
	);
	await ui.getByRole('button', { name: 'Type', exact: true }).click();
	await chooseOption(ui.getByRole('button', { name: 'Orientation' }).element(), 'square');
	await expect.element(ui.getByText('No results found')).toBeVisible();
	expect(invoke).toHaveBeenCalledTimes(3);
});

it('cancels stale pages on typing, filter changes and provider switches', async () => {
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
	globalState.stockMediaLibrary = {
		...originalLibrary,
		source: 'pexels',
		mediaType: 'video',
		searchQuery: ''
	};
	const lib = globalState.stockMediaLibrary;
	vi.mocked(emit).mockResolvedValue(undefined);
	const signals: AbortSignal[] = [];
	const releases: Array<(response: Response) => void> = [];
	vi.stubGlobal('fetch', (_: URL, options: RequestInit) => {
		signals.push(options.signal!);
		return new Promise<Response>((resolve) => releases.push(resolve));
	});
	let finish!: (value: unknown) => void;
	vi.mocked(invoke).mockImplementation(
		() =>
			new Promise((resolve) => {
				finish = resolve;
			})
	);
	const ui = render(StockMediaLibrary, { active: true });
	await ui.getByRole('searchbox').fill('lake');
	expect(signals[0].aborted).toBe(true);
	await expect.poll(() => signals.length).toBe(2);
	await ui.getByRole('button', { name: 'Type', exact: true }).click();
	await chooseOption(ui.getByRole('button', { name: 'Orientation' }).element(), 'square');
	expect(signals[1].aborted).toBe(true);
	await ui.getByRole('button', { name: /Pinterest/ }).click();
	expect(signals[2].aborted).toBe(true);
	await ui.getByRole('button', { name: /Pixabay/ }).click();
	expect(emit).toHaveBeenCalledWith(expect.stringMatching(/^cancel-stock-/));
	releases[3](
		Response.json({ results: [{ id: 'current', width: 10, height: 10 }], hasMore: false })
	);
	await expect.poll(() => lib.results[0]?.id).toBe('current');
	finish({ results: [], hasMore: true });
	for (const release of releases.slice(0, 3)) release(Response.json({}, { status: 500 }));
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(lib.error).toBeNull();
	expect(lib.results[0].id).toBe('current');
	expect(invoke).toHaveBeenCalledOnce();
	expect(signals).toHaveLength(4);
});

it('previews Pinterest HLS on hover without downloading it and stops on leave', async () => {
	loadLocale('en');
	setLocale('en');
	globalState.settings = new Settings();
	const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
	const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
	const onDownload = vi.fn();
	const ui = render(StockMediaCard, {
		result: {
			source: 'pinterest',
			type: 'video',
			id: 'pin',
			downloadUrl: 'https://v1.pinimg.com/videos/mc/hls/sample.m3u8',
			previewVideoUrl: '',
			previewUrl: '',
			thumbnailUrl: '',
			pageUrl: '',
			authorName: 'Example',
			authorUrl: '',
			width: 720,
			height: 1280,
			duration: 30
		},
		favorite: false,
		onFavorite: vi.fn(),
		onDownload
	});
	try {
		const card = ui.container.firstElementChild!;
		card.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
		await expect.poll(() => play.mock.calls.length).toBe(1);
		expect(
			[...card.querySelectorAll('video source')].map((item) => item.getAttribute('src'))
		).toEqual([
			'https://v1.pinimg.com/videos/mc/hls/sample_240w.cmfv',
			'https://v1.pinimg.com/videos/mc/720p/sample.mp4',
			'https://v1.pinimg.com/videos/mc/hls/sample.m3u8'
		]);
		card.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
		await expect.poll(() => card.querySelector('video')).toBeNull();
		expect(pause).toHaveBeenCalled();
		expect(onDownload).not.toHaveBeenCalled();
	} finally {
		play.mockRestore();
		pause.mockRestore();
	}
});
