import { materializeSelectedFile } from '$lib/platform/files';
import { documentDir, join } from '@tauri-apps/api/path';
import { invoke } from '@tauri-apps/api/core';
import { nativeMedia } from '$lib/render/nativeProject';
import { IOSPlayer } from '$lib/platform/ios/player';
import ExportQueue from '$lib/services/export/ExportQueue';
import ExportService from '$lib/services/export/ExportService';
import { ExportState } from '$lib/classes/export/Exportation.svelte';
import { Utilities } from '$lib/core/Utilities';
import { openProject } from '$lib/editor/session/openProject';
import { ProjectEditorTabs, TrackType } from '$lib/classes/enums';
import { exists, writeTextFile } from '@tauri-apps/plugin-fs';
import Settings from '$lib/classes/settings/Settings.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { v4Path } from '$lib/platform/appData';
import { ProjectService } from '$lib/services/project/ProjectService';
import { AssetClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import { Edition } from '$lib/classes/translations/Edition';
import { nativeCaptions } from '$lib/render/nativeCaptions';

/** Vérifie la persistance dans le conteneur du simulateur après un vrai redémarrage.
 * @param {() => void} showEditor Monte la page uniquement après la vérification du premier lancement.
 * @returns {Promise<void>} Résultat lu par simctl.
 */
export async function checkSession(showEditor: () => void): Promise<void> {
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
					const source = await join(await documentDir(), 'fixture.mp4');
					const path = await materializeSelectedFile(source, project.detail.id);
					const thumbnails = await invoke<unknown[]>('get_video_timeline_thumbnails', {
						filePath: path,
						timestampsMs: [500],
						width: 160,
						height: 90
					});
					if (thumbnails.length !== 1) throw Error('Timeline thumbnail missing');
					const duration = await invoke<number>('get_duration', { filePath: path });
					if (Math.abs(duration - 3000) > 60) throw Error('AVFoundation duration ' + duration);
					const asset = project.content.addAssetHeadless(path)!;
					timeline.getTrack(TrackType.Video).clips = [new AssetClip(0, 3000, asset.id)];
					const audioPath = await materializeSelectedFile(
						await join(await documentDir(), 'voice.m4a'),
						project.detail.id
					);
					const peaks = await invoke<number[]>('get_audio_waveform', { filePath: audioPath });
					if (!peaks.some((v) => v > 0.02)) throw Error('Empty audio waveform');
					const voice = project.content.addAssetHeadless(audioPath)!;
					timeline.getTrack(TrackType.Audio).clips = [new AssetClip(0, 3000, voice.id)];
					const edition = new Edition('fr', 'fr', 'Test', 'French', 'ltr', '', '', '', '');
					projectTranslation.addedTranslationEditions.push(edition);
					await videoStyle.addStylesForEdition(edition);
					const clip = new SubtitleClip(
						0,
						3000,
						4,
						25,
						16,
						18,
						'وَٱللَّهُ أَعْلَمُ بِإِيمَـٰنِكُم ۚ',
						['And Allah', 'knows best', 'your faith'],
						false,
						false
					);
					clip.translations.fr = new VerseTranslation(
						'Allah connaît mieux votre foi.',
						'to review'
					);
					timeline.getSubtitleTrack().clips = [clip];
					for (const [id, y] of [
						['arabic', -110],
						['fr', 100]
					] as const) {
						const style = videoStyle.getStylesOfTarget(id);
						style.setStyle('font-size', id === 'arabic' ? 100 : 68);
						style.setStyle('vertical-position', y);
						style.setStyle('text-color', '#ffffff');
					}
					videoStyle
						.getStylesOfTarget('arabic')
						.setStyle('animation-0', JSON.stringify({ variant: 0, duration: 800 }));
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
				if (
					!rows.some(
						(r) =>
							r.id === 'fr' &&
							r.runs
								.map((run) => run.text)
								.join('')
								.includes('Allah connaît mieux votre foi.')
					)
				)
					throw Error(
						'French translation missing: ' + JSON.stringify(rows.find((r) => r.id === 'fr')?.runs)
					);
				checks.push('arabic', 'translation', 'animation');
				if (!reopen) continue;
				const media = nativeMedia(project, 24);
				if (!media.videos.length || !media.audios.length) throw Error('Missing media track');
				const errors: string[] = [];
				const player = new IOSPlayer();
				try {
					await player.send('view', { view: { rect: [0, 0, 640, 360] }, viewRevision: 1 });
					const start = await player.send('load', { media, captions, revision: 1, time: 0 });
					const ready = await player.send('seek', { time: 1 });
					const arabic = ready.geometry?.layers.find((l) => l.id === 'arabic');
					if (
						start.geometry?.layers.find((l) => l.id === 'arabic')?.opacity !== 0 ||
						arabic?.opacity !== 1 ||
						!ready.geometry?.layers.some((l) => l.id === 'fr')
					)
						throw Error('Unexpected preview geometry');
					await player.send('play');
					await new Promise((resolve) => setTimeout(resolve, 350));
					const playing = await player.send('status');
					if (!playing.playing || playing.time < 1.2) throw Error('Playback stopped');
					await player.send('pause-at', { time: 1.5 });
					checks.push('preview', 'seek', 'play', 'pause');
				} catch (error) {
					errors.push(String(error));
				} finally {
					player.dispose();
				}
				if (!(await openProject(Promise.resolve(project)))) throw Error('Cannot open editor');
				showEditor();
				project.projectEditorState.timeline.cursorPosition = 1500;
				project.projectEditorState.subtitlesEditor.selectedSurah = 4;
				project.projectEditorState.subtitlesEditor.selectedVerse = 25;
				await new Promise(requestAnimationFrame);
				for (const [tab, screen, index] of [
					[ProjectEditorTabs.VideoEditor, 'video', 0],
					[ProjectEditorTabs.SubtitlesEditor, 'subtitles', 1],
					[ProjectEditorTabs.Translations, 'translations', 2],
					[ProjectEditorTabs.Animations, 'animations', 4]
				] as const) {
					const nav = document.querySelectorAll<HTMLButtonElement>(
						'main nav[data-tauri-drag-region] button'
					);
					if (!nav[index]) throw Error('Missing bottom navigation');
					nav[index].click();
					await new Promise((resolve) => setTimeout(resolve, 1500));
					if (project.projectEditorState.currentTab !== tab)
						errors.push('Navigation failed: ' + screen);
					if (screen === 'subtitles' && !document.querySelector('.desk .panel-center'))
						errors.push('Missing subtitles workspace');
					if (
						screen === 'translations' &&
						!document.querySelector('#translations-workspace [data-translation-clip-id]')
					)
						errors.push('Missing translation row');
					if (screen === 'video' || screen === 'subtitles') {
						const lanes = document.querySelectorAll<HTMLElement>('.lane[data-lane]');
						if (!lanes.length) errors.push('Timeline missing: ' + screen);
						for (const lane of lanes) {
							const header = lane.querySelector('.track-left-part')?.getBoundingClientRect();
							const row = lane.getBoundingClientRect();
							if (
								!header ||
								Math.abs(header.top - row.top) > 1 ||
								Math.abs(header.bottom - row.bottom) > 1
							)
								errors.push(
									screen + ' ' + lane.dataset.kind + ': ' + header?.height + ' / ' + row.height
								);
						}
					}
					if (screen === 'video') {
						// Le décodage et le chargement des polices peuvent finir après le montage du panneau.
						const deadline = performance.now() + 15000;
						let painted = false;
						while (!painted && performance.now() < deadline) {
							await new Promise((resolve) => setTimeout(resolve, 200));
							const canvas = document.querySelector<HTMLCanvasElement>('#preview canvas');
							if (!canvas?.width || !canvas.height || !canvas.getBoundingClientRect().width)
								continue;
							const frame = canvas
								.getContext('2d')!
								.getImageData(0, 0, canvas.width, canvas.height);
							painted =
								frame.data.some((value, i) => i % 4 === 0 && value > 145) &&
								frame.data.some((value, i) => i % 4 === 2 && value > 55 && frame.data[i - 2] < 60);
						}
						if (!painted) errors.push('Blank editor preview');
					}
					await writeTextFile(await v4Path('ios-' + screen + '.ready'), tab);
					// Laisser simctl capturer le panneau avant la navigation suivante.
					const captured = await join(await documentDir(), screen + '.captured');
					while (!(await exists(captured)))
						await new Promise((resolve) => setTimeout(resolve, 250));
				}
				checks.push('editor');
				const shell = document.querySelector<HTMLElement>('[data-display]')!;
				const nav = shell
					.querySelector('main nav[data-tauri-drag-region]')!
					.getBoundingClientRect();
				const rect = shell.getBoundingClientRect();
				const bottom =
					((nav.bottom + parseFloat(getComputedStyle(shell).paddingBottom)) * innerWidth) /
					rect.width;
				if (Math.abs(bottom - window.screen.height) > 2)
					errors.push('Bottom navigation misplaced: ' + bottom);
				await writeTextFile(
					await v4Path('ios-checks.json'),
					JSON.stringify({
						checks,
						errors,
						rect,
						nav,
						innerWidth,
						innerHeight,
						screenHeight: window.screen.height,
						padding: getComputedStyle(shell).padding
					})
				);
				const revision = project.clone();
				revision.detail.id = Utilities.randomId();
				Object.assign(revision.projectEditorState.export, {
					fps: 24,
					outputSize: 360,
					videoStartTime: 0,
					videoEndTime: 3000
				});
				await ExportQueue.enqueue(revision, {
					finalFilePath: await join(await ExportService.getExportFolder(), 'result.mp4'),
					sourceProjectId: project.detail.id
				});
				const job = ExportService.findExportById(revision.detail.id);
				if (job?.currentState !== ExportState.Exported)
					throw Error(job?.errorLog || 'Queue did not complete');
				checks.push('MP4');
				if (errors.length) throw Error(errors.join(', '));
			}
		}
		await writeTextFile(reopen ? await v4Path('ios-reopened.json') : saved, JSON.stringify(checks));
	} catch (error) {
		await writeTextFile(
			await v4Path('ios-failure.txt'),
			String(error) + '\n' + (error as Error).stack
		);
	}
}
