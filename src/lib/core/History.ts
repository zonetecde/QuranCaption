const missing = Symbol('missing');
type Changes = Map<object, Map<PropertyKey, unknown>>;
type EditGroup = { session: object; field?: string };
type Replay = (reverse: boolean) => void;
type Action = {
	finish?: () => Replay | void;
	replay?: Replay;
	label: string;
	changes: Changes;
	group?: EditGroup;
};
type Entry = Action & { revision: number };
type MutationGuard = (key: PropertyKey, replay?: boolean) => boolean;
type GuardScope = { allows: MutationGuard; field?: PropertyKey };
export type Synchronous<T> = () => T & (T extends PromiseLike<unknown> ? never : unknown);

/**
 * Distingue une propriété absente d'une propriété explicitement indéfinie.
 * @param {object} target Objet observé.
 * @param {PropertyKey} key Clé du champ.
 * @returns {unknown} Valeur courante ou sentinelle.
 */
function read(target: object, key: PropertyKey): unknown {
	return Object.hasOwn(target, key) ||
		Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target) ?? {}, key)?.set
		? Reflect.get(target, key)
		: missing;
}

/**
 * Mémorise uniquement la première valeur du champ au cours du geste.
 * @param {Changes} changes Champs touchés.
 * @param {object} target Objet modifié.
 * @param {PropertyKey} key Champ concerné.
 * @param {unknown} value Valeur avant mutation.
 * @returns {void}
 */
function remember(changes: Changes, target: object, key: PropertyKey, value: unknown): void {
	let fields = changes.get(target);
	if (!fields) changes.set(target, (fields = new Map()));
	if (!fields.has(key)) fields.set(key, value);
}

/** Journal local à une session. Seuls les champs écrits dans une transaction sont retenus. */
export class History {
	private static readonly owners = new WeakMap<object, History>();

	/**
	 * @param {object} instance Instance du document, éventuellement détachée.
	 * @returns {History | undefined} Journal qui intercepte réellement ses écritures.
	 */
	static ownerOf(instance: object): History | undefined {
		return this.owners.get(instance);
	}

	private readonly undoStack: Entry[] = [];
	private sessionStarts = new WeakMap<object, Changes>();
	private sessionFields = new WeakMap<object, Map<PropertyKey, WeakRef<Changes>>>();
	private readonly redoStack: Entry[] = [];
	private readonly frames: Action[] = [];
	private readonly observed = new WeakMap<object, object>();
	private readonly rawTargets = new WeakMap<object, object>();
	private readonly values = new WeakMap<object, Record<string, unknown>>();
	private readonly attached = new WeakSet<object>();
	private readonly fields = new Map<string, PropertyDescriptor>();
	private readonly accessors = new WeakMap<object, Record<string, PropertyDescriptor>>();
	private muted = 0;
	private sequence = 0;
	private writes = 0;
	private current = 0;
	private saved = 0;
	private readonly idleWaiters = new Set<() => void>();

	/** Attend la fin du geste externe, y compris en cas d’annulation.
	 * @param {AbortSignal} signal Annulation du traitement en attente.
	 * @returns {Promise<void>} Reprise après validation ou abandon du geste.
	 */
	async whenIdle(signal: AbortSignal): Promise<void> {
		while (this.inTransaction && !signal.aborted) {
			await new Promise<void>((resolve) => {
				/** Détache l’attente de la commande et de son signal. @returns {void} */
				const finish = () => {
					this.idleWaiters.delete(finish);
					signal.removeEventListener('abort', finish);
					resolve();
				};
				this.idleWaiters.add(finish);
				signal.addEventListener('abort', finish, { once: true });
			});
		}
	}

	/** Finalise les dépendances dans la même commande, après les éventuelles sous-commandes. */
	beforeCommit?: (changes: ReadonlyMap<object, ReadonlyMap<PropertyKey, unknown>>) => void;
	onChange?: (event?: 'begin' | 'commit' | 'restore') => void;
	/** Signale les écritures directes, les commandes validées et les annulations/rétablissements. */
	onMutation?: () => void;
	/** Effet optionnel de la commande de premier niveau, validé une fois à la fin du geste. */
	command?: (label: string) => (() => Replay | void) | void;
	/** Détermine les racines éditables indépendantes d'un document. */
	guardInstance?: (instance: object) => MutationGuard | undefined;
	guardChild?: (parent: object, key: PropertyKey) => MutationGuard | undefined;
	private readonly guards = new WeakMap<object, GuardScope>();

	/** @returns {number} Compteur monotone des changements, gestes et restaurations compris. */
	get mutation(): number {
		return this.writes;
	}

	/** @returns {boolean} Geste ou commande en cours. */
	get inTransaction(): boolean {
		return !!this.frames.length;
	}

	/** @returns {number} Identifiant de la version courante, rétabli par Undo et Redo. */
	get revision(): number {
		return this.current;
	}

	/** @returns {boolean} Présence de changements non sauvegardés. */
	get dirty(): boolean {
		return this.saved !== this.current || this.frames.some((f) => f.changes.size > 0);
	}

	/** @returns {boolean} Disponibilité de l'annulation. */
	get canUndo(): boolean {
		return !this.frames.length && !!this.undoStack.length;
	}

	/** @returns {boolean} Disponibilité du rétablissement. */
	get canRedo(): boolean {
		return !this.frames.length && !!this.redoStack.length;
	}

	/**
	 * Note la révision effectivement écrite, même si d'autres modifications ont suivi.
	 * @param {number} revision Version persistée.
	 * @returns {void}
	 */
	markSaved(revision = this.current): void {
		this.saved = revision;
	}

	/**
	 * Observe paresseusement les tableaux et dictionnaires du document.
	 * @param {T} value Donnée métier.
	 * @returns {T} Référence à utiliser pour toutes les modifications.
	 */
	observe<T>(value: T): T {
		if (!value || typeof value !== 'object') return value;
		const cached = this.observed.get(value);
		if (cached) return cached as T;
		if (!Object.isExtensible(value)) return value;
		const owner = History.ownerOf(value);
		if (owner && owner !== this) throw new TypeError('An instance cannot belong to two histories');
		const prototype = Object.getPrototypeOf(value);
		if (!Array.isArray(value) && prototype && prototype !== Object.prototype) {
			// Les instances conservent leur identité et l'accès à leurs champs privés.
			this.observed.set(value, value);
			if ('toJSON' in value && !(value instanceof Date)) this.bindInstance(value, prototype);
			return value;
		}
		const proxy = new Proxy(value, {
			get: (target, key) => {
				const child = Reflect.get(target, key);
				return typeof key === 'symbol' ? child : this.observeChild(target, key, child);
			},
			set: (target, key, next) => {
				if (Array.isArray(target) && this.frames.length) {
					// Les écritures d'index étendent implicitement length, et l'inverse tronque le tableau.
					if (key === 'length' && Number.isSafeInteger(next) && next >= 0) {
						for (let i = next; i < target.length; i++) this.capture(target, String(i));
					}
					if (typeof key === 'string' && Number(key) >= target.length)
						this.capture(target, 'length');
				}
				this.changing(target, key, next);
				return Reflect.set(target, key, next);
			},
			deleteProperty: (target, key) => {
				this.changing(target, key, missing);
				return Reflect.deleteProperty(target, key);
			}
		});
		this.observed.set(value, proxy);
		this.observed.set(proxy, proxy);
		this.rawTargets.set(proxy, value);
		History.owners.set(proxy, this);
		return proxy;
	}

	/**
	 * Propage la protection de la racine en parcourant les propriétés réellement lues.
	 * @param {object} target Parent déjà observé.
	 * @param {PropertyKey} key Clé du champ lu.
	 * @param {unknown} child Valeur du champ.
	 * @returns {unknown} Enfant observé dans le même journal.
	 */
	private observeChild(target: object, key: PropertyKey, child: unknown): unknown {
		const value = this.observe(child);
		this.inheritGuard(target, key, value);
		return value;
	}

	/**
	 * Utilise la règle de la racine même pour les écritures imbriquées.
	 * @param {object} target Parent associé à la portée.
	 * @param {PropertyKey} key Propriété du parent.
	 * @param {unknown} child Enfant éventuellement partagé par une référence directe.
	 * @returns {void}
	 */
	private inheritGuard(target: object, key: PropertyKey, child: unknown): void {
		const inherited = this.guards.get(target);
		if (!inherited || !child || typeof child !== 'object') return;
		const allows = this.guardChild?.(target, key);
		const scope = allows
			? { allows }
			: inherited.field === undefined
				? { ...inherited, field: key }
				: inherited;
		this.guards.set(child, scope);
		const observed = this.observed.get(child);
		if (observed) this.guards.set(observed, scope);
		const raw = this.rawTargets.get(child);
		if (raw) this.guards.set(raw, scope);
	}

	/**
	 * Rattache les instances ajoutées à un tableau, même si l'appelant conserve une référence directe.
	 * @param {unknown} next Valeur insérée.
	 * @returns {void}
	 */
	private attachInserted(next: unknown): void {
		if (!next || typeof next !== 'object' || this.attached.has(next)) return;
		const owner = History.ownerOf(next);
		if (owner && owner !== this) throw new TypeError('An instance cannot belong to two histories');
		if (Array.isArray(next)) {
			for (const item of next)
				if (item && typeof item === 'object' && 'toJSON' in item) this.attachInserted(item);
		} else if ('toJSON' in next && !(next instanceof Date) && Object.isExtensible(next)) {
			this.observe(next);
			this.attached.add(next);
			for (const key of Object.getOwnPropertyNames(next))
				this.attachInserted(Reflect.get(next, key));
		}
	}

	/**
	 * Installe des accesseurs partagés pour éviter deux fermetures par champ de chaque clip.
	 * Les accesseurs réactifs du prototype gardent le receveur d'origine.
	 * @param {object} target Instance métier.
	 * @param {object} prototype Prototype de l'instance.
	 * @returns {void}
	 */
	private bindInstance(target: object, prototype: object): void {
		History.owners.set(target, this);
		const allows = this.guardInstance?.(target);
		if (allows) this.guards.set(target, { allows });
		const values: Record<string, unknown> = Object.create(null);
		this.values.set(target, values);
		for (const key of Object.keys(target)) {
			const field = Object.getOwnPropertyDescriptor(target, key);
			if (!field?.configurable || !field.writable) continue;
			values[key] = field.value;
			if (!this.fields.has(key)) this.fields.set(key, History.descriptor(this, key));
			Object.defineProperty(target, key, this.fields.get(key)!);
		}
		let accessors = this.accessors.get(prototype);
		if (!accessors) {
			const fields: Record<string, PropertyDescriptor> = Object.create(null);
			for (
				let proto = prototype;
				proto && proto !== Object.prototype;
				proto = Object.getPrototypeOf(proto)
			) {
				for (const [key, field] of Object.entries(Object.getOwnPropertyDescriptors(proto))) {
					if (field.get && field.set && !fields[key])
						fields[key] = History.descriptor(this, key, field);
				}
			}
			this.accessors.set(prototype, fields);
			accessors = fields;
		}
		Object.defineProperties(target, accessors);
	}

	/**
	 * Relie une écriture de propriété au journal de son propriétaire.
	 * @param {History} owner Journal propriétaire de l'instance.
	 * @param {string} key Propriété à observer.
	 * @param {PropertyDescriptor} [field] Accesseur du prototype.
	 * @returns {PropertyDescriptor} Accesseur commun aux instances de cette session.
	 */
	private static descriptor(
		owner: History,
		key: string,
		field?: PropertyDescriptor
	): PropertyDescriptor {
		return {
			enumerable: !field,
			configurable: true,
			/** @returns {unknown} Valeur observée à la lecture. */
			get(this: object): unknown {
				return owner.observeChild(
					this,
					key,
					field ? field.get!.call(this) : owner.values.get(this)![key]
				);
			},
			/** @param {unknown} next Valeur à appliquer. @returns {void} */
			set(this: object, next: unknown): void {
				owner.changing(this, key, next);
				if (field) field.set!.call(this, next);
				else owner.values.get(this)![key] = next;
			}
		};
	}

	/**
	 * Compare une valeur et sa vue observée sans parcourir les données.
	 * @param {unknown} value Valeur brute ou proxy renvoyé par la session.
	 * @returns {unknown} Référence commune pour les comparaisons d'identité.
	 */
	identity(value: unknown): unknown {
		return value && typeof value === 'object' ? (this.observed.get(value) ?? value) : value;
	}

	/**
	 * Détecte aussi les mises à jour hors commande pour la sauvegarde automatique.
	 * @param {object} target Objet modifié.
	 * @param {PropertyKey} key Clé du champ.
	 * @param {unknown} next Valeur demandée.
	 * @returns {void}
	 */
	private changing(target: object, key: PropertyKey, next: unknown): void {
		if (this.muted) return;
		const before = read(target, key);
		if (Object.is(this.identity(before), this.identity(next))) return;
		const guard = this.guards.get(target);
		if (guard && !guard.allows(guard.field ?? key)) throw new Error('Locked timeline track');
		this.writes++;
		if (!this.inTransaction) this.onMutation?.();
		this.capture(target, key);
		this.attachInserted(next);
		this.inheritGuard(target, key, next);
	}

	/**
	 * Capture la valeur du champ avant écriture.
	 * @param {object} target Objet modifié.
	 * @param {PropertyKey} key Clé du champ.
	 * @returns {void}
	 */
	private capture(target: object, key: PropertyKey): void {
		const frame = this.frames.at(-1);
		if (!frame || this.muted || frame.changes.get(target)?.has(key)) return;
		remember(frame.changes, target, key, read(target, key));
	}

	/**
	 * Associe explicitement un effet à la commande sans observer le reste de l'objet.
	 * @param {T} target Objet externe.
	 * @param {K} key Propriété à restaurer.
	 * @param {T[K]} value Valeur à appliquer.
	 * @returns {void}
	 */
	assign<T extends object, K extends keyof T>(target: T, key: K, value: T[K]): void {
		this.capture(target, key);
		target[key] = value;
	}

	/**
	 * Ouvre un geste ou une sous-transaction annulable séparément.
	 * @param {string} label Libellé de la commande.
	 * @returns {void}
	 */
	begin(label: string): void {
		const finish = this.frames.length ? undefined : this.command?.(label);
		this.frames.push({ label, changes: new Map(), finish: finish || undefined });
		if (this.frames.length === 1) this.onChange?.('begin');
	}

	/** Fusionne les modifications locales dans la transaction parente ou dans l'historique. @returns {void} */
	commit(): void {
		if (this.frames.length === 1 && this.frames[0].changes.size)
			this.beforeCommit?.(this.frames[0].changes);
		const frame = this.frames.pop();
		if (!frame) return;
		const parent = this.frames.at(-1);
		for (const [target, fields] of frame.changes) {
			for (const [key, before] of fields) {
				if (Object.is(this.identity(before), this.identity(read(target, key)))) fields.delete(key);
				else if (parent) remember(parent.changes, target, key, before);
			}
			if (!fields.size) frame.changes.delete(target);
		}
		if (parent) return;
		if (frame.changes.size) {
			const finish = frame.finish;
			delete frame.finish;
			if (finish) frame.replay = finish() || undefined;
			const previous = this.undoStack.at(-1);
			if (
				!frame.replay &&
				!previous?.replay &&
				frame.group?.field &&
				previous?.group?.session === frame.group.session &&
				previous.group.field === frame.group.field &&
				!this.redoStack.length
			) {
				for (const [target, fields] of frame.changes)
					for (const [key, before] of fields) remember(previous.changes, target, key, before);
			} else this.undoStack.push({ ...frame, revision: this.current });
			if (this.undoStack.length > 100) this.evict(this.undoStack.shift()!);
			this.redoStack.length = 0;
			this.current = ++this.sequence;
		}
		for (const finish of this.idleWaiters) finish();
		this.onChange?.(frame.changes.size ? 'commit' : undefined);
		if (frame.changes.size) this.onMutation?.();
	}

	/**
	 * @param {Entry} entry Commande qui quitte la pile d'annulation.
	 * @returns {void} Conserve le début de chaque saisie jusqu'à la prochaine écriture indépendante.
	 */
	private evict(entry: Entry): void {
		const session = entry.group?.session;
		const start: Changes | undefined = session && (this.sessionStarts.get(session) ?? new Map());
		if (session && start) this.sessionStarts.set(session, start);
		// Un champ du document ne doit pas prolonger la vie d'une session de saisie fermée.
		const owner = start && new WeakRef(start);
		for (const [target, fields] of entry.changes) {
			let owners = this.sessionFields.get(target);
			if (!owners && !owner) continue;
			if (!owners) this.sessionFields.set(target, (owners = new Map()));
			for (const [key, value] of fields) {
				const previous = owners.get(key)?.deref();
				if (previous && previous !== start) {
					const values = previous.get(target);
					values?.delete(key);
					if (!values?.size) previous.delete(target);
				}
				if (start && owner) {
					remember(start, target, key, value);
					owners.set(key, owner);
				} else owners.delete(key);
			}
		}
	}

	/**
	 * Échange en place valeurs courantes et mémorisées. La longueur est rétablie après les indices.
	 * @param {Changes} changes Valeurs à échanger.
	 * @returns {void}
	 */
	private swap(changes: Changes): void {
		if (changes.size) this.writes++;
		this.ignore(() => {
			for (const [target, fields] of changes) {
				const length = Array.isArray(target) ? target.length : undefined;
				for (const [key, value] of fields) {
					if (length !== undefined && key === 'length') continue;
					fields.set(key, read(target, key));
					if (value === missing) Reflect.deleteProperty(target, key);
					else Reflect.set(target, key, value);
				}
				if (length !== undefined && fields.has('length')) {
					Reflect.set(target, 'length', fields.get('length'));
					fields.set('length', length);
				}
			}
		});
	}

	/**
	 * Rejoue une commande externe sans ajouter une seconde entrée aux piles locales.
	 * @param {() => void} mutate Modifications synchrones.
	 * @returns {() => void} Restauration en cas d’échec de sauvegarde sans saisie intermédiaire.
	 */
	replayExternal(mutate: () => void): () => void {
		if (this.inTransaction) throw Error('CONFLICT');
		const changes: Changes = new Map();
		this.frames.push({ label: 'external', changes });
		try {
			mutate();
		} catch (error) {
			this.swap(changes);
			throw error;
		} finally {
			this.frames.pop();
		}
		const current = this.checkpoint();
		return () => {
			if (current()) this.swap(changes);
		};
	}

	/** Annule la transaction la plus interne. @returns {void} */
	cancel(): void {
		const frame = this.frames.pop();
		if (frame) this.swap(frame.changes);
		if (!this.frames.length) {
			for (const finish of this.idleWaiters) finish();
			this.onChange?.();
		}
	}

	/**
	 * Exécute une commande atomique.
	 * @param {string} label Libellé.
	 * @param {() => T} mutate Mutation.
	 * @param {EditGroup} [group] Identité commune aux saisies successives d'un même champ.
	 * @returns {T} Résultat de la commande.
	 */
	track<T>(label: string, mutate: Synchronous<T>, group?: EditGroup): T {
		this.begin(label);
		if (group) this.frames.at(-1)!.group = group;
		try {
			const result = mutate();
			this.commit();
			return result;
		} catch (error) {
			this.cancel();
			throw error;
		}
	}

	/**
	 * Capture la version avant un calcul différé, sans ouvrir de transaction.
	 * Une restauration ou une écriture hors commande invalide aussi le résultat.
	 * @param {boolean} [withinGesture=false] Tolérer uniquement la poursuite du même geste.
	 * @returns {() => boolean} Vérification à faire juste avant la commande synchrone.
	 */
	checkpoint(withinGesture = false): () => boolean {
		const revision = this.current;
		const writes = this.writes;
		const frame = this.frames.at(-1);
		return () =>
			(!frame || withinGesture) &&
			this.frames.at(-1) === frame &&
			this.current === revision &&
			this.writes === writes;
	}

	/**
	 * Suspend l'enregistrement pendant une opération interne.
	 * @param {() => T} fn Opération.
	 * @returns {T} Résultat.
	 */
	ignore<T>(fn: Synchronous<T>): T {
		this.muted++;
		try {
			return fn();
		} finally {
			this.muted--;
		}
	}

	/**
	 * Déplace une commande entre les piles.
	 * @param {Entry[]} from Pile source.
	 * @param {Entry[]} to Pile destination.
	 * @returns {boolean} Opération effectuée.
	 */
	private move(from: Entry[], to: Entry[]): boolean {
		if (this.frames.length) return false;
		const entry = from.at(-1);
		if (!entry) return false;
		for (const [target, fields] of entry.changes) {
			const guard = this.guards.get(target);
			if (guard)
				for (const key of fields.keys()) if (!guard.allows(guard.field ?? key, true)) return false;
		}
		from.pop();
		this.swap(entry.changes);
		entry.replay?.(from === this.undoStack);
		to.push({ ...entry, revision: this.current });
		this.current = entry.revision;
		this.onChange?.('restore');
		this.onMutation?.();
		return true;
	}

	/**
	 * Annule les saisies de la session sans dépiler les commandes indépendantes.
	 * @param {object} session Identité locale de l'éditeur.
	 * @param {() => void} [afterRestore] Réconcilie les champs dépendants dans la même commande.
	 * @returns {void}
	 */
	cancelSession(session: object, afterRestore?: () => void): void {
		if (this.inTransaction) return;
		while (this.undoStack.at(-1)?.group?.session === session) if (!this.undo()) return;
		// Une commande intercalée reste en place. Ne restaurer que les champs
		// qui n'ont pas été réécrits ensuite par une autre commande.
		const restore: Changes = this.sessionStarts.get(session) ?? new Map();
		this.sessionStarts.delete(session);
		if (!restore.size && !this.undoStack.some((entry) => entry.group?.session === session)) return;
		for (const entry of this.undoStack) {
			for (const [target, fields] of entry.changes)
				for (const [key, value] of fields) {
					if (entry.group?.session === session) remember(restore, target, key, value);
					else restore.get(target)?.delete(key);
				}
		}
		if (!restore.size) return;
		this.track('cancel editing session', () => {
			for (const [target, fields] of restore)
				for (const key of fields.keys()) this.capture(target, key);
			this.swap(restore);
			afterRestore?.();
		});
	}

	/** @returns {boolean} Commande annulée. */
	undo(): boolean {
		return this.move(this.undoStack, this.redoStack);
	}

	/** @returns {boolean} Commande rétablie. */
	redo(): boolean {
		return this.move(this.redoStack, this.undoStack);
	}

	/** Abandonne les gestes et libère les références retenues. @returns {void} */
	clear(): void {
		while (this.frames.length) this.cancel();
		this.undoStack.length = 0;
		this.redoStack.length = 0;
		this.sessionStarts = new WeakMap();
		this.sessionFields = new WeakMap();
		this.current = this.saved = ++this.sequence;
		this.writes++;
		this.onChange?.('restore');
	}
}
