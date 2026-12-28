import { expect, it } from 'vitest';
import {
	cloudSegmentationFailure,
	segmentationDiagnostic
} from '$lib/services/segmentation/diagnostics';

it.each([
	['alignment request (502 Bad Gateway): <html>', 'service', 502],
	['alignment request (503 Service Unavailable) [retry-after: 60]', 'service', 503],
	['Cloud alignment failed: {"status":504,"message":"Timeout"}', 'service', 504],
	['Cloud response stream: connection reset', 'network', undefined],
	['Cloud request failed: connection refused', 'network', undefined],
	['Cloud alignment failed (429): quota', 'quota', 429],
	['alignment request (401 Unauthorized)', 'auth', 401],
	['alignment request (403 Forbidden)', 'auth', 403],
	['alignment request (422 Unprocessable Entity)', 'other', 422]
])('classifies the filtered cloud response %s', (message, reason, status) => {
	expect(cloudSegmentationFailure(segmentationDiagnostic(message))).toEqual({ reason, status });
});

it('does not present a local audio failure as a cloud outage', () => {
	expect(cloudSegmentationFailure('ffmpeg error: exit code 502')).toBeUndefined();
});

it('keeps the Windows exit code and engine error without the user folder', () => {
	const result = segmentationDiagnostic(
		'QRTT exit code: 0xc0000409\nQRTT stderr: allocation failed\nC:\\Users\\Alice\\audio.wav'
	);
	expect(result).toContain('0xc0000409');
	expect(result).toContain('allocation failed');
	expect(result).not.toContain('Alice');
});

it('keeps the HTTP status and request ID without copying the payload or credentials', () => {
	const result = segmentationDiagnostic(
		'alignment request (503) [request-id: abc]: ' +
			JSON.stringify({ message: 'Unavailable hf_secret', segments: ['private'], token: 'secret' })
	);
	expect(result).toBe('alignment request (503) [request-id: abc]: Unavailable [redacted]');
	expect(segmentationDiagnostic('Authorization: Bearer secret')).not.toContain('secret');
	expect(segmentationDiagnostic('https://host/path?key=secret')).not.toContain('secret');
});

it('bounds large failures', () => {
	expect(segmentationDiagnostic('x'.repeat(10000))).toHaveLength(9000);
});
