import { isTauri } from '@tauri-apps/api/core';
import type { TranslationFunctions } from '$lib/i18n/i18n-types';
import type { globalState } from '$lib/runes/globalState.svelte';
import { isAndroid, isIOS, isWindows } from '$lib/platform/capabilities';
import type preferences from '$lib/i18n/en/settings/preferences';

export type SettingTab = typeof globalState.uiState.settingsTab;
export type Result = [
	tab: SettingTab,
	label: string,
	target: string,
	keywords?: string,
	id?: string
];

/** @param {TranslationFunctions} ll Langue des libellés. @param {boolean} compact Disposition tactile.
 * @returns {Result[]} Réglages communs aux deux recherches. */
export function settingTargets(ll: TranslationFunctions, compact: boolean): Result[] {
	const t = (
		ll.settings as unknown as {
			preferences: Record<keyof typeof preferences.preferences, () => string>;
		}
	).preferences;
	return [
		['theme', ll.settings.theme(), 'themes', 'dark light blue green sepia neon'],
		['theme', ll.common.language(), 'language', 'language langue'],
		['theme', ll.settings.editorPanelScale(), 'ui-size', 'zoom scale taille'],
		['theme', ll.settings.intensity(), 'intensity'],
		['theme', ll.settings.dimmedModalBackdrop(), 'backdrop', 'blur flou'],
		...(!isAndroid ? [['notifications', ll.settings.notifications(), 'notifications']] : []),
		...(compact
			? [['user-interface', ll.settings.userInterface(), 'density', 'density densité']]
			: []),
		['default-values', ll.settings.showTimelineVideoThumbnails(), 'thumbnail', 'timeline'],
		...(!isIOS ? [['default-values', t.renderer(), 'renderer', 'GPU CPU WARP Vulkan']] : []),
		...(isAndroid
			? [
					[
						'default-values',
						t.previewCompatibility(),
						'preview-compatibility',
						'OpenGL ES Vulkan Mali'
					],
					[
						'telemetry',
						t.deviceStability(),
						'device-stability',
						'Android GPU diagnostics',
						'setting:default-values:device-stability'
					]
				]
			: []),
		['default-values', t.duration(), 'transition', 'transition fade fondu'],
		['default-values', ll.settings.defaultExportFileName(), 'filename', 'variables'],
		['default-values', ll.settings.defaultYouTubeMetadata(), 'youtube'],
		[
			'ai-key',
			t.text() + '  ' + ll.editor.speechToText.provider(),
			'provider',
			'OpenAI Chat Gemini OpenRouter DeepSeek Groq translation traduction'
		],
		['ai-key', ll.settings.aiApiKeyLabel(), 'api-key', 'API'],
		['ai-key', ll.settings.textAiEndpoint(), 'endpoint', 'endpoint URL'],
		['ai-key', ll.settings.modelLabelSpan(), 'model', 'model'],
		['ai-key', ll.export.advancedSettings() + '  ' + ll.settings.reasoningEffort(), 'advanced'],
		['transcript-key', t.audio() + '  Groq', 'groq', 'Speech audio API'],
		['transcript-key', t.audio() + '  ElevenLabs', 'elevenlabs', 'Speech audio API'],
		[
			'local-ai',
			t.localAi() + '  ' + t.localWords(),
			'wordTimingModel',
			'Tilawa QRTT QuranReciteToText timestamps'
		],
		['local-ai', t.localAi() + '  Madd Stretch', 'maddModel', 'Tilawa QRTT QuranReciteToText'],
		['ai-batches', t.queries(), '', 'batch lots'],
		['hugging-face', 'Hugging Face', '', 'GPU segmentation'],
		['quran-foundation', 'Quran.com', '', 'Reflect'],
		['resources', t.quran(), '', 'QPC polices fonts riwayat traductions'],
		...(isWindows ? [['media-dependencies', t.media(), '', 'FFmpeg FFprobe yt-dlp Deno']] : []),
		['support', t.crypto(), 'wallets', 'Bitcoin BTC Ethereum ETH SOL USDT'],
		['support', 'PayPal  Ko-fi', ''],
		['support', 'Discord', 'community'],
		['backup', ll.settings.importBackup(), '', 'JSON'],
		[
			'telemetry',
			ll.export.shareTranslationSplits(),
			'translation-splits',
			'export community communauté',
			'export.shareTranslationSplits'
		],
		...(!isIOS && isTauri()
			? [
					[
						'telemetry',
						isAndroid ? t.androidCrashAuto() : t.crashAuto(),
						'automatic-crashes',
						'crash dump diagnostic ' + (isAndroid ? 'ANR freeze blocage ' : '') + t.crashAttach(),
						'setting:bug:automatic-crashes'
					]
				]
			: []),
		['review', t.review(), '']
	] as Result[];
}
