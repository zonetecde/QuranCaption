import { execFileSync } from 'node:child_process';
import {
	createCipheriv,
	createDecipheriv,
	createHash,
	createPublicKey,
	publicEncrypt,
	randomBytes
} from 'node:crypto';
import {
	appendFileSync,
	copyFileSync,
	createReadStream,
	createWriteStream,
	mkdirSync,
	readFileSync,
	readdirSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pipeline } from 'node:stream/promises';

export const desktopTargets = {
	windows: {
		os: 'windows-latest',
		rust: 'x86_64-pc-windows-msvc',
		bundles: 'nsis',
		updaters: { 'windows-x86_64': 'QuranCaption.Windows.exe' },
		files: ['QuranCaption.Windows.exe']
	},
	'mac-arm': {
		os: 'macos-15',
		rust: 'aarch64-apple-darwin',
		bundles: 'app,dmg',
		updaters: { 'darwin-aarch64': 'QuranCaption.MacOS.ARM.app.tar.gz' },
		files: ['QuranCaption.MacOS.ARM.app.tar.gz', 'QuranCaption.MacOS.ARM.dmg']
	},
	'mac-intel': {
		os: 'macos-15-intel',
		rust: 'x86_64-apple-darwin',
		bundles: 'app,dmg',
		updaters: { 'darwin-x86_64': 'QuranCaption.MacOS.Intel.app.tar.gz' },
		files: ['QuranCaption.MacOS.Intel.app.tar.gz', 'QuranCaption.MacOS.Intel.dmg']
	},
	linux: {
		os: 'ubuntu-24.04',
		rust: 'x86_64-unknown-linux-gnu',
		bundles: 'appimage,deb',
		updaters: {
			'linux-x86_64': 'QuranCaption.Linux.AppImage',
			'linux-x86_64-deb': 'QuranCaption.Linux.deb'
		},
		files: ['QuranCaption.Linux.AppImage', 'QuranCaption.Linux.deb']
	}
};

/**
 * Valide la version, les cibles et le commit avant de lancer les compilations.
 * @param {{version: string, sha: string, targets: string, code: string, test: boolean, sourceSha: string, sourceRef: string}} inputs Entrées du workflow et contexte GitHub.
 * @returns {object} Configuration du lancement et de la matrice.
 */
export function plan({ version, sha, targets, code, test, sourceSha, sourceRef }) {
	const parts = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.exec(version);
	if (!parts || Number(parts[1]) < 4) throw new Error('Expected a Quran Caption V4+ version');
	if (sourceRef !== 'refs/heads/main' || !/^[a-f0-9]{40}$/.test(sha) || sha !== sourceSha) {
		throw new Error('Expected the immutable SHA selected by GitHub from main');
	}
	const selected = targets.split(',');
	if (
		new Set(selected).size !== selected.length ||
		selected.some((target) => target !== 'android' && !Object.hasOwn(desktopTargets, target))
	) {
		throw new Error('Expected unique comma-separated release targets');
	}
	if (
		selected.includes('android') &&
		(!/^\d{1,10}$/.test(code) || Number(code) < 1 || Number(code) > 2100000000)
	) {
		throw new Error('Android requires a valid versionCode');
	}
	if (!test && selected.includes('android') && Number(code) <= 1002062) {
		throw new Error('Android versionCode must exceed the historical QCM-1.2.62 code');
	}
	return {
		version,
		sha,
		test,
		tag: `${test ? 'TEST' : 'QC'}-${version}`,
		targets: selected,
		code: selected.includes('android') ? Number(code) : null,
		desktop: selected
			.filter((target) => target !== 'android')
			.map((target) => {
				const { os, rust, bundles } = desktopTargets[target];
				return { target, os, rust, bundles };
			})
	};
}

/**
 * Relit l'événement GitHub d'origine lors d'une nouvelle tentative.
 * @returns {ReturnType<typeof plan>}
 */
export function releasePlan() {
	const inputs = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')).inputs;
	return plan({
		...inputs,
		test: String(inputs.test) === 'true',
		sourceSha: process.env.GITHUB_SHA,
		sourceRef: process.env.GITHUB_REF
	});
}

/**
 * Aligne les versions npm, Cargo et Tauri dans la copie de travail de la CI.
 * @param {{version: string, code: number|null}} release Version commune et code Android.
 * @param {boolean} android Indique s'il faut configurer le code Android.
 * @returns {void}
 */
export function configureVersion({ version, code }, android) {
	for (const file of ['package.json', 'package-lock.json', 'src-tauri/tauri.conf.json']) {
		const config = JSON.parse(readFileSync(file, 'utf8'));
		config.version = version;
		if (file === 'package-lock.json') config.packages[''].version = version;
		if (android && file === 'src-tauri/tauri.conf.json') {
			config.bundle.android = { ...config.bundle.android, versionCode: code };
		}
		writeFileSync(file, JSON.stringify(config, null, '\t') + '\n');
	}
	for (const [file, versionLine] of [
		['src-tauri/Cargo.toml', /(^\[package\]\r?\nname = "qurancaption"\r?\nversion = ")[^"]+"/m],
		['src-tauri/Cargo.lock', /(^name = "qurancaption"\r?\nversion = ")[^"]+"/m]
	]) {
		const config = readFileSync(file, 'utf8');
		if (!versionLine.test(config)) throw new Error(`Missing crate version in ${file}`);
		writeFileSync(
			file,
			config.replace(versionLine, (_line, prefix) => `${prefix}${version}"`)
		);
	}
}

/**
 * Exécute un outil de vérification et recueille sa sortie.
 * @param {string} program Exécutable.
 * @param {string[]} args Arguments transmis à l'exécutable.
 * @returns {string} Sortie standard.
 */
function command(program, args) {
	return execFileSync(program, args, {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'inherit']
	}).trim();
}

/**
 * Exige une seule sortie de compilation par type de paquet.
 * @param {string} directory Dossier des sorties.
 * @param {string} suffix Extension ou suffixe du paquet.
 * @returns {string} Chemin du paquet.
 */
function one(directory, suffix) {
	const files = readdirSync(directory, { recursive: true }).filter((file) => file.endsWith(suffix));
	if (files.length !== 1)
		throw new Error(`Expected one ${suffix} in ${directory}, found ${files.length}`);
	return join(directory, files[0]);
}

/**
 * Calcule l'empreinte d'un fichier volumineux par blocs.
 * @param {string} path Chemin du fichier.
 * @returns {Promise<{size: number, sha256: string}>}
 */
export async function fileEvidence(path) {
	const hash = createHash('sha256');
	for await (const chunk of createReadStream(path)) hash.update(chunk);
	return { size: statSync(path).size, sha256: hash.digest('hex') };
}

/**
 * Retrouve la sortie Tauri correspondant au paquet à publier.
 * @param {string} bundle Dossier des sorties de compilation.
 * @param {string} name Nom public du paquet.
 * @param {string} version Version attendue.
 * @returns {string} Chemin du paquet d'origine.
 */
export function desktopPackage(bundle, name, version) {
	// Les outils linuxdeploy sont eux-mêmes des AppImage dans le dossier de compilation.
	if (name.endsWith('.AppImage'))
		return one(join(bundle, 'appimage'), `Quran Caption_${version}_amd64.AppImage`);
	const suffix = name.endsWith('.app.tar.gz') ? '.app.tar.gz' : name.slice(name.lastIndexOf('.'));
	const path = one(bundle, suffix);
	if (!basename(path).includes(`_${version}_`) && suffix !== '.app.tar.gz') {
		throw new Error(`Unexpected installer filename: ${basename(path)}`);
	}
	return path;
}

/**
 * Vérifie la version des installateurs et prépare les fichiers d'une cible.
 * @param {{version: string}} release Version attendue.
 * @param {string} target Cible desktop.
 * @param {string} output Dossier de préparation.
 * @returns {Promise<void>}
 */
async function stageDesktop({ version }, target, output) {
	const config = desktopTargets[target];
	const bundle = join('src-tauri', 'target', config.rust, 'release', 'bundle');
	mkdirSync(output, { recursive: true });
	const staged = Object.fromEntries(
		config.files.map((name) => [name, desktopPackage(bundle, name, version)])
	);
	let packagedVersion;
	if (target === 'windows') {
		process.env.RELEASE_INSTALLER = staged[config.files[0]];
		packagedVersion = command('pwsh', [
			'-NoProfile',
			'-Command',
			'(Get-Item -LiteralPath $env:RELEASE_INSTALLER).VersionInfo.ProductVersion'
		]).replace(/^(\d+\.\d+\.\d+)\.0$/, '$1');
	} else if (target === 'linux') {
		packagedVersion = command('dpkg-deb', ['-f', staged[config.files[1]], 'Version']);
	} else {
		const tar = staged[config.files[0]];
		const plist = command('tar', ['-tzf', tar])
			.split('\n')
			.find((entry) => entry.endsWith('.app/Contents/Info.plist'));
		if (!plist) throw new Error('Updater archive is missing its Info.plist');
		const path = join(process.env.RUNNER_TEMP, 'release-info.plist');
		writeFileSync(path, execFileSync('tar', ['-xOzf', tar, plist]));
		packagedVersion = command('/usr/libexec/PlistBuddy', [
			'-c',
			'Print :CFBundleShortVersionString',
			path
		]);
	}
	if (packagedVersion !== version)
		throw new Error(`Expected packaged version ${version}, found ${packagedVersion}`);
	for (const [name, path] of Object.entries(staged)) copyFileSync(path, join(output, name));
	for (const name of Object.values(config.updaters)) {
		copyFileSync(staged[name] + '.sig', join(output, name + '.sig'));
	}
	for (const name of readdirSync(output))
		await transferDesktop(
			output,
			name,
			process.env.QC_DESKTOP_ARTIFACT_KEY,
			process.env.GITHUB_RUN_ID,
			false
		);
}

/**
 * Vérifie les métadonnées Android et la concordance des signatures APK et AAB.
 * @param {{version: string, code: number, sha: string}} release Version, code et commit attendus.
 * @param {string} apk Chemin de l'APK signé.
 * @param {string} aab Chemin de l'AAB signé.
 * @returns {object} Métadonnées vérifiées et empreinte du certificat.
 */
function inspectAndroid({ version, code, sha }, apk, aab) {
	const tools = join(process.env.ANDROID_SDK_ROOT, 'build-tools', '36.0.0');
	const badging = command(join(tools, 'aapt2'), ['dump', 'badging', apk]);
	const packageName = 'com.qurancaption';
	const apkPackage = /^package: name='([^']+)' versionCode='([^']+)' versionName='([^']+)'/m.exec(
		badging
	);
	if (
		apkPackage?.[1] !== packageName ||
		apkPackage?.[2] !== String(code) ||
		apkPackage?.[3] !== version ||
		/^application-debuggable/m.test(badging)
	) {
		throw new Error('APK package, version, or release variant mismatch');
	}
	const manifest = command('java', [
		'-jar',
		process.env.BUNDLETOOL,
		'dump',
		'manifest',
		'--bundle',
		aab
	]);
	const opening = /<manifest\b[^>]*>/.exec(manifest)?.[0] ?? '';
	for (const [key, value] of [
		['package', packageName],
		['android:versionCode', code],
		['android:versionName', version]
	]) {
		if (!opening.includes(` ${key}="${value}"`)) {
			throw new Error(`AAB manifest ${key} mismatch`);
		}
	}
	if (manifest.includes('android:debuggable="true"'))
		throw new Error('AAB must be a release build');
	const apkSigner = command(join(tools, 'apksigner'), ['verify', '--print-certs', apk]);
	const aabSignature = command('jarsigner', ['-verify', aab]);
	if (!aabSignature.includes('jar verified.') || aabSignature.includes('unsigned entries')) {
		throw new Error('AAB signature verification failed');
	}
	const aabSigner = command('keytool', ['-printcert', '-jarfile', aab]);
	const certificateSha256 = /certificate SHA-256 digest: ([\da-f]{64})/i
		.exec(apkSigner)?.[1]
		?.toLowerCase();
	const aabCertificate = /SHA256:\s+([0-9A-F:]+)/i
		.exec(aabSigner)?.[1]
		?.replaceAll(':', '')
		.toLowerCase();
	if (!certificateSha256 || aabCertificate !== certificateSha256) {
		throw new Error('Android upload certificate mismatch');
	}
	return {
		artifactName: 'android-private',
		packageName,
		versionCode: code,
		version,
		sha,
		certificateSha256
	};
}

/**
 * Protège les installateurs en transit dans les artefacts Actions du dépôt public.
 * @param {string} dir Répertoire du paquet.
 * @param {string} name Nom du fichier.
 * @param {string} secret Clé dédiée au transfert entre jobs.
 * @param {string} run Identifiant immuable de l’exécution.
 * @param {boolean} decrypt Déchiffrement avant les vérifications de signature.
 * @returns {Promise<void>} Transfert authentifié.
 */
export async function transferDesktop(dir, name, secret, run, decrypt) {
	const key = Buffer.from(secret || '', 'base64');
	if (key.length !== 32 || !run) throw Error('Missing private desktop transfer configuration');
	const path = join(dir, name),
		metadata = path + '.auth.enc',
		aad = Buffer.from(run + ':' + name);
	if (decrypt) {
		const header = readFileSync(metadata);
		if (header.length !== 28) throw Error('Invalid transfer metadata');
		const decipher = createDecipheriv('aes-256-gcm', key, header.subarray(0, 12));
		decipher.setAAD(aad);
		decipher.setAuthTag(header.subarray(12));
		await pipeline(createReadStream(path + '.enc'), decipher, createWriteStream(path));
	} else {
		const iv = randomBytes(12);
		const cipher = createCipheriv('aes-256-gcm', key, iv);
		cipher.setAAD(aad);
		await pipeline(createReadStream(path), cipher, createWriteStream(path + '.enc'));
		writeFileSync(metadata, Buffer.concat([iv, cipher.getAuthTag()]));
	}
}

/**
 * Chiffre les paquets Android avec une clé de contenu à usage unique.
 * @param {object} android Métadonnées Android vérifiées.
 * @param {Record<string, string>} files Noms et chemins des paquets signés.
 * @param {string} pem Clé publique RSA du serveur.
 * @param {string} output Dossier de l'artefact chiffré.
 * @returns {Promise<object>} Métadonnées des paquets et empreintes des fichiers.
 */
export async function encryptAndroid(android, files, pem, output) {
	const publicKey = createPublicKey(pem);
	if (
		publicKey.asymmetricKeyType !== 'rsa' ||
		publicKey.asymmetricKeyDetails.modulusLength < 2048
	) {
		throw new Error('RELEASE_ENCRYPTION_PEM must contain an RSA public key of at least 2048 bits');
	}
	mkdirSync(output, { recursive: true });
	const key = randomBytes(32);
	const wrappedKey = publicEncrypt({ key: publicKey, oaepHash: 'sha256' }, key).toString('base64');
	const secureFiles = [];
	const evidence = [];
	for (const [name, source] of Object.entries(files)) {
		const iv = randomBytes(12);
		const cipher = createCipheriv('aes-256-gcm', key, iv);
		await pipeline(
			createReadStream(source),
			cipher,
			createWriteStream(join(output, name + '.enc'))
		);
		secureFiles.push({
			name,
			iv: iv.toString('base64'),
			tag: cipher.getAuthTag().toString('base64')
		});
		evidence.push({ name, ...(await fileEvidence(source)) });
	}
	key.fill(0);
	const metadata = { ...android, files: evidence };
	writeFileSync(
		join(output, 'android-envelope.json'),
		JSON.stringify({
			schema: 1,
			wrappedKey,
			android: metadata,
			files: secureFiles
		})
	);
	return metadata;
}

/**
 * Prépare les métadonnées et les fichiers chiffrés destinés à l'artefact Android.
 * @param {{version: string, code: number, sha: string, test: boolean}} release Identité du build CI.
 * @param {string} output Dossier de l'artefact.
 * @returns {Promise<void>}
 */
async function stageAndroid(release, output) {
	const build = 'src-tauri/gen/android/app/build/outputs';
	const apk = one(join(build, 'apk'), '-release.apk');
	const aab = one(join(build, 'bundle'), '-release.aab');
	const android = await encryptAndroid(
		inspectAndroid(release, apk, aab),
		{
			'QuranCaption.Android.aab': aab,
			'QuranCaption.Android.apk': apk
		},
		process.env.RELEASE_ENCRYPTION_PEM,
		output
	);
	if (!release.test) {
		const name = 'QuranCaption.Android.apk';
		mkdirSync('release-apk', { recursive: true });
		copyFileSync(apk, join('release-apk', name));
		await transferDesktop(
			'release-apk',
			name,
			process.env.QC_DESKTOP_ARTIFACT_KEY,
			process.env.GITHUB_RUN_ID,
			false
		);
	}
	appendFileSync(process.env.GITHUB_OUTPUT, `metadata=${JSON.stringify(android)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const release = releasePlan();
	const [, , mode, target, output] = process.argv;
	if (mode === 'plan') {
		appendFileSync(
			process.env.GITHUB_OUTPUT,
			[
				`matrix=${JSON.stringify({ include: release.desktop })}`,
				`desktop=${release.desktop.length > 0}`,
				`android=${release.code !== null}`,
				`tag=${release.tag}`
			].join('\n') + '\n'
		);
		appendFileSync(
			process.env.GITHUB_STEP_SUMMARY,
			[
				`### ${release.tag}`,
				`- Source: \`${release.sha}\``,
				`- Selected: ${release.targets.join(', ')}`,
				`- Not requested: ${[...Object.keys(desktopTargets), 'android'].filter((item) => !release.targets.includes(item)).join(', ') || 'none'}`,
				...(release.code === null ? [] : [`- Android versionCode: ${release.code}`])
			].join('\n') + '\n'
		);
	} else if (mode === 'configure') configureVersion(release, target === 'android');
	else if (mode === 'desktop') await stageDesktop(release, target, output);
	else if (mode === 'android') await stageAndroid(release, output);
}
