/**
 * Limite les détails partagés aux messages techniques du moteur ou de l’API.
 * @param {string} message Erreur reçue du fournisseur.
 * @returns {string} Diagnostic borné, sans réponse JSON complète ni chemins locaux.
 */
export function segmentationDiagnostic(message: string): string {
	const json = message.indexOf('{');
	if (json >= 0) {
		const prefix = message.slice(0, json);
		try {
			const body = JSON.parse(message.slice(json));
			message =
				prefix +
				[body.code, body.message, body.error, body.detail]
					.filter((value) => typeof value === 'string')
					.join(' ');
		} catch {
			message = prefix + '[…]';
		}
	}
	return message
		.replace(
			/(?:https?|file|content):\/\/\S+|(?:[a-z]:[\\/]|\\\\|\/(?:home|Users|tmp|var|private|data|storage)\/)[^\r\n]*/gi,
			'[path]'
		)
		.replace(
			/(?:authorization|bearer|api[-_]?key|token|password|cookie)\b[\s"':=]+[^\r\n]+/gi,
			'[redacted]'
		)
		.replace(/\bhf_[\w-]+|\S+@\S+/gi, '[redacted]')
		.slice(0, 9000);
}
