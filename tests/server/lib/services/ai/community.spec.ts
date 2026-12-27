import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { setLocale } from '$lib/i18n/i18n-svelte';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import {
	batchPositions,
	community,
	type CommunityReceipt,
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
	vi.restoreAllMocks();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('distinguishes a mismatched success envelope from a rejected tool result', async () => {
	const track = vi.spyOn(AnalyticsService, 'track').mockImplementation(() => undefined);
	const request = { ...input, context: { kind: 'translation_wbw' } };
	const envelope = { ...request, version: 1, projectId: null, result: 'SENSITIVE' };
	fetchMock
		.mockResolvedValueOnce(Response.json({ ...envelope, revision: 1 }))
		.mockResolvedValueOnce(Response.json(envelope))
		.mockResolvedValueOnce(new Response(null, { status: 204 }));
	const signal = new AbortController().signal;
	await expect(community(request, signal)).rejects.toThrow();
	const receipt: CommunityReceipt = {};
	await community(request, signal, undefined, false, receipt);
	receipt.finish?.(false);
	expect(track.mock.calls.map(([, props]) => props?.diagnostic_step)).toEqual([
		'response',
		'validate'
	]);
	expect(JSON.stringify(track.mock.calls)).not.toContain('SENSITIVE');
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

it.each([undefined, null, [], [{ unexpected: 'ignored' }]].map((usage) => ({ usage })))(
	'uses only the result and ignores optional provider metadata %j',
	async ({ usage }) => {
		fetchMock
			.mockResolvedValueOnce(
				Response.json({ ...input, version: 1, projectId: null, usage, result: 'ok' })
			)
			.mockResolvedValueOnce(new Response(null, { status: 204 }));
		await expect(community(input, new AbortController().signal)).resolves.toBe('ok');
		expect(JSON.parse(fetchMock.mock.calls[0][1].body).context.resultOnly).toBe(true);
	}
);

it.each([
	{ id: 'another' },
	{ projectId: 7 },
	{ revision: 1 },
	{ thread: 'another' },
	{ result: null }
])('rejects mismatched identifiers or missing results %j', async (change) => {
	fetchMock.mockResolvedValueOnce(
		Response.json({ ...input, version: 1, projectId: null, result: 'ok', ...change })
	);
	await expect(community(input, new AbortController().signal)).rejects.toThrow();
});

it('honours the server lifetime beyond 240 polls without submitting a second generation', async () => {
	fetchMock.mockImplementation(async (_url, options) => {
		if (options.method === 'DELETE') return new Response(null, { status: 204 });
		if (fetchMock.mock.calls.length <= 245)
			return Response.json({ remainingMs: 300000 }, { status: 202 });
		return Response.json({ ...input, version: 1, projectId: null, result: 'done' });
	});
	const pending = community(input, new AbortController().signal);
	await vi.advanceTimersByTimeAsync(210000);
	await expect(pending).resolves.toBe('done');
	expect(fetchMock.mock.calls.filter(([, o]) => o.method === 'POST')).toHaveLength(1);
});

it('stops polling an expired task even if the server still responds with pending', async () => {
	fetchMock.mockImplementation(async (_url, options) =>
		options.method === 'DELETE'
			? new Response(null, { status: 204 })
			: Response.json({ remainingMs: 1500 }, { status: 202 })
	);
	const check = expect(community(input, new AbortController().signal)).rejects.toThrow();
	await vi.advanceTimersByTimeAsync(1800);
	await check;
	expect(fetchMock.mock.calls.at(-1)?.[1].method).toBe('DELETE');
});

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

it('sends one chat past two batches and reports its remote position while other tools wait', async () => {
	const started: string[] = [];
	fetchMock.mockImplementation(async (url, options) => {
		if (options.method === 'POST') started.push(url.split('/').pop());
		if (options.method === 'DELETE') return new Response(null, { status: 204 });
		return Response.json({ progress: { position: 4 } }, { status: 202 });
	});
	const controllers = Array.from({ length: 5 }, () => new AbortController());
	const update = vi.fn();
	const requests = Promise.allSettled(
		controllers.map(({ signal }, i) =>
			community(
				{
					...input,
					id: String(i),
					task: i >= 3 ? 'chat' : 'tool',
					context: i < 2 ? { batchId: 'batch' } : {}
				},
				signal,
				i === 3 ? update : undefined
			)
		)
	);
	await vi.advanceTimersByTimeAsync(1);
	expect(started).toEqual(['0', '1', '3']);
	expect(update).toHaveBeenCalledWith(expect.objectContaining({ position: 4 }));
	controllers[3].abort();
	await vi.advanceTimersByTimeAsync(1);
	expect(started).toEqual(['0', '1', '3', '4']);
	controllers.forEach((c) => c.abort());
	await requests;
});

it('attaches the local verdict once when releasing the result, even without token counts', async () => {
	const receipt: { finish?: (valid?: boolean) => void } = {};
	fetchMock.mockImplementation(async (_url, options) =>
		options.method === 'DELETE'
			? new Response(null, { status: 204 })
			: Response.json({
					...input,
					version: 1,
					projectId: null,
					result: 'ok'
				})
	);
	expect(await community(input, new AbortController().signal, undefined, false, receipt)).toBe(
		'ok'
	);
	expect(fetchMock).toHaveBeenCalledTimes(1);
	receipt.finish?.(false);
	receipt.finish?.(true);
	expect(fetchMock).toHaveBeenCalledTimes(2);
	expect(fetchMock.mock.lastCall?.[0]).toMatch(/\?validation=invalid$/);
});
