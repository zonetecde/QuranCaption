import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import svelteConfig from './svelte.options.js';

const vitestBrowserHeadless =
	Reflect.get(globalThis, 'process')?.env?.VITEST_BROWSER_HEADLESS !== 'false';

const platform = Reflect.get(globalThis, 'process')?.env?.TAURI_ENV_PLATFORM;
const android = platform === 'android';
const windows = platform === 'windows';

export default defineConfig({
	// Android résout les modules Tauri autrement. Ne pas partager les dépendances précompilées.
	cacheDir: windows ? 'node_modules/.vite-windows' : undefined,
	resolve: {
		alias: android
			? {
					'@tauri-apps/api/core': decodeURIComponent(
						new URL('./src/lib/platform/android/core.ts', import.meta.url).pathname
					).replace(/^\/([A-Za-z]:\/)/, '$1'),
					'@tauri-apps/api/path': decodeURIComponent(
						new URL('./src/lib/platform/android/path.ts', import.meta.url).pathname
					).replace(/^\/([A-Za-z]:\/)/, '$1')
				}
			: {}
	},
	envPrefix: ['VITE_', 'TAURI_ENV_PLATFORM'],
	plugins: [tailwindcss(), sveltekit(svelteConfig)],
	// Sur ordinateur, garder les règles lg de Tailwind et des composants en accord avec Display.
	css:
		platform && !android && platform !== 'ios'
			? {
					postcss: {
						plugins: [
							{
								postcssPlugin: 'desktop-layout',
								AtRule: {
									/** @param {import('postcss').AtRule} rule Requête de largeur. @returns {void} */
									media(rule) {
										if (/\b64rem\b/.test(rule.params) && rule.params.includes('width'))
											rule.params = rule.params.replace(/\b64rem\b/g, '0rem');
									}
								}
							}
						]
					}
				}
			: undefined,
	server: {
		watch: {
			ignored: ['**/src-tauri/target/**']
		}
	},
	test: {
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'client',
					browser: {
						enabled: true,
						headless: vitestBrowserHeadless,
						provider: playwright(),
						instances: [{ browser: 'chromium' }]
					},
					include: ['tests/client/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**'],
					setupFiles: ['./vitest-setup-client.ts']
				}
			},
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['tests/server/**/*.{test,spec}.{js,ts}'],
					exclude: ['tests/client/**/*.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
