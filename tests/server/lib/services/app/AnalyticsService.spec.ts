import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { renderDiagnostics } from '$lib/services/app/analyticsDiagnostics';
import { optedOut, outbox } from '$lib/services/app/analyticsOutbox';
import {
	AnalyticsService,
	isMainAnalyticsSurface,
	reconcileBatchStageTerminalCounts,
	sanitizeAnalyticsProperties
} from '$lib/services/app/AnalyticsService';
import { setLocale } from '$lib/i18n/i18n-svelte';

vi.mock('$app/env', () => ({ browser: true }));
vi.mock('$app/env/public', () => ({
	PUBLIC_POSTHOG_KEY: 'test-key',
	PUBLIC_POSTHOG_HOST: 'https://analytics.test',
	PUBLIC_ANALYTICS_SECONDARY: undefined
}));
vi.mock('$lib/platform/capabilities', () => ({
	isWindows: false,
	getAppVersion: async () => '4.0.5',
	getUpdateTarget: async () => ({
		platform: 'android',
		arch: 'aarch64',
		androidVersionCode: 4000005
	})
}));

type AnalyticsInternals = {
	diagnosticTimes: Map<string, number>;
	state: 'idle' | 'initializing' | 'ready' | 'disabled' | 'failed';
	eventQueue: Array<{ eventName: string; properties?: Record<string, unknown> }>;
	appOpenTracked: boolean;
	appInstallationTracked: boolean;
	appUpdateTracked: boolean;
};

const internals = AnalyticsService as unknown as AnalyticsInternals;

beforeEach(() => {
	internals.diagnosticTimes.clear();
	internals.appOpenTracked = false;
	internals.state = 'idle';
	internals.eventQueue = [];
	internals.appInstallationTracked = false;
	internals.appUpdateTracked = false;
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	setLocale('en');
	internals.state = 'idle';
	internals.eventQueue = [];
	internals.appInstallationTracked = false;
	internals.appUpdateTracked = false;
});

describe('analytics privacy sanitizer', () => {
	it('removes names, free text, credentials, URLs, paths, email addresses, and raw errors', () => {
		const sanitized = sanitizeAnalyticsProperties({
			project_name: 'Private project',
			context: 'post_export',
			model: 'my private custom model',
			edition_key: 'local-123456',
			has_custom_reciter: true,
			subtitles_count: 12,
			url_source_count: 2,
			workflow_id: 'workflow-1',
			failure_stage: 'segmentation',
			error_code: 'dependency_install_failed',
			error_message: 'C:\\Users\\private\\audio.mp3 failed',
			comment: 'private review',
			contact: 'reach private@example.com now',
			website: 'prefix https://example.com/private',
			android_file: '/storage/emulated/0/private.mp4',
			content_uri: 'content://media/external/video/1',
			unc_file: '\\\\server\\share\\private.mp4',
			auth_value: 'Bearer secret-secret-secret',
			nested: { count: 2, prompt: 'private prompt' }
		});

		expect(sanitized).toEqual({
			context: 'post_export',
			model: 'custom',
			edition_source: 'custom',
			has_custom_reciter: true,
			subtitles_count: 12,
			url_source_count: 2,
			workflow_id: 'workflow-1',
			failure_stage: 'segmentation',
			error_code: 'dependency_install_failed',
			nested: { count: 2 }
		});
	});

	it('preserves only known model identifiers and redacts custom values', () => {
		expect(sanitizeAnalyticsProperties({ model: 'gpt-5.4' })).toEqual({ model: 'gpt-5.4' });
		expect(sanitizeAnalyticsProperties({ model: ' GPT-5.4 ' })).toEqual({ model: 'gpt-5.4' });
		expect(sanitizeAnalyticsProperties({ model: 'QuranReciteToText' })).toEqual({
			model: 'QuranReciteToText'
		});
		expect(sanitizeAnalyticsProperties({ model: 'private-fine-tune-name' })).toEqual({
			model: 'custom'
		});
		expect(sanitizeAnalyticsProperties({ model: '   ' })).toEqual({ model: 'unknown' });
	});

	it('aggregates only public editions and coarse languages', () => {
		AnalyticsService.trackProjectOpened('speech');
		AnalyticsService.trackTranslationAdded('custom', 'English', 'qc-secret');
		AnalyticsService.trackTranslationAdded('quranenc', 'French', 'enc-fr');
		AnalyticsService.trackProjectEditingSessionCompleted(50);
		expect(internals.eventQueue.at(-1)?.properties).toMatchObject({
			translations_added: 2,
			languages: 'en,fr',
			editions: 'custom,enc-fr'
		});
	});
	it('retains stable catalog edition keys while classifying their source', () => {
		expect(sanitizeAnalyticsProperties({ edition_key: 'enc-english_saheeh' })).toEqual({
			edition_source: 'quranenc',
			edition_key: 'enc-english_saheeh'
		});
		expect(sanitizeAnalyticsProperties({ edition_key: 'qc-fr-example' })).toEqual({
			edition_source: 'quran_caption',
			edition_key: 'qc-fr-example'
		});
		expect(sanitizeAnalyticsProperties({ edition_key: 'private-import-name' })).toEqual({
			edition_source: 'custom'
		});
		expect(sanitizeAnalyticsProperties({ edition_key: 123 })).toBeUndefined();
		expect(sanitizeAnalyticsProperties({ edition_language: 'en' })).toEqual({
			edition_language: 'en'
		});
	});
});

describe('analytics surface and queue', () => {
	it('keeps bounded media installation diagnostics without local paths or process output', () => {
		const safe = {
			archive: 'zip',
			tool_release: '9.1',
			revision: 3,
			windows_build: 26100,
			setup_surface: 'startup',
			install_phase: 'testing',
			install_step: 'ffprobe',
			error_code: 'installation',
			os_code: 32,
			received_bytes: 4321,
			total_bytes: 4321
		};
		AnalyticsService.track('media_tools_install_failed', {
			...safe,
			detail: 'C:\\Users\\Private\\ffprobe.exe',
			diagnostic_kind: 'private stderr',
			http_status: 'https://private',
			duration_ms: -1
		});
		expect(internals.eventQueue.at(-1)?.properties).toEqual({
			...safe,
			app_locale: 'en',
			is_error: true,
			error_kind: 'failure'
		});
	});

	it('extracts only bounded codes from native resource rejections', () => {
		AnalyticsService.diagnose(
			'resource',
			'read',
			{
				detail: 'C:\\Users\\Private\\pack',
				os_code: 32,
				http_status: 503,
				code: 'private label'
			},
			{ resourcePack: 'wbw', resourceStep: 'read' }
		);
		expect(internals.eventQueue[0].properties).toMatchObject({
			diagnostic_code: 'http',
			os_code: 32,
			http_status: 503,
			resource_pack: 'wbw'
		});
		AnalyticsService.track('media_tools_install_failed', {
			operation: 'filename.exe',
			diagnostic_step: 'path',
			http_status: 900,
			os_code: 999999,
			received_bytes: -42,
			total_bytes: 10.1,
			install_step: 'private'
		});
		expect(internals.eventQueue[1].properties).toEqual({
			app_locale: 'en',
			is_error: true,
			error_kind: 'failure'
		});
		expect(JSON.stringify(internals.eventQueue)).not.toMatch(/private/i);
	});

	it('rejects undeclared events and untrusted dimensions', () => {
		AnalyticsService.track('private_event');
		AnalyticsService.track('project_created', {
			app_name: 'wrong',
			name: 'secret',
			project_type: 'secret'
		});
		expect(internals.eventQueue).toEqual([
			{ eventName: 'project_created', properties: { app_locale: 'en' } }
		]);
	});
	it('accepts only a top-level main surface', () => {
		expect(isMainAnalyticsSurface(true, 'main')).toBe(true);
		expect(isMainAnalyticsSurface(true, undefined)).toBe(true);
		expect(isMainAnalyticsSurface(false, 'main')).toBe(false);
		expect(isMainAnalyticsSurface(true, 'export-42')).toBe(false);
	});

	it('bounds queued events and drops them after analytics is disabled or failed', () => {
		for (let index = 0; index < 105; index++) {
			AnalyticsService.track('batch_created', { item_count: index });
		}

		expect(internals.eventQueue).toHaveLength(100);
		expect(internals.eventQueue[0]).toMatchObject({ properties: { item_count: 5 } });

		internals.state = 'disabled';
		AnalyticsService.track('disabled_event');
		internals.state = 'failed';
		AnalyticsService.track('failed_event');
		expect(internals.eventQueue).toHaveLength(100);
	});

	it('captures the current locale on every event', () => {
		setLocale('fr');
		AnalyticsService.track('project_created');
		setLocale('id');
		AnalyticsService.track('project_opened');

		expect(internals.eventQueue.map((event) => event.properties?.app_locale)).toEqual(['fr', 'id']);
	});
});

describe('PostHog delivery circuit breaker', () => {
	const map = new Map<string, string>();
	const send = vi.fn();
	beforeEach(() => {
		map.clear();
		vi.useFakeTimers();
		const storage = {
			getItem: (k: string) => map.get(k) ?? null,
			setItem: (k: string, v: string) => map.set(k, v),
			removeItem: (k: string) => map.delete(k)
		};
		vi.stubGlobal('localStorage', storage);
		vi.stubGlobal('sessionStorage', storage);
		vi.stubGlobal('navigator', { onLine: true });
		vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
		vi.stubGlobal('document', { cookie: '' });
		vi.stubGlobal('fetch', send.mockReset().mockResolvedValue({ ok: true }));
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('keeps distinct Rust sites for preview and export without sending untrusted paths', async () => {
		const panic =
			'Render panic: index_out_of_bounds at text/camera.rs:1096:39\nQC 4.1.1 windows x86_64\nLength 0 index 0\nTime 55500 ms\nGPU Dx12 4318:1234 NVIDIA GeForce RTX 3060';
		for (const op of ['preview', 'video_export']) {
			const message = op === 'video_export' ? String(new Error(panic)) : panic;
			AnalyticsService.diagnose(op, 'render', message);
			AnalyticsService.diagnose(op, 'render', message);
		}
		expect(internals.eventQueue).toHaveLength(2);
		const push = outbox('public', 'https://example.test', { platform: 'windows' });
		for (const { properties } of internals.eventQueue) push('error_diagnostic', properties!);
		await vi.advanceTimersByTimeAsync(500);
		const body = send.mock.calls[0][1].body;
		expect(body).not.toContain('GeForce');
		const { batch } = JSON.parse(body);
		expect(batch[0].properties.operation).toBe('preview');
		expect(batch[1].properties).toMatchObject({
			operation: 'video_export',
			diagnostic_code: 'index_out_of_bounds',
			source_module: 'text/camera.rs',
			source_line: 1096,
			source_column: 39,
			array_length: 0,
			array_index: 0,
			timeline_ms: 55500,
			gpu_backend: 'Dx12',
			gpu_vendor: 4318,
			gpu_device: 1234
		});
		expect(get(renderDiagnostics)).toContain(
			't=55500ms Dx12 NVIDIA GeForce RTX 3060 QC 4.1.1 windows x86_64'
		);
		expect(map.get('qc.render.diagnostics')).toContain('NVIDIA GeForce RTX 3060');
		AnalyticsService.diagnose(
			'preview',
			'render',
			'Render panic: rust_panic at private/name.rs:9:1'
		);
		expect(internals.eventQueue[2].properties?.source_module).toBe('name.rs');
		expect(get(renderDiagnostics)).not.toContain('private');
		expect(JSON.stringify(internals.eventQueue)).not.toContain('private');
	});

	it('keeps graphics evidence in one diagnostic without exposing paths, labels or arbitrary fields', async () => {
		const details = {
			renderer_mode: 'Auto',
			gpu_type: 'Cpu',
			gpu_operation: 'present',
			gpu_reason: 'device_lost',
			dxgi_removed_reason: '0x887A0006',
			windows_build: 22631,
			display_vendor: 32902,
			display_device: 358,
			display_driver: '10.18.10.4252',
			remote_session: false,
			warp_loaded: true
		};
		const message =
			'Render panic: rust_panic at wgpu/wgpu_core.rs:3591:38\nQC 4.1.2 windows x86_64\nTime 6655 ms\nGPU Dx12 5140:140 Microsoft Basic Render Driver\nGraphics ' +
			JSON.stringify({ ...details, path: 'private', operation: 'javascript' });
		for (let i = 0; i < 100; i++) AnalyticsService.diagnose('preview', 'render', message);
		expect(internals.eventQueue).toHaveLength(1);
		const push = outbox('public', 'https://example.test', { platform: 'windows' });
		push('error_diagnostic', internals.eventQueue[0].properties!);
		await vi.advanceTimersByTimeAsync(500);
		const body = send.mock.calls[0][1].body;
		expect(body).not.toMatch(/private|Microsoft Basic Render Driver/);
		expect(JSON.parse(body).batch[0].properties).toMatchObject({
			...details,
			operation: 'preview',
			source_module: 'wgpu/wgpu_core.rs',
			source_line: 3591,
			source_column: 38,
			timeline_ms: 6655,
			gpu_backend: 'Dx12',
			gpu_device: 140
		});
		expect(get(renderDiagnostics)).toContain('wgpu/wgpu_core.rs:3591:38');
		expect(get(renderDiagnostics)).toContain('0x887A0006');
	});

	it('keeps new Rust basenames and GPU loss codes when optional details are invalid', () => {
		AnalyticsService.diagnose(
			'preview',
			'render',
			'Render panic: rust_panic at C:\\Users\\private\\New.Driver-v2.rs:12:34\nGraphics {invalid}'
		);
		AnalyticsService.diagnose(
			'video_export',
			'render',
			'GPU_DEVICE_LOST\nTime 40 ms\nGraphics {"gpu_reason":"device_lost","display_driver":"private","dxgi_removed_reason":"unknown"}'
		);
		expect(internals.eventQueue[0].properties?.source_module).toBe('New.Driver-v2.rs');
		expect(internals.eventQueue[1].properties).toMatchObject({
			diagnostic_code: 'gpu',
			gpu_reason: 'device_lost',
			timeline_ms: 40
		});
		expect(JSON.stringify(internals.eventQueue)).not.toMatch(/private|dxgi_removed_reason/);
	});

	it('keeps bounded graphics context when a video submission times out', () => {
		AnalyticsService.diagnose(
			'video_export',
			'render',
			'GPU_SUBMISSION_TIMEOUT\nTime 55 ms\nGraphics {"gpu_reason":"submission_timeout","gpu_operation":"submit"}'
		);
		expect(internals.eventQueue[0].properties).toMatchObject({
			diagnostic_code: 'timeout',
			gpu_reason: 'submission_timeout',
			gpu_operation: 'submit',
			timeline_ms: 55
		});
	});

	it('resumes after a burst without losing pending events or changing consent', async () => {
		map.set('qc.metrics.4.guard', 'blocked');
		expect(optedOut('public')).toBe(false);
		const push = outbox('public', 'https://example.test', {});
		for (let i = 0; i < 120; i++) push(i % 2 ? 'video_export_failed' : 'app_opened', {});
		await vi.advanceTimersByTimeAsync(30_000);
		expect(send.mock.calls.flatMap(([, init]) => JSON.parse(init.body).batch)).toHaveLength(100);
		expect(JSON.parse(map.get('qc.metrics.4')!)).toHaveLength(20);
		expect(optedOut('public')).toBe(false);
		const restartAt = Date.now();
		vi.clearAllTimers();
		vi.setSystemTime(restartAt);
		outbox('public', 'https://example.test', {});
		await vi.advanceTimersByTimeAsync(29_000);
		expect(send.mock.calls.flatMap(([, init]) => JSON.parse(init.body).batch)).toHaveLength(100);
		await vi.advanceTimersByTimeAsync(5000);
		expect(send.mock.calls.flatMap(([, init]) => JSON.parse(init.body).batch)).toHaveLength(120);
	});

	it('respects explicit opt-out even when recovering from a previous block', async () => {
		map.set('qc.metrics.4.guard', 'blocked');
		map.set('__ph_opt_in_out_public', '0');
		expect(optedOut('public')).toBe(true);
		outbox('public', 'https://example.test', {})('app_opened', {});
		await vi.advanceTimersByTimeAsync(60000);
		expect(send).not.toHaveBeenCalled();
	});

	it('preserves the current tab and counts a burst across an offline replay', async () => {
		const service = AnalyticsService as unknown as {
			deliver?: ReturnType<typeof outbox>;
			section: string;
		};
		const previous = { deliver: service.deliver, section: service.section, state: internals.state };
		Object.assign(navigator, { onLine: false });
		try {
			internals.state = 'ready';
			service.deliver = outbox('public', 'https://example.test', {
				app_version: '4.1.4',
				platform: 'windows'
			});
			service.section = 'translations';
			for (let i = 0; i < 10; i++)
				AnalyticsService.trackError('Unexpected translation failure', 'exception', 0, 0);
			await vi.advanceTimersByTimeAsync(2500);
			expect(send).not.toHaveBeenCalled();
			Object.assign(navigator, { onLine: true });
			outbox('public', 'https://example.test', {});
			await vi.advanceTimersByTimeAsync(500);
			const { batch } = JSON.parse(send.mock.calls[0][1].body);
			expect(batch).toHaveLength(1);
			expect(batch[0].properties).toMatchObject({
				editor_tab: 'translations',
				burst_count: 10,
				platform: 'windows',
				app_version: '4.1.4',
				technical_summary: 'Unexpected translation failure'
			});
		} finally {
			Object.assign(service, previous);
		}
	});

	it('counts a burst once and keeps two distinct messages without source positions', async () => {
		const push = outbox('public', 'https://example.test', {});
		const props = {
			operation: 'javascript',
			diagnostic_code: 'unknown',
			diagnostic_step: 'exception'
		};
		for (let i = 0; i < 10; i++)
			push('error_diagnostic', { ...props, technical_summary: 'Invalid frame' });
		push('error_diagnostic', { ...props, technical_summary: 'Missing buffer' });
		await vi.advanceTimersByTimeAsync(2500);
		const events = send.mock.calls.flatMap(([, init]) => JSON.parse(init.body).batch);
		expect(events.map((item) => item.properties.burst_count)).toEqual([10, 1]);
		expect(events[1].properties.technical_summary).toBe('Missing buffer');
	});

	it('samples repeated diagnostics separately by resource and step', async () => {
		const push = outbox('public', 'https://example.test', {});
		for (const [pack, step] of [
			['qpc1', 'cdn'],
			['qpc1', 'cdn'],
			['qpc2', 'cdn'],
			['qpc2', 'backup']
		]) {
			push('error_diagnostic', {
				operation: 'font',
				diagnostic_step: 'download',
				diagnostic_code: 'network',
				resource_pack: pack,
				resource_step: step
			});
		}
		await vi.advanceTimersByTimeAsync(5000);
		expect(send.mock.calls.flatMap(([, init]) => JSON.parse(init.body).batch)).toHaveLength(3);
	});

	it('samples the same site once across frames, export jobs and restarts, then allows it again', async () => {
		const details = { operation: 'video_export', diagnostic_step: 'render', source_line: 1096 };
		for (let i = 0; i < 5; i++) {
			const push = outbox('public', 'https://example.test', {});
			push('error_diagnostic', { ...details, timeline_ms: i, workflow_id: crypto.randomUUID() });
			await vi.advanceTimersByTimeAsync(1000);
		}
		expect(send).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(15 * 60000 - 5000);
		outbox('public', 'https://example.test', {})('error_diagnostic', details);
		await vi.advanceTimersByTimeAsync(500);
		expect(send).toHaveBeenCalledTimes(2);
	});

	it('counts each failed export with its cause even when the detailed diagnostic is sampled', async () => {
		const push = outbox('public', 'https://example.test', {});
		for (let i = 0; i < 60; i++) {
			const workflow_id = crypto.randomUUID();
			const cause = { workflow_id, diagnostic_code: 'storage_full', os_code: 112 };
			push('error_diagnostic', { ...cause, operation: 'video_export', diagnostic_step: 'render' });
			push('video_export_failed', cause);
		}
		await vi.advanceTimersByTimeAsync(15000);
		const events = send.mock.calls.flatMap(([, init]) => JSON.parse(init.body).batch);
		expect(events).toHaveLength(61);
		expect(events[0].event).toBe('error_diagnostic');
		for (const item of events.slice(1)) {
			expect(item.event).toBe('video_export_failed');
			expect(item.properties).toMatchObject({ diagnostic_code: 'storage_full', os_code: 112 });
		}
	});

	it('bounds distinct diagnostics at admission and replay without delaying ordinary events', async () => {
		Object.assign(navigator, { onLine: false });
		const push = outbox('public', 'https://example.test', {});
		for (let i = 1; i <= 50; i++) push('error_diagnostic', { source_line: i });
		expect(JSON.parse(map.get('qc.metrics.4')!)).toHaveLength(10);
		await vi.advanceTimersByTimeAsync(61000);
		push('error_diagnostic', { source_line: 51 });
		push('app_opened', {});
		Object.assign(navigator, { onLine: true });
		window.dispatchEvent(new Event('online'));
		await vi.advanceTimersByTimeAsync(59000);
		expect(send).toHaveBeenCalledTimes(1);
		const { batch } = JSON.parse(send.mock.calls[0][1].body);
		expect(batch).toHaveLength(11);
		expect(batch.at(-1).event).toBe('app_opened');
		await vi.advanceTimersByTimeAsync(1000);
		expect(JSON.parse(send.mock.calls[1][1].body).batch[0].properties.source_line).toBe(51);
	});

	it('stops before request 101 even on failing requests and forced flushes', async () => {
		send.mockRejectedValue(Error('offline'));
		outbox('public', 'https://example.test', {})('app_opened', {});
		for (let i = 0; i < 110; i++) {
			window.dispatchEvent(new Event('online'));
			await vi.advanceTimersByTimeAsync(1);
		}
		expect(send).toHaveBeenCalledTimes(100);
		expect(optedOut('public')).toBe(false);
		send.mockResolvedValue({ ok: true });
		await vi.advanceTimersByTimeAsync(60000);
		expect(send).toHaveBeenCalledTimes(101);
		expect(JSON.parse(send.mock.calls[100][1].body).batch[0].uuid).toBe(
			JSON.parse(send.mock.calls[0][1].body).batch[0].uuid
		);
	});

	it('shares the rolling window across restarts and expires attempts at 60 seconds', async () => {
		const push = outbox('public', 'https://example.test', {});
		for (let i = 0; i < 100; i++) push('app_opened', {});
		await vi.advanceTimersByTimeAsync(60_000);
		expect(optedOut('public')).toBe(false);
		const next = outbox('public', 'https://example.test', {});
		for (let i = 0; i < 13; i++) next('app_opened', {});
		await vi.advanceTimersByTimeAsync(400);
		expect(JSON.parse(send.mock.calls.at(-1)![1].body).batch).toHaveLength(12);
		window.dispatchEvent(new Event('pagehide'));
		expect(optedOut('public')).toBe(false);
		await vi.advanceTimersByTimeAsync(2000);
		expect(JSON.parse(send.mock.calls.at(-1)![1].body).batch).toHaveLength(1);
	});

	it('drains an old offline backlog without permanently disabling analytics', async () => {
		Object.assign(navigator, { onLine: false });
		const push = outbox('public', 'https://example.test', {});
		for (let i = 0; i < 200; i++) push('app_opened', {});
		await vi.advanceTimersByTimeAsync(61000);
		expect(send).not.toHaveBeenCalled();
		Object.assign(navigator, { onLine: true });
		window.dispatchEvent(new Event('online'));
		await vi.advanceTimersByTimeAsync(40000);
		expect(send.mock.calls.flatMap(([, init]) => JSON.parse(init.body).batch)).toHaveLength(100);
		await vi.advanceTimersByTimeAsync(40000);
		expect(send.mock.calls.flatMap(([, init]) => JSON.parse(init.body).batch)).toHaveLength(200);
		expect(optedOut('public')).toBe(false);
	});
});

describe('structured error diagnostics', () => {
	it('preserves new browser messages without inventing a position', () => {
		AnalyticsService.trackError(
			'ResizeObserver loop completed with undelivered notifications.',
			'exception',
			0,
			0
		);
		AnalyticsService.trackError('Unexpected buffer failure', 'exception', 0, 0);
		expect(internals.eventQueue.map((e) => e.properties?.technical_summary)).toEqual([
			'ResizeObserver loop completed with undelivered notifications',
			'Unexpected buffer failure'
		]);
		expect(internals.eventQueue[0].properties).not.toHaveProperty('source_line');
		expect(internals.eventQueue[0].properties).not.toHaveProperty('source_column');
	});

	it('uses generated stack positions and filters paths, quotes, credentials and response bodies', () => {
		const failure = new TypeError(
			"Cannot read properties of null (reading 'SENSITIVE') bearer access\nprivate"
		);
		failure.stack =
			'TypeError: private\n at private (https://tauri.localhost/_app/immutable/chunks/abcD2026.js:12:34)\nfoo@file:///private.js:1:75';
		AnalyticsService.trackError(failure, 'exception', 0, 0);
		AnalyticsService.trackError(
			'Request failed https://private.test/token?key=private',
			'rejection'
		);
		AnalyticsService.trackError(new Error('File missing C:\\Users\\private\\My Video.mp4'));
		AnalyticsService.trackError(
			{ message: 'Invalid response {"body":"private"}', name: 'UnexpectedError' },
			'rejection'
		);
		expect(internals.eventQueue[0].properties).toMatchObject({
			exception_type: 'TypeError',
			source_line: 12,
			source_column: 34,
			call_sites: 'abcD2026.js:12:34 > 1:75',
			technical_summary: 'Cannot read properties of null reading ...'
		});
		expect(JSON.stringify(internals.eventQueue)).not.toMatch(
			/SENSITIVE|private|access|My Video|body/i
		);
	});

	it('keeps script location without a stack and accepts only safe values on replay', () => {
		AnalyticsService.trackError(
			'Script error.',
			'exception',
			42,
			17,
			'tauri://localhost/_app/immutable/nodes/1.XYZ.js'
		);
		expect(internals.eventQueue[0].properties?.call_sites).toBe('1.XYZ.js:42:17');
		AnalyticsService.track('error_diagnostic', {
			technical_summary: 'private@example.test',
			call_sites: '/private.js:12:34',
			editor_tab: 'private',
			exception_type: 'private'
		});
		expect(JSON.stringify(internals.eventQueue)).not.toContain('private');
	});

	it('keeps only bundle coordinates for rejected JavaScript errors', () => {
		const error = new Error('private');
		error.stack = 'Error: private\n    at fn (https://tauri.localhost/private.js:12:34)';
		AnalyticsService.trackError(error, 'rejection');
		const props = internals.eventQueue[0].properties;
		expect(props).toMatchObject({ source_line: 12, source_column: 34 });
		expect(JSON.stringify(props)).not.toContain('private');
	});

	it('prefers the underlying storage cause when the encoder closes the pipe', () => {
		AnalyticsService.diagnose(
			'video_export',
			'encode',
			'Broken pipe (os error 32): No space left on device'
		);
		expect(internals.eventQueue[0].properties?.diagnostic_code).toBe('storage_full');
	});

	it.each([
		['error', { error_count: 7 }, 'summary'],
		['error_diagnostic', { is_error: false }, 'diagnostic'],
		['app_update_failed', {}, 'failure'],
		['video_export_failed', {}, 'failure'],
		['ai_translation_finished', { outcome: 'failed' }, 'failure'],
		['batch_stage_completed', { outcome: 'partial', failed_count: 1 }, 'partial'],
		['migration_completed', { failed: 1 }, 'partial'],
		['youtube_upload_finished', { outcome: 'partial' }, 'partial']
	] as const)('classifies %s for the shared error dashboard', (event, properties, kind) => {
		AnalyticsService.track(event, properties);
		expect(internals.eventQueue[0].properties).toMatchObject({ is_error: true, error_kind: kind });
	});

	it('excludes cancellations, reviews, interruptions and caller-supplied error flags', () => {
		AnalyticsService.track('video_export_canceled', { outcome: 'canceled' });
		AnalyticsService.track('batch_stage_completed', {
			outcome: 'partial',
			failed_count: 0,
			needs_review_count: 2
		});
		AnalyticsService.track('project_editing_session_completed', { outcome: 'interrupted' });
		AnalyticsService.track('project_created', {
			is_error: true,
			error_kind: 'failure',
			failed_count: 5
		});
		expect(internals.eventQueue).toHaveLength(4);
		for (const { properties } of internals.eventQueue) {
			expect(properties).not.toHaveProperty('is_error');
			expect(properties).not.toHaveProperty('error_kind');
		}
	});

	it.each([
		['Cloud alignment failed (429): SENSITIVE', 'rate_limit', 429],
		['Text AI API error (401): Bearer SENSITIVE', 'unauthorized', 401],
		['STT_HTTP_503', 'http', 503],
		['batch item request (429) [retry-after: 8]', 'rate_limit', 429],
		['AI API error: 429', 'rate_limit', 429],
		['QRTT inference timed out', 'engine_timeout', undefined],
		['QRTT exit code: 1\nQRTT stderr: out of memory', 'resource_limit', undefined],
		['Cloud response stream: SENSITIVE', 'network', undefined],
		['API stream ended without a result event', 'empty_response', undefined],
		['state_unsafe_mutation', 'unsafe_mutation', undefined],
		['No space left on device (os error 28)', 'storage_full', undefined],
		['C:\\Users\\SENSITIVE\\note.txt', 'unknown', undefined]
	])('retains the class and no raw data for %s', (message, code, http) => {
		AnalyticsService.diagnose('segmentation', 'request', new Error(message), { mode: 'cloud' });
		const first = internals.eventQueue[0];
		expect(first.eventName).toBe('error_diagnostic');
		expect(first.properties).toMatchObject({
			operation: 'segmentation',
			diagnostic_code: code,
			mode: 'cloud',
			diagnostic_step: 'request'
		});
		expect(first.properties?.http_status).toBe(http);
		if (message.includes('os error')) expect(first.properties?.os_code).toBe(28);
		expect(JSON.stringify(first)).not.toContain('SENSITIVE');
	});

	it.each([
		['video_memory', 'video_memory_limit'],
		['streams', 'stream_limit']
	])('identifies the multitrack limit for %s', (suffix, code) => {
		AnalyticsService.diagnose('video_export', 'render', 'MULTITRACK_RESOURCE_LIMIT:' + suffix);
		expect(internals.eventQueue[0].properties?.diagnostic_code).toBe(code);
	});

	it('does not classify Android pipe errors as Windows file locks', () => {
		AnalyticsService.diagnose('video_export', 'encode', 'Broken pipe (os error 32)');
		expect(internals.eventQueue[0].properties).toMatchObject({
			diagnostic_code: 'broken_pipe',
			os_code: 32
		});
	});

	it('keeps ten local diagnostics when analytics is off, without queuing a report', () => {
		internals.state = 'disabled';
		for (let i = 1; i <= 11; i++)
			AnalyticsService.diagnose(
				'preview',
				'render',
				'Render panic: rust_panic at gpu.rs:' + i + ':2'
			);
		expect(internals.eventQueue).toHaveLength(0);
		const history = get(renderDiagnostics);
		expect(history.split('\n')).toHaveLength(10);
		expect(history).toContain('gpu.rs:11:2');
		expect(history).not.toContain('gpu.rs:1:2');
	});

	it('drops arbitrary values, private fields, and cancellations before persistence', () => {
		AnalyticsService.diagnose('preview', 'render', new DOMException('SENSITIVE', 'AbortError'));
		AnalyticsService.diagnose('video_export', 'render', 'EXPORT_CANCELLED');
		expect(internals.eventQueue).toHaveLength(0);
		AnalyticsService.track('error_diagnostic', {
			operation: 'SENSITIVE',
			diagnostic_code: 'SENSITIVE',
			diagnostic_step: 'SENSITIVE',
			provider: 'SENSITIVE',
			message: 'SENSITIVE',
			stack: 'SENSITIVE',
			workflow_id: 'SENSITIVE',
			response: { content: 'SENSITIVE' },
			http_status: 'SENSITIVE',
			source_line: -10
		});
		expect(JSON.stringify(internals.eventQueue)).not.toContain('SENSITIVE');
		expect(internals.eventQueue[0].properties).not.toHaveProperty('source_line');
	});

	it('keeps retries distinct and ignores unreadable rejections and invalid diagnostic numbers', () => {
		const proxy = Proxy.revocable({}, {});
		proxy.revoke();
		AnalyticsService.trackError(proxy.proxy, 'rejection');
		for (const attempt of [1, 1, 2]) {
			AnalyticsService.diagnose('segmentation', 'request', 'HTTP 503', { attempt });
		}
		expect(internals.eventQueue.map((entry) => entry.properties?.attempt)).toEqual([1, 2]);
		AnalyticsService.track('error_diagnostic', { http_status: 200, attempt: 101, os_code: 3.5 });
		expect(internals.eventQueue[2].properties).not.toHaveProperty('http_status');
		expect(internals.eventQueue[2].properties).not.toHaveProperty('attempt');
		expect(internals.eventQueue[2].properties).not.toHaveProperty('os_code');
	});

	it('limits noisy rendering errors, preserves distinct causes and reports again after cooldown', () => {
		const now = vi.spyOn(Date, 'now').mockReturnValue(100000);
		for (let i = 0; i < 80; i++) AnalyticsService.diagnose('preview', 'render', 'wgpu panic');
		AnalyticsService.diagnose('preview', 'render', 'MULTITRACK_RESOURCE_LIMIT');
		expect(internals.eventQueue).toHaveLength(2);
		now.mockReturnValue(131000);
		AnalyticsService.diagnose('preview', 'render', 'wgpu panic');
		expect(internals.eventQueue).toHaveLength(3);
	});

	it('keeps the cloud cause on each failed attempt without sending the service response', () => {
		for (let i = 0; i < 2; i++) {
			const workflow = AnalyticsService.trackSegmentationStarted({ mode: 'cloud' });
			AnalyticsService.trackSegmentationUsage(workflow, 'failed', {
				diagnostic_code: 'service_unavailable',
				diagnostic_step: 'upload',
				provider: 'hugging_face',
				http_status: 502,
				message: 'SENSITIVE',
				trace: ['SENSITIVE']
			});
		}
		expect(internals.eventQueue).toHaveLength(2);
		for (const { properties } of internals.eventQueue) {
			expect(properties).toMatchObject({
				operation: 'segmentation',
				mode: 'cloud',
				outcome: 'failed',
				diagnostic_code: 'service_unavailable',
				diagnostic_step: 'upload',
				provider: 'hugging_face',
				http_status: 502
			});
		}
		expect(JSON.stringify(internals.eventQueue)).not.toContain('SENSITIVE');
	});

	it('keeps segmentation and semantic splitting distinct and links the failure to its result', () => {
		const workflow = AnalyticsService.trackSegmentationStarted({ mode: 'local' });
		AnalyticsService.diagnose('segmentation', 'prepare', 'QRTT launch', workflow);
		AnalyticsService.trackSegmentationUsage(workflow, 'failed');
		AnalyticsService.trackSegmentationUsage(
			AnalyticsService.trackSegmentationStarted({ mode: 'community' }),
			'completed'
		);
		expect(internals.eventQueue.map((e) => e.properties?.operation)).toEqual([
			'segmentation',
			'segmentation',
			'subtitle_split'
		]);
		expect(internals.eventQueue[0].properties?.workflow_id).toBe(workflow.workflowId);
		expect(internals.eventQueue[1].properties?.workflow_id).toBe(workflow.workflowId);
	});

	it('sends a rejection once, with bounded location details only for exceptions', () => {
		const failure = new TypeError('SENSITIVE');
		AnalyticsService.trackError(failure, 'rejection');
		AnalyticsService.trackError(failure);
		AnalyticsService.trackError(new SyntaxError('SENSITIVE'), 'exception', 42, 17);
		expect(internals.eventQueue).toHaveLength(2);
		expect(internals.eventQueue[0].properties).toMatchObject({
			diagnostic_step: 'rejection',
			diagnostic_code: 'type_error'
		});
		expect(internals.eventQueue[1].properties).toMatchObject({
			source_line: 42,
			source_column: 17
		});
		expect(JSON.stringify(internals.eventQueue)).not.toContain('SENSITIVE');
	});
});

describe('batch terminal count reconciliation', () => {
	it('preserves resolved counts and assigns only thrown unresolved items to failures', () => {
		expect(
			reconcileBatchStageTerminalCounts({
				total: 6,
				completed: 2,
				failed: 1,
				skipped: 1,
				needsReview: 1,
				threw: true
			})
		).toEqual({ failed: 2, outcome: 'partial' });
	});

	it('treats review-only segmentation as partial and clean completion as completed', () => {
		expect(
			reconcileBatchStageTerminalCounts({
				total: 2,
				completed: 0,
				failed: 0,
				skipped: 0,
				needsReview: 2,
				threw: false
			})
		).toEqual({ failed: 0, outcome: 'partial' });
		expect(
			reconcileBatchStageTerminalCounts({
				total: 2,
				completed: 2,
				failed: 0,
				skipped: 0,
				needsReview: 0,
				threw: false
			})
		).toEqual({ failed: 0, outcome: 'completed' });
	});
});

describe('typed analytics workflow construction', () => {
	it('emits one result per operation even after repeated callbacks', () => {
		const workflow = AnalyticsService.trackSegmentationStarted({ mode: 'local' });
		AnalyticsService.trackSegmentationUsage(workflow, 'failed');
		AnalyticsService.trackSegmentationUsage(workflow, 'completed');
		expect(internals.eventQueue.map((e) => e.eventName)).toEqual(['ai_segmentation_finished']);
	});
	it('classifies word-by-word translation separately from AI bolding', () => {
		const track = vi.spyOn(AnalyticsService, 'track').mockImplementation(() => undefined);
		const workflow = AnalyticsService.trackAiWbwTranslationStarted({ mode: 'advanced' });
		AnalyticsService.trackAiWbwTranslationUsage(workflow, 'completed', {
			successful_segments: 3
		});

		const names = track.mock.calls.map(([eventName]) => eventName);
		expect(names).toEqual(['ai_wbw_translation_finished']);
		expect(names.some((eventName) => eventName.startsWith('ai_bold'))).toBe(false);
	});

	it('constructs aggregate batch stage events with correlation and counts', () => {
		const track = vi.spyOn(AnalyticsService, 'track').mockImplementation(() => undefined);
		const workflow = AnalyticsService.trackBatchStageStarted('media_import', 4);
		AnalyticsService.trackBatchStageCompleted(workflow, 'media_import', 'partial', {
			item_count: 4,
			completed_count: 3,
			failed_count: 1
		});

		expect(track).toHaveBeenNthCalledWith(
			1,
			'batch_stage_completed',
			expect.objectContaining({
				stage: 'media_import',
				outcome: 'partial',
				completed_count: 3,
				failed_count: 1,
				workflow_id: workflow.workflowId,
				duration_ms: expect.any(Number)
			})
		);
	});

	it('constructs Quran lifecycle events without identity data', () => {
		const track = vi.spyOn(AnalyticsService, 'track').mockImplementation(() => undefined);
		const auth = AnalyticsService.trackQuranAuthStarted(2);
		AnalyticsService.trackQuranAuthFinished(auth, 'completed', 2);
		AnalyticsService.trackQuranAuthDisconnected(3, 'user');
		AnalyticsService.trackQuranBookmarkChanged('add', 'partial', 2, 1);

		expect(track).toHaveBeenNthCalledWith(
			1,
			'quran_auth_finished',
			expect.objectContaining({
				workflow_id: auth.workflowId,
				outcome: 'completed',
				scope_count: 2,
				duration_ms: expect.any(Number)
			})
		);
		expect(track).toHaveBeenNthCalledWith(2, 'quran_auth_disconnected', {
			scope_count: 3,
			reason: 'user'
		});
		expect(track).toHaveBeenNthCalledWith(3, 'quran_bookmark_changed', {
			action: 'add',
			outcome: 'partial',
			change_count: 2,
			failed_count: 1
		});
	});

	it('aggregates subtitle targets without sending edition names', () => {
		const track = vi.spyOn(AnalyticsService, 'track').mockImplementation(() => undefined);

		AnalyticsService.trackSubtitlesExport(
			'srt',
			['arabic', 'Private edition', 'Another edition'],
			{ arabic: true, 'Private edition': false, 'Another edition': true },
			12
		);

		expect(track).toHaveBeenCalledWith('subtitles_exported', {
			outcome: 'completed',
			format: 'srt',
			included_target_count: 3,
			translation_target_count: 2,
			includes_arabic: true,
			arabic_verse_numbers: true,
			translation_verse_numbers_count: 1,
			subtitles_count: 12
		});
	});

	it('counts one error instance only once across handlers', () => {
		const state = AnalyticsService as unknown as { errors: number };
		const before = state.errors;
		const error = new Error('private');
		AnalyticsService.trackError(error);
		AnalyticsService.trackError(error);
		expect(state.errors).toBe(before + 1);
		state.errors = before;
	});

	it('sends nothing in tests even when configured', async () => {
		const w = { location: { pathname: '/' }, top: {} as unknown };
		w.top = w;
		vi.stubGlobal('window', w);
		await AnalyticsService.init();
		expect(internals.state).toBe('disabled');
	});
	it('excludes the background interval and aggregates a long speech editing session', () => {
		const clock = vi.spyOn(performance, 'now').mockReturnValue(1);
		const doc = { hidden: false };
		vi.stubGlobal('document', doc);
		AnalyticsService.trackProjectOpened('speech');
		AnalyticsService.checkpoint('animations');
		for (let i = 0; i < 500; i++) AnalyticsService.trackMediaImported('local', 'video');
		clock.mockReturnValue(3600001);
		doc.hidden = true;
		AnalyticsService.checkpoint();
		clock.mockReturnValue(7200001);
		doc.hidden = false;
		AnalyticsService.checkpoint('style');
		clock.mockReturnValue(7202001);
		AnalyticsService.trackProjectEditingSessionCompleted(7202000);
		expect(internals.eventQueue).toHaveLength(2);
		expect(internals.eventQueue[1].properties).toMatchObject({
			project_type: 'speech',
			animations_ms: 3600000,
			style_ms: 2000,
			duration_ms: 3602000,
			media_video: 500
		});
	});
	it('combines twenty tab visits and three successful operations', () => {
		AnalyticsService.trackProjectOpened('recitation');
		for (let i = 0; i < 20; i++) AnalyticsService.checkpoint(i % 2 ? 'style' : 'animations');
		AnalyticsService.trackAiBoldUsage(AnalyticsService.trackAiBoldStarted(), 'completed');
		AnalyticsService.trackTranslationUsage(AnalyticsService.trackTranslationStarted(), 'completed');
		AnalyticsService.trackAiWbwTranslationUsage(
			AnalyticsService.trackAiWbwTranslationStarted(),
			'completed'
		);
		AnalyticsService.trackProjectEditingSessionCompleted(100);
		expect(internals.eventQueue.map((e) => e.eventName)).toEqual([
			'project_opened',
			'ai_bold_finished',
			'ai_translation_finished',
			'ai_wbw_translation_finished',
			'project_editing_session_completed'
		]);
	});
	it('keeps bounded anonymous batches offline, retries with the same UUID and respects opt-out', async () => {
		vi.useFakeTimers();
		try {
			const map = new Map<string, string>();
			const storage = {
				getItem: (k: string) => map.get(k) ?? null,
				setItem: (k: string, v: string) => map.set(k, v),
				removeItem: (k: string) => map.delete(k)
			};
			const w = new EventTarget();
			const send = vi.fn().mockRejectedValueOnce(Error()).mockResolvedValue({ ok: true });
			for (const [k, v] of Object.entries({
				window: Object.assign(w, { setTimeout, clearTimeout }),
				navigator: { onLine: false },
				document: { cookie: '' },
				localStorage: storage,
				sessionStorage: storage,
				fetch: send
			}))
				vi.stubGlobal(k, v);
			const push = outbox('public', 'https://example.test', {
				platform: 'android',
				app_version: '4.0.0',
				app_platform: 'mobile'
			});
			push('video_exported', {
				preset: true,
				project_type: 'speech',
				prompt: 'SENSITIVE',
				codec: 'SENSITIVE',
				video_width: 1080,
				source: 'SENSITIVE',
				project_name: 'SENSITIVE'
			});
			push('media_tools_install_failed', {
				archive: '7z',
				install_step: 'download',
				http_status: 503,
				detail: 'SENSITIVE'
			});
			push('error_diagnostic', {
				operation: 'translation_review',
				diagnostic_step: 'validate',
				diagnostic_code: 'invalid_response',
				response: 'SENSITIVE',
				mode: 'community',
				provider: 'SENSITIVE',
				source: 'SENSITIVE',
				stack: 'SENSITIVE'
			});
			await vi.advanceTimersByTimeAsync(500);
			expect(send).not.toHaveBeenCalled();
			Object.assign(navigator, { onLine: true });
			w.dispatchEvent(new Event('online'));
			await vi.advanceTimersByTimeAsync(4500);
			expect(send).toHaveBeenCalledTimes(2);
			const body = send.mock.calls[0][1].body;
			expect(body).toBe(send.mock.calls[1][1].body);
			expect(body).not.toContain('SENSITIVE');
			expect(JSON.parse(body).batch[2]).toMatchObject({
				event: 'error_diagnostic',
				properties: {
					is_error: true,
					error_kind: 'diagnostic',
					operation: 'translation_review',
					diagnostic_step: 'validate',
					diagnostic_code: 'invalid_response',
					mode: 'community'
				}
			});
			expect(JSON.parse(body).batch[1]).toMatchObject({
				event: 'media_tools_install_failed',
				properties: {
					archive: '7z',
					install_step: 'download',
					http_status: 503,
					is_error: true,
					error_kind: 'failure'
				}
			});
			expect(JSON.parse(body).batch[0].properties).toMatchObject({
				platform: 'android',
				project_type: 'speech',
				app_generation: 4,
				preset: true,
				analytics_schema_version: 4
			});
			push('app_opened', {});
			storage.setItem('__ph_opt_in_out_public', '0');
			await vi.advanceTimersByTimeAsync(500);
			expect(send).toHaveBeenCalledTimes(2);
			expect(map.has('qc.metrics.4')).toBe(false);
		} finally {
			vi.useRealTimers();
		}
	});
	it('emits installation and update transitions only once per process', () => {
		const track = vi.spyOn(AnalyticsService, 'track').mockImplementation(() => undefined);

		AnalyticsService.trackAppInstalled('3.6.61');
		AnalyticsService.trackAppInstalled('3.6.61');
		AnalyticsService.trackAppUpdated('3.6.60', '3.6.61');
		AnalyticsService.trackAppUpdated('3.6.60', '3.6.61');

		expect(track.mock.calls).toEqual([
			['app_installed', { app_version: '3.6.61' }],
			['app_updated', { from_version: '3.6.60', to_version: '3.6.61' }]
		]);
	});
});
