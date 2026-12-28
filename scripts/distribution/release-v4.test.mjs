import assert from 'node:assert/strict';
import { createDecipheriv, generateKeyPairSync, privateDecrypt } from 'node:crypto';
import {
	cpSync,
	mkdtempSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
	transferDesktop,
	configureVersion,
	desktopPackage,
	encryptAndroid,
	plan
} from './release-v4.mjs';

const sha = 'a'.repeat(40);
const selection = {
	version: '4.0.0',
	code: '4000000',
	targets: 'windows,mac-arm,mac-intel,linux,android',
	test: true,
	sha,
	sourceSha: sha,
	sourceRef: 'refs/heads/main'
};

test('one dispatch pins both architectures, Linux and the Android code', () => {
	const result = plan(selection);
	assert.equal(result.tag, 'TEST-4.0.0');
	assert.equal(result.code, 4_000_000);
	assert.deepEqual(
		result.desktop.find(({ target }) => target === 'mac-intel'),
		{
			target: 'mac-intel',
			os: 'macos-15',
			rust: 'x86_64-apple-darwin',
			bundles: 'app,dmg'
		}
	);
	assert.deepEqual(
		result.desktop.map(({ rust }) => rust),
		[
			'x86_64-pc-windows-msvc',
			'aarch64-apple-darwin',
			'x86_64-apple-darwin',
			'x86_64-unknown-linux-gnu'
		]
	);
	assert.equal(plan({ ...selection, test: false }).tag, 'QC-4.0.0');
	assert.deepEqual(plan({ ...selection, targets: 'android' }).desktop, []);
	assert.equal(plan({ ...selection, targets: 'windows', code: '' }).code, null);
});

test('rejects a moving source, invalid versions and ambiguous selections', () => {
	for (const values of [
		{ sha: 'b'.repeat(40) },
		{ sourceRef: 'refs/heads/feature' },
		{ version: '4.00.0' },
		{ version: '3.8.82' },
		{ targets: 'linux,linux' },
		{ targets: 'linux,ios' },
		{ targets: 'linux, android' },
		{ code: '' },
		{ code: '2100000001' },
		{ code: '1002062', test: false }
	]) {
		assert.throws(() => plan({ ...selection, ...values }));
	}
});

test('selects only the requested Linux AppImage alongside linuxdeploy tools', (context) => {
	const bundle = mkdtempSync(join(tmpdir(), 'qc-release-linux-'));
	context.after(() => rmSync(bundle, { recursive: true, force: true }));
	const dir = join(bundle, 'appimage');
	mkdirSync(dir);
	const name = 'QuranCaption.Linux.AppImage';
	const file = 'Quran Caption_4.1.0_amd64.AppImage';
	for (const tool of ['linuxdeploy-x86_64.AppImage', 'linuxdeploy-plugin-appimage-x86_64.AppImage'])
		writeFileSync(join(dir, tool), '');
	writeFileSync(join(dir, file), 'installer');
	writeFileSync(join(dir, file + '.sig'), 'signature');
	assert.equal(desktopPackage(bundle, name, '4.1.0'), join(dir, file));
	assert.throws(() => desktopPackage(bundle, name, '4.1.1'), /found 0/);
	mkdirSync(join(dir, 'duplicate'));
	writeFileSync(join(dir, 'duplicate', file), 'other installer');
	assert.throws(() => desktopPackage(bundle, name, '4.1.0'), /found 2/);
});

test('stamps the release version and code using copies of the real tracked configs', (context) => {
	const root = process.cwd();
	const directory = mkdtempSync(join(tmpdir(), 'qc-release-config-'));
	context.after(() => {
		process.chdir(root);
		rmSync(directory, { recursive: true, force: true });
	});
	mkdirSync(join(directory, 'src-tauri'));
	for (const file of [
		'package.json',
		'package-lock.json',
		'src-tauri/Cargo.toml',
		'src-tauri/Cargo.lock',
		'src-tauri/tauri.conf.json',
		'src-tauri/tauri.android.conf.json'
	]) {
		cpSync(file, join(directory, file));
	}
	process.chdir(directory);
	configureVersion(plan(selection), true);
	const tauri = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
	const android = JSON.parse(readFileSync('src-tauri/tauri.android.conf.json', 'utf8'));
	const npmLock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
	assert.equal(tauri.version, '4.0.0');
	assert.equal(tauri.bundle.android.versionCode, 4_000_000);
	assert.equal(android.version, undefined);
	assert.equal(npmLock.packages[''].version, '4.0.0');
	assert.match(
		readFileSync('src-tauri/Cargo.lock', 'utf8'),
		/name = "qurancaption"\r?\nversion = "4\.0\.0"/
	);
});

test('encrypts each Android file independently with a wrapped AES key', async (context) => {
	const directory = mkdtempSync(join(tmpdir(), 'qc-release-android-'));
	context.after(() => rmSync(directory, { recursive: true, force: true }));
	const output = join(directory, 'artifact');
	const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
	const files = {};
	for (const name of ['QuranCaption.Android.aab', 'QuranCaption.Android.apk']) {
		files[name] = join(directory, name);
		writeFileSync(files[name], `Signed fixture ${name}\n`);
	}
	const metadata = await encryptAndroid(
		{ sha },
		files,
		publicKey.export({ type: 'spki', format: 'pem' }),
		output
	);
	assert.deepEqual(readdirSync(output).sort(), [
		'QuranCaption.Android.aab.enc',
		'QuranCaption.Android.apk.enc',
		'android-envelope.json'
	]);
	const envelope = JSON.parse(readFileSync(join(output, 'android-envelope.json'), 'utf8'));
	assert.deepEqual(envelope.android, metadata);
	assert.notEqual(envelope.files[0].iv, envelope.files[1].iv);
	const key = privateDecrypt(
		{ key: privateKey, oaepHash: 'sha256' },
		Buffer.from(envelope.wrappedKey, 'base64')
	);
	for (const { name, iv, tag } of envelope.files) {
		const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
		decipher.setAuthTag(Buffer.from(tag, 'base64'));
		const plaintext = Buffer.concat([
			decipher.update(readFileSync(join(output, name + '.enc'))),
			decipher.final()
		]);
		assert.deepEqual(plaintext, readFileSync(files[name]));
	}
});

test('keeps desktop installers private and binds decryption to this run and file', async (context) => {
	const dir = mkdtempSync(join(tmpdir(), 'qc-private-'));
	context.after(() => rmSync(dir, { recursive: true, force: true }));
	const name = 'QuranCaption.Windows.exe',
		raw = join(dir, name),
		key = Buffer.alloc(32, 42).toString('base64');
	writeFileSync(raw, 'private installer');
	await transferDesktop(dir, name, key, 'run-a', false);
	assert.ok(!readFileSync(raw + '.enc').includes('private installer'));
	await assert.rejects(transferDesktop(dir, name, key, 'run-b', true));
	await transferDesktop(dir, name, key, 'run-a', true);
	assert.equal(readFileSync(raw, 'utf8'), 'private installer');
	await assert.rejects(transferDesktop(dir, name, '', 'run-a', false));
});
