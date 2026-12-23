import type { CategoryDefinition } from '$lib/classes/styles/definitions/types';
import subtitles from '$lib/classes/styles/definitions/styles';
import globalStyles from '$lib/classes/styles/definitions/globalStyles';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'svelte/compiler';
import ts from 'typescript';

const stores = new Map([
	['LL', ''],
	['touchTimeline', 'editor.touchTimeline'],
	['transitionLabels', 'editor.transitions']
]);

/**
 * Collect script and template expressions, ignoring HTML text, comments and CSS.
 * @param {string} source Svelte component.
 * @returns {string} TypeScript with component bindings visible to the template.
 */
function componentCode(source: string): string {
	source = source.replace(/^\uFEFF/, '');
	const { instance, module, fragment } = parse(source, { modern: true });
	const parts = [module, instance].map((script) =>
		script
			? source.slice(
					source.indexOf('>', script.start) + 1,
					source.lastIndexOf('</script', script.end)
				)
			: ''
	);
	/**
	 * Keep each outer expression once, including snippet arguments and inline callbacks.
	 * @param {unknown} value Svelte AST subtree.
	 * @returns {void}
	 */
	function collect(value: unknown): void {
		if (!value || typeof value !== 'object') return;
		const node = value as { type?: string; start: number; end: number };
		if (node.type === 'ConstTag') {
			parts.push(source.slice(node.start + 2, node.end - 1));
			return;
		}
		if (
			node.type?.endsWith('Expression') ||
			(node.type === 'Identifier' && !('typeAnnotation' in value))
		) {
			parts.push('(' + source.slice(node.start, node.end) + ')');
			return;
		}
		for (const child of Object.values(value)) collect(child);
	}
	collect(fragment);
	return parts.join(';\n');
}

/**
 * Follow dictionary references through local aliases, casts and computed access.
 * @param {string} file Source path.
 * @param {string} source Component or script.
 * @returns {Set<string>} Paths with * for computed segments.
 */
export function translationPaths(file: string, source: string): Set<string> {
	const code = file.endsWith('.svelte') ? componentCode(source) : source;
	const ast = ts.createSourceFile(file + '.ts', code, ts.ScriptTarget.Latest, true);
	const paths = new Set<string>();
	const bindings = new Map<string, string>();
	const imported = new Map(stores);
	const helpers = new Map([
		['batchMessage', 'batch'],
		['reviewMessage', 'batch'],
		['monitorMessage', 'exporterMonitor'],
		['shortcutText', 'settings.shortcutUI'],
		['getStyleUiCopy', 'style'],
		['getFontControlCopy', 'editor'],
		['getStyleName', 'editor.styleName'],
		['getStyleDescription', 'editor.styleDescription']
	]);
	if (file.endsWith('YouTubeUploadModal.svelte')) helpers.set('message', 'exporterMonitor');
	for (const [name, path] of stores) bindings.set('$' + name, path);
	bindings.set('LL', '');
	/** @param {ts.Expression} key Property expression. @returns {string} Literal or wildcard pattern. */
	function segment(key: ts.Expression): string {
		if (ts.isStringLiteralLike(key)) return key.text;
		if (ts.isTemplateExpression(key))
			return key.head.text + key.templateSpans.map((span) => '*' + span.literal.text).join('');
		return '*';
	}
	/** @param {ts.Node} node Syntax subtree. @param {Map<string,string>} scope Visible aliases. @returns {string|undefined} Resolved reference. */
	function visit(node: ts.Node, scope: Map<string, string>): string | undefined {
		if (ts.isBlock(node) || ts.isFunctionLike(node)) scope = new Map(scope);
		if (ts.isFunctionLike(node)) {
			for (const parameter of node.parameters) {
				if (ts.isIdentifier(parameter.name) && parameter.name.text !== 'LL')
					scope.delete(parameter.name.text);
			}
		}
		if (
			ts.isImportDeclaration(node) &&
			node.moduleSpecifier.getText().includes('i18n-svelte') &&
			node.importClause?.name
		) {
			const name = node.importClause.name.text;
			imported.set(name, '');
			scope.set('$' + name, '');
		}
		if (ts.isImportSpecifier(node)) {
			const path = stores.get((node.propertyName ?? node.name).text);
			if (path !== undefined) {
				imported.set(node.name.text, path);
				scope.set('$' + node.name.text, path);
			}
		}
		if (ts.isFunctionDeclaration(node) && node.name && node.body?.statements.length === 1) {
			const statement = node.body.statements[0];
			if (ts.isReturnStatement(statement) && statement.expression) {
				const path = visit(statement.expression, scope);
				if (path !== undefined) bindings.set(node.name.text + '()', path);
				return;
			}
		}
		if (ts.isIdentifier(node)) return scope.get(node.text);
		if (
			ts.isAsExpression(node) ||
			ts.isNonNullExpression(node) ||
			ts.isParenthesizedExpression(node) ||
			ts.isSatisfiesExpression(node)
		)
			return visit(node.expression, scope);
		if (ts.isVariableDeclaration(node) && node.initializer) {
			const path = visit(node.initializer, scope);
			if (ts.isObjectBindingPattern(node.name))
				for (const item of node.name.elements) if (item.initializer) visit(item.initializer, scope);
			if (ts.isIdentifier(node.name)) {
				if (path !== undefined) scope.set(node.name.text, path);
				else scope.delete(node.name.text);
			} else if (path !== undefined && ts.isObjectBindingPattern(node.name)) {
				for (const entry of node.name.elements) {
					const key = [path, (entry.propertyName ?? entry.name).getText()]
						.filter(Boolean)
						.join('.');
					scope.set(entry.name.getText(), key);
					paths.add(key);
				}
			}
			return;
		}
		if (ts.isCallExpression(node)) {
			const fn = node.expression.getText();
			if (fn === 'i18nObject') return '';
			if (bindings.has(fn + '()')) return bindings.get(fn + '()');
			if (node.arguments.length) {
				const arg = node.arguments[0];
				const domain = helpers.get(fn.replace(/^this\./, ''));
				if (domain && ts.isStringLiteralLike(arg)) paths.add(domain + '.' + arg.text);
				if (fn === 'get' && imported.has(arg.getText())) return imported.get(arg.getText());
				if (fn === '$derived') return visit(arg, scope);
				if (fn === 'Reflect.get' && node.arguments[1]) {
					const base = visit(arg, scope);
					if (base !== undefined) {
						const path = [base, segment(node.arguments[1])].filter(Boolean).join('.');
						paths.add(path);
						return path;
					}
				}
			}
		}
		if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
			const base = visit(node.expression, scope);
			if (ts.isElementAccessExpression(node)) visit(node.argumentExpression, scope);
			if (base === undefined) return;
			const path = [
				base,
				ts.isPropertyAccessExpression(node) ? node.name.text : segment(node.argumentExpression)
			]
				.filter(Boolean)
				.join('.');
			paths.add(path);
			return path;
		}
		ts.forEachChild(node, (child) => {
			visit(child, scope);
		});
	}
	visit(ast, bindings);
	return paths;
}

/**
 * Derive group labels only from UI groups, not panel IDs or descriptions.
 * @returns {string[]} Full translation paths.
 */
export function styleGroupKeys(): string[] {
	const categories: CategoryDefinition[] = [...globalStyles, ...subtitles];
	return categories.flatMap((category) =>
		(category.ui?.groups ?? []).map(
			({ id }) => 'style.group' + id.charAt(0).toUpperCase() + id.slice(1)
		)
	);
}

/**
 * Separate direct paths, runtime catalogues and possible dead messages.
 * @param {string[]} keys English message paths.
 * @returns {void}
 */
export function reportUsage(keys: string[]): void {
	const paths = new Set<string>(),
		literals = new Set<string>(),
		styles = new Set<string>(),
		indirect = new Set<string>();
	for (const key of styleGroupKeys()) paths.add(key);
	for (const root of ['src', 'src-tauri/src']) {
		for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
			const path = join(root, file).replaceAll('\\', '/');
			if (!/\.(svelte|ts|js|rs|json)$/.test(path) || /\/i18n\/(?:[^/]+\/|i18n-)/.test(path))
				continue;
			const source = readFileSync(path, 'utf8');

			for (const [, name] of source.matchAll(
				/\b(?:copy|labels|messages|translations|[A-Za-z]+Copy)\.(\w+)\s*\(/g
			))
				indirect.add(name);
			for (const [, value] of source.matchAll(/['"]([\w.-]+)['"]/g)) {
				literals.add(value);
				if (path.includes('/classes/styles/definitions/') || path.endsWith('/textProperties.ts')) {
					styles.add(value);
				}
			}
			if (/\.(svelte|ts|js)$/.test(path) && /i18n|LL|batchMessage|shortcutText/.test(source)) {
				for (const key of translationPaths(path, source)) paths.add(key);
			}
		}
	}
	const dynamic = [...paths]
		.filter((path) => path.includes('*'))
		.map(
			(path) =>
				new RegExp('^' + path.replace(/[.+?^$(){}|[\]\\]/g, '\\$&').replaceAll('*', '[^.]+') + '$')
		);
	const uncertain: string[] = [],
		unused: string[] = [];
	for (const key of keys) {
		if (paths.has(key)) continue;
		const id = key.split('.').at(-1)!;
		if (/^editor\.style(Name|Description)\./.test(key)) {
			if (styles.has(id) || styles.has(id.replace('speaker-', 'reciter-'))) continue;
		}
		if (
			literals.has(key) ||
			indirect.has(id) ||
			dynamic.some((pattern) => pattern.test(key)) ||
			(literals.has(id) && key.split('.').length > 2)
		)
			uncertain.push(key);
		else unused.push(key);
	}
	console.info(
		'No reference (' +
			unused.length +
			')\n' +
			unused.join('\n') +
			'\nIndirect or dynamic (' +
			uncertain.length +
			')\n' +
			uncertain.join('\n')
	);
}
