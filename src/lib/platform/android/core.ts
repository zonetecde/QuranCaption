import {
	invoke as nativeInvoke,
	type InvokeArgs,
	type InvokeOptions
} from '../../../../node_modules/@tauri-apps/api/core.js';
export * from '../../../../node_modules/@tauri-apps/api/core.js';

const embedded = typeof window !== 'undefined' && window.parent !== window;
const pending = new Map<
	number,
	{ resolve: (value: unknown) => void; reject: (error: Error) => void }
>();
let sequence = 0;

if (embedded) {
	window.addEventListener('message', ({ source, origin, data }) => {
		if (source !== window.parent || origin !== location.origin || data?.type !== 'export-result')
			return;
		const request = pending.get(data.id);
		if (!request) return;
		pending.delete(data.id);
		if (data.error !== undefined) request.reject(new Error(data.error));
		else request.resolve(data.result);
	});
}

/**
 * Relaie les appels du coordinateur isolé vers la WebView Android qui possède le canal Tauri.
 * @param {string} command Commande native.
 * @param {InvokeArgs} [args] Paramètres sérialisables.
 * @param {InvokeOptions} [options] Options IPC.
 * @returns {Promise<T>} Réponse native.
 */
export function invoke<T>(command: string, args?: InvokeArgs, options?: InvokeOptions): Promise<T> {
	if (!embedded) return nativeInvoke<T>(command, args, options);
	// Un Channel Tauri ne peut pas traverser postMessage. Le parent gère le transfert.
	if (command === 'resource_install') {
		const { id, force } = args as { id: string; force: boolean };
		args = { id, force };
	}
	const id = ++sequence;
	return new Promise<T>((resolve, reject) => {
		window.parent.postMessage(
			{ type: 'export-invoke', id, command, args, options },
			location.origin
		);
		pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
	});
}
