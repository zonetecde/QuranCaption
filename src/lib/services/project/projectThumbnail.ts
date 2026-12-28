import { prepareCalligraphy } from '$lib/render/calligraphy';
import { installResource } from '$lib/services/translations/translationCatalog.svelte';
import { invoke } from '@tauri-apps/api/core';
import { readTextFile, exists, remove } from '@tauri-apps/plugin-fs';
import { v4Path } from '$lib/platform/appData';
import { atomicWrite } from '$lib/platform/atomicWrite';
import type { Project } from '$lib/classes/project/Project';
import { ClipWithTranslation } from '$lib/classes/timeline/clips/Clip.svelte';
import { upperBound } from '$lib/core/keyframes';
import { playbackFps } from '$lib/core/time';
import { nativeMedia, resolveVisualizer } from '$lib/render/nativeProject';
import { nativeCaptions, resolveWordGuides } from '$lib/render/nativeCaptions';
import { globalState } from '$lib/runes/globalState.svelte';

type Thumbnail = { key: string; jpeg?: string; peaks?: number[] };
let rendering = Promise.resolve();
// Les sessions qui préparent une première image ont priorité sur les vignettes hors écran.
export const loadingPreviews = new Set<object>();
const pending = new Map<number, AbortController>();
const publishing = new Map<number, Promise<void>>();
export const thumbnailChanges = new EventTarget();

/** Lit uniquement le petit aperçu privé du projet.
 * @param {number} id Identifiant du projet.
 * @returns {Promise<Thumbnail | undefined>} Aperçu disponible localement. */
export async function readThumbnail(id: number): Promise<Thumbnail | undefined> {
	try {
		const path = await v4Path('projects', id + '.preview');
		if (!(await exists(path))) return;
		const preview: Thumbnail = JSON.parse(await readTextFile(path));
		if (preview.jpeg && !preview.jpeg.startsWith('data:image/jpeg;base64,')) return;
		if (preview.peaks && (!Array.isArray(preview.peaks) || preview.peaks.length !== 96)) return;
		return preview;
	} catch {
		return undefined;
	}
}

/** Annule le travail en cours avant de supprimer la miniature.
 * @param {number} id Projet supprimé.
 * @returns {Promise<void>} Fin du nettoyage. */
export async function deleteThumbnail(id: number): Promise<void> {
	pending.get(id)?.abort();
	pending.delete(id);
	await publishing.get(id)?.catch(() => {});
	const path = await v4Path('projects', id + '.preview');
	if (await exists(path)) await remove(path);
}

/** Publie l'aperçu complet, dans l'ordre des demandes encore valides.
 * @param {number} id Identifiant du projet.
 * @param {Thumbnail} preview Image ou échantillons audio.
 * @param {AbortSignal} signal Annulation si le montage a changé.
 * @returns {Promise<void>} Fin du remplacement atomique. */
async function publish(id: number, preview: Thumbnail, signal: AbortSignal) {
	const path = await v4Path('projects', id + '.preview');
	await publishing.get(id)?.catch(() => {});
	if (signal.aborted) return;
	const write = atomicWrite(path, JSON.stringify(preview));
	publishing.set(id, write);
	try {
		await write;
		thumbnailChanges.dispatchEvent(new Event(String(id)));
	} finally {
		if (publishing.get(id) === write) publishing.delete(id);
	}
}

/** Compose une image du montage, de préférence sur un sous-titre visible.
 * @param {Project} project Montage préparé par l'éditeur.
 * @param {AbortSignal} signal Annulation d'une ancienne révision.
 * @param {boolean} [migrating] Complète les aperçus manquants sans remplacer les images existantes.
 * @returns {Promise<void>} Publication éventuelle d'un aperçu inédit. */
async function refresh(project: Project, signal: AbortSignal, migrating = false) {
	const { id } = project.detail;
	const previous = await readThumbnail(id);
	if (signal.aborted || (migrating && previous?.jpeg)) return;
	const fps = playbackFps(project.projectEditorState.export.fps);
	const media = nativeMedia(project, fps);
	if (migrating) {
		// Une piste manquante ne doit pas masquer les autres images ou la forme d’onde.
		const missing = new Set<string>();
		for (const asset of project.content.assets) {
			const path = asset.filePath;
			if (asset.exists || (await exists(path).catch(() => false))) continue;
			// Les anciens projets Minbar conservent parfois le nom du dossier précédent.
			const alternate = path.replace(
				/([\\/])com\.minbarstudio([\\/]assets[\\/])/i,
				'$1com.minbarcaption$2'
			);
			if (alternate !== path && (await exists(alternate).catch(() => false))) {
				for (const clip of [...media.videos, ...media.audios])
					if (clip.path === path) clip.path = alternate;
			} else missing.add(path);
		}
		media.videos = media.videos.filter((v) => !missing.has(v.path));
		media.audios = media.audios.filter((a) => !missing.has(a.path));
	}
	const visible = media.videos.filter((v) => v.appearance.settings?.opacity !== 0);
	// Un logo ou une image fixe peut couvrir toute la durée du montage.
	const videos = visible.filter((v) => !v.image);
	const shots = videos.length ? videos : visible;
	const middle = (media.duration * 1000) / 2;
	const incoming = new Map(media.transitions.map((t) => [t.incomingId, t.endMs]));
	const outgoing = new Map(media.transitions.map((t) => [t.outgoingId, t.startMs]));
	const windows = shots
		.map(({ id, start, end, appearance }) => ({
			start: Math.max(start * 1000 + appearance.fadeIn, incoming.get(id) ?? 0),
			end: Math.min(end * 1000 - appearance.fadeOut, outgoing.get(id) ?? Infinity)
		}))
		.filter((w) => w.end > w.start)
		.sort((a, b) => a.start - b.start);
	// Sans plan vidéo, les sous-titres et le fond du projet restent visibles sur toute la durée.
	if (!shots.length) windows.push({ start: 0, end: media.duration * 1000 });
	const longest = shots.length
		? shots.reduce((a, b) => (a.end - a.start >= b.end - b.start ? a : b))
		: { start: 0, end: media.duration, appearance: { fadeIn: 0, fadeOut: 0 } };
	const duration = (longest.end - longest.start) * 1000;
	const startMs = longest.start * 1000 + Math.min(duration * 0.45, longest.appearance.fadeIn);
	const endMs = longest.end * 1000 - Math.min(duration * 0.45, longest.appearance.fadeOut);
	let timeMs = (startMs + endMs) / 2;
	let distance = Infinity;
	const subtitles = project.content.timeline.getSubtitleTrack();
	const styles = project.content.videoStyle.getStylesOfTarget('arabic');
	const clips = subtitles.hidden
		? []
		: subtitles.clips
				.filter((clip) => clip instanceof ClipWithTranslation && clip.text.trim())
				.sort((a, b) => a.startTime - b.startTime);
	// Croise les plages visibles avec les sous-titres, sans parcourir toute la piste à chaque plan.
	let first = 0;
	let opacity = 0;
	for (const { start, end } of windows) {
		while (first < clips.length && clips[first].endTime <= start) first++;
		for (let i = first; i < clips.length && clips[i].startTime < end; i++) {
			const clip = clips[i];
			const from = Math.max(start, clip.startTime);
			const to = Math.min(end, clip.endTime);
			if (from >= to) continue;
			// Un fondu manuel peut aussi traverser le milieu du sous-titre.
			const keys = styles.getEffectiveKeyframes('opacity', clip.id);
			const times = [(from + to) / 2];
			for (let k = upperBound(keys, from); k < keys.length && keys[k].time < to; k++)
				times.push(keys[k].time);
			for (const time of times) {
				const gap = Math.abs(time - middle);
				if (opacity === 1 && gap >= distance) continue;
				if (!styles.getEffectiveVisibilityOpacity('show-subtitles', clip.id, time)) continue;
				const alpha = Number(styles.getEffectiveValue('opacity', clip.id, time));
				if (!alpha || alpha < opacity || (alpha === opacity && gap >= distance)) continue;
				if (media.transitions.some((t) => t.startMs <= time && time < t.endMs)) continue;
				timeMs = time;
				distance = gap;
				opacity = alpha;
			}
		}
	}
	const [caption] = nativeCaptions(project, fps, [timeMs, timeMs + 0.001]);
	if (!caption || (!shots.length && !caption.rows.length)) return;
	if (prepareCalligraphy([caption], [{ start: timeMs, end: timeMs + 0.001 }]))
		await installResource('calligraphy');
	await resolveWordGuides([caption]);
	// Fige le texte à sa taille et à son opacité de repos, même si les deux fondus se chevauchent.
	for (const row of caption.rows) {
		if (!row.subtitle) continue;
		delete row.styles['animation-0'];
		delete row.styles['animation-1'];
	}
	const scale = Math.min(1, 480 / Math.max(...caption.output));
	caption.output = caption.output.map((value) => Math.max(1, Math.round(value * scale)));
	await resolveVisualizer(media);
	media.audios = [];
	media.videos = media.videos.filter((v) => v.start * 1000 <= timeMs && v.end * 1000 > timeMs);
	media.transitions = media.transitions.filter((t) => t.startMs <= timeMs && t.endMs > timeMs);
	const scene = { media, caption, timeMs };
	const digest = await crypto.subtle.digest(
		'SHA-256',
		new TextEncoder().encode(JSON.stringify(scene))
	);
	const key = btoa(String.fromCharCode(...new Uint8Array(digest)));
	if (signal.aborted || previous?.key === key) return;
	const bytes = await invoke<ArrayBuffer>('render_preset_preview', scene);
	if (signal.aborted || !bytes.byteLength) return;
	const jpeg = await new Promise<string>((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result));
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(new Blob([bytes], { type: 'image/jpeg' }));
	});
	await publish(id, { key, jpeg }, signal);
}

/**
 * Compose une miniature manquante dans la file GPU.
 * @param {Project} project Projet déjà publié.
 * @returns {Promise<void>} Fin de la tentative, même si le média est illisible.
 */
export function migrationThumbnail(project: Project): Promise<void> {
	rendering = rendering
		.then(() => refresh(project, new AbortController().signal, true))
		.catch(console.warn);
	return rendering;
}

/** Regroupe les révisions d'une session et diffère la composition pendant la lecture et l'export.
 * @param {Project} project Projet ouvert ou importé.
 * @param {boolean} leaving L'éditeur vient d'être fermé.
 * @returns {void} */
export function scheduleThumbnail(project: Project, leaving = false): void {
	const { id } = project.detail;
	pending.get(id)?.abort();
	const request = new AbortController();
	pending.set(id, request);
	const { signal } = request;
	/** Attend une pause sans retenir la sauvegarde.
	 * @returns {void} */
	function run() {
		// Une seule composition GPU à la fois, même après un import multiple.
		rendering = rendering.then(async () => {
			if (signal.aborted) return;
			if (
				loadingPreviews.size ||
				globalState.currentProject?.projectEditorState.videoPreview.isPlaying ||
				globalState.exportations.some((job) => job.isOnGoing())
			) {
				timer = setTimeout(run, 2000);
				return;
			}
			try {
				await refresh(project, signal);
			} catch (error) {
				if (!signal.aborted) console.warn(error);
			} finally {
				if (pending.get(id) === request) pending.delete(id);
			}
		});
	}
	let timer = setTimeout(run, leaving ? 0 : 1800);
	signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
}
