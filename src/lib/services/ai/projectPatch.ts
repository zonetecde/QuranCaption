// Contrat des modifications de document commun à l’éditeur et au serveur.
import { record, type Change } from './aiContract.js';

type Data = Record<string, unknown>;
type Row = { id: number; type: string; locked?: boolean };
type Track = Row & { clips: Row[] };
export type PatchDocument = {
	content: {
		timeline: { tracks: Track[]; translations?: Record<string, { locked?: boolean }> };
		layerFlags?: Record<string, { locked?: boolean }>;
	};
};
export type PatchField = { target: string; path: string[]; before: unknown; after: unknown };

/** @param {unknown} v Données proposées. @param {number} depth Profondeur. @returns {boolean} JSON inerte sans clés réservées. */
function safe(v: unknown, depth = 0): boolean {
	if (depth > 12) return false;
	if (Array.isArray(v)) return v.every((child) => safe(child, depth + 1));
	if (record(v))
		return Object.entries(v).every(
			([k, item]) => !k.startsWith('__') && k !== 'css' && safe(item, depth + 1)
		);
	return (
		v === null ||
		typeof v === 'boolean' ||
		(typeof v === 'string' && v.length <= 12000) ||
		(typeof v === 'number' && Number.isFinite(v))
	);
}

/** @param {Data} root Objet adressé. @param {string[]} parts Chemin validé. @returns {Data} Parent existant, jamais hérité. */
function parent(root: Data, parts: string[]): Data {
	let row = root;
	for (const part of parts.slice(0, -1)) {
		if (!Object.hasOwn(row, part) || (Array.isArray(row) && !/^(0|[1-9]\d*)$/.test(part)))
			throw Error('path');
		const child: unknown = row[part];
		if (!record(child) && !Array.isArray(child)) throw Error('path');
		row = child as Data;
	}
	return row;
}

/** @param {PatchDocument} file Copie JSON privée. @param {Change[]} changes Modifications relatives à des identifiants stables.
 * @returns {PatchField[]} Champs réellement touchés. Les objets sensibles passent par les commandes natives. */
function patchDocument(file: PatchDocument, changes: Change[]): PatchField[] {
	const { timeline, layerFlags } = file.content;
	const targets = new Map<string, { row: Row; track: Track }>();
	for (const track of timeline.tracks) {
		targets.set('track:' + track.id, { row: track, track });
		for (const row of track.clips) targets.set('clip:' + row.id, { row, track });
	}
	const fields = new Map<string, PatchField>();
	const reserved = ['__proto__', 'prototype', 'constructor', '__className'];
	let budget = 6000;
	for (const { target, key, value, scope, time } of changes) {
		const item = targets.get(target);
		if (
			key !== 'patch' ||
			scope !== undefined ||
			time !== undefined ||
			!Array.isArray(value) ||
			!value.length ||
			(!item && target !== 'document') ||
			item?.track.locked ||
			layerFlags?.[target]?.locked ||
			(item?.row.type === 'Custom Text' && layerFlags?.['custom:' + item.row.id]?.locked)
		)
			throw Error('target');
		const root = (item?.row ?? file) as unknown as Data;
		for (const edit of value) {
			if (
				--budget < 0 ||
				!record(edit) ||
				typeof edit.path !== 'string' ||
				!edit.path.startsWith('/') ||
				typeof edit.op !== 'string' ||
				!['replace', 'add', 'remove'].includes(edit.op) ||
				Object.keys(edit).some((k) => !['op', 'path', 'value'].includes(k)) ||
				(edit.op === 'remove' ? 'value' in edit : !safe(edit.value))
			)
				throw Error('operation');
			const parts = edit.path
				.slice(1)
				.split('/')
				.map((k) => k.replaceAll('~1', '/').replaceAll('~0', '~'));
			if (
				parts.length > 12 ||
				parts.some((k) => !k || k === 'css' || reserved.includes(k) || k.startsWith('__'))
			)
				throw Error('path');
			const [first, edition, field] = parts;
			let length = 1;
			if (!item) {
				if (first === 'content' && edition === 'timeline' && field === 'markers') length = 3;
				else if (
					first === 'content' &&
					['environment', 'screenEffects', 'cameraMotion'].includes(edition)
				) {
					const prev = parent(root, parts)[parts.at(-1)!];
					if (
						edit.op !== 'replace' ||
						!['number', 'boolean'].includes(typeof prev) ||
						typeof prev !== typeof edit.value ||
						parts.includes('locked') ||
						layerFlags?.[field]?.locked
					)
						throw Error('scene');
					if (edition === 'cameraMotion') {
						const stack = (file.content as Data).cameraMotion;
						if (!Array.isArray(stack) || !stack[Number(field)] || stack[Number(field)].locked)
							throw Error('locked');
					}
					length = parts.length;
				} else if (first === 'detail' && edition === 'starred') length = 2;
				else throw Error('protected document');
			} else if (item.row === item.track) {
				if (!['name', 'height', 'hidden', 'collapsed', 'volumePercent'].includes(first))
					throw Error('protected track');
			} else if (first === 'translations') {
				if (
					!record(root.translations) ||
					!Object.hasOwn(root.translations, edition) ||
					timeline.translations?.[edition]?.locked ||
					layerFlags?.[edition]?.locked
				)
					throw Error('translation');
				if (item.row.type === 'speech-segment') {
					// Seul le texte d’une portion libre existante est éditable, jamais une ancre coranique.
					const part = parent(root, parts);
					if (
						field !== 'parts' ||
						parts.length !== 5 ||
						parts[4] !== 'text' ||
						(part.type !== 'text' && part.type !== 'citation') ||
						!Array.isArray(root.parts) ||
						!root.parts.some((p) => p.id === parts[3] && p.type === part.type) ||
						typeof edit.value !== 'string' ||
						!edit.value.trim()
					)
						throw Error('speech translation');
					length = 5;
				} else {
					if (
						item.row.type !== 'quran-verse' ||
						!['text', 'startWordIndex', 'endWordIndex', 'inlineStyleRuns', 'wbwRanges'].includes(
							field
						)
					)
						throw Error('translation');
					length = 3;
				}
			} else {
				if (first !== 'wordLinks' && !Object.hasOwn(root, first)) throw Error('missing');
				if (
					item.track.type === 'Subtitle' &&
					(layerFlags?.arabic?.locked ||
						Object.values(timeline.translations ?? {}).some((t) => t.locked))
				)
					throw Error('locked');
				// Les indicateurs de contenu et les paramètres de rendu restent éditables sans copier le clip entier.
				if (
					![
						'adjustments',
						'curves',
						'arabicInlineStyleRuns',
						'verseNumberStyles',
						'wordLinks',
						'volumePercent'
					].includes(first) &&
					!(
						typeof root[first] === 'boolean' &&
						!/^(is|has|needs|locked|free|loop|comeFrom|wbw|stream|manual|translationNote)/i.test(
							first
						)
					)
				)
					throw Error('protected clip');
				if (
					first === 'wordLinks' &&
					!['quran-verse', 'speech-segment', 'Pre-defined Subtitle'].includes(item.row.type)
				)
					throw Error('words');
			}
			const path = parts.slice(0, length);
			const container = parent(root, path);
			const leaf = path[length - 1];
			const address = JSON.stringify([target, path]);
			if (!fields.has(address))
				fields.set(address, {
					target,
					path,
					before: structuredClone(container[leaf]),
					after: undefined
				});
			const obj = parent(root, parts);
			const k = parts.at(-1)!;
			const exists = Object.hasOwn(obj, k);
			if (
				edit.op !== 'add' &&
				!exists &&
				!(first === 'wordLinks' && parts.length === 1 && edit.op === 'replace')
			)
				throw Error('missing');
			if (Array.isArray(obj)) {
				const i =
					k === '-' && edit.op === 'add' ? obj.length : /^(0|[1-9]\d*)$/.test(k) ? Number(k) : -1;
				if (i < 0 || i > obj.length) throw Error('index');
				if (edit.op === 'remove') obj.splice(i, 1);
				else if (edit.op === 'add') obj.splice(i, 0, structuredClone(edit.value));
				else obj[i] = structuredClone(edit.value);
			} else if (edit.op === 'remove') {
				if (length === parts.length && first !== 'wordLinks') throw Error('required');
				delete obj[k];
			} else {
				if (
					length === parts.length &&
					first !== 'wordLinks' &&
					(!exists ||
						typeof obj[k] !== typeof edit.value ||
						Array.isArray(obj[k]) !== Array.isArray(edit.value))
				)
					throw Error('type');
				obj[k] = structuredClone(edit.value);
			}
			const after = container[leaf];
			fields.get(address)!.after = after;
			if (first === 'wordLinks' && after !== undefined) {
				const words = record(root.alignmentMetadata) ? root.alignmentMetadata.words : null;
				if (
					!Array.isArray(words) ||
					!Array.isArray(after) ||
					new Set(after).size !== after.length ||
					after.some((i) => !Number.isSafeInteger(i) || i < 1 || i >= words.length)
				)
					throw Error('wordLinks');
			}
			if (
				first === 'translations' &&
				(field === 'startWordIndex' || field === 'endWordIndex') &&
				(!Number.isSafeInteger(after) || Number(after) < 0)
			)
				throw Error('range');
			if (first === 'translations' && field === 'text') {
				const pt = (file.content as Data).projectTranslation;
				const verses =
					record(pt) && record(pt.versesTranslations) ? pt.versesTranslations[edition] : null;
				const original = record(verses)
					? verses[String(root.surah) + ':' + String(root.verse)]
					: null;
				if (
					typeof after !== 'string' ||
					!after.trim() ||
					typeof original !== 'string' ||
					!original.replace(/\s+/gu, ' ').includes(after.trim().replace(/\s+/gu, ' '))
				)
					throw Error('excerpt');
			}
			if (first === 'volumePercent' && !(typeof after === 'number' && after >= 0 && after <= 200))
				throw Error('volume');
			if (first === 'height' && !(typeof after === 'number' && after >= 0 && after <= 1000))
				throw Error('height');
			if (first === 'name' && !(typeof after === 'string' && after.trim() && after.length <= 160))
				throw Error('name');
			if (
				first === 'content' &&
				edition === 'timeline' &&
				(!Array.isArray(after) ||
					after.some(
						(m) =>
							!record(m) ||
							Object.keys(m).some((x) => !['time', 'name'].includes(x)) ||
							typeof m.time !== 'number' ||
							m.time < 0 ||
							typeof m.name !== 'string'
					))
			)
				throw Error('marker');
		}
	}
	return [...fields.values()].filter((f) => JSON.stringify(f.before) !== JSON.stringify(f.after));
}

/** @param {PatchDocument} file Projet courant. @param {Change[]} changes Nouvelles frontières à l’intérieur de versets.
 * @returns {{ids:number[],ends:number[],links:number[]}[]} Plages sans superposition ni changement du texte canonique. */
function regroupings(
	file: PatchDocument,
	changes: Change[]
): { ids: number[]; ends: number[]; links: number[] }[] {
	const { timeline, layerFlags } = file.content;
	const track = timeline.tracks.find((t) => t.type === 'Subtitle');
	if (
		!track ||
		track.locked ||
		layerFlags?.arabic?.locked ||
		Object.values(timeline.translations ?? {}).some((t) => t.locked) ||
		Object.entries(timeline.translations ?? {}).some(([k]) => layerFlags?.[k]?.locked)
	)
		throw Error('locked');
	const seen = new Set<number>();
	return changes.map(({ target, key, value, scope, time }) => {
		if (key !== 'regroup' || scope !== undefined || time !== undefined || !record(value))
			throw Error('regroup');
		const { ids, ends } = value;
		if (
			!Array.isArray(ids) ||
			!ids.length ||
			target !== 'clip:' + ids[0] ||
			!Array.isArray(ends) ||
			!ends.length ||
			Object.keys(value).length !== 2
		)
			throw Error('bounds');
		const i = track.clips.findIndex((c) => c.id === ids[0]);
		if (i < 0) throw Error('missing');
		const rows = track.clips.slice(i, i + ids.length) as (Row & Data)[];
		const start = Number(rows[0]?.startWordIndex);
		let next = start;
		for (const [j, id] of ids.entries()) {
			const c = rows[j];
			if (
				!c ||
				c.id !== id ||
				seen.has(id) ||
				c.type !== 'quran-verse' ||
				c.startWordIndex !== next ||
				c.surah !== rows[0].surah ||
				c.verse !== rows[0].verse ||
				c.audioClipId !== rows[0].audioClipId ||
				!record(c.alignmentMetadata) ||
				!Array.isArray(c.alignmentMetadata.words) ||
				c.alignmentMetadata.words.length !== Number(c.endWordIndex) - next + 1 ||
				(record(c.visualMerges) && Object.keys(c.visualMerges).length)
			)
				throw Error('contiguous aligned verse required');
			seen.add(id);
			next = Number(c.endWordIndex) + 1;
		}
		if (
			ends.at(-1) !== next - 1 ||
			ends.some((n, j) => !Number.isSafeInteger(n) || n < (j ? ends[j - 1] + 1 : start))
		)
			throw Error('coverage');
		// Les liens sont exprimés sur les clips initiaux, avant de déplacer les frontières.
		const links = rows.flatMap((c) =>
			Array.isArray(c.wordLinks) ? c.wordLinks.map((i) => Number(c.startWordIndex) + i) : []
		);
		if (ends.some((end) => links.includes(end + 1))) throw Error('boundary');
		return { ids, ends, links };
	});
}

/** @param {PatchDocument} file Copie du projet. @param {Change[]} changes Proposition complète.
 * @param {boolean} combined Prise en charge des liens avec redécoupage.
 * @returns {{fields:PatchField[],ranges:ReturnType<typeof regroupings>}} Champs et plages validés ensemble. */
export function documentChanges(file: PatchDocument, changes: Change[], combined: boolean) {
	const cuts = changes.filter((c) => c.key === 'regroup');
	const patches = changes.filter((c) => c.key !== 'regroup');
	if (
		cuts.length &&
		patches.length &&
		(!combined ||
			patches.some(
				(c) =>
					!Array.isArray(c.value) || c.value.some((op) => !record(op) || op.path !== '/wordLinks')
			))
	)
		throw Error('mixed');
	const fields = patches.length ? patchDocument(file, patches) : [];
	const ranges = cuts.length ? regroupings(file, cuts) : [];
	return { fields, ranges };
}
