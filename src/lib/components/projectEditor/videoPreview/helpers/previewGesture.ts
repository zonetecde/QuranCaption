import type { Project } from '$lib/classes/project/Project';
import type { Style, StyleName } from '$lib/classes/styles';
import { TrackType } from '$lib/classes/enums';
import { CustomClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { getProjectSession, projectChanged } from '$lib/editor/session/projectSession';
import { applyStyleMutation } from '$lib/services/styles/StyleMutationService';
import { localDelta, type PreviewFrame, type ResizeDirection } from './previewGeometry';

export type Guides = { x?: number; y?: number };

/** Prépare les styles et les bornes du geste au temps de la trame saisie.
 * @param {Project} project Document de la vue.
 * @param {PreviewFrame} frame Géométrie figée à l'appui.
 * @param {string} id Identifiant du calque natif.
 * @param {boolean} subtitle Sous-titre ou traduction.
 * @param {ResizeDirection} [resize] Poignée locale, absente pour un déplacement.
 * @returns {object|undefined} Transaction différée, absente si la cible n'existe plus.
 */
export function prepareGesture(
	project: Project,
	frame: PreviewFrame,
	id: string,
	subtitle: boolean,
	resize?: ResizeDirection
) {
	const selected = frame.layers.find((layer) => layer.id === id);
	if (!selected) return;
	const { native, rect } = selected;
	const { videoStyle, timeline } = project.content;
	const time = frame.sampleUs / 1000;
	const custom = id.startsWith('custom:') && !subtitle;
	const clipId = Number(id.slice(7));
	const clip = custom
		? timeline.tracks
				.filter((track) => track.type === TrackType.CustomClip)
				.flatMap((track) => track.clips)
				.find((item) => item.id === clipId)
		: undefined;
	const category = clip instanceof CustomClip ? clip.category : undefined;
	if (custom && !category) return;
	const target = custom ? undefined : subtitle ? id : 'global';
	const styles = target ? videoStyle.getStylesOfTarget(target) : undefined;
	const clipIds = subtitle
		? project.projectEditorState.stylesEditor.selectedSubtitles.map((clip) => clip.id)
		: [];
	const prefix = subtitle || custom ? '' : (id === 'ayah' ? 'ayah-container' : id) + '-';
	const fade = Number(
		videoStyle.getStylesOfTarget('global').findStyle('fade-duration')?.value ?? 0
	);
	/** @param {StyleName} name Clé de style. @returns {Style|undefined} Propriété éditée. */
	function style(name: StyleName): Style | undefined {
		return category ? category.getStyle(name) : styles?.findStyle(name);
	}
	const horizontal = style(resize ? 'width' : ((prefix + 'horizontal-position') as StyleName));
	const vertical = style(resize ? 'max-height' : ((prefix + 'vertical-position') as StyleName));
	if (!horizontal || !vertical) return;
	/** @param {Style} item Propriété initiale. @returns {number} Valeur animée au temps présenté. */
	function value(item: Style): number {
		return Number(
			styles
				? styles.getEffectiveValue(item.id as StyleName, clipIds[0], time, fade)
				: item.getValueAt(time, fade)
		);
	}
	const x0 = resize ? (native.frame[2] * 100) / frame.width : value(horizontal);
	const y0 = resize ? native.frame[3] : value(vertical) + native.collisionY;
	const { history } = getProjectSession(project);
	const written = new Map<Style, number>();
	/** Conserve chaque axe intact sauf la compensation native du sous-titre déplacé.
	 * @param {Style} item Style à modifier.
	 * @param {number} origin Origine du geste.
	 * @param {number} delta Variation logique.
	 * @returns {void}
	 */
	function apply(item: Style, origin: number, delta: number): void {
		const next = Math.round(
			Math.min(item.valueMax ?? Infinity, Math.max(item.valueMin ?? -Infinity, origin + delta))
		);
		const previous = written.get(item);
		if (previous === next) return;
		const compensate =
			item === vertical && !resize && native.collisionY && written.has(horizontal!);
		if (previous === undefined && !compensate && (Math.abs(delta) < 1e-6 || next === origin))
			return;
		if (!written.size) start();
		written.set(item, next);
		applyStyleMutation({
			videoStyle,
			style: item,
			target,
			clipIds,
			time,
			value: next,
			applyBaseValue: (v) => {
				item.value = v;
			}
		});
	}
	/** @returns {void} Arrête la lecture à la première modification effective. */
	function start(): void {
		frame.pauseAt?.(frame.sampleUs);
		history.begin(resize ? 'resize subtitle' : 'drag style position');
		if (!resize) {
			project.projectEditorState.videoPreview.showAlignmentGridWhileDragging = true;
			if (subtitle) {
				const offsets: Record<string, number> = {};
				for (const layer of frame.layers)
					if (layer.id !== id && layer.native.collisionY)
						offsets[layer.id] = layer.native.collisionY;
				frame.setSubtitleDrag?.({ target: id, timeMs: time, offsets });
			}
		}
	}
	/** @param {number} dx Écart horizontal en pixels CSS.
	 * @param {number} dy Écart vertical en pixels CSS.
	 * @param {number} threshold Tolérance par axe en pixels CSS.
	 * @returns {Guides} Guides dans le repère logique de la composition.
	 */
	function update(dx: number, dy: number, threshold: number): Guides {
		const guides: Guides = {};
		if (resize) {
			const [x, y] = localDelta(native, dx / frame.sx, dy / frame.sy);
			if (resize.x) apply(horizontal!, x0, (x * 200 * resize.x) / frame.width);
			if (resize.y) apply(vertical!, y0, Math.max(1 - y0, 2 * y * resize.y));
			return guides;
		}
		if (Math.abs(dx) < threshold) dx = 0;
		if (Math.abs(dy) < threshold) dy = 0;
		let x = dx / frame.sx,
			y = dy / frame.sy;
		let closestX = 8,
			closestY = 8;
		const cx = rect.left + rect.width / 2 + dx,
			cy = rect.top + rect.height / 2 + dy;
		for (const other of frame.layers) {
			if (other.id === id) continue;
			const tx = other.rect.left + other.rect.width / 2,
				ty = other.rect.top + other.rect.height / 2;
			if (dx && Math.abs(tx - cx) < closestX) {
				closestX = Math.abs(tx - cx);
				x = (dx + tx - cx) / frame.sx;
				guides.x = (tx - frame.left) / frame.sx;
			}
			if (dy && Math.abs(ty - cy) < closestY) {
				closestY = Math.abs(ty - cy);
				y = (dy + ty - cy) / frame.sy;
				guides.y = (ty - frame.top) / frame.sy;
			}
		}
		if (dx && guides.x === undefined && Math.abs(x0 + x) <= 50) x = -x0;
		apply(horizontal!, x0, x);
		apply(vertical!, y0, y);
		return guides;
	}
	/** @param {boolean} cancel Annuler toute la transaction. @returns {void} */
	function finish(cancel: boolean): void {
		if (!written.size) return;
		if (!resize) {
			if (subtitle) frame.setSubtitleDrag?.();
			project.projectEditorState.videoPreview.showAlignmentGridWhileDragging = false;
		}
		if (cancel) history.cancel();
		else history.commit();
		projectChanged(project, 'style');
	}
	return { update, finish };
}
