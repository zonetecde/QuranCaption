import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import {
	batchPositions,
	community,
	CommunityDenied,
	CommunityLimit
} from '$lib/services/ai/community';

const input = {
	task: 'tool',
	id: 'id',
	thread: 'thread',
	revision: 0,
	context: {},
	message: 'trim'
} as const;
const fetchMock = vi.fn();

beforeEach(() => {
	loadLocale('en');
	setLocale('en');
	vi.useFakeTimers();
	vi.stubGlobal('localStorage', { getItem: () => '1' });
	vi.stubGlobal('fetch', fetchMock.mockReset());
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it.each(['capacity', 'concurrent', 'deployment', 'installation'])(
	'waits for %s before resubmitting the same request and polling it',
	async (reason) => {
		fetchMock
			.mockResolvedValueOnce(
				Response.json({ error: 'quota', reason }, { status: 429, headers: { 'Retry-After': '5' } })
			)
			.mockResolvedValueOnce(Response.json({}, { status: 202 }))
			.mockResolvedValueOnce(
				Response.json({
					...input,
					version: 1,
					projectId: null,
					usage: [{ model: 'gpt-6-luna', effort: 'high' }],
					result: 'ok'
				})
			)
			.mockResolvedValueOnce(new Response(null, { status: 204 }));
		const result = community(
			{ ...input, task: reason === 'capacity' ? 'chat' : 'tool' },
			new AbortController().signal
		);
		await vi.advanceTimersByTimeAsync(4999);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1001);
		await expect(result).resolves.toBe('ok');
		expect(fetchMock.mock.calls[1]).toEqual(fetchMock.mock.calls[0]);
		expect(fetchMock.mock.calls.map(([, options]) => options.method ?? 'GET')).toEqual([
			'POST',
			'POST',
			'GET',
			'DELETE'
		]);
	}
);

it.each(['provider', 'limit'])('stops immediately on %s', async (error) => {
	fetchMock.mockResolvedValueOnce(Response.json({ error }, { status: 403 }));
	await expect(community(input, new AbortController().signal)).rejects.toBeInstanceOf(
		CommunityLimit
	);
	expect(fetchMock).toHaveBeenCalledTimes(1);
});

it.each(['polling', 'unknown', 'timeout'])('does not resubmit on %s', async (mode) => {
	if (mode === 'polling') fetchMock.mockResolvedValueOnce(Response.json({}, { status: 202 }));
	fetchMock.mockResolvedValueOnce(
		Response.json(
			{ error: 'quota', reason: mode === 'unknown' ? null : 'capacity' },
			{ status: 429, headers: { 'Retry-After': mode === 'timeout' ? '600' : '5' } }
		)
	);
	const check = expect(community(input, new AbortController().signal)).rejects.toBeInstanceOf(
		CommunityDenied
	);
	await vi.advanceTimersByTimeAsync(1000);
	await check;
	expect(fetchMock).toHaveBeenCalledTimes(mode === 'polling' ? 2 : 1);
});

it('shares two slots between chat and tools and cancels queued requests locally', async () => {
	const started: string[] = [];
	fetchMock.mockImplementation(async (url: string, options: RequestInit) => {
		const id = url.split('/').at(-1)!;
		if (options.method === 'POST') {
			started.push(id);
			return Response.json({}, { status: 202 });
		}
		if (options.method === 'DELETE') return new Response(null, { status: 204 });
		return Response.json({
			...input,
			id,
			version: 1,
			projectId: null,
			usage: [{ model: 'gpt-6-luna', effort: 'high' }],
			result: id
		});
	});
	const controllers = Array.from({ length: 6 }, () => new AbortController());
	const results = Promise.allSettled(
		controllers.map(({ signal }, i) =>
			community({ ...input, id: String(i), task: i % 2 ? 'chat' : 'tool' }, signal)
		)
	);
	await vi.advanceTimersByTimeAsync(1);
	expect(started).toEqual(['0', '1']);
	controllers[2].abort();
	await vi.advanceTimersByTimeAsync(850);
	expect(started).toEqual(['0', '1', '3', '5']);
	await vi.advanceTimersByTimeAsync(2000);
	expect(started).toEqual(['0', '1', '3', '5', '4']);
	expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/2'))).toBe(false);
	expect((await results).map((r) => (r.status === 'fulfilled' ? r.value : r.reason.name))).toEqual([
		'0',
		'1',
		'AbortError',
		'3',
		'4',
		'5'
	]);
});

it('shows live queue positions without consuming generation polls or resubmitting the batch', async () => {
	const controller = new AbortController();
	const update = vi.fn();
	fetchMock.mockImplementation(async (_url, options) => {
		if (options.method === 'DELETE') return new Response(null, { status: 204 });
		return Response.json(
			{ progress: { position: fetchMock.mock.calls.length === 1 ? 3 : 1 } },
			{ status: 202 }
		);
	});
	const pending = community({ ...input, context: { batchId: 'batch' } }, controller.signal, update);
	const check = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
	await vi.advanceTimersByTimeAsync(1);
	expect(update.mock.lastCall?.[0].position).toBe(3);
	await vi.advanceTimersByTimeAsync(365000);
	expect(update.mock.lastCall?.[0].position).toBe(1);
	expect(fetchMock.mock.calls.filter(([, o]) => o.method === 'POST')).toHaveLength(1);
	controller.abort();
	await check;
	expect(fetchMock.mock.calls.at(-1)?.[1].method).toBe('DELETE');
	const unsubscribe = batchPositions.subscribe((positions) => expect(positions.size).toBe(0));
	unsubscribe();
});

it('cancels a chat while waiting for capacity without retrying', async () => {
	fetchMock
		.mockResolvedValueOnce(Response.json({ error: 'quota', reason: 'capacity' }, { status: 429 }))
		.mockResolvedValueOnce(new Response(null, { status: 204 }));
	const controller = new AbortController();
	const check = expect(
		community({ ...input, task: 'chat' }, controller.signal)
	).rejects.toMatchObject({ name: 'AbortError' });
	await vi.advanceTimersByTimeAsync(50);
	controller.abort();
	await check;
	expect(fetchMock.mock.calls.map(([, options]) => options.method)).toEqual(['POST', 'DELETE']);
});
