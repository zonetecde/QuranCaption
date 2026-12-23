import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { SubtitleTrack } from '$lib/classes/timeline/tracks';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectHistoryManager as history } from '$lib/services/project/ProjectHistoryManager';

/**
 * Génère des sous-titres synthétiques avec deux éditions et huit mots synchronisés.
 * @param {number} size Nombre de clips.
 * @returns {Project} Projet en mémoire.
 */
function fixture(size: number): Project {
	const track = new SubtitleTrack();
	for (let i = 0; i < size; i++) {
		const words = Array.from({ length: 8 }, (_, j) => ({
			word: 'كلمة',
			location: '1:1:' + (j + 1),
			start: j / 2,
			end: (j + 1) / 2
		}));
		const text = words.map((w) => w.word).join(' ');
		const clip = new SubtitleClip(
			i * 4000,
			i * 4000 + 3999,
			1,
			1,
			0,
			7,
			text,
			words.map(() => 'word'),
			true,
			true,
			{
				en: new VerseTranslation('Synthetic translation used for the measurement ' + i, 'reviewed'),
				fr: new VerseTranslation('Traduction synthétique utilisée pour la mesure ' + i, 'reviewed')
			}
		);
		clip.alignmentMetadata = {
			source: 'local',
			segment: i,
			refFrom: '1:1:1',
			refTo: '1:1:8',
			matchedText: text,
			timeFrom: i * 4,
			timeTo: i * 4 + 4,
			words
		};
		track.clips.push(clip);
	}
	return new Project(
		new ProjectDetail('Benchmark', 'test'),
		new ProjectContent(new Timeline([track]))
	);
}

it.runIf(Reflect.get(globalThis, 'process').env.QC_BENCH === '1')(
	'measures retained history and edit latency',
	async () => {
		initializeClassRegistry();
		setFlagsFromString('--expose_gc');
		const gc = runInNewContext('gc') as () => void;
		setFlagsFromString('--no-expose_gc');
		/** Mesure le tas utilisé après GC. @returns {number} Octets retenus. */
		function heap(): number {
			gc();
			gc();
			return Reflect.get(globalThis, 'process').memoryUsage().heapUsed;
		}
		const previous: WeakRef<ProjectContent>[] = [];
		for (const size of [10, 100, 1000, 4000]) {
			globalState.currentProject = fixture(size);
			const initial = heap();
			const t0 = performance.now();
			history.resetForCurrentProject();
			const setup = performance.now() - t0;
			const baseline = heap();
			const clip = globalState.getSubtitleTrack.clips[0] as SubtitleClip;
			const t = performance.now();
			history.track('text', () => {
				clip.text = 'local';
			});
			const a = performance.now();
			for (let i = 0; i < 10; i++) {
				history.begin('gesture');
				for (let j = 0; j < 20; j++) clip.endTime = 3000 + i * 20 + j;
				history.commit();
			}
			const b = performance.now();
			const retained = heap() - baseline;
			const c = performance.now();
			const undone = history.undo();
			const d = performance.now();
			const redone = history.redo();
			const e = performance.now();
			expect(undone && redone).toBe(true);
			expect(globalState.getSubtitleTrack.clips[0].endTime).toBe(3199);
			console.log({
				size,
				setup,
				setupBytes: baseline - initial,
				local: a - t,
				gestures: b - a,
				undo: d - c,
				redo: e - d,
				retained
			});
			previous.push(new WeakRef(globalState.currentProject.content));
			history.clear();
			globalState.currentProject = null;
		}
		await new Promise((resolve) => setTimeout(resolve, 0));
		heap();
		console.log({
			released: previous.filter((ref) => !ref.deref()).length,
			total: previous.length
		});
	},
	180000
);
