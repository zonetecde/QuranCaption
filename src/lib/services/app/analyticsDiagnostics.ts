/** Bounded technical fields. Never include a request payload or a user-supplied identifier. */
export type DiagnosticContext = {
	mode?: string;
	provider?: string;
	httpStatus?: number;
	attempt?: number;
	code?: string;
	workflowId?: string;
	startedAt?: number;
	line?: number;
	column?: number;
	outcome?: 'failed' | 'partial' | 'completed';
};

const reasons: [RegExp, string][] = [
	[/state_unsafe_mutation/, 'unsafe_mutation'],
	[/STT_AUDIO|no (?:valid )?audio|audio file not found/i, 'invalid_audio'],
	[/STT_SIZE/, 'audio_size'],
	[/STT_NO_SPEECH|no speech/i, 'no_speech'],
	[/invalid (?:timings?|boundaries)|STT_TIMING/i, 'invalid_timing'],
	[/QRTT inference timed out/i, 'engine_timeout'],
	[/QRTT launch|engine unavailable/i, 'engine_unavailable'],
	[/QRTT (?:exit|status)|process exited|ffmpeg error/i, 'process_exit'],
	[/MULTITRACK_RESOURCE_LIMIT|out of memory/i, 'resource_limit'],
	[/wgpu|SurfaceError|GPU device/i, 'gpu'],
	[/encoder|codec|encoding failed/i, 'codec'],
	[/decod(?:er|ing)|unreadable media/i, 'decode'],
	[/EXPORT_WINDOW_CLOSED/, 'window_closed'],
	[/ENOSPC|disk full|no space left|not enough space|os error 112\b/i, 'storage_full'],
	[/EACCES|EPERM|permission denied|access (?:is )?denied|NotAllowedError/i, 'permission'],
	[/ENOENT|not found|no such file|missing media/i, 'missing'],
	[/changed|stale (?:project|translation)/i, 'source_changed'],
	[/EEXIST|EXPORT_FILE_EXISTS|collision/i, 'conflict'],
	[/locked|already.running|media_in_use|busy/i, 'busy'],
	[/integrity|checksum|hash mismatch/i, 'integrity'],
	[/timed? ?out|deadline/i, 'timeout'],
	[/rate.limit|quota/i, 'rate_limit'],
	[/network|offline|failed to fetch|fetch failed|connection|dns|request failed/i, 'network'],
	[/empty response|EMPTY_RESPONSE/i, 'empty_response'],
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
	const text = (
		typeof error === 'string' ? error : error instanceof Error ? error.message : ''
	).slice(0, 2048);
	if (
		(error instanceof Error && error.name === 'AbortError') ||
		/^(?:aborterror\b.*|cancelled|canceled|EXPORT_CANCELLED|SEGMENTATION_CANCELLED|.* picker cancelled)$/i.test(
			text
		)
	)
		return;

	const status =
		context.httpStatus ??
		Number(
			text.match(
				/(?:\bHTTP(?: error)?[: ]+|STT_HTTP_|API error[: (]+|(?:failed|request|creation) \()([45]\d\d)\b/i
			)?.[1]
		);
	const http = Number.isInteger(status) && status >= 400 && status < 600 ? status : undefined;
	const os = Number(text.match(/\bos error (\d{1,5})\b/i)?.[1]);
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
	const code =
		context.code ??
		httpCode ??
		reasons.find(([pattern]) => pattern.test(text))?.[1] ??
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
		http_status: http,
		os_code: Number.isInteger(os) ? os : undefined
	};
}
