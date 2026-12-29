import { allowed, catalogue, versionPattern, schema, type EventName } from './analyticsCatalogue';
import type { UnknownRecord } from '$lib/types/common';

const key = 'qc.metrics.4';
const guard = key + '.guard';
const diagnostics = key + '.diagnostics';
const limit = 100;
const diagnosticLimit = 10;
const minute = 60_000;
const ttl = 7 * 86400000;
type Item = { event: EventName; timestamp: string; uuid: string; properties: UnknownRecord };
const id = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
/** @param {string} name Budget key. @returns {UnknownRecord[]} Ignore invalid records and obsolete lock values. */
function readBudget(name: string): UnknownRecord[] {
	const raw = localStorage.getItem(name);
	if (!raw?.startsWith('[')) return [];
	try {
		return JSON.parse(raw);
	} catch {
		return [];
	}
}
/** @param {string} token Public capture token. @returns {boolean} Local opt-out or unavailable storage. */
export function optedOut(token: string) {
	try {
		return (
			[localStorage, sessionStorage].some((s) => s.getItem('__ph_opt_in_out_' + token) === '0') ||
			document.cookie.split(';').some((c) => c.trim() === '__ph_opt_in_out_' + token + '=0')
		);
	} catch {
		return true;
	}
}
/** @param {string} token Capture token. @param {string} host Ingestion host. @param {UnknownRecord} dimensions Process metadata.
 * @returns {Function} Non-blocking, bounded local outbox with stable UUIDs across retries. */
export function outbox(token: string, host: string, dimensions: UnknownRecord) {
	const url = new URL('/batch/', host);
	if (url.protocol !== 'https:') throw Error();
	let previous = '';
	try {
		previous = JSON.parse(localStorage.getItem('ph_qurancaption_v4') ?? '{}').distinct_id;
	} catch {}
	const stored = localStorage.getItem(key + '.id') ?? previous;
	const distinct_id = id.test(stored) ? stored : crypto.randomUUID();
	localStorage.setItem(key + '.id', distinct_id);
	let queue: Item[] = [];
	const bursts = new Map<string, UnknownRecord>();
	try {
		const parsed = JSON.parse(localStorage.getItem(key) ?? '[]');
		if (Array.isArray(parsed))
			queue = parsed
				.slice(-200)
				.filter(
					(i) =>
						i &&
						Object.hasOwn(catalogue, i.event) &&
						id.test(i.uuid) &&
						i.properties &&
						Date.parse(i.timestamp) > Date.now() - ttl
				);
	} catch {}
	let timer: number | undefined,
		busy = false,
		retry = 2000;
	/** @returns {void} Keep memory-only delivery if storage becomes full. */
	function save() {
		try {
			localStorage.setItem(key, JSON.stringify(queue));
		} catch {}
	}
	/** @returns {void} Discard pending data after opt-out. */
	function clear() {
		queue = [];
		bursts.clear();
		try {
			for (const k of [key, key + '.session', key + '.id', diagnostics]) localStorage.removeItem(k);
		} catch {}
	}
	/** @param {UnknownRecord} props Diagnostic fields. @returns {boolean} Admit a representative sample before it can fill the offline queue. */
	function admitDiagnostic(props: UnknownRecord): boolean {
		const p = allowed('error_diagnostic', props);
		// Different frames and export jobs can hit the same failing line.
		const signature = [
			dimensions.app_version,
			p.operation,
			p.resource_pack,
			p.resource_step,
			p.diagnostic_step,
			p.diagnostic_code,
			p.http_status,
			p.os_code,
			p.mode,
			p.provider,
			p.attempt,
			p.source_module,
			p.source_line,
			p.source_column,
			p.editor_tab,
			p.exception_type,
			p.technical_summary,
			p.call_sites?.toString().split(' > ', 1)[0]
		].join('/');
		const pending = bursts.get(signature);
		if (pending) {
			pending.burst_count = Math.min(100000, Number(pending.burst_count) + 1);
			return false;
		}
		const now = Date.now();
		try {
			const recent = readBudget(diagnostics).filter(
				(i): i is { signature: string; at: number } =>
					typeof i?.signature === 'string' &&
					typeof i.at === 'number' &&
					i.at <= now &&
					now - i.at < 15 * minute
			);
			if (
				recent.some((i) => i.signature === signature) ||
				recent.filter((i) => now - i.at < minute).length >= diagnosticLimit
			)
				return false;
			recent.push({ signature, at: now });
			localStorage.setItem(diagnostics, JSON.stringify(recent));
			if (p.operation === 'javascript') {
				props.burst_count = 1;
				bursts.set(signature, props);
			}
			return true;
		} catch {
			return false;
		}
	}
	/** @returns {Item[]} Reserve each attempted event, including offline replays and retries. */
	function reserveBatch(): Item[] {
		const now = Date.now();
		try {
			const recent = readBudget(guard).filter(
				(i): i is { at: number; diagnostic: boolean } =>
					typeof i?.at === 'number' &&
					i.at <= now &&
					now - i.at < minute &&
					typeof i.diagnostic === 'boolean'
			);
			const attempts = recent.filter((i) => i.diagnostic);
			let remaining = diagnosticLimit - attempts.length;
			const chunk: Item[] = [];
			for (const item of queue) {
				if (chunk.length >= 12 || recent.length >= limit) break;
				const diagnostic = item.event === 'error_diagnostic';
				if (diagnostic && remaining <= 0) continue;
				if (diagnostic) remaining--;
				recent.push({ at: now, diagnostic });
				chunk.push(item);
			}
			if (!chunk.length) {
				const oldest = recent.length >= limit ? recent[0] : attempts[0];
				schedule(oldest.at + minute - now);
				return [];
			}
			localStorage.setItem(guard, JSON.stringify(recent));
			return chunk;
		} catch {
			// Retry later without sending an unmetered batch or changing consent.
			schedule(minute);
			return [];
		}
	}
	/** @param {number} delay Retry delay in ms. @returns {void} Coalesce synchronous events. */
	function schedule(delay = 400) {
		if (!busy && timer === undefined && queue.length)
			timer = window.setTimeout(() => void flush(), delay);
	}
	/** @returns {Promise<void>} Reconstruct the payload instead of trusting persisted JSON. */
	async function flush() {
		if (busy) return;
		window.clearTimeout(timer);
		timer = undefined;
		if (optedOut(token)) {
			clear();
			return;
		}
		queue = queue.filter((i) => Date.parse(i.timestamp) > Date.now() - ttl);
		save();
		if (!queue.length || !navigator.onLine) return;
		const chunk = reserveBatch();
		if (!chunk.length) return;
		// Freeze counts for retries of the same event UUID.
		for (const [signature, props] of bursts)
			if (chunk.some((item) => item.properties === props)) bursts.delete(signature);
		busy = true;
		try {
			const batch = chunk.map(({ event, uuid, timestamp, properties: p }) => ({
				event,
				uuid,
				distinct_id,
				timestamp: new Date(timestamp).toISOString(),
				properties: {
					...allowed(event, p),
					distinct_id,
					app_name: 'Quran Caption',
					app_generation: 4,
					app_environment: 'production',
					analytics_schema_version: schema,
					app_version:
						typeof p.app_version === 'string' && versionPattern.test(String(p.app_version))
							? p.app_version
							: 'unknown',
					app_locale:
						typeof p.app_locale === 'string' &&
						['en', 'fr', 'id', 'ar'].includes(String(p.app_locale))
							? p.app_locale
							: 'unknown',
					platform:
						typeof p.platform === 'string' &&
						['android', 'ios', 'windows', 'linux', 'macos'].includes(String(p.platform))
							? p.platform
							: 'unknown',
					app_platform:
						p.app_platform === 'desktop' || p.app_platform === 'mobile'
							? p.app_platform
							: 'unknown',
					$geoip_disable: true,
					$process_person_profile: false
				}
			}));
			const response = await fetch(url, {
				method: 'POST',
				credentials: 'omit',
				referrerPolicy: 'no-referrer',
				redirect: 'error',
				headers: { 'Content-Type': 'text/plain' },
				body: JSON.stringify({ api_key: token, batch }),
				keepalive: true,
				signal: AbortSignal.timeout(10000)
			});
			if (!response.ok) throw Error();
			queue = queue.filter((i) => !chunk.includes(i));
			save();
			retry = 2000;
		} catch {
			retry = Math.min(300000, retry * 2);
		} finally {
			busy = false;
			schedule(retry);
		}
	}
	window.addEventListener('online', () => void flush());
	window.addEventListener('storage', () => {
		if (optedOut(token)) clear();
	});
	window.addEventListener('pagehide', () => void flush());
	schedule();
	return (event: EventName, props: UnknownRecord) => {
		if (optedOut(token)) {
			clear();
			return;
		}
		const properties = { ...dimensions, ...props };
		if (event === 'error_diagnostic' && !admitDiagnostic(properties)) return;
		const uuid =
			event === 'project_editing_session_completed' && typeof props.workflow_id === 'string'
				? props.workflow_id
				: crypto.randomUUID();
		if (queue.some((i) => i.uuid === uuid)) return;
		if (queue.length >= 200) {
			const dropped = queue.shift();
			for (const [signature, props] of bursts)
				if (props === dropped?.properties) bursts.delete(signature);
		}
		queue.push({ event, uuid, timestamp: new Date().toISOString(), properties });
		save();
		schedule(properties.operation === 'javascript' ? 2000 : 400);
	};
}
