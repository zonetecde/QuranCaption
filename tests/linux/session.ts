import { invoke } from '@tauri-apps/api/core';
import { TrackType } from '$lib/classes/enums';
import { openProject } from '$lib/editor/session/openProject';
import Settings from '$lib/classes/settings/Settings.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectService } from '$lib/services/project/ProjectService';

/**
 * Écrit puis relit les projets et préférences au lancement suivant de l'application de test.
 * @param {string} dir Répertoire isolé du runner.
 * @param {boolean} reopen Deuxième démarrage du binaire.
 * @returns {Promise<void>} Rejet si un média ou un réglage a été perdu.
 */
export async function session(dir: string, reopen: boolean): Promise<void> {
	const tools = await invoke<{ name: string; resolved_path?: string; version_output?: string }[]>(
		'diagnose_media_binaries',
		{ requiredOnly: true }
	);
	for (const name of ['ffmpeg', 'ffprobe']) {
		const tool = tools.find((entry) => entry.name === name);
		if (
			!tool?.resolved_path?.endsWith('/binaries/' + name) ||
			!tool.version_output?.startsWith(name + ' version ')
		)
			throw Error('Bundled ' + JSON.stringify(tool));
	}
	await Settings.load();
	const ui = globalState.settings!.persistentUiState;
	const path = dir + '/fond.mp4';
	if (reopen) {
		if (ui.projectCardView !== 'list') throw Error('settings.json');
		await ProjectService.loadUserProjectsDetails();
	} else {
		ui.projectCardView = 'list';
		await Settings.save();
	}
	for (const kind of ['recitation', 'speech'] as const) {
		const name = 'Récitation — ' + kind;
		if (!reopen) {
			const project = await ProjectService.createEmptyProject({ kind, name: 'Initial' });
			project.detail.name = name;
			const video = project.content.addAssetHeadless(path);
			if (!video) throw Error('MP4');
			await video.ensureDurationLoaded();
			if (video.duration.ms < 2900) throw Error('FFprobe');
			project.content.timeline.getMediaTrack(TrackType.Video).addAssetHeadless(video);
			await ProjectService.saveAndIndex(project);
		}
		const detail = globalState.userProjectsDetails.find((p) => p.name === name);
		if (!detail) throw Error('Index ' + kind);
		const saved = await ProjectService.load(detail.id);
		if (
			saved.kind !== kind ||
			saved.detail.name !== name ||
			saved.content.assets[0]?.filePath !== path ||
			saved.content.timeline.getMediaTrack(TrackType.Video).clips.length !== 1
		)
			throw Error('Project JSON ' + kind);
		if (reopen && kind === 'recitation') {
			if (!(await openProject(detail.id))) throw Error('Open editor');
			await checkEditor();
		}
	}
}

/** Attend le premier pixel bleu dans l’aperçu visible de l’éditeur. @returns {Promise<void>} */
async function checkEditor(): Promise<void> {
	for (let i = 0; i < 300; i++) {
		document
			.querySelector<HTMLButtonElement>(
				'section[aria-labelledby="welcome-title"] > button:not(:disabled)'
			)
			?.click();
		const canvas = document.querySelector<HTMLCanvasElement>('#preview > canvas');
		if (canvas && canvas.getBoundingClientRect().width > 0) {
			const pixel = canvas
				.getContext('2d')
				?.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
			if (pixel && pixel[2] > 160 && pixel[0] < 90 && pixel[1] < 90) return;
		}
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw Error('Editor preview ' + document.body.innerText.slice(0, 350));
}
