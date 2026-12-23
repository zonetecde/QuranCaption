export type RequestOptions = {
	onWarning?: (message: string) => void;
	signal?: AbortSignal;
	onProgress?: (progress: number) => void;
	isCurrent?: () => boolean;
};

export type Provider<Input, Output> = (input: Input, options: RequestOptions) => Promise<Output>;

/**
 * Vérifie l'annulation et la validité de la révision aux frontières asynchrones.
 * @param {RequestOptions} options Contexte de la tâche.
 * @returns {void} Lève AbortError si la tâche ne doit plus progresser.
 */
export function checkRequest(options: RequestOptions): void {
	if (options.signal?.aborted || options.isCurrent?.() === false) {
		const error = new Error('Cancelled');
		error.name = 'AbortError';
		throw error;
	}
}

/**
 * Exécute une requête sans laisser passer le résultat tardif d'un fournisseur non annulable.
 * @param {Provider<Input, Output>} provider Fournisseur choisi par l'appelant.
 * @param {Input} input Données à traiter.
 * @param {RequestOptions} options Contexte de la tâche.
 * @returns {Promise<Output>} Résultat encore valide.
 */
export async function request<Input, Output>(
	provider: Provider<Input, Output>,
	input: Input,
	options: RequestOptions = {}
): Promise<Output> {
	checkRequest(options);
	options.onProgress?.(0);
	const output = await provider(input, options);
	checkRequest(options);
	options.onProgress?.(100);
	return output;
}
