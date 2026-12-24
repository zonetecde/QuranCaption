import { taskMessages } from '$lib/i18n/tasks';
import { getContext } from 'svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';
import type { Project } from '$lib/classes/project/Project';
import type { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';
import { reserve, release, type Reservation } from '$lib/editor/session/taskLocks';
import LL from '$lib/i18n/i18n-svelte';

export const tasks = $state<{ items: ToolTask[] }>({ items: [] });
const nativeTail = { segmentation: Promise.resolve(), hifz: Promise.resolve() };

type Options = {
	project: Project;
	title: string;
	editions?: string[];
	session?: ManualAiSession;
	stop?: () => void;
	progress?: () => number | undefined;
	audio?: boolean;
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
	stopped = $state(false);
	waiting = $state(false);
	queued = $state(false);
	partial = $state(false);
	error = $state('');
	closed = false;
	private lock?: Reservation;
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
		if (!this.host) return true;
		if (this.active) return false;
		const lock = {
			...options,
			blocked: () => toast.error(taskMessages(get(LL).editor).taskLocked(), { id: 'task-lock' })
		};
		if (!reserve(lock)) return false;
		this.lock = lock;
		this.options = options;
		if (options.session) options.session.background = true;
		this.controller = new AbortController();
		this.stopped = this.partial = this.closed = this.waiting = false;
		this.error = '';
		this.active = true;
		if (!tasks.items.includes(this)) tasks.items.push(this);
		// Le premier prompt doit rester accessible pour la copie.
		if (options.session?.method !== 'manual') this.hide();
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

	/** @returns {void} Détache la fenêtre sans détruire ses réponses en attente. */
	hide() {
		const host = this.host;
		this.minimized = true;
		if (!host?.isConnected) return;
		if (matchMedia('(prefers-reduced-motion: reduce)').matches || !this.active || this.closed) {
			host.remove();
			return;
		}
		host.inert = true;
		const motion = host.animate(
			[{ opacity: 1 }, { opacity: 0, transform: 'translate(-35vw,38vh) scale(.15)' }],
			{ duration: 185, easing: 'ease-in' }
		);
		motion.onfinish = () => {
			if (this.minimized) host.remove();
			host.inert = false;
		};
	}

	/** @returns {void} Réaffiche la fenêtre et son état courant. */
	show() {
		if (this.host) {
			this.host.inert = false;
			document.body.appendChild(this.host);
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
		this.hide();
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
		this.waiting = false;
		try {
			const { getProjectSession } = await import('$lib/editor/session/projectSession');
			await getProjectSession(this.options.project).history.whenIdle(new AbortController().signal);
			const { ProjectService } = await import('$lib/services/project/ProjectService');
			await ProjectService.saveAndIndex(this.options.project, false);
		} catch (e) {
			this.error = String(e);
		} finally {
			release(this.lock);
			this.lock = undefined;
			this.active = false;
			if (this.stopped || this.closed) {
				this.hide();
				this.dispose?.();
				this.disposed = true;
			}
		}
	}
}
