import { cleanup, render } from 'vitest-browser-svelte';
import { afterEach, expect, it, vi } from 'vitest';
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
		await component.getByRole('combobox', { name: 'Orientation' }).selectOptions('portrait');
		await expect.poll(() => library.results.length).toBe(24);
		expect(library.isLoading).toBe(true);
		releaseSecondPage();
		await expect.poll(() => library.results.at(-1)?.id).toBe('2-5');
		await component.getByRole('combobox', { name: 'Duration' }).selectOptions('medium');
		await expect.poll(() => library.results.at(-1)?.id).toBe('2-12');
		await component.getByRole('combobox', { name: 'Resolution' }).selectOptions('1080');
		await expect.poll(() => library.results.at(-1)?.id).toBe('2-19');
		expect(source === 'pinterest' ? invoke : request).toHaveBeenCalledTimes(2);

		const list = component
			.getByRole('searchbox')
			.element()
			.closest<HTMLElement>('.overflow-y-auto')!;
		list.style.maxHeight = '240px';
		list.style.overflowY = 'auto';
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
