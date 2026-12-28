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
			// Les erreurs du flux peuvent porter le statut uniquement dans le corps JSON.
			const status =
				/^Cloud alignment failed: $/.test(prefix) && /^[45]\d\d$/.test(body?.status)
					? `Cloud alignment failed (${body.status}): `
					: prefix;
			message =
				status +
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

/**
 * Reconnaît les erreurs du service sans confondre un problème de projet avec une panne cloud.
 * @param {string} message Diagnostic filtré de la segmentation distante.
 * @returns {object | undefined} Motif et éventuel statut HTTP à afficher.
 */
export function cloudSegmentationFailure(message: string) {
	const status =
		Number(
			message.match(
				/^(?:(?:alignment request|Cloud alignment failed|split) \(|HTTP )([45]\d\d)\b/i
			)?.[1]
		) || undefined;
	if (
		status === 429 ||
		/quota exceeded|exceeded .*quota|rate limit|too many requests/i.test(message)
	)
		return { reason: 'quota', status } as const;
	if (status === 401 || status === 403) return { reason: 'auth', status } as const;
	if (status && status >= 500) return { reason: 'service', status } as const;
	if (
		status === 408 ||
		/^(Cloud request failed|Cloud response stream|API stream ended without a result|error sending request)/i.test(
			message
		)
	)
		return { reason: 'network', status } as const;
	if (status || /^Cloud alignment failed/i.test(message))
		return { reason: 'other', status } as const;
}
