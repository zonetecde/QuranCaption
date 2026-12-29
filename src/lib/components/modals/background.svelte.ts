import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { taskMessages } from '$lib/i18n/tasks';
import { getContext, tick } from 'svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';
import type { Project } from '$lib/classes/project/Project';
import type { ProjectEditorTabs } from '$lib/classes/enums';
import type { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';
import { reserve, release, type Reservation } from '$lib/editor/session/taskLocks';
import LL from '$lib/i18n/i18n-svelte';

export const tasks = $state<{ items: ToolTask[] }>({ items: [] });
const nativeTail = { segmentation: Promise.resolve(), hifz: Promise.resolve() };

type Options = {
	operation?: string;
	project: Project;
	title: string;
	editions?: string[];
	session?: ManualAiSession;
	stop?: () => void;
	progress?: () => number | undefined;
	audio?: boolean;
	trayOnly?: boolean;
	tab?: ProjectEditorTabs;
	reveal?: (current: Project) => void;
};

/** @returns {ToolTask} Traitement propre à la modale, facultatif hors du gestionnaire. */
export function background() {
	return getContext<ToolTask>(ToolTask) ?? new ToolTask();
}

export class ToolTask {
	options!: Options;
	active = $state(false);
	minimized = $state(false);
	pill = $state<HTMLElement>();
	private motion?: Animation;
	stopped = $state(false);
	waiting = $state(false);
	queued = $state(false);
	partial = $state(false);
	error = $state('');
	closed = false;
	private lock?: Reservation;
	private startedAt = 0;
	private disposed = false;
	private next?: () => void;
	private controller = new AbortController();
	/** @returns {AbortSignal} Signal isolé de la requête personnelle. */
	get signal() {
		return this.controller.signal;
	}

	/** @param {HTMLElement} [host] Conteneur de la fenêtre. @param {() => void} [dispose] Destruction finale. */
	constructor(
		private host?: HTMLElement,
		private dispose?: () => void
	) {}

	/** @returns {boolean} Réponse en attente d'une validation explicite. */
	get reviewing() {
		return this.waiting || !!this.options?.session?.review.length;
	}

	/** @param {Options} options Ressources et commandes de la modale. @returns {boolean} Autorisation de démarrer. */
	start(options: Options) {
		if (!this.host && !options.trayOnly) return true;
		if (this.active) return false;
		const lock = {
			...options,
			blocked: () => toast.error(taskMessages(get(LL).editor).taskLocked(), { id: 'task-lock' })
		};
		if (!reserve(lock)) return false;
		this.lock = lock;
		this.startedAt = Date.now();
		this.options = options;
		if (options.session) options.session.background = true;
		this.controller = new AbortController();
		this.stopped = this.partial = this.closed = this.waiting = false;
		this.error = '';
		this.active = true;
		if (!tasks.items.includes(this)) tasks.items.push(this);
		return true;
	}

	/** @param {keyof typeof nativeTail} [engine] Moteur aux événements sans identifiant.
	 * @returns {Promise<boolean>} Faux en cas d’annulation dans la file. */
	async nativeSlot(engine: keyof typeof nativeTail = 'segmentation') {
		const previous = nativeTail[engine];
		nativeTail[engine] = new Promise<void>((resolve) => (this.next = resolve));
		this.queued = true;
		await Promise.race([
			previous,
			new Promise<void>((resolve) =>
				this.signal.addEventListener('abort', () => resolve(), { once: true })
			)
		]);
		if (this.stopped) {
			const pass = this.next;
			this.next = undefined;
			void previous.then(pass);
		}
		this.queued = false;
		return !this.stopped;
	}

	/** @param {boolean} opening Sens du trajet. @returns {Animation | undefined} Animation entre la fenêtre et sa pastille. */
	private animate(opening: boolean) {
		this.motion?.cancel();
		const panel = this.host?.querySelector<HTMLElement>('.modal-surface');
		if (!panel || !this.pill || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		const from = panel.getBoundingClientRect();
		const to = this.pill.getBoundingClientRect();
		if (!from.width || !from.height || !to.width) return;
		// Les rectangles sont en pixels écran, y compris lorsque l’interface est zoomée.
		const zoom = from.width / panel.offsetWidth || 1;
		const x = (to.left + to.width / 2 - from.left - from.width / 2) / zoom;
		const y = (to.top + to.height / 2 - from.top - from.height / 2) / zoom;
		this.motion = panel.animate(
			[
				{ opacity: 1, transform: 'none' },
				{
					opacity: 0,
					transform: `translate(${x}px, ${y}px) scale(${to.width / from.width}, ${to.height / from.height})`
				}
			],
			{ duration: 210, direction: opening ? 'reverse' : 'normal', easing: 'ease-in' }
		);
		return this.motion;
	}

	/** @returns {void} Détache la fenêtre sans détruire ses réponses en attente. */
	hide() {
		const host = this.host;
		if (this.minimized) return;
		this.minimized = true;
		if (!host?.isConnected) return;
		host.inert = true;
		// Attendre que le tiroir ait placé la pastille, même quand plusieurs tâches sont ouvertes.
		void tick().then(() => {
			if (!this.minimized || !host.isConnected) return;
			const motion = this.animate(false);
			if (motion)
				motion.oncancel = motion.onfinish = () => {
					if (this.minimized && this.motion === motion) host.remove();
				};
			else host.remove();
		});
	}

	/** @returns {void} Réaffiche la fenêtre et son état courant. */
	show() {
		if (this.options?.trayOnly) return;
		if (this.host) {
			this.host.inert = false;
			document.body.appendChild(this.host);
			this.animate(true);
		}
		this.minimized = false;
	}

	/** @returns {void} Empêche toute nouvelle application et interrompt les fournisseurs annulables. */
	stop() {
		if (!this.active || this.stopped) return;
		this.stopped = true;
		this.controller.abort();
		this.options.session?.cancel();
		this.options.stop?.();
		if (this.waiting && !this.options.audio) void this.finish();
	}

	/** @returns {void} La modale a terminé son parcours et n'a plus de récapitulatif. */
	complete() {
		if (this.waiting && !this.options.audio) void this.finish();
		this.closed = true;
	}

	/** @returns {void} Libère la fenêtre et le document. */
	remove() {
		if (this.active) return;
		tasks.items = tasks.items.filter((t) => t !== this);
		if (!this.disposed) this.dispose?.();
		this.disposed = true;
	}

	/** @param {string} [error] Diagnostic du fournisseur. @param {boolean} [partial] Résultats incomplets.
	 * @returns {Promise<void>} Publie le résultat dans la bibliothèque avant de libérer la cible. */
	async finish(error = '', partial = false) {
		this.next?.();
		this.next = undefined;
		if (!this.lock) return;
		this.error ||= error;
		if (this.options.session) this.options.session.background = false;
		this.partial = partial || !!this.options.session?.partial;
		const operation = this.options.operation ?? 'task';
		const context = { mode: this.options.session?.method, startedAt: this.startedAt };
		if (operation !== 'segmentation' && !this.stopped && (this.error || this.partial)) {
			AnalyticsService.diagnose(operation, 'finish', this.error, {
				...context,
				outcome: this.partial ? 'partial' : 'failed'
			});
		}
		this.waiting = false;
		try {
			const { getProjectSession } = await import('$lib/editor/session/projectSession');
			await getProjectSession(this.options.project).history.whenIdle(new AbortController().signal);
			const { ProjectService } = await import('$lib/services/project/ProjectService');
			await ProjectService.saveAndIndex(this.options.project, false);
		} catch (e) {
			AnalyticsService.diagnose(operation, 'save', e, { ...context, outcome: 'failed' });
			this.error = String(e);
		} finally {
			release(this.lock);
			this.lock = undefined;
			this.active = false;
			if (this.stopped || this.closed) {
				if (!this.minimized) this.remove();
				else {
					this.dispose?.();
					this.disposed = true;
				}
			}
		}
	}
}
