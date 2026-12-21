// Start the Windows dev build with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9421.
import { chromium } from 'playwright';
import { writeFile, mkdir } from 'node:fs/promises';
const browser = await chromium.connectOverCDP('http://127.0.0.1:' + (process.argv[2] || 9421));
try {
	const page = browser
		.contexts()[0]
		.pages()
		.find((p) => p.url().startsWith('http://localhost:5173/'));
	const images = await page.evaluate(async () => {
		const { effectGroups } = await import('/src/lib/editor/styles/styleEffects.ts');
		const { renderThumbnail } = await import(
			'/src/lib/components/projectEditor/tabs/styleEditor/effectThumbnail.ts?generate=' + Date.now()
		);
		const images = {};
		for (const group of effectGroups)
			for (const preset of group.presets) {
				images[preset.name] = await renderThumbnail(preset.values);
				images[preset.name + '-ar'] = await renderThumbnail(preset.values, undefined, true);
			}
		return images;
	});
	await mkdir('static/styles/effects', { recursive: true });
	for (const [name, url] of Object.entries(images))
		await writeFile(
			'static/styles/effects/' + name + '.jpg',
			Buffer.from(url.split(',')[1], 'base64')
		);
	console.log(Object.keys(images).length);
} finally {
	await browser.close();
}
