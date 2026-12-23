// Seule la file courante peut déclencher une invitation après export.
export const promptSession = $state({
	groups: 0,
	reflectionSeen: false,
	queueReflected: false,
	success: false,
	failed: false,
	testimonialSeen: false
});

/** Commence une file uniquement lorsque la précédente est terminée.
 * @param {boolean} active Présence de rendus en cours.
 * @returns {void}
 */
export function beginQueue(active: boolean) {
	if (!active && !promptSession.groups)
		Object.assign(promptSession, { queueReflected: false, success: false, failed: false });
}
