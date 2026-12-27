import { defineEnvVars } from '@sveltejs/kit/env';

const optionalPublic = {
	public: true,
	static: true,
	/** @param {string | undefined} value Valeur publique de compilation. @returns {string | undefined} Variable facultative. */
	schema: (value: string | undefined) => value
} as const;

export const variables = defineEnvVars({
	PUBLIC_ANALYTICS_SECONDARY: optionalPublic,
	PUBLIC_POSTHOG_HOST: optionalPublic,
	PUBLIC_POSTHOG_KEY: optionalPublic,
	PUBLIC_STYLE_LIBRARY_API_BASE_URL: optionalPublic
});
