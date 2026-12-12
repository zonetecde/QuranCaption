import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

const vitestBrowserHeadless =
	Reflect.get(globalThis, 'process')?.env?.VITEST_BROWSER_HEADLESS !== 'false';

export default defineConfig({
	envPrefix: ['VITE_', 'TAURI_ENV_PLATFORM'],
	plugins: [tailwindcss(), sveltekit()],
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
					environment: 'browser',
					browser: {
						enabled: true,
						headless: vitestBrowserHeadless,
						provider: 'playwright',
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
