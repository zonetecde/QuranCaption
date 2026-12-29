import { editFreeCamera, type CameraMotion } from '$lib/core/cameraMotion';
import { sampleCurve } from '$lib/core/keyframes';
import { screenRanges } from '$lib/services/styles/TimedOverlayRanges';
import { AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { AssetType } from '$lib/classes/enums';
import {
	clipParameters,
	clipValue,
	setClipValue,
	type ClipParameter
} from '$lib/core/clipParameters';
import { layerFlags } from '$lib/services/styles/OverlayLayerService';
import type { Project } from '$lib/classes/project/Project';
import type { Style, StyleName } from '$lib/classes/styles';
import { textClipIds, textStyle } from '$lib/editor/selection/textSelection.svelte';
import { getProjectSession, projectChanged } from '$lib/editor/session/projectSession';
import { applyStyleMutation } from '$lib/services/styles/StyleMutationService';
import { localDelta, type PreviewFrame, type ResizeDirection } from './previewGeometry';

export type Guides = { x?: number; y?: number };

/** @param {Project} project Document actif. @param {PreviewFrame} frame Cadre affiché à l'appui.
 * @param {CameraMotion} motion Caméra sélectionnée. @returns {object|undefined} Geste limité à la plage active. */
export function prepareCameraGesture(project: Project, frame: PreviewFrame, motion: CameraMotion) {
	const { history } = getProjectSession(project);
	if (
		history.command ||
		!frame.sx ||
		!frame.sy ||
		!motion.curves ||
		!motion.enabled ||
		motion.locked ||
		!project.content.cameraMotion.includes(motion) ||
		(motion.target === 'text' && layerFlags(project.content, motion.layer).locked)
	)
		return;
	const state = project.projectEditorState;
	const time = state.videoPreview.isPlaying ? frame.sampleUs / 1000 : state.timeline.cursorPosition;
	const range = screenRanges(
		motion,
		project.content.timeline.getLongestTrackDuration().ms,
		true
	).find((r) => time >= r.startTime && time < r.endTime);
	if (!range) return;
	const local = time - range.startTime;
	const x = sampleCurve(motion.curves.x ?? [], local, motion.x);
	const y = sampleCurve(motion.curves.y ?? [], local, motion.y);
	let moving = false;
	let lastX = 0,
		lastY = 0;
	return {
		/** @param {number} dx Écart horizontal. @param {number} dy Écart vertical. @returns {Guides} Aucun magnétisme. */
		update(dx: number, dy: number): Guides {
			if (!moving) {
				if (state.videoPreview.isPlaying) frame.pauseAt(frame.sampleUs);
				history.begin('edit camera');
				moving = true;
			}
			// Un geste sur un seul axe ne doit pas découper l'interpolation de l'autre.
			if (dx !== lastX)
				editFreeCamera(motion, 'x', local, x + (100 * dx) / (frame.width * frame.sx));
			if (dy !== lastY)
				editFreeCamera(motion, 'y', local, y + (100 * dy) / (frame.height * frame.sy));
			lastX = dx;
			lastY = dy;
			return {};
		},
		/** @param {boolean} cancel Annuler les deux axes ensemble. @returns {void} */
		finish(cancel: boolean): void {
			if (!moving) return;
			if (cancel) history.cancel();
			else history.commit();
			projectChanged(project, 'style');
		}
	};
}

/** Prépare les styles et les bornes du geste au temps de la trame saisie.
 * @param {Project} project Document de la vue.
 * @param {PreviewFrame} frame Géométrie figée à l'appui.
 * @param {string} id Identifiant du calque natif.
 * @param {boolean} subtitle Sous-titre ou traduction.
 * @param {ResizeDirection} [resize] Poignée locale, absente pour un déplacement.
 * @param {boolean} [nudge] Pas clavier en pixels logiques, sans magnétisme.
 * @returns {object|undefined} Transaction différée, absente si la cible n'existe plus.
 */
export function prepareGesture(
	project: Project,
	frame: PreviewFrame,
	id: string,
	subtitle: boolean,
	resize?: ResizeDirection,
	nudge = false
) {
	const selected = frame.layers.find((layer) => layer.id === id);
	if (!selected || layerFlags(project.content, id).locked) return;
	const { native, rect } = selected;
	const { videoStyle } = project.content;
	const time = frame.sampleUs / 1000;
	if (id.startsWith('track:')) {
		const track = project.content.timeline.tracks.find((t) => t.id === Number(id.slice(6)));
		const candidates = track?.clips.filter(
			(c) => c.startTime <= time && (!c.endTime || c.endTime > time)
		);
		const clip = candidates?.length === 1 ? candidates[0] : undefined;
		if (!(clip instanceof AssetClip)) return;
		const asset = project.content.getAssetById(clip.assetId);
		const h = getProjectSession(project).history;
		if (asset.type !== AssetType.Image && asset.type !== AssetType.Video) return;
		if (
			h.command &&
			(resize ||
				clip.linkId != null ||
				asset.type !== AssetType.Image ||
				asset.metadata.batchPrimaryMedia)
		)
			return;
		const local = time - clip.startTime;
		const x = clipValue(clip, 'x', local),
			y = clipValue(clip, 'y', local);
		const zx = clipValue(clip, 'zoomX', local),
			zy = clipValue(clip, 'zoomY', local);
		const ax = clipValue(clip, 'anchorX', local) / 100,
			ay = clipValue(clip, 'anchorY', local) / 100;
		const [a, b, c, d, tx, ty] = native.transform;
		const [l, t, w, height] = native.frame;
		const pivotX = tx + a * ax + c * ay,
			pivotY = ty + b * ax + d * ay;
		let rotation = clipValue(clip, 'rotation', local);
		let angle = resize?.rotate ? Math.atan2(resize.rotate.y - pivotY, resize.rotate.x - pivotX) : 0;
		/** @param {ClipParameter} key Axe modifié. @param {number} value Valeur locale.
		 * @param {ClipParameter} other Axe associé dans l'inspecteur. @returns {void} */
		const writeAxis = (key: ClipParameter, value: number, other: ClipParameter): void => {
			setClipValue(
				clip,
				key,
				local,
				value,
				clip.curves[other] && !clip.curves[key] ? 'toggle' : 'edit'
			);
		};
		let moving = false;
		return {
			/** @param {number} dx Écart horizontal. @param {number} dy Écart vertical. @returns {Guides} Guides de déplacement. */
			update(dx: number, dy: number): Guides {
				if (!moving) {
					frame.pauseAt(frame.sampleUs);
					h.begin(h.command ? 'drag shared image' : 'transform media');
					moving = true;
				}
				dx /= frame.sx;
				dy /= frame.sy;
				if (resize?.rotate) {
					const next = Math.atan2(resize.rotate.y + dy - pivotY, resize.rotate.x + dx - pivotX);
					const delta = next - angle;
					rotation += (Math.atan2(Math.sin(delta), Math.cos(delta)) * 180) / Math.PI;
					angle = next;
					setClipValue(clip, 'rotation', local, rotation);
					return {};
				}
				if (resize) {
					const { x: sx, y: sy } = resize;
					if (resize.crop) {
						const [du, dv] = localDelta(native, dx, dy);
						// Conserver au moins 1 % visible sans déplacer le bord opposé.
						if (sx < 0) setClipValue(clip, 'left', local, 100 * Math.min(l + du, l + w - 0.01));
						if (sx > 0)
							setClipValue(clip, 'right', local, 100 * Math.min(1 - l - w - du, 0.99 - l));
						if (sy < 0) setClipValue(clip, 'top', local, 100 * Math.min(t + dv, t + height - 0.01));
						if (sy > 0)
							setClipValue(clip, 'bottom', local, 100 * Math.min(1 - t - height - dv, 0.99 - t));
						return {};
					}
					// Projeter le déplacement sur la diagonale pour préserver les proportions aux coins.
					const ux = a * sx * w + c * sy * height,
						uy = b * sx * w + d * sy * height;
					const [, min, max] = clipParameters.zoomX;
					const zooms = sx && sy ? [zx, zy] : [sx ? zx : zy];
					const scale = 1 + (dx * ux + dy * uy) / (ux * ux + uy * uy);
					const factor = Math.max(
						min / Math.min(...zooms),
						Math.min(max / Math.max(...zooms), scale)
					);
					if (!sx || !sy) clip.adjustments.unlinked = true;
					if (sx) writeAxis('zoomX', zx * factor, 'zoomY');
					if (sy) writeAxis('zoomY', zy * factor, 'zoomX');
					// Compenser le zoom autour du pivot pour immobiliser le bord opposé.
					const px = sx ? (l + ((1 - sx) * w) / 2 - ax) * (1 - factor) : 0;
					const py = sy ? (t + ((1 - sy) * height) / 2 - ay) * (1 - factor) : 0;
					dx = a * px + c * py;
					dy = b * px + d * py;
				}
				writeAxis('x', x + (100 * dx) / frame.width, 'y');
				writeAxis('y', y + (100 * dy) / frame.height, 'x');
				return {};
			},
			/** @param {boolean} cancel Annulation du geste. @returns {void} */
			finish(cancel: boolean): void {
				if (moving) {
					if (cancel) h.cancel();
					else h.commit();
					projectChanged(project, 'style');
				}
			}
		};
	}
	const custom = id.startsWith('custom:') && !subtitle;
	const target = custom ? undefined : subtitle ? id : 'global';
	const styles = target ? videoStyle.getStylesOfTarget(target) : undefined;
	const wave = id === 'audio-visualizer';
	const clipIds = wave ? [] : textClipIds(project, id);
	const prefix = subtitle || custom ? '' : id + '-';
	/** @param {StyleName} name Clé de style. @returns {Style|undefined} Propriété éditée. */
	function style(name: StyleName): Style | undefined {
		return custom ? textStyle(project, id, name) : styles?.findStyle(name);
	}
	const horizontal = wave
		? style(resize ? 'audio-visualizer-width' : 'audio-visualizer-x')
		: style(resize ? 'width' : ((prefix + 'horizontal-position') as StyleName));
	const vertical = wave
		? style(resize ? 'audio-visualizer-height' : 'audio-visualizer-y')
		: style(resize ? 'max-height' : ((prefix + 'vertical-position') as StyleName));
	if (!horizontal || !vertical) return;
	/** @param {Style} item Propriété initiale. @param {number} [clipId] Portée locale.
	 * @returns {number} Valeur animée au temps présenté.
	 */
	function value(item: Style, clipId?: number): number {
		return Number(
			styles ? styles.getEffectiveValue(item.id as StyleName, clipId, time) : item.getValueAt(time)
		);
	}
	const { history } = getProjectSession(project);
	const circle = wave && styles?.getEffectiveValue('audio-visualizer-circle', undefined, time);
	const angle = wave ? (value(style('audio-visualizer-rotation')!) * Math.PI) / 180 : 0;
	// Les barres non symétriques ont leur point d’ancrage sur le bord inférieur.
	const baseline =
		wave &&
		resize?.y &&
		!circle &&
		!styles?.getEffectiveValue('audio-visualizer-mirror', undefined, time)
			? { x: value(style('audio-visualizer-x')!), y: value(style('audio-visualizer-y')!) }
			: undefined;
	const fit = subtitle && resize?.y ? style('fit-text-to-box') : undefined;
	const origins = (clipIds.length ? clipIds : [undefined]).map((clipId) => {
		const enableFit = fit && !value(fit, clipId);
		return {
			ids: clipId === undefined ? [] : [clipId],
			x: value(horizontal, clipId),
			// Sans ajustement, la hauteur enregistrée ne correspond pas au cadre affiché.
			y: enableFit ? native.frame[3] : value(vertical, clipId) || (resize ? native.frame[3] : 0),
			enableFit,
			written: new Map<Style, number>()
		};
	});
	/** @param {Style} item Propriété. @param {number[]} ids Portée. @param {number | boolean} next Valeur. @returns {void} */
	function write(item: Style, ids: number[], next: number | boolean): void {
		applyStyleMutation({
			videoStyle,
			style: item,
			target,
			clipIds: ids,
			time,
			value: next,
			applyBaseValue: (v) => {
				item.value = v;
			}
		});
	}
	let started = false;
	/** Applique le même delta à chaque valeur de départ sans écraser les écarts locaux.
	 * @param {Style} item Style à modifier.
	 * @param {number} delta Variation logique.
	 * @param {number} [anchor] Position initiale de l’ancrage à compenser.
	 * @returns {void}
	 */
	function apply(item: Style, delta: number, anchor?: number): void {
		for (const { ids, x, y, enableFit, written } of origins) {
			const compensate = item === vertical && !resize && !nudge && native.collisionY;
			const origin = anchor ?? (item === horizontal ? x : y + (compensate || 0));
			const min = resize && item === vertical ? 1 : (item.valueMin ?? -Infinity);
			const bounded = Math.min(item.valueMax ?? Infinity, Math.max(min, origin + delta));
			const next = wave ? Math.round(bounded * 10) / 10 : Math.round(bounded);
			const previous = written.get(item);
			if (previous === next) continue;
			if (
				previous === undefined &&
				!(compensate && written.has(horizontal!)) &&
				(Math.abs(delta) < 1e-6 || next === origin)
			)
				continue;
			if (!started) start();
			if (item === vertical && previous === undefined && enableFit && fit) write(fit, ids, true);
			written.set(item, next);
			write(item, ids, next);
		}
	}
	/** @returns {void} Arrête la lecture à la première modification effective. */
	function start(): void {
		started = true;
		frame.pauseAt(frame.sampleUs);
		history.begin(
			resize ? (wave ? 'resize audio visualizer' : 'resize subtitle') : 'drag style position'
		);
		if (!resize && !nudge) {
			project.projectEditorState.videoPreview.showAlignmentGridWhileDragging = true;
			const offsets: Record<string, number> | undefined = subtitle ? {} : undefined;
			if (offsets) {
				for (const layer of frame.layers)
					if (layer.id !== id && layer.native.collisionY)
						offsets[layer.id] = layer.native.collisionY;
			}
			// Le cadrage 3D part de la position affichée, décalage d'anticollision compris.
			const originY = subtitle
				? value(
						vertical!,
						project.content.timeline.getSubtitleTrack().getCurrentSubtitleToDisplay(time)?.id
					) + native.collisionY
				: undefined;
			frame.setPreviewDrag({ target: id, timeMs: time, offsets, originY });
		}
	}
	/** @param {'x'|'y'} axis Axe de la vue.
	 * @param {number} delta Mouvement en pixels CSS.
	 * @param {Guides} guides Positions des repères retenus.
	 * @returns {number} Mouvement aligné en pixels CSS.
	 */
	function snap(axis: 'x' | 'y', delta: number, guides: Guides): number {
		if (!delta) return 0;
		const left = axis === 'x' ? 'left' : 'top';
		const width = axis === 'x' ? 'width' : 'height';
		const scale = axis === 'x' ? frame.sx : frame.sy;
		const start = rect[left] + delta;
		const size = rect[width];
		let distance = 6;
		let correction = 0;
		/** @param {number} from Repère mobile. @param {number} to Repère fixe. @returns {void} */
		function match(from: number, to: number): void {
			if (Math.abs(to - from) >= distance) return;
			distance = Math.abs(to - from);
			correction = to - from;
			guides[axis] = (to - frame[left]) / scale;
		}
		const full = frame[width] * scale;
		match(start + size / 2, frame[left] + full / 2);
		match(start, frame[left]);
		match(start + size, frame[left] + full);
		for (const other of frame.layers) {
			if (other.id === id) continue;
			const edge = other.rect[left];
			const length = other.rect[width];
			match(start + size / 2, edge + length / 2);
			for (const target of [edge, edge + length]) {
				match(start, target);
				match(start + size, target);
			}
		}
		return delta + correction;
	}

	/** @param {number} dx Écart horizontal en pixels CSS, ou logiques au clavier.
	 * @param {number} dy Écart vertical en pixels CSS, ou logiques au clavier.
	 * @param {number} threshold Tolérance par axe en pixels CSS.
	 * @param {boolean} [snapping] Magnétisme actif pour ce mouvement.
	 * @returns {Guides} Guides dans le repère logique de la composition.
	 */
	function update(dx: number, dy: number, threshold: number, snapping = true): Guides {
		const guides: Guides = {};
		if (resize) {
			const [x, y] = localDelta(native, dx / frame.sx, dy / frame.sy);
			if (circle) {
				const axes = Math.abs(resize.x) + Math.abs(resize.y);
				const { x: width, y: height } = origins[0];
				const delta = (2 * (x * resize.x + y * resize.y)) / (native.frame[2] * axes);
				const scale = Math.max(
					1 / Math.min(width, height),
					Math.min(1 + delta, 100 / Math.max(width, height))
				);
				apply(horizontal!, width * (scale - 1));
				apply(vertical!, height * (scale - 1));
				return guides;
			}
			if (resize.x) apply(horizontal!, (x * 200 * resize.x) / frame.width);
			if (resize.y) apply(vertical!, 2 * y * resize.y * (wave ? 100 / frame.height : 1));
			if (baseline) {
				const shift = ((origins[0].written.get(vertical!) ?? origins[0].y) - origins[0].y) / 2;
				apply(
					style('audio-visualizer-x')!,
					(-shift * Math.sin(angle) * frame.height) / frame.width,
					baseline.x
				);
				apply(style('audio-visualizer-y')!, shift * Math.cos(angle), baseline.y);
			}
			return guides;
		}
		if (Math.abs(dx) < threshold) dx = 0;
		if (Math.abs(dy) < threshold) dy = 0;
		if (snapping && !nudge) {
			dx = snap('x', dx, guides);
			dy = snap('y', dy, guides);
		}
		const px = nudge ? dx : dx / frame.sx;
		const py = nudge ? dy : dy / frame.sy;
		if (wave) {
			// Inverser le mouvement de caméra, mais conserver les axes du projet pour X et Y.
			const [x, y] = localDelta(native, px, py);
			apply(horizontal!, (100 * (x * Math.cos(angle) - y * Math.sin(angle))) / frame.width);
			apply(vertical!, (100 * (x * Math.sin(angle) + y * Math.cos(angle))) / frame.height);
		} else {
			apply(horizontal!, px);
			apply(vertical!, py);
		}
		return guides;
	}
	/** @param {boolean} cancel Annuler toute la transaction. @returns {void} */
	function finish(cancel: boolean): void {
		if (!started) return;
		if (!resize && !nudge) {
			frame.setPreviewDrag();
			project.projectEditorState.videoPreview.showAlignmentGridWhileDragging = false;
		}
		if (cancel) history.cancel();
		else history.commit();
		projectChanged(project, 'style');
	}
	return { update, finish };
}
