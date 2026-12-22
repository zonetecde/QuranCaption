import { execFileSync } from 'node:child_process';
import {
	appendFileSync,
	createReadStream,
	createWriteStream,
	existsSync,
	readFileSync,
	writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { desktopTargets, fileEvidence, releasePlan } from './release-v4.mjs';

const release = releasePlan();
const {
	GITHUB_REPOSITORY: repo,
	GITHUB_API_URL: api,
	GITHUB_SERVER_URL: server,
	GH_TOKEN: token
} = process.env;
const repoPath = `/repos/${repo}`;
const assetPrefix = `${server}/${repo}/releases/download/${release.tag}/`;
const notesFile = `release-notes/${release.version}.md`;
const notes = existsSync(notesFile) ? readFileSync(notesFile, 'utf8').trim() : '';

/**
 * Interroge GitHub avec les droits limités du job.
 * @param {string} path Chemin de l'API ou URL d'envoi d'un fichier de release.
 * @param {RequestInit} options Options de la requête.
 * @param {boolean} allowMissing Accepte une réponse 404.
 * @returns {Promise<Response|null>}
 */
async function github(path, options = {}, allowMissing = false) {
	const response = await fetch(path.startsWith('/') ? api + path : path, {
		...options,
		headers: {
			Authorization: `Bearer ${token}`,
			Accept: 'application/vnd.github+json',
			'X-GitHub-Api-Version': '2022-11-28',
			...options.headers
		},
		signal: AbortSignal.timeout(600_000)
	});
	if (allowMissing && response.status === 404) return null;
	if (!response.ok)
		throw new Error(`GitHub returned ${response.status} for ${options.method ?? 'GET'} ${path}`);
	return response;
}

/**
 * Parcourt les listes de releases ou de fichiers, y compris les brouillons.
 * @param {string} path Chemin de la collection GitHub.
 * @returns {Promise<object[]>}
 */
async function list(path) {
	const records = [];
	for (let page = 1; ; page++) {
		const batch = await (await github(`${path}?per_page=100&page=${page}`)).json();
		records.push(...batch);
		if (batch.length < 100) return records;
	}
}

/**
 * Exige un brouillon associé au commit sélectionné.
 * @param {object} draft Release retournée par GitHub.
 * @returns {object} Brouillon confirmé.
 */
function requireDraft(draft) {
	if (
		!draft.draft ||
		draft.prerelease ||
		draft.tag_name !== release.tag ||
		draft.target_commitish !== release.sha
	) {
		throw new Error('Release already exists publicly or belongs to a different source SHA');
	}
	return draft;
}

/**
 * Vérifie le tag distant puis crée ou récupère le brouillon de ce commit.
 * @returns {Promise<object>}
 */
async function getDraft() {
	const [ref, matches] = await Promise.all([
		github(`${repoPath}/git/ref/tags/${release.tag}`, {}, true).then((response) =>
			response?.json()
		),
		list(`${repoPath}/releases`).then((entries) =>
			entries.filter((entry) => entry.tag_name === release.tag)
		)
	]);
	const commit =
		ref?.object?.type === 'tag'
			? (await (await github(`${repoPath}/git/tags/${ref.object.sha}`)).json()).object
			: ref?.object;
	if (ref && (release.test || commit?.type !== 'commit' || commit.sha !== release.sha)) {
		throw new Error('Release tag already exists at an incompatible ref');
	}
	if (matches.length > 1) throw new Error('Multiple GitHub releases have this tag');
	if (matches.length === 1) return requireDraft(matches[0]);
	return requireDraft(
		await (
			await github(`${repoPath}/releases`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					tag_name: release.tag,
					target_commitish: release.sha,
					name: `Quran Caption ${release.tag}`,
					body: notes,
					draft: true,
					prerelease: false,
					generate_release_notes: false
				})
			})
		).json()
	);
}

/**
 * Confirme que le brouillon est toujours modifiable avant une écriture.
 * @param {number} id Identifiant GitHub du brouillon.
 * @returns {Promise<object>}
 */
async function refreshDraft(id) {
	return requireDraft(await (await github(`${repoPath}/releases/${id}`)).json());
}

/**
 * Vérifie les octets du paquet avec la clé publique configurée pour Tauri.
 * @param {string} file Chemin du paquet.
 * @param {string} signature Signature minisign encodée par Tauri.
 * @param {string} pubkey Clé publique minisign encodée par Tauri.
 * @returns {void}
 */
function verifySignature(file, signature, pubkey) {
	const keyPath = join(process.env.RUNNER_TEMP, 'release-updater.pub');
	const signaturePath = join(process.env.RUNNER_TEMP, 'release-updater.sig');
	writeFileSync(keyPath, Buffer.from(pubkey, 'base64'));
	writeFileSync(signaturePath, Buffer.from(signature, 'base64'));
	execFileSync('minisign', ['-Vm', file, '-p', keyPath, '-x', signaturePath, '-q'], {
		stdio: 'inherit'
	});
}

/**
 * Vérifie les données GitHub d'un fichier et calcule son URL après promotion.
 * @param {object} asset Fichier retourné par GitHub.
 * @param {string} target Cible du paquet ou manifeste.
 * @returns {{target: string, name: string, sha256: string, size: number, url: string}}
 */
function describeAsset(asset, target) {
	const sha256 = /^sha256:([a-f0-9]{64})$/.exec(asset.digest)?.[1];
	const url = assetPrefix + asset.name;
	if (!sha256 || asset.state !== 'uploaded' || !(asset.size > 0)) {
		throw new Error(`GitHub did not verify release asset ${asset.name}`);
	}
	return { target, name: asset.name, sha256, size: asset.size, url };
}

/**
 * Transfère un fichier ou réutilise la copie distante si son empreinte correspond.
 * @param {object} draft Brouillon GitHub.
 * @param {Map<string, object>} assets Fichiers présents dans le brouillon.
 * @param {string} name Nom du fichier sur GitHub.
 * @param {string} path Chemin du fichier local.
 * @param {string} target Cible du paquet ou manifeste.
 * @returns {Promise<ReturnType<typeof describeAsset>>}
 */
async function upload(draft, assets, name, path, target) {
	const evidence = await fileEvidence(path);
	let existing = assets.get(name);
	if (existing?.state === 'starter') {
		await refreshDraft(draft.id);
		await github(`${repoPath}/releases/assets/${existing.id}`, { method: 'DELETE' });
		existing = undefined;
	}
	if (!existing) {
		await refreshDraft(draft.id);
		existing = await (
			await github(
				`https://uploads.github.com${repoPath}/releases/${draft.id}/assets?name=${encodeURIComponent(name)}`,
				{
					method: 'POST',
					headers: {
						'Content-Type': 'application/octet-stream',
						'Content-Length': String(evidence.size)
					},
					body: Readable.toWeb(createReadStream(path)),
					duplex: 'half',
					redirect: 'error'
				}
			)
		).json();
		assets.set(name, existing);
	}
	const recorded = describeAsset(existing, target);
	if (recorded.sha256 !== evidence.sha256 || recorded.size !== evidence.size) {
		throw new Error(
			`Asset ${name} differs from the draft. Retry assembly with the original build artifacts.`
		);
	}
	return recorded;
}

/**
 * Télécharge un fichier du brouillon par son identifiant GitHub.
 * @param {{id: number}} asset Fichier du brouillon.
 * @returns {Promise<Response>}
 */
async function download(asset) {
	return github(`${repoPath}/releases/assets/${asset.id}`, {
		headers: { Accept: 'application/octet-stream' }
	});
}

/**
 * Vérifie les preuves Android pour la version, le code et le commit demandés.
 * @returns {object|null}
 */
function androidMetadata() {
	if (release.code === null) return null;
	const android = JSON.parse(process.env.ANDROID_METADATA || 'null');
	if (
		android?.artifactName !== 'android-private' ||
		android?.packageName !== 'com.qurancaption' ||
		android.versionCode !== release.code ||
		android.version !== release.version ||
		android.sha !== release.sha ||
		!/^[a-f0-9]{64}$/.test(android.certificateSha256) ||
		android.files?.length !== 2 ||
		!['QuranCaption.Android.aab', 'QuranCaption.Android.apk'].every((name) =>
			android.files.some(
				(file) => file.name === name && /^[a-f0-9]{64}$/.test(file.sha256) && file.size > 0
			)
		)
	) {
		throw new Error('Missing or inconsistent Android build evidence');
	}
	return android;
}

const android = androidMetadata();
const pubkey = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).plugins.updater.pubkey;
const local = new Map();
for (const { target } of release.desktop) {
	const directory = `release-input/desktop-${target}`;
	const signatures = {};
	for (const [platform, updater] of Object.entries(desktopTargets[target].updaters)) {
		const signature = readFileSync(join(directory, updater + '.sig'), 'utf8').trim();
		verifySignature(join(directory, updater), signature, pubkey);
		signatures[platform] = signature;
	}
	local.set(target, { directory, signatures });
}
const draft = await getDraft();
const remote = new Map(
	(await list(`${repoPath}/releases/${draft.id}/assets`)).map((asset) => [asset.name, asset])
);
const assets = [];
const platforms = {};
for (const [target, config] of Object.entries(desktopTargets)) {
	const files = [...config.files, ...Object.values(config.updaters).map((name) => name + '.sig')];
	const build = local.get(target);
	const signatures = build?.signatures ?? {};
	if (build) {
		for (const name of files)
			assets.push(await upload(draft, remote, name, join(build.directory, name), target));
	} else if (files.every((name) => remote.get(name)?.state === 'uploaded')) {
		for (const name of files) assets.push(describeAsset(remote.get(name), target));
		for (const [platform, updater] of Object.entries(config.updaters)) {
			const updaterPath = join(process.env.RUNNER_TEMP, updater);
			const response = await download(remote.get(updater));
			await pipeline(Readable.fromWeb(response.body), createWriteStream(updaterPath));
			const signature = (await (await download(remote.get(updater + '.sig'))).text()).trim();
			verifySignature(updaterPath, signature, pubkey);
			signatures[platform] = signature;
		}
	}
	for (const [platform, signature] of Object.entries(signatures)) {
		platforms[platform] = { signature, url: assetPrefix + config.updaters[platform] };
	}
}

if (Object.keys(platforms).length) {
	const current = remote.get('latest.json');
	const manifest = {
		version: release.version,
		notes: draft.body || '',
		pub_date: draft.created_at,
		platforms
	};
	const path = 'latest.json';
	writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n');
	const { sha256 } = await fileEvidence(path);
	if (current?.state === 'uploaded' && current.digest !== `sha256:${sha256}`) {
		await refreshDraft(draft.id);
		await github(`${repoPath}/releases/assets/${current.id}`, { method: 'DELETE' });
		remote.delete(path);
	}
	assets.push(await upload(draft, remote, path, path, 'manifest'));
}

await refreshDraft(draft.id);
writeFileSync(
	'release-metadata.json',
	JSON.stringify(
		{
			version: release.version,
			sha: release.sha,
			test: release.test,
			tag: release.tag,
			runId: Number(process.env.GITHUB_RUN_ID),
			attempt: Number(process.env.GITHUB_RUN_ATTEMPT),
			targets: release.targets,
			releaseId: draft.id,
			releaseUrl: draft.html_url,
			assets,
			android
		},
		null,
		2
	) + '\n'
);
appendFileSync(
	process.env.GITHUB_STEP_SUMMARY,
	[
		`### [Draft ${release.tag}](${draft.html_url})`,
		`- Desktop: ${Object.keys(platforms).join(', ') || 'none'}`,
		`- Android: ${android ? 'encrypted CI artifact (30 days)' : 'not requested'}`,
		`- Release notes: ${draft.body?.trim() ? 'present' : 'add notes before publication'}`
	].join('\n') + '\n'
);
