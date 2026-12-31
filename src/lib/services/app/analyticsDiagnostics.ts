import { writable } from 'svelte/store';
import { isWindows } from '$lib/platform/capabilities';
import { allowed, graphicsFields, technicalSummary } from './analyticsCatalogue';
import type { UnknownRecord } from '$lib/types/common';

const historyKey = 'qc.render.diagnostics';
const buildPattern =
	/^QC \d{1,6}\.\d{1,6}\.\d{1,6} (?:windows|macos|linux|android|ios) [a-z0-9_]{1,16}$/;
const modelPattern = /^[a-zA-Z0-9 ()+.,_-]{1,100}$/;

/** @param {UnknownRecord} entry Local or stored event. @returns {string} Only validated rendering details. */
function renderLine(entry: UnknownRecord): string {
	const safe = allowed('error_diagnostic', entry);
	if (
		!['preview', 'video_export', 'image_export'].includes(String(safe.operation)) ||
		!safe.diagnostic_code ||
		!safe.diagnostic_step ||
		typeof entry.time !== 'number' ||
		!Number.isSafeInteger(entry.time) ||
		entry.time < 0 ||
		entry.time > 8640000000000000
	)
		return '';
	const site = safe.source_line
		? ' at ' + [safe.source_module ?? 'unknown', safe.source_line, safe.source_column].join(':')
		: '';
	const model =
		typeof entry.model === 'string' && modelPattern.test(entry.model) ? entry.model : '';
	const build =
		typeof entry.build === 'string' && buildPattern.test(entry.build) ? entry.build : '';
	return [
		new Date(entry.time).toISOString(),
		safe.operation,
		safe.diagnostic_step,
		String(safe.diagnostic_code) + site,
		safe.reason,
		safe.diagnostic_code === 'encoder_stall' && safe.duration_ms + 'ms',
		safe.progress_permille !== undefined && Number(safe.progress_permille) / 10 + '%',
		safe.os_code !== undefined && '(OS ' + safe.os_code + ')',
		safe.array_length !== undefined && 'length=' + safe.array_length + ' index=' + safe.array_index,
		safe.timeline_ms !== undefined && 't=' + safe.timeline_ms + 'ms',
		safe.gpu_backend,
		model,
		...graphicsFields
			.split(' ')
			.filter((key) => safe[key] !== undefined)
			.map((key) => key + '=' + safe[key]),
		build
	]
		.filter(Boolean)
		.join(' ');
}

/** @returns {UnknownRecord[]} Recent local failures, even after restarting the app. */
function loadHistory(): UnknownRecord[] {
	try {
		const entries = JSON.parse(localStorage.getItem(historyKey) ?? '[]');
		if (Array.isArray(entries))
			return entries.slice(0, 10).filter((entry) => entry && renderLine(entry));
	} catch {
		// Storage can be unavailable in the webview.
	}
	return [];
}

const history = loadHistory();
export const renderDiagnostics = writable(history.map(renderLine).join('\n'));

/** @param {UnknownRecord} details Classified fields only. @returns {void} Keep the latest ten failures for support. */
export function recordRenderFailure(details: UnknownRecord): void {
	const entry = {
		...allowed('error_diagnostic', details),
		time: Date.now(),
		build: details.build,
		model: details.model
	};
	if (!renderLine(entry)) return;
	history.unshift(entry);
	history.length = Math.min(history.length, 10);
	renderDiagnostics.set(history.map(renderLine).join('\n'));
	try {
		localStorage.setItem(historyKey, JSON.stringify(history));
	} catch {
		// The current session is still available in the bug report.
	}
}

/** Bounded technical fields. Never include a request payload or a user-supplied identifier. */
export type DiagnosticContext = {
	exportIncident?: {
		reason?: string;
		progress_permille?: number;
		duration_ms?: number;
		codec: string;
		encoder?: 'software';
	};
	resourcePack?: string;
	resourceStep?: string;
	mode?: string;
	provider?: string;
	httpStatus?: number;
	attempt?: number;
	code?: string;
	workflowId?: string;
	startedAt?: number;
	line?: number;
	column?: number;
	filename?: string;
	outcome?: 'failed' | 'partial' | 'completed';
};

// Windows localizes the message. The same numbers mean different errors on Android.
const windowsCauses: Partial<Record<number, string>> = {
	2: 'missing',
	3: 'missing',
	5: 'permission',
	32: 'busy',
	33: 'busy',
	112: 'storage_full',
	161: 'invalid_input',
	206: 'invalid_input',
	740: 'permission'
};
const dependencyCauses = new Map([
	['verification', 'integrity'],
	['network', 'network'],
	['unavailable', 'engine_unavailable'],
	['catalogue_changed', 'source_changed'],
	['busy', 'busy']
]);
const resourceCauses: [RegExp, string][] = [
	[/\b(?:integrity|checksum|size|sha256)\b/i, 'integrity'],
	[/^cdn$/, 'network'],
	[/\bos error 161\b/, 'invalid_input'],
	[
		/^(?:catalog|empty|columns|metadata|duplicate|range|receipt|verses|edition|pack|calligraphy|fallback|CSV|COLR)$/,
		'invalid_response'
	],
	[/^write:/, 'write_failed'],
	[/^archive:/, 'decode']
];
const reasons: [RegExp, string][] = [
	[/index out of bounds:/i, 'index_out_of_bounds'],
	[/state_unsafe_mutation/, 'unsafe_mutation'],
	[/STT_AUDIO|no (?:valid )?audio|audio file not found/i, 'invalid_audio'],
	[/STT_SIZE/, 'audio_size'],
	[/STT_NO_SPEECH|no speech/i, 'no_speech'],
	[/invalid (?:timings?|boundaries)|STT_TIMING/i, 'invalid_timing'],
	[/QRTT inference timed out/i, 'engine_timeout'],
	[/QRTT launch|engine unavailable/i, 'engine_unavailable'],
	[/MULTITRACK_RESOURCE_LIMIT:streams/i, 'stream_limit'],
	[/MULTITRACK_RESOURCE_LIMIT:video_memory/i, 'video_memory_limit'],
	[/MULTITRACK_RESOURCE_LIMIT|out of memory|^(?:atlas|glyph instances)$/i, 'resource_limit'],
	[/^VIDEO_TRANSITION_HANDLE$/, 'invalid_timing'],
	[/wgpu|SurfaceError|GPU device|GPU_EFFECTS_UNSUPPORTED/i, 'gpu'],
	[/ENOSPC|disk full|no space left|not enough space|os error 112\b/i, 'storage_full'],
	[
		/QRTT (?:exit|status|worker exited)|process exited|(?:PREVIEW|EXPORT)_PROCESS_EXIT|\.exe exited with|ffmpeg error/i,
		'process_exit'
	],
	[/broken pipe|\bEPIPE\b/i, 'broken_pipe'],
	[/encoder|codec|encoding failed/i, 'codec'],
	[/decod(?:er|ing)|unreadable media|^EOF @ \d+$/i, 'decode'],
	[/EXPORT_WINDOW_CLOSED/, 'window_closed'],
	[/EACCES|EPERM|permission denied|access (?:is )?denied|NotAllowedError/i, 'permission'],
	[/ENOENT|not found|no such file|missing media/i, 'missing'],
	[/changed|stale (?:project|translation)/i, 'source_changed'],
	[/EEXIST|EXPORT_FILE_EXISTS|collision/i, 'conflict'],
	[/locked|already.running|media_in_use|busy/i, 'busy'],
	[/integrity|checksum|hash mismatch/i, 'integrity'],
	[/timed? ?out|deadline/i, 'timeout'],
	[/rate.limit|quota/i, 'rate_limit'],
	[
		/network|offline|failed to fetch|fetch failed|connection|dns|request failed|Cloud response stream/i,
		'network'
	],
	[/empty response|EMPTY_RESPONSE|API stream ended without a result/i, 'empty_response'],
	[
		/invalid (?:update response|response|json)|failed to parse|MANUAL_AI_OUTPUT/i,
		'invalid_response'
	],
	[/invalid|MANUAL_AI_INPUT/i, 'invalid_input']
];

/**
 * Classify locally before enqueueing. Only fixed values and bounded codes leave this function.
 * @param {unknown} error Rejection, native failure or JavaScript exception.
 * @param {DiagnosticContext} context Facts available at the operation boundary.
 * @returns {object | undefined} Diagnostic fields, or nothing for intentional cancellations.
 */
export function classifyFailure(error: unknown, context: DiagnosticContext) {
	// Tauri also rejects commands with structured data. Read the detail locally only.
	const native = error && typeof error === 'object' ? (error as UnknownRecord) : {};
	const text = (
		typeof error === 'string'
			? error
			: typeof native.detail === 'string'
				? native.detail
				: typeof native.message === 'string'
					? native.message
					: ''
	).slice(0, 2048);
	if (
		(error instanceof Error && error.name === 'AbortError') ||
		/^(?:aborterror\b.*|cancelled|canceled|EXPORT_CANCELLED|SEGMENTATION_CANCELLED|.* picker cancelled)$/i.test(
			text
		)
	)
		return;

	const panic =
		/^(?:Error: )?Render panic: (index_out_of_bounds|rust_panic) at ([^\r\n]{1,512}\.rs|unknown):(\d{1,9}):(\d{1,9})(?:\n|$)/.exec(
			text
		);
	const graphics = /^Graphics (\{.*\})$/m.exec(text);
	const gpuFailure =
		/^(?:Error: )?(GPU_DEVICE_LOST|GPU_SURFACE_ERROR|GPU_SUBMISSION_TIMEOUT|Renderer (?:Auto|Gpu|Cpu|PreferGles):)/.exec(
			text
		);
	if (panic || gpuFailure) {
		let details: UnknownRecord = {};
		if (graphics) {
			try {
				const parsed = JSON.parse(graphics[1]);
				details = Object.fromEntries(graphicsFields.split(' ').map((k) => [k, parsed[k]]));
			} catch {
				// Keep the original diagnostic even if the native payload was truncated.
			}
		}
		const build = text.split('\n')[1] ?? '';
		const bounds = /^Length (\d{1,10}) index (\d{1,10})$/m.exec(text);
		const frame = /^Time (\d{1,10}) ms$/m.exec(text);
		const gpu = /^GPU (\w+) (\d{1,10}):(\d{1,10}) (.*)$/m.exec(text);
		return {
			...details,
			diagnostic_code:
				panic?.[1] ?? (gpuFailure?.[1] === 'GPU_SUBMISSION_TIMEOUT' ? 'timeout' : 'gpu'),
			source_module: panic?.[2],
			source_line: panic && Number(panic[3]),
			source_column: panic && Number(panic[4]),
			array_length: bounds && Number(bounds[1]),
			array_index: bounds && Number(bounds[2]),
			timeline_ms: frame && Number(frame[1]),
			gpu_backend: gpu?.[1],
			gpu_vendor: gpu && Number(gpu[2]),
			gpu_device: gpu && Number(gpu[3]),
			// The human-readable adapter name stays in the user-visible report.
			model: gpu && modelPattern.test(gpu[4]) ? gpu[4] : undefined,
			build: buildPattern.test(build) ? build : undefined
		};
	}
	// Preserve only generated bundle names and positions, never URLs, arguments or function names.
	const stack = typeof native.stack === 'string' ? native.stack.slice(0, 8192) : '';
	const sites = [...stack.matchAll(/([^\s()]+\.js):([1-9]\d{0,8}):([1-9]\d{0,8})\)?\s*$/gm)].slice(
		0,
		6
	);
	const first = sites[0];
	const line = context.line || (first && Number(first[2]));
	const column =
		context.column || (first && line === Number(first[2]) ? Number(first[3]) : undefined);
	const frames = sites.map(([, file, row, col]) => bundleSite(file, Number(row), Number(col)));
	if (context.filename && line && column) {
		const location = bundleSite(context.filename, line, column);
		if (frames[0] !== location) frames.unshift(location);
	}
	const status =
		context.httpStatus ??
		(typeof native.http_status === 'number' ? native.http_status : undefined) ??
		Number(
			text.match(
				/(?:\bHTTP(?: (?:client |server )?error)?[: (]+|STT_HTTP_|API error[: (]+|(?:failed|request|creation) \()([45]\d\d)\b/i
			)?.[1]
		);
	const http = Number.isInteger(status) && status >= 400 && status < 600 ? status : undefined;
	const os =
		typeof native.os_code === 'number'
			? native.os_code
			: Number(text.match(/\bos error (\d{1,5})\b/i)?.[1]);
	const httpCode =
		http === 429
			? 'rate_limit'
			: http === 401
				? 'unauthorized'
				: http === 403
					? 'forbidden'
					: http === 408 || http === 504
						? 'timeout'
						: http
							? 'http'
							: undefined;
	const dependency = native.code ?? text;
	const code =
		context.code ??
		httpCode ??
		(isWindows ? windowsCauses[os] : undefined) ??
		(native.step === 'timeout' ? 'timeout' : undefined) ??
		reasons.find(([pattern]) => pattern.test(text))?.[1] ??
		(typeof dependency === 'string' ? dependencyCauses.get(dependency) : undefined) ??
		(native.step === 'extract' ? 'decode' : undefined) ??
		(context.resourceStep
			? resourceCauses.find(([pattern]) => pattern.test(text))?.[1]
			: undefined) ??
		(error instanceof TypeError
			? 'type_error'
			: error instanceof SyntaxError
				? 'syntax_error'
				: error instanceof ReferenceError
					? 'reference_error'
					: error instanceof RangeError
						? 'range_error'
						: 'unknown');
	return {
		diagnostic_code: code,
		exception_type:
			typeof native.name === 'string'
				? native.name
				: typeof error === 'string'
					? 'String'
					: undefined,
		technical_summary: text ? technicalSummary(text) : undefined,
		call_sites: frames.slice(0, 6).join(' > ') || undefined,
		source_module: undefined,
		model: undefined,
		build: undefined,
		source_line: line,
		source_column: line ? column : undefined,
		http_status: http,
		os_code: Number.isInteger(os) && os >= 0 && os <= 65535 ? os : undefined
	};
}

/** @param {string} file Script URL. @param {number} line Source line. @param {number} column Source column.
 * @returns {string} Coordinates with a generated SvelteKit bundle name when available. */
function bundleSite(file: string, line: number, column: number): string {
	const name = file.match(/\/_app\/immutable\/(?:chunks|nodes|entry)\/([\w.-]{1,64}\.js)$/)?.[1];
	return (name ? name + ':' : '') + line + ':' + column;
}
