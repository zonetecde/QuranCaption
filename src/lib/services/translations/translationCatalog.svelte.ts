import { classifyFailure } from '$lib/services/app/analyticsDiagnostics';
import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { exists, readDir, readTextFile, mkdir } from '@tauri-apps/plugin-fs';
import { atomicWrite } from '$lib/platform/atomicWrite';
import { v4Path } from '$lib/platform/appData';
import { allRefs, type Verses } from './editionImport';
import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import { Edition } from '$lib/classes/translations/Edition';
import { getChineseMetadataLanguage } from './ChineseTranslationHelper';
import languages from './translationLanguages.json';
import flags from './translationFlags.json';

export type TranslationLanguageData = (typeof languages)['English'] & {
	flag: string;
	translations: Edition[];
};
export type Resource = {
	id: string;
	version: string;
	size: number;
	fonts: number;
	title: string;
	author: string;
	language: string;
	direction: string;
	source: string;
	description: string;
	sha256: string;
	file: string;
};
type Provider = 'enc' | 'qc' | 'packs';
type Catalog = { synced: number; items: Resource[] };
type Inventory = Record<string, { bytes: number; item: Resource | null }>;
export type Verse = { sura: number; aya: number; translation: string; footnotes: string };
type LocalText = { version: string; verses: Verse[] };

const legacySaheeh = 'qc-en-saheehinternational';
const legacyElmalili = 'qc-tur-diyanetisleri1';
const providers: Provider[] = ['enc', 'qc', 'packs'];
const week = 7 * 24 * 60 * 60 * 1000;
const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });
// Ces noms manquent dans les données linguistiques de certains WebView.
// Conserver les clés utilisées par les formules et les drapeaux du catalogue.
const editionLanguages: Record<string, string> = {
	aa: 'Afar',
	ff: 'Fulah',
	rn: 'Rundi',
	mdh: 'Maguindanaon',
	mos: 'Mossi',
	nqo: 'N’Ko'
};
const country: Record<string, string> = flags;
const metadata: Record<string, (typeof languages)['English']> = languages;
const personal = new Map<string, Edition>();
const pending = new Map<string, Promise<void>>();
const checked = new Set<string>();
const texts = new Map<string, Promise<LocalText>>();
let loading: Promise<void> | undefined;
let syncing: Promise<void> | undefined;
let packCatalog: Promise<void> | undefined;
let checkedCatalog = false;
let packCatalogError: unknown;

export const library = $state({
	catalogs: {} as Partial<Record<Provider, Catalog>>,
	installed: {} as Inventory,
	progress: {} as Record<string, number>,
	failures: {} as Record<string, boolean>,
	syncing: false,
	ready: false
});

/** @param {string} language Langue du projet. @returns {TranslationLanguageData} Expressions associées. */
function phrases(language: string): TranslationLanguageData {
	const name = getChineseMetadataLanguage(language);
	const key = Object.keys(metadata).find((key) => key.toLowerCase() === name.toLowerCase());
	const code = country[key ?? name];
	return {
		...metadata[key ?? 'English'],
		flag: code ? '/ui/flags/' + code + '.png' : '/ui/flags/language.svg',
		translations: []
	};
}

export const translationCatalog = $state({
	availableTranslations: {} as Record<string, TranslationLanguageData>,
	/** @param {string} id Identifiant sauvegardé. @returns {Edition|null} Édition d'un projet récent. */
	getEdition(id: string): Edition | null {
		// Les anciens projets conservent le texte et les indices de leur édition.
		if (
			id === legacySaheeh ||
			id === legacyElmalili ||
			(id.startsWith('qc-') && !resourceInfo(id))
		) {
			const item = library.installed[id]?.item ?? resourceInfo(id);
			if (item) return asEdition(item);
		}
		return (
			Object.values(this.availableTranslations)
				.flatMap((g) => g.translations)
				.find((e) => e.name === id) ?? null
		);
	},
	/** @param {string} language Langue du projet. @returns {TranslationLanguageData} Expressions prédéfinies. */
	getTranslationMetadata(language: string): TranslationLanguageData {
		return this.availableTranslations[language] ?? phrases(language);
	}
});

/** @param {Resource} row Édition vérifiée. @returns {Edition} Métadonnées propres au projet, sans URL de téléchargement. */
function asEdition(row: Resource): Edition {
	let language = row.language;
	try {
		language = editionLanguages[row.language] ?? languageNames.of(row.language) ?? language;
	} catch {
		/* Code ISO sans correspondance Intl. */
	}
	const provider = row.id.startsWith('enc-') ? 'QuranEnc.com' : 'Quran Caption';
	return Object.assign(
		new Edition(
			row.id,
			row.id,
			row.author,
			language,
			row.direction,
			row.source,
			row.description,
			row.title,
			row.version
		),
		{
			provider,
			languageCode: row.language
		}
	);
}

/** @returns {void} Regroupe les deux instantanés locaux reçus indépendamment. */
function rebuild(): void {
	const groups: Record<string, TranslationLanguageData> = {};
	const seen = new Set<string>();
	for (const provider of providers) {
		for (const item of library.catalogs[provider]?.items ?? []) {
			if (!item.language || seen.has(item.id) || item.id === legacyElmalili) continue;
			if (item.id === legacySaheeh && seen.has('enc-english_saheeh')) continue;
			seen.add(item.id);
			const installed = library.installed[item.id]?.item;
			const edition = asEdition(installed && installed.sha256 !== item.sha256 ? installed : item);
			(groups[edition.language] ??= phrases(edition.language)).translations.push(edition);
		}
	}
	for (const edition of personal.values())
		(groups[edition.language] ??= phrases(edition.language)).translations.push(edition);
	translationCatalog.availableTranslations = Object.fromEntries(
		Object.entries(groups).sort(([a], [b]) => a.localeCompare(b))
	);
}

/** @param {string} id Ressource demandée. @returns {{resourcePack: string, provider: Provider}} Catégories sans identifiant d'édition. */
function resourceContext(id: string): { resourcePack: string; provider: Provider } {
	if (/^(qpc[124]|riwayat|wbw|calligraphy)$/.test(id))
		return { resourcePack: id, provider: 'packs' };
	return { resourcePack: 'translation', provider: id.startsWith('enc-') ? 'enc' : 'qc' };
}

/**
 * @param {string} id Ressource demandée.
 * @param {string} step Étape en échec.
 * @param {unknown} error Erreur locale à transmettre à l'appelant.
 * @returns {never} Propage le rejet d'origine après le diagnostic.
 */
function resourceFailure(id: string, step: string, error: unknown): never {
	const operation = id.startsWith('qpc') || id === 'calligraphy' ? 'font' : 'resource';
	const action = step === 'remove' ? 'write' : step === 'preview' ? 'request' : step;
	AnalyticsService.diagnose(operation, action, error, {
		...resourceContext(id),
		resourceStep: step
	});
	throw error;
}

/** @returns {Promise<void>} Lit les tailles sans contacter les fournisseurs. */
async function inventory(): Promise<void> {
	try {
		library.installed = await invoke<Inventory>('resource_list');
	} catch (error) {
		AnalyticsService.diagnose('resource', 'read', error, { resourceStep: 'inventory' });
		throw error;
	}
}

/** @param {Provider} provider Source indépendante. @param {boolean} refresh Réseau autorisé. @param {boolean} force Ignorer la validation conditionnelle. @returns {Promise<void>} Dernière copie valide. */
async function catalog(provider: Provider, refresh: boolean, force = false): Promise<void> {
	try {
		library.catalogs[provider] = await invoke<Catalog>('resource_catalog', {
			provider,
			refresh,
			force
		});
		if (provider === 'packs') packCatalogError = undefined;
		delete library.failures[provider];
		rebuild();
	} catch (error) {
		if (provider === 'packs') {
			packCatalogError = error;
			packCatalog = undefined;
		}
		library.failures[provider] = true;
		AnalyticsService.diagnose('resource', refresh ? 'refresh' : 'read', error, {
			provider,
			resourceStep: 'catalog'
		});
		console.warn(provider, error);
	}
}

/** @returns {Promise<void>} Charge une seule fois les instantanés du disque. */
export function localLibrary(): Promise<void> {
	return (loading ??= Promise.all([
		loadPersonal(),
		inventory(),
		...providers.map((p) => catalog(p, false))
	])
		.then(() => {
			rebuild();
			library.ready = true;
		})
		.catch((error) => {
			loading = undefined;
			throw error;
		}));
}

/** @param {boolean} force Actualisation demandée par l'utilisateur. @returns {Promise<void>} Synchronise sans ouvrir de projet. */
export function syncLibrary(force = false): Promise<void> {
	return (syncing ??= (async () => {
		library.syncing = true;
		await localLibrary();
		const packsDue = force || Date.now() - (library.catalogs.packs?.synced ?? 0) >= week;
		const check = force || !checkedCatalog;
		await Promise.all([
			check && catalog('qc', true, force),
			packsDue && (packCatalog = catalog('packs', true))
		]);
		checkedCatalog = !library.failures.qc;
		if (!packsDue || library.failures.packs) return;
		for (const item of library.catalogs.packs?.items ?? []) {
			const previous = library.installed[item.id]?.item;
			if (
				previous &&
				(previous.version !== item.version ||
					previous.file !== item.file ||
					(item.sha256 && previous.sha256 !== item.sha256))
			) {
				checked.delete(item.id);
				await pending.get(item.id)?.catch(() => {});
				await installResource(item.id, true).catch(() => {});
			}
		}
	})().finally(() => {
		library.syncing = false;
		syncing = undefined;
	}));
}

/** @param {string} id Ressource demandée. @returns {Resource|undefined} Version proposée. */
export function resourceInfo(id: string): Resource | undefined {
	return providers.flatMap((p) => library.catalogs[p]?.items ?? []).find((r) => r.id === id);
}

/** @param {string} id Identifiant stable. @param {boolean} force Réparation explicite. @returns {Promise<void>} Une seule installation simultanée par ressource. */
export function installResource(id: string, force = false): Promise<void> {
	const running = pending.get(id);
	if (running) return running;
	if (!force && checked.has(id)) return Promise.resolve();
	const started = Date.now();
	let stage = 'catalog';
	const { resourcePack: pack, provider } = resourceContext(id);
	let attempt = 1;
	let received: number | undefined;
	let total: number | undefined;
	const exists = !force && !!library.installed[id]?.item;
	const task = (async () => {
		await localLibrary();
		if (!resourceInfo(id) && !library.installed[id]?.item && pack !== 'translation') {
			await (packCatalog ??= catalog('packs', true));
			if (!resourceInfo(id) && packCatalogError) throw packCatalogError;
		}
		if (id === 'calligraphy') {
			// La version 3 ajoute les variantes de noms et les cinq séries de fins de verset.
			const installed = library.installed[id]?.item;
			if (installed && Number(installed.version) < 3) force = true;
			if ((force || !installed) && Number(resourceInfo(id)?.version ?? 0) < 3) {
				await (packCatalog = catalog('packs', true));
				if (Number(resourceInfo(id)?.version ?? 0) < 3) throw packCatalogError ?? new Error(id);
			}
		}
		const item = resourceInfo(id);
		if (!item && !force && library.installed[id]?.item) return;
		if (!item) throw new Error(id);
		if (!library.installed[id]?.item || force) library.progress[id] = 0;
		delete library.failures[id];
		stage = 'install';
		total = item.size + item.fonts;
		const progress = new Channel<number>();
		progress.onmessage = (bytes) => {
			received = bytes;
			library.progress[id] = Math.max(
				library.progress[id] ?? 0,
				Math.min(99, Math.floor((bytes * 100) / (item.size + item.fonts)))
			);
		};
		try {
			await invoke('resource_install', { id, force, progress });
		} catch (error) {
			if (!id.startsWith('qpc') || !/^cdn(?:$|:)/.test(String(error))) throw error;
			if (resourceInfo(id)?.sha256 === item.sha256) await (packCatalog = catalog('packs', true));
			const updated = resourceInfo(id);
			if (!updated || updated.sha256 === item.sha256) throw error;
			attempt++;
			received = undefined;
			total = updated.size + updated.fonts;
			await invoke('resource_install', { id, force: true, progress });
		}
		if (force) changed(id);
		else if ((id === 'qpc4' || id === 'calligraphy') && typeof window !== 'undefined')
			window.dispatchEvent(new Event('qc-surface'));
		checked.add(id);
		if (
			library.installed[id]?.item &&
			(force || library.installed[id]?.item?.version !== item.version)
		)
			texts.delete(id);
	})()
		.then(() =>
			AnalyticsService.track('resources_finished', {
				duration_ms: Date.now() - started,
				outcome: exists ? 'available' : 'completed',
				resource_pack: pack,
				failure_stage: stage
			})
		)
		.catch((error) => {
			const message = error instanceof Error ? error.message : String(error);
			const step =
				/^(write|cdn|download|archive|backup|calligraphy|catalog)(?:$|:)/.exec(message)?.[1] ??
				stage;
			const context = {
				resourcePack: pack,
				provider,
				resourceStep: step,
				attempt,
				code: stage === 'catalog' && message === id ? 'missing' : undefined
			};
			const fields = classifyFailure(error, context);
			const reason =
				!fields || /abort|cancel/i.test(message)
					? 'canceled'
					: fields.diagnostic_code === 'integrity'
						? 'integrity'
						: ['network', 'http', 'timeout', 'forbidden', 'unauthorized', 'rate_limit'].includes(
									fields.diagnostic_code
							  )
							? 'network'
							: ['permission', 'storage_full', 'write_failed'].includes(fields.diagnostic_code)
								? 'storage'
								: 'unknown';
			AnalyticsService.track('resources_finished', {
				duration_ms: Date.now() - started,
				outcome: reason === 'canceled' ? 'canceled' : 'failed',
				failure_stage: stage,
				reason,
				resource_pack: pack,
				resource_step: step,
				provider,
				attempt,
				received_bytes: received,
				total_bytes: total,
				diagnostic_code: fields?.diagnostic_code,
				http_status: fields?.http_status,
				os_code: fields?.os_code
			});
			if (reason !== 'canceled')
				AnalyticsService.diagnose(
					id.startsWith('qpc') || id === 'calligraphy' ? 'font' : 'resource',
					stage === 'catalog'
						? 'refresh'
						: step === 'write'
							? 'write'
							: step === 'archive'
								? 'decode'
								: step === 'install'
									? 'install'
									: 'download',
					error,
					{ startedAt: started, ...context }
				);
			library.failures[id] = true;
			throw error;
		})
		.finally(async () => {
			try {
				await inventory();
				if (force || id.startsWith('qc-')) rebuild();
			} finally {
				pending.delete(id);
				delete library.progress[id];
			}
		});
	pending.set(id, task);
	return task;
}

/** @param {string} id Identifiant installé. @returns {Promise<void>} Retire les sources sans toucher aux projets. */
export async function removeResource(id: string): Promise<void> {
	await pending.get(id);
	await invoke('resource_remove', { id }).catch((error) => resourceFailure(id, 'remove', error));
	checked.delete(id);
	texts.delete(id);
	delete library.failures[id];
	await inventory();
	rebuild();
	changed(id);
}

/** @param {string} id Ressource remplacée ou retirée. @returns {void} Invalide les caches de rendu. */
function changed(id: string): void {
	if (typeof window === 'undefined') return;
	window.dispatchEvent(new CustomEvent('qc-resource', { detail: id }));
	if (id.startsWith('qpc') || id === 'riwayat' || id === 'calligraphy')
		window.dispatchEvent(new Event('qc-surface'));
}

/** @param {string} id Pack. @param {string} name Entrée. @param {boolean} [localOnly] Lire sans installer. @returns {Promise<ArrayBuffer>} Octets du profil courant. */
export async function packBytes(id: string, name: string, localOnly = false): Promise<ArrayBuffer> {
	if (!localOnly) await installResource(id);
	// Le canal IPC de secours de Tauri sérialise les octets en tableau JSON.
	const bytes = await invoke<ArrayBuffer | number[]>('resource_read', { id, name }).catch((error) =>
		resourceFailure(id, 'read', error)
	);
	return Array.isArray(bytes) ? Uint8Array.from(bytes).buffer : bytes;
}

/** @param {string} id Pack. @param {string} name Entrée. @param {boolean} [localOnly] Lire sans installer. @returns {Promise<T>} Données JSON locales. */
export async function packJson<T>(id: string, name: string, localOnly = false): Promise<T> {
	const bytes = await packBytes(id, name, localOnly);
	try {
		return JSON.parse(new TextDecoder().decode(bytes));
	} catch (error) {
		resourceFailure(id, 'decode', error);
	}
}

/**
 * Lecture sans installation, réparation ni écriture dans le cache permanent.
 * @param {Edition} edition Édition consultée.
 * @returns {Promise<LocalText>} Source en mémoire.
 */
export async function previewEdition(edition: Edition): Promise<LocalText> {
	if (edition.personal === 'local') return editionText(edition);
	const id = edition.key;
	if (library.installed[id]?.item)
		return (
			texts.get(id) ??
			invoke<LocalText>('resource_verses', { id }).catch((error) =>
				resourceFailure(id, 'read', error)
			)
		);
	return invoke<LocalText>('resource_preview', { id }).catch((error) =>
		resourceFailure(id, 'preview', error)
	);
}

/** @param {Edition} edition Source choisie. @returns {Promise<LocalText>} Édition complète partagée entre les projets. */
export function editionText(edition: Edition): Promise<LocalText> {
	const id = edition.key;
	const existing = texts.get(id);
	if (existing) return existing;
	const task = (async () => {
		await localLibrary();
		if (edition.personal === 'local') {
			if (!personal.has(id)) throw Error('Missing local edition');
			const values: Verses = JSON.parse(await readTextFile(await v4Path('editions', id + '.json')));
			return {
				version: edition.version,
				verses: allRefs().map((ref) => {
					const [sura, aya] = ref.split(':').map(Number);
					return { sura, aya, translation: values[ref], footnotes: '' };
				})
			};
		}
		if (!library.installed[id]?.item) await installResource(id);
		try {
			return await invoke<LocalText>('resource_verses', { id });
		} catch {
			await installResource(id, true);
			return invoke<LocalText>('resource_verses', { id }).catch((error) =>
				resourceFailure(id, 'read', error)
			);
		}
	})().catch((error) => {
		texts.delete(id);
		throw new Error('resource_verses', { cause: error });
	});
	texts.set(id, task);
	return task;
}

/** @returns {Promise<void>} Les métadonnées sont publiées en dernier pour ignorer les installations interrompues. */
async function loadPersonal() {
	if (!isTauri()) return;
	const dir = await v4Path('editions');
	if (!(await exists(dir))) return;
	for (const f of await readDir(dir)) {
		if (!/^local-[a-f0-9-]{36}\.meta$/.test(f.name)) continue;
		try {
			const e: Edition = JSON.parse(await readTextFile(await v4Path('editions', f.name)));
			if (
				e.personal === 'local' &&
				e.key + '.meta' === f.name &&
				e.name === e.key &&
				(await exists(await v4Path('editions', e.key + '.json')))
			)
				personal.set(e.key, e);
		} catch {
			continue;
		}
	}
	rebuild();
}
/** @param {Edition} edition Identité locale unique. @param {Verses} values Document complet. @returns {Promise<void>} Installation privée indépendante des catalogues réseau. */
export async function installPersonal(edition: Edition, values: Verses) {
	const id = edition.key;
	if (
		!/^local-[a-f0-9-]{36}$/.test(id) ||
		edition.personal !== 'local' ||
		edition.name !== id ||
		allRefs().some((k) => !values[k]?.trim())
	)
		throw Error('Invalid edition');
	await mkdir(await v4Path('editions'), { recursive: true });
	const path = await v4Path('editions', id + '.json');
	if (await exists(path)) throw Error('Duplicate edition');
	await atomicWrite(path, JSON.stringify(values));
	try {
		await atomicWrite(await v4Path('editions', id + '.meta'), JSON.stringify(edition));
	} catch (e) {
		const { remove } = await import('@tauri-apps/plugin-fs');
		await remove(path).catch(() => {});
		throw e;
	}
	personal.set(id, edition);
	rebuild();
}
