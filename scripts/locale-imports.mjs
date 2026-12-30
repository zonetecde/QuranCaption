import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';

// TypeScript 6 conserve les imports sans extension dans les modules ESM de typesafe-i18n.
registerHooks({
	/**
	 * @param {string} specifier Import demandé par le générateur.
	 * @param {import('node:module').ResolveHookContext} context Module appelant.
	 * @param {Parameters<import('node:module').ResolveHookSync>[2]} next Résolution native.
	 * @returns {import('node:module').ResolveFnOutput} Module résolu.
	 */
	resolve(specifier, context, next) {
		if (context.parentURL?.includes('/typesafe-i18n/temp-output/') && specifier.startsWith('.')) {
			for (const suffix of ['.js', '/index.js']) {
				const url = new URL(specifier + suffix, context.parentURL);
				if (existsSync(url)) return next(url.href, context);
			}
		}
		return next(specifier, context);
	}
});
