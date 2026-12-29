import { allowed, catalogue, sections, type EventName } from './analyticsCatalogue';
import {
	classifyFailure,
	recordRenderFailure,
	type DiagnosticContext
} from './analyticsDiagnostics';
import { optedOut, outbox } from './analyticsOutbox';
import * as env from '$app/env/public';
import { browser } from '$app/env';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { getAppVersion, getUpdateTarget } from '$lib/platform/capabilities';
import type { UnknownRecord } from '$lib/types/common';
import { locale } from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';

export type AnalyticsWorkflow = {
	workflowId: string;
	startedAt: number;
	mode?: string;
};

export type AnalyticsWorkflowStatus = 'completed' | 'partial' | 'failed' | 'canceled' | 'skipped';

export type BatchAnalyticsStage =
	| 'media_import'
	| 'segmentation'
	| 'translation_add'
	| 'translation_fetch'
	| 'ai_trim'
	| 'ai_split'
	| 'style_apply'
	| 'video_export'
	| 'youtube_chapters_export'
	| 'subtitle_json_export';

export type AnalyticsEditionSource = 'quranenc' | 'quran_caption' | 'custom';

export type BatchStageTerminalCounts = {
	total: number;
	completed: number;
	failed: number;
	skipped: number;
	needsReview: number;
	threw: boolean;
};

/**
 * Reconciles a batch stage without overwriting work already resolved before an exception.
 * @param {BatchStageTerminalCounts} counts Observed terminal counters and stage size.
 * @returns {{ failed: number; outcome: 'completed' | 'partial' | 'failed' }} Reconciled failures and outcome.
 */
export function reconcileBatchStageTerminalCounts(counts: BatchStageTerminalCounts): {
	failed: number;
	outcome: 'completed' | 'partial' | 'failed';
} {
	const unresolved = Math.max(
		counts.total - counts.completed - counts.failed - counts.skipped - counts.needsReview,
		0
	);
	const failed = counts.failed + (counts.threw ? unresolved : 0);
	const resolvedWithoutFailure = counts.completed + counts.skipped + counts.needsReview;
	const isCleanCompletion =
		failed === 0 &&
		counts.skipped === 0 &&
		counts.needsReview === 0 &&
		counts.completed >= counts.total;

	return {
		failed,
		outcome: isCleanCompletion ? 'completed' : resolvedWithoutFailure > 0 ? 'partial' : 'failed'
	};
}

type AnalyticsState = 'idle' | 'initializing' | 'ready' | 'disabled' | 'failed';

const MAX_QUEUED_EVENTS = 100;
const FORBIDDEN_PROPERTY_PARTS = [
	'account',
	'authorization',
	'body',
	'comment',
	'content',
	'cookie',
	'credential',
	'description',
	'draft',
	'email',
	'filename',
	'file_name',
	'log',
	'message',
	'path',
	'password',
	'prompt',
	'reciter',
	'stack',
	'secret',
	'text',
	'title',
	'token',
	'url'
];
const ALLOWED_PROPERTY_KEYS = new Set([
	'context',
	'has_custom_reciter',
	'subtitles_count',
	'url_source_count'
]);
const ALLOWED_ANALYTICS_MODELS = new Map(
	[
		'gpt-5.4',
		'gpt-5.4-mini',
		'gpt-5.4-nano',
		'gpt-4o-mini',
		'gemini-3.1-flash-lite',
		'gemini-2.5-flash',
		'z-ai/glm-4.5-air:free',
		'llama-3.3-70b-versatile',
		'deepseek-flash',
		'tiny',
		'base',
		'medium',
		'large',
		'QuranReciteToText',
		'imported_json'
	].map((model) => [model.toLowerCase(), model] as const)
);
const ANALYTICS_LANGUAGES = new Map([
	['arabic', 'ar'],
	['bengali', 'bn'],
	['chinese', 'zh'],
	['english', 'en'],
	['french', 'fr'],
	['german', 'de'],
	['hindi', 'hi'],
	['indonesian', 'id'],
	['italian', 'it'],
	['malay', 'ms'],
	['persian', 'fa'],
	['portuguese', 'pt'],
	['russian', 'ru'],
	['spanish', 'es'],
	['turkish', 'tr'],
	['urdu', 'ur']
]);

/**
 * Normalizes a model without retaining arbitrary user-entered identifiers.
 * @param {unknown} value Raw model setting.
 * @returns {string} Known stable model identifier, custom, or unknown.
 */
function normalizeAnalyticsModel(value: unknown): string {
	if (typeof value !== 'string' || value.trim().length === 0) return 'unknown';
	const model = value.trim();
	return ALLOWED_ANALYTICS_MODELS.get(model.toLowerCase()) ?? 'custom';
}

/**
 * Classifies a translation edition key without retaining catalog or imported identifiers.
 * @param {string} value Raw edition key.
 * @returns {AnalyticsEditionSource} Stable edition source.
 */
function classifyAnalyticsEdition(value: string): AnalyticsEditionSource {
	const editionKey = value.trim().toLowerCase();
	if (/^qc-[a-z0-9_-]+$/.test(editionKey)) return 'quran_caption';
	if (/^enc-[a-z0-9_-]+$/.test(editionKey)) return 'quranenc';
	return 'custom';
}

/**
 * Normalizes an edition language without retaining imported project text.
 * @param {unknown} value Raw edition language.
 * @returns {string} Stable language code, other, or unknown.
 */
export function normalizeAnalyticsLanguage(value: unknown): string {
	if (typeof value !== 'string' || value.trim().length === 0) return 'unknown';
	const language = value.trim().toLowerCase();
	return (
		ANALYTICS_LANGUAGES.get(language) ??
		([...ANALYTICS_LANGUAGES.values()].includes(language) ? language : 'other')
	);
}

/**
 * Checks whether an analytics property key can carry sensitive data.
 * @param {string} key Property key to inspect.
 * @returns {boolean} Whether the property must be removed.
 */
function isForbiddenPropertyKey(key: string): boolean {
	const normalizedKey = key.toLowerCase();
	if (ALLOWED_PROPERTY_KEYS.has(normalizedKey)) return false;
	if (normalizedKey === 'name' || normalizedKey.endsWith('_name')) return true;
	if (
		normalizedKey.includes('error') &&
		!normalizedKey.endsWith('_code') &&
		!normalizedKey.endsWith('_kind') &&
		normalizedKey !== 'error_category' &&
		!normalizedKey.endsWith('_count')
	) {
		return true;
	}

	return FORBIDDEN_PROPERTY_PARTS.some((part) => normalizedKey.includes(part));
}

/**
 * Checks whether a string resembles free-form or personal data.
 * @param {string} value String to inspect.
 * @returns {boolean} Whether the string must be removed.
 */
function isSensitiveString(value: string): boolean {
	return (
		value.length > 160 ||
		/[\r\n]/.test(value) ||
		/(?:https?|file|content):\/\//i.test(value) ||
		/\bwww\./i.test(value) ||
		/(?:^|\s)[a-z]:[\\/]/i.test(value) ||
		/\\\\[^\\/\s]+[\\/][^\\/\s]+/.test(value) ||
		/(?:^|\s)\/(?:[^\s/]+\/)+[^\s]*/i.test(value) ||
		/\.(?:aac|avi|csv|flac|jpeg|jpg|json|m4a|mkv|mov|mp3|mp4|ogg|opus|png|srt|vtt|wav|webm)\b/i.test(
			value
		) ||
		/[^\s@]+@[^\s@]+\.[^\s@]+/.test(value) ||
		/(?:Bearer\s+|\bAKIA[A-Z0-9]{12,}|\bsk-[A-Za-z0-9_-]{12,}|\bghp_[A-Za-z0-9]{12,}|\beyJ[A-Za-z0-9_-]+\.)/i.test(
			value
		)
	);
}

/**
 * Recursively sanitizes an analytics value.
 * @param {string} key Property key associated with the value.
 * @param {unknown} value Value to sanitize.
 * @returns {unknown} Safe value, or undefined when it must be removed.
 */
function sanitizeAnalyticsValue(key: string, value: unknown): unknown {
	if (isForbiddenPropertyKey(key) || value === null || value === undefined) return undefined;
	if (typeof value === 'string') return isSensitiveString(value) ? undefined : value;
	if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
	if (typeof value === 'boolean') return value;
	if (Array.isArray(value)) {
		return value
			.map((item) => sanitizeAnalyticsValue(key, item))
			.filter((item) => item !== undefined);
	}
	if (typeof value === 'object') {
		return sanitizeAnalyticsProperties(value as UnknownRecord);
	}

	return undefined;
}

/**
 * Removes personal data and free-form text from analytics properties.
 * @param {UnknownRecord | undefined} properties Candidate properties.
 * @returns {UnknownRecord | undefined} Sanitized properties, or undefined when empty.
 */
export function sanitizeAnalyticsProperties(properties?: UnknownRecord): UnknownRecord | undefined {
	if (!properties) return undefined;

	const sanitized = Object.entries(properties).reduce<UnknownRecord>((result, [key, value]) => {
		if (key.toLowerCase() === 'model') {
			result.model = normalizeAnalyticsModel(value);
			return result;
		}
		if (key.toLowerCase() === 'edition_key') {
			if (typeof value === 'string') {
				const editionKey = value.trim().toLowerCase();
				const editionSource = classifyAnalyticsEdition(editionKey);
				result.edition_source = editionSource;
				if (editionSource === 'quranenc' || editionSource === 'quran_caption') {
					result.edition_key = editionKey;
				}
			}
			return result;
		}
		if (key.toLowerCase() === 'edition_language') {
			result.edition_language = normalizeAnalyticsLanguage(value);
			return result;
		}
		const sanitizedValue = sanitizeAnalyticsValue(key, value);
		if (sanitizedValue !== undefined) result[key] = sanitizedValue;
		return result;
	}, {});

	return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

/**
 * Checks whether analytics is running on the main application surface.
 * @param {string} pathname Current pathname.
 * @param {boolean} isTopLevel Whether the page is the top-level window.
 * @param {string | undefined} webviewLabel Tauri label when available.
 * @returns {boolean} Whether the surface is the main application window.
 */
export function isMainAnalyticsSurface(
	pathname: string,
	isTopLevel: boolean,
	webviewLabel?: string
): boolean {
	return (
		isTopLevel &&
		!pathname.startsWith('/exporter') &&
		(webviewLabel === undefined || webviewLabel === 'main')
	);
}

export class AnalyticsService {
	private static state: AnalyticsState = 'idle';
	private static eventQueue: Array<{ eventName: string; properties?: UnknownRecord }> = [];
	private static appOpenTracked = false;
	static appInstallationTracked = false;
	private static appUpdateTracked = false;

	/**
	 * Initializes PostHog only on the main application surface.
	 * @returns {Promise<void>} Resolves after initialization or a disabled/failed outcome.
	 */
	static async init(): Promise<void> {
		if (!browser || this.state !== 'idle') return;

		let webviewLabel: string | undefined;
		try {
			webviewLabel = getCurrentWebviewWindow().label;
		} catch {
			// The label is unavailable in the development browser.
		}

		if (!isMainAnalyticsSurface(window.location.pathname, window.top === window, webviewLabel)) {
			this.disable();
			return;
		}

		if (
			!import.meta.env.PROD ||
			import.meta.env.MODE === 'test' ||
			import.meta.env.VITE_ANALYTICS_ENVIRONMENT === 'test' ||
			!env.PUBLIC_POSTHOG_KEY ||
			!env.PUBLIC_POSTHOG_HOST ||
			optedOut(env.PUBLIC_POSTHOG_KEY)
		) {
			if (env.PUBLIC_POSTHOG_KEY && optedOut(env.PUBLIC_POSTHOG_KEY))
				try {
					localStorage.removeItem('qc.metrics.4');
					localStorage.removeItem('qc.metrics.4.session');
					localStorage.removeItem('qc.metrics.4.diagnostics');
				} catch {}

			this.disable();
			return;
		}

		this.state = 'initializing';
		try {
			let timer: number | undefined;
			const timeout = new Promise<undefined>((resolve) => {
				timer = window.setTimeout(resolve, 2000);
			});
			const [appVersion, target] = await Promise.all([
				Promise.race([getAppVersion().catch(() => undefined), timeout]),
				Promise.race([getUpdateTarget().catch(() => undefined), timeout])
			]);
			window.clearTimeout(timer);
			const platform = target?.platform ?? (target === null ? 'browser' : 'unknown');
			const appPlatform = ['windows', 'macos', 'linux'].includes(platform)
				? 'desktop'
				: ['android', 'ios'].includes(platform)
					? 'mobile'
					: platform === 'browser'
						? 'browser'
						: 'unknown';

			if (!target) {
				this.disable();
				return;
			}
			this.deliver = outbox(env.PUBLIC_POSTHOG_KEY, env.PUBLIC_POSTHOG_HOST, {
				platform,
				app_platform: appPlatform,
				app_version: appVersion
			});
			this.state = 'ready';
			try {
				const pending = JSON.parse(localStorage.getItem('qc.metrics.4.session') ?? 'null');
				if (
					pending?.at > Date.now() - 7 * 86400000 &&
					pending.s?.workflow_id !== this.session?.workflow_id
				)
					this.track('project_editing_session_completed', { ...pending.s, outcome: 'interrupted' });
				localStorage.removeItem('qc.metrics.4.session');
			} catch {}
			this.flushQueue();
			document.addEventListener('visibilitychange', () => this.checkpoint());
			window.addEventListener('pagehide', () => {
				this.checkpoint();
				if (this.errors) {
					this.track('error', { error_count: this.errors });
					this.errors = 0;
				}
			});
			window.setInterval(() => {
				if (!document.hidden) this.checkpoint();
			}, 15000);
		} catch {
			this.state = 'failed';
			this.eventQueue = [];
		}
	}

	/**
	 * Disables analytics and clears queued events.
	 * @returns {void}
	 */
	private static disable(): void {
		this.state = 'disabled';
		this.eventQueue = [];
	}

	/**
	 * Flushes events accumulated during initialization.
	 * @returns {void}
	 */
	private static flushQueue(): void {
		if (this.state !== 'ready') return;

		while (this.eventQueue.length > 0) {
			const item = this.eventQueue.shift();
			if (item) this.track(item.eventName, item.properties);
		}
	}

	private static deliver?: ReturnType<typeof outbox>;
	private static session?: UnknownRecord;
	private static section = '';
	private static since = 0;
	private static errors = 0;
	private static reportedErrors = new WeakSet<Error>();
	private static recent = new Set<string>();

	/** @param {string} [next] Active editor tab. @returns {void} Close the previous visible interval before switching. */
	static checkpoint(next?: string): void {
		const s = this.session;
		if (!s) return;
		const now = performance.now();
		if (this.since && this.section) {
			const ms = Math.max(0, Math.round(now - this.since));
			const prop = this.section + '_ms';
			s[prop] = Number(s[prop] ?? 0) + ms;
			s.duration_ms = Number(s.duration_ms ?? 0) + ms;
		}
		if (next && sections.some((k) => k === next)) this.section = next;
		this.since = typeof document !== 'undefined' && document.hidden ? 0 : now;
		try {
			if (this.deliver && !optedOut(env.PUBLIC_POSTHOG_KEY!))
				localStorage.setItem('qc.metrics.4.session', JSON.stringify({ at: Date.now(), s }));
		} catch {}
	}

	/** @param {string} key Counter. @param {number} amount Increment. @returns {void} Aggregate locally without sending. */
	static increment(key: string, amount = 1): void {
		if (this.session && catalogue.project_editing_session_completed.split(' ').includes(key))
			this.session[key] = Number(this.session[key] ?? 0) + amount;
	}

	/** @param {string} key Dimension. @param {string} value Normalized category. @returns {void} Cap session cardinality. */
	private static addCategory(key: string, value: string): void {
		if (!this.session) return;
		const values = new Set(
			String(this.session[key] ?? '')
				.split(',')
				.filter(Boolean)
		);
		if (values.size < 20) values.add(value);
		this.session[key] = [...values].sort().join(',');
	}

	/** @param {string} eventName Stable key. @param {UnknownRecord} properties Structural data.
	 * @returns {void} Never allow analytics errors to affect an editor operation. */
	static track(eventName: string, properties: UnknownRecord = {}): void {
		if (
			this.state === 'disabled' ||
			this.state === 'failed' ||
			!Object.hasOwn(catalogue, eventName)
		)
			return;
		try {
			const event = eventName as EventName;
			if (env.PUBLIC_ANALYTICS_SECONDARY === 'off' && /^(quran_|reflection_|error|ai_)/.test(event))
				return;
			const safe = allowed(event, {
				project_type: this.session?.project_type,
				is_batch_project: this.session?.is_batch_project,
				...properties
			});
			if (env.PUBLIC_ANALYTICS_SECONDARY === 'off' && event === 'video_export_failed') {
				delete safe.diagnostic_code;
				delete safe.os_code;
			}
			const payload = { ...safe, app_locale: get(locale) };
			if (event === 'app_update_detected' && safe.target_version) {
				const key = 'qc.metrics.4.offer.' + safe.target_version;
				try {
					if (localStorage.getItem(key)) return;
					if (this.deliver) localStorage.setItem(key, '1');
				} catch {}
			}
			if (this.state !== 'ready') {
				if (this.eventQueue.length >= MAX_QUEUED_EVENTS) this.eventQueue.shift();
				this.eventQueue.push({ eventName: event, properties: payload });
			} else this.deliver?.(event, payload);
		} catch {}
	}
	/**
	 * Creates a local workflow identifier and emits its start event.
	 * @param {string} eventName Start event name.
	 * @param {UnknownRecord | undefined} properties Structural properties.
	 * @returns {AnalyticsWorkflow} Correlation data for the terminal event.
	 */
	private static startWorkflow(eventName: string, properties?: UnknownRecord): AnalyticsWorkflow {
		const workflow = {
			workflowId: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
			startedAt: Date.now(),
			mode: typeof properties?.mode === 'string' ? properties.mode : undefined
		};
		if (eventName === 'video_export_started')
			this.track(eventName, { ...properties, workflow_id: workflow.workflowId });
		return workflow;
	}

	/**
	 * Emits a correlated workflow terminal event.
	 * @param {string} eventName Terminal event name.
	 * @param {AnalyticsWorkflow} workflow Previously started workflow.
	 * @param {AnalyticsWorkflowStatus} status Terminal status.
	 * @param {UnknownRecord | undefined} properties Structural properties.
	 * @returns {void}
	 */
	private static completeWorkflow(
		eventName: string,
		workflow: AnalyticsWorkflow,
		status: AnalyticsWorkflowStatus,
		properties?: UnknownRecord
	): void {
		if (this.recent.has(workflow.workflowId)) return;
		this.recent.add(workflow.workflowId);
		if (this.recent.size > 256) this.recent.delete(this.recent.values().next().value!);
		this.track(eventName, {
			...properties,
			mode: workflow.mode ?? properties?.mode,
			item_count: properties?.item_count ?? properties?.total_segments ?? properties?.total_verses,
			completed_count:
				properties?.completed_count ??
				properties?.successful_segments ??
				properties?.successful_verses,
			failed_count:
				properties?.failed_count ?? properties?.failed_segments ?? properties?.failed_verses,
			workflow_id: workflow.workflowId,
			outcome: status,
			duration_ms: Math.max(0, Date.now() - workflow.startedAt)
		});
	}

	/**
	 * Tracks an application open.
	 * @returns {void}
	 */
	static trackAppOpened(): void {
		if (this.appOpenTracked) return;
		this.appOpenTracked = true;
		let origin = 'unknown';
		try {
			origin = localStorage.getItem('qc.metrics.4.launched') ? 'returning' : 'first';
			if (this.state !== 'disabled') localStorage.setItem('qc.metrics.4.launched', '1');
		} catch {}
		this.track('app_opened', { origin });
	}

	/**
	 * Tracks a successfully created project.
	 * @param {string | undefined} projectKind Project kind.
	 * @param {boolean} hasCustomReciter Whether a custom reciter was entered.
	 * @returns {void}
	 */
	static trackProjectCreated(projectKind?: string, hasCustomReciter = false): void {
		this.track('project_created', {
			project_type: projectKind,
			has_custom_reciter: hasCustomReciter
		});
	}

	/**
	 * Tracks a project opened in the editor.
	 * @param {string | undefined} projectKind Project kind.
	 * @param {boolean} isBatchProject Whether the project belongs to a batch.
	 * @returns {void}
	 */
	static trackProjectOpened(projectKind?: string, isBatchProject = false): void {
		this.session = {
			project_type: projectKind,
			is_batch_project: isBatchProject,
			workflow_id: globalThis.crypto?.randomUUID?.(),
			duration_ms: 0,
			...Object.fromEntries(sections.map((k) => [k + '_ms', 0]))
		};
		this.since = 0;
		this.checkpoint();
		this.track('project_opened', {
			project_type: projectKind,
			is_batch_project: isBatchProject
		});
	}

	/**
	 * Tracks a successfully imported project.
	 * @param {string} project_type Imported project kind.
	 * @returns {void}
	 */
	static trackProjectImported(project_type: string): void {
		this.track('project_imported', { project_type, is_batch_project: false });
	}

	/**
	 * Tracks a successfully duplicated project.
	 * @returns {void}
	 */
	static trackProjectDuplicated(project_type?: string): void {
		this.track('project_duplicated', { project_type });
	}

	/**
	 * Tracks a completed project editing session.
	 * @param {number} durationMs Session duration in milliseconds.
	 * @param {UnknownRecord | undefined} properties Structural project properties.
	 * @returns {void}
	 */
	static trackProjectEditingSessionCompleted(durationMs: number, properties?: UnknownRecord): void {
		this.checkpoint();
		this.track('project_editing_session_completed', {
			...properties,
			duration_ms: durationMs,
			...this.session,
			outcome: 'completed'
		});
		this.session = undefined;
		this.since = 0;
		this.section = '';
		try {
			localStorage.removeItem('qc.metrics.4.session');
		} catch {}
	}

	/**
	 * Tracks media successfully added to a project.
	 * @param {string} source Stable media source.
	 * @param {string} mediaType Stable media type.
	 * @returns {void}
	 */
	static trackMediaImported(source: string, mediaType: string): void {
		this.increment('media_' + mediaType.toLowerCase());
	}

	/**
	 * Starts an automatic segmentation workflow.
	 * @param {UnknownRecord | undefined} properties Structural workflow properties.
	 * @returns {AnalyticsWorkflow} Correlation data for the terminal event.
	 */
	static trackSegmentationStarted(properties?: UnknownRecord): AnalyticsWorkflow {
		return this.startWorkflow('ai_segmentation_started', properties);
	}

	/**
	 * Finishes an automatic segmentation workflow.
	 * @param {AnalyticsWorkflow} workflow Correlation data from workflow start.
	 * @param {AnalyticsWorkflowStatus} status Terminal workflow status.
	 * @param {UnknownRecord | undefined} properties Structural result properties.
	 * @returns {void}
	 */
	static trackSegmentationUsage(
		workflow: AnalyticsWorkflow,
		status: AnalyticsWorkflowStatus,
		properties?: UnknownRecord
	): void {
		this.completeWorkflow('ai_segmentation_finished', workflow, status, {
			operation: ['personal', 'community', 'manual'].includes(workflow.mode ?? '')
				? 'subtitle_split'
				: 'segmentation',
			...properties
		});
	}

	/**
	 * Starts an AI translation workflow.
	 * @param {UnknownRecord | undefined} properties Structural workflow properties.
	 * @returns {AnalyticsWorkflow} Correlation data for the terminal event.
	 */
	static trackTranslationStarted(properties?: UnknownRecord): AnalyticsWorkflow {
		return this.startWorkflow('ai_translation_started', properties);
	}

	/**
	 * Finishes an AI translation workflow.
	 * @param {AnalyticsWorkflow} workflow Correlation data from workflow start.
	 * @param {AnalyticsWorkflowStatus} status Terminal workflow status.
	 * @param {UnknownRecord | undefined} properties Structural result properties.
	 * @returns {void}
	 */
	static trackTranslationUsage(
		workflow: AnalyticsWorkflow,
		status: AnalyticsWorkflowStatus,
		properties?: UnknownRecord
	): void {
		this.completeWorkflow('ai_translation_finished', workflow, status, properties);
	}

	/**
	 * Starts an AI bolding workflow.
	 * @param {UnknownRecord | undefined} properties Structural workflow properties.
	 * @returns {AnalyticsWorkflow} Correlation data for the terminal event.
	 */
	static trackAiBoldStarted(properties?: UnknownRecord): AnalyticsWorkflow {
		return this.startWorkflow('ai_bold_started', properties);
	}

	/**
	 * Finishes an AI bolding workflow.
	 * @param {AnalyticsWorkflow} workflow Correlation data from workflow start.
	 * @param {AnalyticsWorkflowStatus} status Terminal workflow status.
	 * @param {UnknownRecord | undefined} properties Structural result properties.
	 * @returns {void}
	 */
	static trackAiBoldUsage(
		workflow: AnalyticsWorkflow,
		status: AnalyticsWorkflowStatus,
		properties?: UnknownRecord
	): void {
		this.completeWorkflow('ai_bold_finished', workflow, status, properties);
	}

	/**
	 * Starts an AI word-by-word translation workflow.
	 * @param {UnknownRecord | undefined} properties Structural workflow properties.
	 * @returns {AnalyticsWorkflow} Correlation data for the terminal event.
	 */
	static trackAiWbwTranslationStarted(properties?: UnknownRecord): AnalyticsWorkflow {
		return this.startWorkflow('ai_wbw_translation_started', properties);
	}

	/**
	 * Finishes an AI word-by-word translation workflow.
	 * @param {AnalyticsWorkflow} workflow Correlation data from workflow start.
	 * @param {AnalyticsWorkflowStatus} status Terminal workflow status.
	 * @param {UnknownRecord | undefined} properties Structural result properties.
	 * @returns {void}
	 */
	static trackAiWbwTranslationUsage(
		workflow: AnalyticsWorkflow,
		status: AnalyticsWorkflowStatus,
		properties?: UnknownRecord
	): void {
		this.completeWorkflow('ai_wbw_translation_finished', workflow, status, properties);
	}

	/**
	 * Tracks a translation edition successfully added to a project.
	 * @param {AnalyticsEditionSource} source Stable translation source.
	 * @param {string | undefined} language Stable edition language.
	 * @param {string | undefined} editionKey Stable catalog edition key.
	 * @returns {void}
	 */
	static trackTranslationAdded(
		source: AnalyticsEditionSource,
		language?: string,
		editionKey?: string
	): void {
		this.increment('translations_added');
		this.addCategory('languages', normalizeAnalyticsLanguage(language));
		this.addCategory(
			'editions',
			source === 'custom' || !editionKey || classifyAnalyticsEdition(editionKey) === 'custom'
				? 'custom'
				: editionKey.toLowerCase()
		);
	}

	/**
	 * Starts a Quran.com authentication workflow.
	 * @param {number} scopeCount Number of requested scopes.
	 * @returns {AnalyticsWorkflow} Correlation data for the terminal event.
	 */
	static trackQuranAuthStarted(scopeCount: number): AnalyticsWorkflow {
		return this.startWorkflow('quran_auth_started', {
			scope_count: Math.max(0, Math.round(scopeCount))
		});
	}

	/**
	 * Finishes a Quran.com authentication workflow.
	 * @param {AnalyticsWorkflow} workflow Correlation data from workflow start.
	 * @param {'completed' | 'failed'} outcome Terminal authentication outcome.
	 * @param {number} scopeCount Number of requested scopes.
	 * @returns {void}
	 */
	static trackQuranAuthFinished(
		workflow: AnalyticsWorkflow,
		outcome: 'completed' | 'failed',
		scopeCount: number
	): void {
		this.completeWorkflow('quran_auth_finished', workflow, outcome, {
			scope_count: Math.max(0, Math.round(scopeCount))
		});
	}

	/**
	 * Tracks a Quran.com session disconnection.
	 * @param {number} scopeCount Number of granted scopes before disconnection.
	 * @param {'user' | 'session_expired'} reason Stable disconnection reason.
	 * @returns {void}
	 */
	static trackQuranAuthDisconnected(scopeCount: number, reason: 'user' | 'session_expired'): void {
		this.track('quran_auth_disconnected', {
			scope_count: Math.max(0, Math.round(scopeCount)),
			reason
		});
	}

	/**
	 * Tracks aggregate Quran.com bookmark mutations.
	 * @param {'add' | 'remove'} action Stable mutation action.
	 * @param {'completed' | 'partial' | 'failed'} outcome Aggregate mutation outcome.
	 * @param {number} changeCount Successful collection operations.
	 * @param {number} failedCount Failed collection operations.
	 * @returns {void}
	 */
	static trackQuranBookmarkChanged(
		action: 'add' | 'remove',
		outcome: 'completed' | 'partial' | 'failed',
		changeCount: number,
		failedCount: number
	): void {
		this.track('quran_bookmark_changed', {
			action,
			outcome,
			change_count: Math.max(0, Math.round(changeCount)),
			failed_count: Math.max(0, Math.round(failedCount))
		});
	}

	/**
	 * Tracks a successfully saved style preset.
	 * @param {UnknownRecord | undefined} properties Structural preset properties.
	 * @returns {void}
	 */
	static trackStylePresetSaved(properties?: UnknownRecord): void {
		this.increment('presets_saved');
	}

	/**
	 * Tracks a successfully applied style preset.
	 * @param {UnknownRecord | undefined} properties Structural preset properties.
	 * @returns {void}
	 */
	static trackStylePresetApplied(properties?: UnknownRecord): void {
		this.increment('presets_applied');
		this.increment(properties?.source === 'community_cached' ? 'presets_library' : 'presets_local');
	}

	/**
	 * Tracks a successfully published style preset.
	 * @param {UnknownRecord | undefined} properties Structural preset properties.
	 * @returns {void}
	 */
	static trackStylePresetPublished(properties?: UnknownRecord): void {
		this.track('style_preset_published', properties);
	}

	/**
	 * Starts a native YouTube upload workflow.
	 * @param {UnknownRecord | undefined} properties Structural upload properties.
	 * @returns {AnalyticsWorkflow} Correlation data for the terminal event.
	 */
	static trackYouTubeUploadStarted(properties?: UnknownRecord): AnalyticsWorkflow {
		return this.startWorkflow('youtube_upload_started', properties);
	}

	/**
	 * Finishes a native YouTube upload workflow.
	 * @param {AnalyticsWorkflow} workflow Correlation data from workflow start.
	 * @param {AnalyticsWorkflowStatus} status Terminal workflow status.
	 * @param {UnknownRecord | undefined} properties Structural result properties.
	 * @returns {void}
	 */
	static trackYouTubeUploadFinished(
		workflow: AnalyticsWorkflow,
		status: AnalyticsWorkflowStatus,
		properties?: UnknownRecord
	): void {
		this.completeWorkflow('youtube_upload_finished', workflow, status, properties);
	}

	/**
	 * Starts a video export workflow.
	 * @param {UnknownRecord | undefined} properties Structural export properties.
	 * @returns {AnalyticsWorkflow} Correlation data for the terminal event.
	 */
	static trackVideoExportStarted(properties?: UnknownRecord): AnalyticsWorkflow {
		return this.startWorkflow('video_export_started', properties);
	}

	/**
	 * Finishes a successful video export workflow.
	 * @param {AnalyticsWorkflow} workflow Correlation data from workflow start.
	 * @param {UnknownRecord | undefined} properties Structural export properties.
	 * @returns {void}
	 */
	static trackVideoExported(workflow: AnalyticsWorkflow, properties?: UnknownRecord): void {
		this.completeWorkflow('video_exported', workflow, 'completed', properties);
	}

	/**
	 * Finishes a failed video export workflow.
	 * @param {AnalyticsWorkflow} workflow Correlation data from workflow start.
	 * @param {UnknownRecord | undefined} properties Structural export properties.
	 * @returns {void}
	 */
	static trackVideoExportFailed(workflow: AnalyticsWorkflow, properties?: UnknownRecord): void {
		this.completeWorkflow('video_export_failed', workflow, 'failed', properties);
	}

	/**
	 * Finishes a canceled video export workflow.
	 * @param {AnalyticsWorkflow} workflow Correlation data from workflow start.
	 * @param {UnknownRecord | undefined} properties Structural export properties.
	 * @returns {void}
	 */
	static trackVideoExportCanceled(workflow: AnalyticsWorkflow, properties?: UnknownRecord): void {
		this.completeWorkflow('video_export_canceled', workflow, 'canceled', properties);
	}

	/**
	 * Tracks a successfully created batch.
	 * @param {UnknownRecord} properties Structural batch counts.
	 * @returns {void}
	 */
	static trackBatchCreated(properties: UnknownRecord): void {
		this.track('batch_created', { item_count: properties.project_count });
	}

	/**
	 * Starts an aggregate batch stage.
	 * @param {BatchAnalyticsStage} stage Stable batch stage.
	 * @param {number} itemCount Number of items selected for the stage.
	 * @returns {AnalyticsWorkflow} Correlation data for the terminal event.
	 */
	static trackBatchStageStarted(stage: BatchAnalyticsStage, itemCount: number): AnalyticsWorkflow {
		return this.startWorkflow('batch_stage_started', {
			stage,
			item_count: itemCount
		});
	}

	/**
	 * Finishes an aggregate batch stage.
	 * @param {AnalyticsWorkflow} workflow Correlation data from stage start.
	 * @param {BatchAnalyticsStage} stage Stable batch stage.
	 * @param {AnalyticsWorkflowStatus} status Terminal stage status.
	 * @param {UnknownRecord} properties Aggregate stage counts.
	 * @returns {void}
	 */
	static trackBatchStageCompleted(
		workflow: AnalyticsWorkflow,
		stage: BatchAnalyticsStage,
		status: AnalyticsWorkflowStatus,
		properties: UnknownRecord
	): void {
		this.completeWorkflow('batch_stage_completed', workflow, status, {
			stage,
			...properties
		});
	}

	/**
	 * Tracks an application update.
	 * @param {string} fromVersion Previous application version.
	 * @param {string} toVersion New application version.
	 * @returns {void}
	 */
	static trackAppUpdated(fromVersion: string, toVersion: string): void {
		if (this.appUpdateTracked) return;
		this.appUpdateTracked = true;
		this.track('app_updated', { from_version: fromVersion, to_version: toVersion });
	}

	/**
	 * Tracks a new application installation.
	 * @param {string} version Installed application version.
	 * @returns {void}
	 */
	static trackAppInstalled(version: string): void {
		if (this.appInstallationTracked) return;
		this.appInstallationTracked = true;
		this.track('app_installed', { app_version: version });
	}

	/**
	 * Tracks a review only after successful delivery.
	 * @param {number} rating Review rating.
	 * @param {'support_prompt' | 'settings_support' | 'donation_post_export'} source Stable review source.
	 * @returns {void}
	 */
	static trackReview(
		rating: number,
		source: 'support_prompt' | 'settings_support' | 'donation_post_export'
	): void {
		this.track('review', { rating, source });
	}

	/**
	 * Tracks support feedback only after successful delivery.
	 * @param {'feature' | 'bug'} type Stable feedback type.
	 * @param {'support_prompt' | 'settings_support' | 'donation_post_export'} source Stable feedback source.
	 * @returns {void}
	 */
	static trackSupportFeedback(
		type: 'feature' | 'bug',
		source: 'support_prompt' | 'settings_support' | 'donation_post_export'
	): void {
		this.track('support_feedback', { type, source });
	}

	/**
	 * Tracks a support panel impression.
	 * @param {'post_export'} context Stable display context.
	 * @param {number} quoteIndex Structural quote index.
	 * @returns {void}
	 */
	static trackSupportPanelImpression(context: 'post_export', quoteIndex: number): void {
		this.track('support_panel_impression', { context, quote_index: quoteIndex });
	}

	/**
	 * Tracks a dismissed support panel.
	 * @param {'post_export'} context Stable display context.
	 * @param {'close' | 'remind_later'} action Stable dismissal action.
	 * @returns {void}
	 */
	static trackSupportPanelDismissed(
		context: 'post_export',
		action: 'close' | 'remind_later'
	): void {
		this.track('support_panel_dismissed', { context, action });
	}

	/**
	 * Tracks a support panel call-to-action.
	 * @param {'post_export'} context Stable display context.
	 * @param {'donate' | 'feedback' | 'discord'} cta Stable call-to-action.
	 * @returns {void}
	 */
	static trackSupportPanelCtaClicked(
		context: 'post_export',
		cta: 'donate' | 'feedback' | 'discord'
	): void {
		this.track('support_panel_cta_clicked', { context, cta });
	}

	/**
	 * Tracks a subtitle file successfully written to disk.
	 * @param {string} format Stable subtitle format.
	 * @param {string[]} includedTargets Target identifiers used only to derive safe counts.
	 * @param {Record<string, boolean>} exportVerseNumbers Per-target flags used only in aggregates.
	 * @param {number | undefined} subtitlesCount Exported subtitle count.
	 * @returns {void}
	 */
	static trackSubtitlesExport(
		format: string,
		includedTargets: string[],
		exportVerseNumbers: Record<string, boolean>,
		subtitlesCount?: number
	): void {
		const translationTargets = includedTargets.filter((target) => target !== 'arabic');
		this.track('subtitles_exported', {
			outcome: 'completed',
			format,
			included_target_count: includedTargets.length,
			translation_target_count: translationTargets.length,
			includes_arabic: includedTargets.includes('arabic'),
			arabic_verse_numbers: Boolean(exportVerseNumbers.arabic),
			translation_verse_numbers_count: translationTargets.filter(
				(target) => exportVerseNumbers[target]
			).length,
			subtitles_count: subtitlesCount
		});
	}

	/**
	 * Tracks a YouTube chapters file successfully written to disk.
	 * @param {string} choice Stable chapter grouping choice.
	 * @param {number} chaptersCount Exported chapter count.
	 * @param {number | undefined} exportStartMs Structural export start time.
	 * @param {number | undefined} exportEndMs Structural export end time.
	 * @returns {void}
	 */
	static trackYtbChaptersExport(
		choice: string,
		chaptersCount: number,
		exportStartMs?: number,
		exportEndMs?: number
	): void {
		this.track('ytb_chapters_exported', {
			outcome: 'completed',
			choice,
			chapters_count: chaptersCount,
			export_start_ms: exportStartMs,
			export_end_ms: exportEndMs
		});
	}

	private static readonly diagnosticTimes = new Map<string, number>();
	private static readonly diagnosed = new WeakSet<Error>();

	/**
	 * Report one technical symptom without allowing a failing loop to fill the outbox.
	 * @param {string} operation Closed catalogue operation.
	 * @param {string} step Closed catalogue phase.
	 * @param {unknown} error Raw local failure, never sent.
	 * @param {DiagnosticContext} context Bounded facts about the failed operation.
	 * @returns {void} Instrumentation must never affect application behavior.
	 */
	static diagnose(
		operation: string,
		step: string,
		error: unknown,
		context: DiagnosticContext = {}
	): void {
		try {
			const render = ['preview', 'video_export', 'image_export'].includes(operation);
			if (!render && (this.state === 'disabled' || this.state === 'failed')) return;
			if (error instanceof Error && this.diagnosed.has(error)) return;
			const fields = classifyFailure(error, context);
			if (!fields) return;
			const editor_tab = this.section || undefined;
			const now = Date.now();
			const key = [
				operation,
				step,
				editor_tab,
				fields.exception_type,
				fields.technical_summary,
				fields.call_sites?.split(' > ', 1)[0],
				fields.diagnostic_code,
				context.exportIncident && context.attempt,
				fields.http_status,
				fields.os_code,
				context.resourcePack,
				context.resourceStep,
				context.mode,
				context.provider,
				context.attempt,
				render ? undefined : context.workflowId,
				fields.source_module,
				fields.source_line,
				fields.source_column
			].join('/');
			for (const [k, at] of this.diagnosticTimes) {
				if (at <= now && now - at < 30000) break;
				this.diagnosticTimes.delete(k);
			}
			// The outbox counts repeated UI events before its first delivery.
			if (this.diagnosticTimes.has(key) && (operation !== 'javascript' || this.state !== 'ready'))
				return;
			// A full telemetry budget must not hide a new render failure from local support.
			if (this.diagnosticTimes.size >= 30) {
				if (!render) return;
				this.diagnosticTimes.delete(this.diagnosticTimes.keys().next().value!);
			}
			if (!this.diagnosticTimes.has(key)) this.diagnosticTimes.set(key, now);
			if (error instanceof Error) this.diagnosed.add(error);
			const { model, build, ...diagnostic } = fields;
			const details = {
				operation,
				diagnostic_step: step,
				editor_tab,
				...diagnostic,
				...context.exportIncident
			};
			if (render) recordRenderFailure({ ...details, model, build });
			this.track('error_diagnostic', {
				...details,
				resource_pack: context.resourcePack,
				resource_step: context.resourceStep,
				mode: context.mode,
				provider: context.provider,
				workflow_id: context.workflowId,
				attempt: context.attempt,
				outcome: context.outcome,
				duration_ms: context.startedAt === undefined ? details.duration_ms : now - context.startedAt
			});
		} catch {
			// A rejection can itself be an object with throwing getters.
		}
	}

	/**
	 * Tracks a filtered technical summary and bounded script positions.
	 * @param {unknown} error Local error or rejection.
	 * @param {'exception'|'rejection'} [step] Source of this error.
	 * @param {number} [line] Script line.
	 * @param {number} [column] Script column.
	 * @param {string} [filename] Local script URL, reduced to a generated bundle name.
	 * @returns {void}
	 */
	static trackError(
		error: unknown,
		step: 'exception' | 'rejection' = 'exception',
		line?: number,
		column?: number,
		filename?: string
	): void {
		try {
			if (error instanceof Error) {
				if (this.reportedErrors.has(error) || error.name === 'AbortError') return;
				this.reportedErrors.add(error);
			}
		} catch {
			// A rejected proxy may no longer be readable.
			return;
		}
		this.errors = Math.min(100000, this.errors + 1);
		this.diagnose('javascript', step, error, { line, column, filename });
	}
}
