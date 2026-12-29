import { webcrypto } from 'node:crypto';
import { invoke } from '@tauri-apps/api/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as access from '$lib/services/ai/community';
import { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => 'Instructions') }));
vi.mock('$lib/i18n/i18n-svelte', () => ({
	default: {
		subscribe: (run: (value: unknown) => void) => {
			run({
				editor: {
					manualAi: {
						invalidJson: () => 'Invalid JSON',
						partialTrims: () => 'Partial trims',
						trimRefused: () => 'Refused',
						invalid: () => 'Invalid',
						wrongPrompt: () => 'Wrong prompt',
						sourceChanged: () => 'Source changed'
					}
				}
			});
			return () => {};
		}
	}
}));

/**
 * Colle une réponse avec l'identifiant exact du prompt courant et la soumet.
 * @param {ManualAiSession} session Session en attente d'une réponse.
 * @param {unknown} result Résultat JSON à envelopper.
 * @returns {void}
 */
function submitResult(session: ManualAiSession, result: unknown): void {
	const step = session.steps.at(-1)!;
	const requestId = step.prompt.match(/"requestId":"([^"]+)"/)![1];
	step.response = JSON.stringify({ requestId, result });
	session.submit();
}

describe('manual AI response validation', () => {
	beforeAll(() => vi.stubGlobal('crypto', webcrypto));
	afterAll(() => vi.unstubAllGlobals());
	it('resumes validated batches after an interruption, and validates saved results again', async () => {
		vi.stubGlobal('localStorage', { getItem: () => '1' });
		const session = new ManualAiSession('community');
		const validate = vi.fn((v: unknown) => String(v));
		const batches = ['one', 'two'].map((prompt) => ({ prompt, request: {}, validate }));
		let count = 0;
		const call = vi.spyOn(access, 'community').mockImplementation(async (input) => {
			count++;
			if (count === 2) throw new access.CommunityDenied('quota');
			return {
				requestId: input.message.match(/"requestId":"([^"]+)"/)![1],
				result: input.message.slice(0, 3)
			};
		});
		try {
			session.start();
			await expect(session.requestAll('translation_trim', batches)).rejects.toThrow('quota');
			session.cancel();
			session.start();
			expect(await session.requestAll('translation_trim', batches)).toEqual(['one', 'two']);
			expect(call).toHaveBeenCalledTimes(3);
			expect(validate).toHaveBeenCalledTimes(3);
			expect(session.steps).toHaveLength(2);
			session.finish();
		} finally {
			call.mockRestore();
			session.cancel();
		}
	});

	it('keeps good trims when a batch is refused and only reports a safe validation reason', async () => {
		vi.stubGlobal('localStorage', { getItem: () => '1' });
		const session = new ManualAiSession('community');
		const finish = vi.fn();
		const call = vi
			.spyOn(access, 'community')
			.mockImplementation(async (input, _s, _p, _b, receipt) => {
				if (input.message.startsWith('refused'))
					return access.communityResponse(
						'tool',
						Response.json({ error: 'refused' }, { status: 422 })
					);
				receipt!.finish = finish;
				return { requestId: input.message.match(/"requestId":"([^"]+)"/)![1], result: 'ok' };
			});
		try {
			session.start();
			const valid = {
				request: {},
				prompt: 'keep',
				validate: (_data: unknown, issue?: (code: string) => void) => {
					issue?.('trim_missing_verse');
					return 49;
				}
			};
			const refused = { ...valid, prompt: 'refused' };
			expect(await session.requestAll('translation_trim', [refused, valid])).toEqual([49]);
			expect(call).toHaveBeenCalledTimes(2);
			expect(finish).toHaveBeenCalledWith(false, new Set(['trim_missing_verse']));
			expect(session.trimWarning).toBe('trimRefused');
			session.start();
			await expect(session.requestAll('translation_trim', [refused])).rejects.toThrow('Refused');
		} finally {
			call.mockRestore();
			session.cancel();
		}
	});

	it('reports both validation outcomes and links only the retry of the same batch', async () => {
		const session = new ManualAiSession('community');
		const checked: boolean[] = [];
		const call = vi
			.spyOn(access, 'community')
			.mockImplementation(async (input, _s, _p, _b, receipt) => {
				receipt!.finish = (valid) => checked.push(valid!);
				return {
					requestId: input.message.match(/"requestId":"([^"]+)"/)![1],
					result: checked.length
				};
			});
		try {
			session.start();
			const values = await session.requestAll('translation_trim', [
				{
					prompt: 'first',
					request: {},
					/** @param {unknown} value Candidate response. @returns {unknown} The validated retry. */
					validate(value) {
						if (!value) throw Error('Rejected');
						return value;
					}
				}
			]);
			expect(values).toEqual([1]);
			expect(checked).toEqual([false, true]);
			expect(call.mock.calls[0][0].context.retryOf).toBeUndefined();
			expect(call.mock.calls[1][0].context.retryOf).toBe(call.mock.calls[0][0].id);
		} finally {
			call.mockRestore();
			session.cancel();
		}
	});

	it('keeps finished translation batches or cache hits but never approves an empty run', async () => {
		vi.stubGlobal('localStorage', { getItem: () => '1' });
		const session = new ManualAiSession('community', 'translation_trim');
		const batches = ['one', 'two', 'three'].map((prompt) => ({
			prompt,
			request: {},
			validate: String
		}));
		const call = vi
			.spyOn(access, 'community')
			.mockImplementationOnce(async (input) => ({
				requestId: input.message.match(/"requestId":"([^"]+)"/)![1],
				result: 'one'
			}))
			.mockRejectedValue(new access.CommunityLimit('limit'));
		try {
			session.start();
			expect(await session.requestAll('translation_trim', batches)).toEqual(['one']);
			expect(call).toHaveBeenCalledTimes(2);
			expect(session.partial).toBe(true);
			session.finish();
			session.start();
			await expect(session.requestAll('translation_trim', batches)).rejects.toThrow('limit');
			session.start();
			expect(await session.requestAll('translation_trim', batches, true)).toEqual([]);
			expect(session.partial).toBe(true);
		} finally {
			call.mockRestore();
			session.cancel();
		}
	});

	it.each(['translation_bold', 'translation_wbw', 'translation_review', 'subtitle_split'])(
		'keeps only approved %s batches when the second hits the limit',
		async (kind) => {
			vi.stubGlobal('localStorage', { getItem: () => '1' });
			const session = new ManualAiSession('community', kind);
			const batches = ['one', 'two', 'three'].map((batchId) => ({
				batchId,
				request: { batchId, s: [{ i: 1, m: 1, w: '1:word' }] }
			}));
			vi.mocked(invoke).mockResolvedValueOnce('one').mockResolvedValueOnce('two');
			const call = vi
				.spyOn(access, 'community')
				.mockImplementationOnce(async (input) => ({
					requestId: input.message.match(/"requestId":"([^"]+)"/)![1],
					result: { ok: true }
				}))
				.mockRejectedValueOnce(new access.CommunityLimit('limit'));
			try {
				const pending = session.prepareBatches(
					kind,
					batches,
					vi.fn(() => ({ errors: [] })),
					vi.fn(() => 'source')
				);
				await vi.waitFor(() => expect(session.review).toHaveLength(1));
				expect(session.partial).toBe(true);
				expect(batches).toHaveLength(3);
				session.submit(-1);
				expect([...(await pending).keys()]).toEqual(['one']);
				expect(batches).toHaveLength(1);
				expect(call).toHaveBeenCalledTimes(2);
			} finally {
				call.mockRestore();
				session.cancel();
			}
		}
	);

	it.each(['translation_bold', 'translation_wbw', 'translation_review', 'subtitle_split'])(
		'prepares all %s batches with the API payload and retries invalid replies before returning',
		async (kind) => {
			const session = new ManualAiSession();
			const batches = [
				{ batchId: 'first', request: { segments: [{ text: 'العربية' }] } },
				{ batchId: 'second', request: { segments: [{ text: 'second' }] } }
			];
			const validate = vi.fn((_batch, parsed) => ({ errors: parsed.ok ? [] : ['Invalid range'] }));
			const snapshot = vi.fn(() => 'unchanged');
			const finished = vi.fn();
			const pending = session.prepareBatches(kind, batches, validate, snapshot, 'Custom note');
			void pending.then(finished);
			await vi.waitFor(() => expect(session.steps).toHaveLength(1));
			expect(invoke).toHaveBeenLastCalledWith('prepare_manual_ai_prompt', {
				kind,
				request: { batch: batches[0].request, customPromptNote: 'Custom note' }
			});
			submitResult(session, { ok: false });
			expect(session.steps[0].error).toBe('Invalid range');
			expect(session.steps[0].status).toBe('waiting');
			submitResult(session, { ok: true });
			await vi.waitFor(() => expect(session.steps).toHaveLength(2));
			expect(session.progress).toBe(50);
			expect(session.steps[0].status).toBe('valid');
			expect(finished).not.toHaveBeenCalled();
			submitResult(session, { ok: true, second: true });
			const responses = await pending;
			expect(responses.get('first')?.parsed).toEqual({ ok: true });
			expect(responses.get('second')?.parsed).toEqual({ ok: true, second: true });
			expect(session.ready).toBe(true);
			expect(session.progress).toBe(100);
		}
	);

	it('discards a partially validated run on cancellation', async () => {
		const session = new ManualAiSession();
		const pending = session.prepareBatches(
			'subtitle_split',
			[
				{ batchId: 'first', request: {} },
				{ batchId: 'second', request: {} }
			],
			vi.fn(() => ({ errors: [] })),
			vi.fn(() => 'source')
		);
		await vi.waitFor(() => expect(session.steps).toHaveLength(1));
		submitResult(session, { s: [] });
		await vi.waitFor(() => expect(session.steps).toHaveLength(2));
		const rejection = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
		session.cancel();
		await rejection;
		expect(session.ready).toBe(false);
		expect(session.active).toBe(false);
	});

	it('rejects a reply if its project content changed while waiting', async () => {
		const session = new ManualAiSession();
		const snapshot = vi.fn().mockReturnValue('original');
		const validate = vi.fn(() => ({ errors: [] }));
		const pending = session.prepareBatches(
			'translation_bold',
			[{ batchId: 'first', request: {} }],
			validate,
			snapshot
		);
		await vi.waitFor(() => expect(session.steps).toHaveLength(1));
		snapshot.mockReturnValue('changed');
		submitResult(session, { segments: [] });
		await expect(pending).rejects.toThrow('Source changed');
		expect(validate).not.toHaveBeenCalled();
		expect(session.active).toBe(false);
	});

	it('uses frontend API prompts verbatim without requesting a Rust prompt', async () => {
		const session = new ManualAiSession();
		const callsBefore = vi.mocked(invoke).mock.calls.length;
		session.start();
		const prompt = 'System instructions\n\nOrdered verses العربية';
		const validate = vi.fn((parsed: unknown) => parsed);
		const pending = session.request('local', {}, validate, prompt);
		await vi.waitFor(() => expect(session.steps).toHaveLength(1));
		expect(session.steps[0].prompt).toMatch(`${prompt}\n\nRESPONSE ENVELOPE:`);
		expect(vi.mocked(invoke).mock.calls).toHaveLength(callsBefore);
		submitResult(session, { ranges: [{ start: '1:1', end: '1:4' }] });
		await expect(pending).resolves.toEqual({ ranges: [{ start: '1:1', end: '1:4' }] });
	});

	it('reuses the request ID across sessions only when the prompt is identical', async () => {
		const prompts: string[] = [];
		for (const instructions of ['Instructions', 'Instructions', 'Instructions modifiées العربية']) {
			vi.mocked(invoke).mockResolvedValueOnce(instructions);
			const session = new ManualAiSession();
			session.start();
			const pending = session.request('translation_trim', {}, vi.fn());
			await vi.waitFor(() => expect(session.steps).toHaveLength(1));
			prompts.push(session.steps[0].prompt);
			const rejection = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
			session.cancel();
			await rejection;
		}
		expect(prompts[0]).toBe(prompts[1]);
		expect(prompts[0].match(/"requestId":"([^"]+)"/)![1]).not.toBe(
			prompts[2].match(/"requestId":"([^"]+)"/)![1]
		);
	});

	it.each([
		['plain JSON', '{"requestId":"REQUEST_ID","result":{"text":"[yourselves]"}}', '[yourselves]'],
		[
			'Markdown wrapper',
			'Here is the result:\n```json\n{"requestId":"REQUEST_ID","result":{"text":"ok"}}\n```',
			'ok'
		],
		[
			'Markdown-escaped arrays and text',
			String.raw`{"requestId":"REQUEST_ID","result":{"verses":\[\],"text":"\[yourselves\]"}}`,
			'[yourselves]'
		],
		[
			'valid JSON escapes',
			String.raw`{"requestId":"REQUEST_ID","result":{"text":"\"quoted\"\n\\[literal] \u0041"}}`,
			'"quoted"\n\\[literal] A'
		],
		[
			'mixed JSON and Markdown escapes',
			String.raw`{"requestId":"REQUEST_ID","result":{"verses":\[\],"text":"\"quoted\"\n\\[literal] \[yourselves\]"}}`,
			'"quoted"\n\\[literal] [yourselves]'
		],
		[
			'HTML indentation and Markdown line breaks with overescaped quotes',
			String.raw`{\
&#x20; "requestId": "REQUEST_ID",\
&#x20; "result": {\
&#x20;   "text": "et ils dirent : \\"Vraiment, nous sommes envoyés à vous.\\""\
&#x20; }\
}`,
			'et ils dirent : "Vraiment, nous sommes envoyés à vous."'
		],
		[
			'formatted JSON with valid quotes and a trailing literal backslash',
			String.raw`{\
&#x20; "requestId": "REQUEST_ID",\
&#x20; "result": {"text":"\"quoted\" \\"}\
}`.replaceAll('\n', '\r\n'),
			'"quoted" \\'
		],
		[
			'valid JSON containing literal HTML entities and escaped quotes',
			String.raw`{"requestId":"REQUEST_ID","result":{"text":"&#x20; \\\"quoted\\\""}}`,
			'&#x20; \\"quoted\\"'
		],
		[
			'formatted JSON containing a literal HTML entity in the text',
			String.raw`{\
&#x20; "requestId": "REQUEST_ID",\
&#x20; "result": {"text":"literal &#x20;"}\
}`,
			'literal &#x20;'
		],
		[
			'unescaped opening quote from the Gemini reply',
			'{"requestId":"REQUEST_ID","result":{"text":"0:[Through 1:a 2:messenger, 3:saying], 4:"Do 5:not 6:worship 7:except 8:Allāh."}}',
			'0:[Through 1:a 2:messenger, 3:saying], 4:"Do 5:not 6:worship 7:except 8:Allāh.'
		],
		[
			'unescaped closing quote from the Gemini reply',
			'{"requestId":"REQUEST_ID","result":{"text":"9:Indeed, 10:I 11:am 12:to 13:you 14:from 15:Him 16:a 17:warner 18:and 19:a 20:bringer 21:of 22:good 23:tidings,""}}',
			'9:Indeed, 10:I 11:am 12:to 13:you 14:from 15:Him 16:a 17:warner 18:and 19:a 20:bringer 21:of 22:good 23:tidings,"'
		],
		[
			'unescaped quotes inside the Gemini question',
			'{"requestId":"REQUEST_ID","result":{"text":"0:Or 1:do 2:they 3:say, 4:"He 5:invented 6:it"?"}}',
			'0:Or 1:do 2:they 3:say, 4:"He 5:invented 6:it"?'
		],
		[
			'quoted phrase followed by a comma',
			'{"requestId":"REQUEST_ID","result":{"text":"He said "Hello", then left."}}',
			'He said "Hello", then left.'
		],
		[
			'mixed valid escapes and unescaped quotes',
			String.raw`{"requestId":"REQUEST_ID","result":{"text":"\"valid\"\n\\path and "unescaped""}}`,
			'"valid"\n\\path and "unescaped"'
		]
	])('accepts %s only when submitted', async (_, response, expected) => {
		const session = new ManualAiSession();
		const validate = vi.fn((result: unknown) => result);
		session.start();
		const pending = session.request('translation_trim', {}, validate);
		await vi.waitFor(() => expect(session.steps).toHaveLength(1));
		const step = session.steps[0];
		const requestId = step.prompt.match(/"requestId":"([^"]+)"/)![1];
		step.response = response.replace('REQUEST_ID', requestId);
		expect(validate).not.toHaveBeenCalled();
		session.submit();
		expect(step.error).toBe('');
		expect(step.status).toBe('valid');
		await expect(pending).resolves.toMatchObject({ text: expected });
	});

	it.each([
		['{"requestId":"REQUEST_ID","result":{broken}}', 'Invalid JSON'],
		[String.raw`{"requestId":"REQUEST_ID","result":{"text":"\q"}}`, 'Invalid JSON'],
		['{"requestId":"REQUEST_ID","result":{"text":"unfinished', 'Invalid JSON'],
		[
			'{"requestId":"REQUEST_ID","result":{"segments":[{"i":0,"text":"unfinished},{"i":1,"text":"ok"}]}}',
			'Invalid JSON'
		],
		['{"requestId":"REQUEST_ID","result":{"verseKey":"11:"2","text":"ok"}}', 'Invalid JSON'],
		['{"requestId":"REQUEST_ID","result":{"text":"unfinished,"other":"ok"}}', 'Invalid JSON'],
		[String.raw`{"requestId":"REQUEST_ID","result":{"text":"bad \q and "quote""}}`, 'Invalid JSON'],
		['{"requestId":"other","result":{"text":"He said "Hello"."}}', 'Wrong prompt'],
		[
			String.raw`{\
&#x20; "requestId": "other",\
&#x20; "result": {"text":"ok"}\
}`,
			'Wrong prompt'
		],
		[String.raw`{"requestId":"other","result":{"verses":\[\]}}`, 'Wrong prompt']
	])('rejects invalid or mismatched responses: %s', async (response, error) => {
		const session = new ManualAiSession();
		const validate = vi.fn();
		session.start();
		const pending = session.request('translation_trim', {}, validate);
		await vi.waitFor(() => expect(session.steps).toHaveLength(1));
		const step = session.steps[0];
		const requestId = step.prompt.match(/"requestId":"([^"]+)"/)![1];
		step.response = response.replace('REQUEST_ID', requestId);
		session.submit();
		expect(step.error).toBe(error);
		expect(step.status).toBe('waiting');
		expect(validate).not.toHaveBeenCalled();
		const rejection = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
		session.cancel();
		await rejection;
	});
});
