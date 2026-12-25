import { expect, it } from 'vitest';
import { segmentationDiagnostic } from '$lib/services/segmentation/diagnostics';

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
