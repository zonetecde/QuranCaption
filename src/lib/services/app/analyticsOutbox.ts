import { allowed, catalogue, versionPattern, schema, type EventName } from './analyticsCatalogue';
import type { UnknownRecord } from '$lib/types/common';

const key = 'qc.metrics.4';
const guard = key + '.guard';
const limit = 100;
const minute = 60_000;
const ttl = 7 * 86400000;
type Item = { event: EventName; timestamp: string; uuid: string; properties: UnknownRecord };
const id = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
/** @param {string} token Public capture token. @returns {boolean} Local opt-out or unavailable storage. */
export function optedOut(token: string) {
	try {
		return (
			localStorage.getItem(guard) === 'blocked' ||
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
		blocked = false,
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
		try {
			for (const k of [key, key + '.session', key + '.id']) localStorage.removeItem(k);
		} catch {}
	}
	/**
	 * Reserve the next batch before fetch, sharing the rolling budget across restarts.
	 * @returns {Item[]} Empty when delivery must stop on this installation.
	 */
	function reserveBatch(): Item[] {
		const now = Date.now();
		try {
			const saved = JSON.parse(localStorage.getItem(guard) ?? '[]');
			const recent: number[] = saved.filter((t: number) => Number.isFinite(t) && now - t < minute);
			if (recent.length < limit) {
				const chunk = queue.slice(0, Math.min(12, limit - recent.length));
				// Charge at least one request per retry, without treating old offline events as a new burst.
				const cost = Math.max(
					1,
					chunk.filter((i) => now - Date.parse(i.timestamp) < minute).length
				);
				localStorage.setItem(guard, JSON.stringify(recent.concat(Array(cost).fill(now))));
				return chunk;
			}
			localStorage.setItem(guard, 'blocked');
		} catch {
			// Fail closed if the rolling budget cannot be read or persisted.
		}
		blocked = true;
		clear();
		return [];
	}
	/** @param {number} delay Retry delay in ms. @returns {void} Coalesce synchronous events. */
	function schedule(delay = 400) {
		if (!busy && timer === undefined && queue.length)
			timer = window.setTimeout(() => void flush(), delay);
	}
	/** @returns {Promise<void>} Reconstruct the payload instead of trusting persisted JSON. */
	async function flush() {
		if (busy || blocked) return;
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
		if (blocked) return;
		if (optedOut(token)) {
			clear();
			return;
		}
		const properties = { ...dimensions, ...props };
		const uuid =
			event === 'project_editing_session_completed' && typeof props.workflow_id === 'string'
				? props.workflow_id
				: crypto.randomUUID();
		if (queue.some((i) => i.uuid === uuid)) return;
		if (queue.length >= 200) queue.shift();
		queue.push({ event, uuid, timestamp: new Date().toISOString(), properties });
		save();
		schedule();
	};
}
