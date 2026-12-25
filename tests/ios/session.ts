import { exists, writeTextFile } from '@tauri-apps/plugin-fs';
import Settings from '$lib/classes/settings/Settings.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { v4Path } from '$lib/platform/appData';
import { ProjectService } from '$lib/services/project/ProjectService';
import { PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { PredefinedSubtitleTranslation } from '$lib/classes/translations/Translation.svelte';
import { Edition } from '$lib/classes/translations/Edition';
import { nativeCaptions } from '$lib/render/nativeCaptions';

/** Vérifie la persistance dans le conteneur du simulateur après un vrai redémarrage.
 * @returns {Promise<void>} Résultat lu par simctl.
 */
export async function checkSession(): Promise<void> {
	const saved = await v4Path('ios-saved.json');
	const checks: string[] = [];
	try {
		const ui = globalState.settings!.persistentUiState;
		const reopen = await exists(saved);
		if (reopen) {
			if (ui.projectCardView !== 'list') throw Error('settings.json');
			await ProjectService.loadUserProjectsDetails();
		} else {
			ui.projectCardView = 'list';
			await Settings.save();
		}
		checks.push('settings');
		for (const kind of ['speech', 'recitation'] as const) {
			const name = 'iPhone ' + kind;
			if (!reopen) {
				const project = await ProjectService.createEmptyProject({ kind, name });
				if (kind === 'recitation') {
					const { videoStyle, timeline, projectTranslation } = project.content;
					const edition = new Edition('fr', 'fr', 'Test', 'French', 'ltr', '', '', '', '');
					projectTranslation.addedTranslationEditions.push(edition);
					await videoStyle.addStylesForEdition(edition);
					const clip = new PredefinedSubtitleClip(0, 3000, 'Other', 'الْحَمْدُ لِلَّهِ');
					clip.translations.fr = new PredefinedSubtitleTranslation('Louange à Allah');
					timeline.getSubtitleTrack().clips = [clip];
					videoStyle.getStylesOfTarget('arabic').setStyle('animation-0', JSON.stringify({ variant: 0, duration: 800 }));
				}
				await ProjectService.saveAndIndex(project);
			}
			const detail = globalState.userProjectsDetails.find((p) => p.name === name);
			if (!detail) throw Error('Missing ' + name);
			const project = await ProjectService.load(detail.id);
			if (project.kind !== kind || project.detail.name !== name) throw Error(name);
			checks.push(kind);
			if (kind === 'recitation') {
				const captions = nativeCaptions(project, 24);
				const rows = captions.flatMap((c) => c.rows);
				if (!rows.some((r) => r.id === 'arabic' && r.runs.length && r.styles['animation-0']))
					throw Error('Arabic caption or animation missing');
				if (!rows.some((r) => r.id === 'fr' && r.runs.map((run) => run.text).join(' ').includes('Louange')))
					throw Error('French translation missing');
				checks.push('arabic', 'translation', 'animation');
			}
		}
		await writeTextFile(reopen ? await v4Path('ios-reopened.json') : saved, JSON.stringify(checks));
	} catch (error) {
		await writeTextFile(await v4Path('ios-failure.txt'), String(error) + '\n' + (error as Error).stack);
	}
}
