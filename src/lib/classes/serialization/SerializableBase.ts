/**
 * Classe de base pour la serialization automatique des objets avec des proprietes $state de Svelte 5.
 */
type SerializableDictionary = Record<string, unknown>;

type RegisteredSerializableClass<T extends SerializableBase = SerializableBase> = {
	fromJSON(data: SerializableDictionary): T;
	__className?: string;
	__ignoredProperties?: readonly string[];
	name: string;
	prototype: T;
};

const hasClassName = (value: unknown): value is SerializableDictionary & { __className: string } =>
	typeof value === 'object' &&
	value !== null &&
	typeof (value as { __className?: unknown }).__className === 'string';

const hasFromJSON = <T extends SerializableBase>(
	value: unknown
): value is RegisteredSerializableClass<T> =>
	typeof value === 'function' &&
	typeof (value as { fromJSON?: unknown }).fromJSON === 'function' &&
	typeof (value as { name?: unknown }).name === 'string';

export class SerializableBase {
	// Nom de la classe pour la serialization - doit etre defini dans chaque classe fille.
	static __className = 'SerializableBase';
	// Anciennes proprietes qui ne doivent plus etre chargees ni sauvegardees.
	static __ignoredProperties: readonly string[] = [];

	// Metadonnees pour la deserialisation des objets enfants.
	private static __childClasses = new WeakMap<object, Map<string, RegisteredSerializableClass>>();

	// Registre global des classes pour la deserialisation automatique.
	private static __classRegistry = new Map<string, RegisteredSerializableClass>();

	/**
	 * Enregistre une classe dans le registre global pour permettre la deserialisation automatique.
	 */
	static registerClass(className: string, classConstructor: RegisteredSerializableClass): void {
		this.__classRegistry.set(className, classConstructor);
		classConstructor.__className = className;
	}

	/**
	 * Decore une propriete pour indiquer qu'elle doit etre deserialisee avec une classe specifique.
	 */
	static registerChildClass(
		targetClass: { name: string },
		propertyKey: string,
		childClass: RegisteredSerializableClass
	): void {
		// Deux constructeurs distincts peuvent porter le même nom après minification.
		if (!this.__childClasses.has(targetClass)) {
			this.__childClasses.set(targetClass, new Map());
		}
		this.__childClasses.get(targetClass)?.set(propertyKey, childClass);
	}

	/**
	 * Methode toJSON personnalisee qui capture automatiquement toutes les proprietes,
	 * y compris les proprietes $state de Svelte 5, et traite recursivement les objets imbriques.
	 */
	toJSON(): SerializableDictionary {
		return SerializableBase.serializeObject(this) as SerializableDictionary;
	}

	/**
	 * Extrait les valeurs réactives sans exposer le registre des classes.
	 * @param {SerializableBase} object Racine à exporter.
	 * @param {ReadonlySet<string>} excluded Champs transitoires.
	 * @returns {SerializableDictionary} Données indépendantes.
	 */
	static data(
		object: SerializableBase,
		excluded: ReadonlySet<string> = new Set()
	): SerializableDictionary {
		return this.serializeObject(object, excluded) as SerializableDictionary;
	}

	/**
	 * Serialise recursivement un objet, en ajoutant __className pour tous les objets SerializableBase.
	 * @param {unknown} obj Valeur à sérialiser.
	 * @param {ReadonlySet<string>} [excluded] Champs transitoires du document.
	 * @param {WeakMap<object, [string, PropertyDescriptor][]>} prototypeGetters Accesseurs réutilisés pour cet instantané.
	 * @returns {unknown} Valeurs sérialisables.
	 */
	private static serializeObject(
		obj: unknown,
		excluded?: ReadonlySet<string>,
		prototypeGetters = new WeakMap<object, [string, PropertyDescriptor][]>()
	): unknown {
		if (obj === null || obj === undefined) {
			return obj;
		}

		if (typeof obj !== 'object') {
			return obj;
		}

		if (Array.isArray(obj)) {
			return obj.map((item) => SerializableBase.serializeObject(item, excluded, prototypeGetters));
		}

		if (obj instanceof Date) {
			return obj.toISOString();
		}

		const result: SerializableDictionary = {};
		const ignoredProperties =
			obj instanceof SerializableBase
				? new Set((obj.constructor as typeof SerializableBase).__ignoredProperties ?? [])
				: null;
		if (!excluded && obj instanceof SerializableBase) {
			let className: string | null = null;

			for (const [registeredName, registeredClass] of SerializableBase.__classRegistry.entries()) {
				if ((obj.constructor as unknown) === registeredClass) {
					className = registeredName;
					break;
				}
			}

			if (!className) {
				const constructorName = obj.constructor.name;
				if (SerializableBase.__classRegistry.has(constructorName)) {
					className = constructorName;
				}
			}

			if (!className) {
				const ctor = obj.constructor as { __className?: string; name: string };
				className = ctor.__className ?? ctor.name;
			}

			result.__className = className;
		}

		const instance = obj as SerializableDictionary;
		for (const key in instance) {
			if (Object.prototype.hasOwnProperty.call(instance, key)) {
				if (ignoredProperties?.has(key) || (obj instanceof SerializableBase && excluded?.has(key)))
					continue;
				const value = instance[key];
				if (typeof value !== 'function') {
					result[key] = SerializableBase.serializeObject(value, excluded, prototypeGetters);
				}
			}
		}

		if (obj instanceof SerializableBase) {
			let proto: object | null = Object.getPrototypeOf(instance);
			while (proto && proto !== Object.prototype) {
				let getters = prototypeGetters.get(proto);
				if (!getters) {
					getters = Object.entries(Object.getOwnPropertyDescriptors(proto)).filter(
						([key, descriptor]) => key !== 'constructor' && descriptor.get
					);
					prototypeGetters.set(proto, getters);
				}

				for (const [key, descriptor] of getters) {
					if (
						ignoredProperties?.has(key) ||
						(obj instanceof SerializableBase && excluded?.has(key))
					)
						continue;

					if (descriptor.get && !Object.prototype.hasOwnProperty.call(result, key)) {
						try {
							const value = descriptor.get.call(instance);
							if (value !== undefined && typeof value !== 'function') {
								result[key] = SerializableBase.serializeObject(value, excluded, prototypeGetters);
							}
						} catch (_error) {
							if (excluded) throw _error;
							// Ignore getter access errors.
						}
					}
				}

				proto = Object.getPrototypeOf(proto);
			}
		}

		return result;
	}

	/**
	 * Methode utilitaire pour restaurer les proprietes depuis un objet plain.
	 */
	static fromJSON<T extends SerializableBase>(
		this: RegisteredSerializableClass<T>,
		data: SerializableDictionary
	): T {
		const className = typeof data.__className === 'string' ? data.__className : undefined;
		const registeredClass =
			className && SerializableBase.__classRegistry.has(className)
				? SerializableBase.__classRegistry.get(className)
				: undefined;
		const targetClass = (
			hasFromJSON<T>(registeredClass) ? registeredClass : this
		) as RegisteredSerializableClass<T>;

		let instance: T;
		try {
			// Important: call the constructor so private fields are initialized.
			instance = new (targetClass as unknown as { new (): T })();
		} catch {
			// Fallback for unusual classes that cannot be constructed without args.
			instance = Object.create(targetClass.prototype) as T;
		}
		const writableInstance = instance as unknown as SerializableDictionary;
		const childClasses = SerializableBase.__childClasses.get(targetClass);
		const ignoredProperties = new Set(targetClass.__ignoredProperties ?? []);

		for (const key in data) {
			if (
				!Object.prototype.hasOwnProperty.call(data, key) ||
				key === '__className' ||
				ignoredProperties.has(key)
			) {
				continue;
			}

			const value = data[key];
			if (childClasses?.has(key)) {
				const childClass = childClasses.get(key);
				if (Array.isArray(value)) {
					writableInstance[key] = value.map((item) => {
						if (item && typeof item === 'object') {
							if (hasClassName(item) && SerializableBase.__classRegistry.has(item.__className)) {
								const itemClass = SerializableBase.__classRegistry.get(item.__className);
								if (hasFromJSON(itemClass)) return itemClass.fromJSON(item);
							}
							if (childClass && hasFromJSON(childClass)) return childClass.fromJSON(item);
						}
						return item;
					});
				} else if (value && typeof value === 'object') {
					if (hasClassName(value) && SerializableBase.__classRegistry.has(value.__className)) {
						const itemClass = SerializableBase.__classRegistry.get(value.__className);
						writableInstance[key] = hasFromJSON(itemClass) ? itemClass.fromJSON(value) : value;
					} else if (childClass && hasFromJSON(childClass)) {
						writableInstance[key] = childClass.fromJSON(value as SerializableDictionary);
					} else {
						writableInstance[key] = value;
					}
				} else if (
					typeof value === 'string' &&
					['createdAt', 'updatedAt', 'lastUpdated'].includes(key) &&
					SerializableBase.isDateString(value)
				) {
					writableInstance[key] = new Date(value);
				} else {
					writableInstance[key] = value;
				}
				continue;
			}

			if (value && typeof value === 'object' && !Array.isArray(value) && hasClassName(value)) {
				if (SerializableBase.__classRegistry.has(value.__className)) {
					const itemClass = SerializableBase.__classRegistry.get(value.__className);
					writableInstance[key] = hasFromJSON(itemClass) ? itemClass.fromJSON(value) : value;
				} else {
					writableInstance[key] = value;
				}
			} else if (Array.isArray(value)) {
				writableInstance[key] = value.map((item) => {
					if (item && typeof item === 'object' && hasClassName(item)) {
						if (SerializableBase.__classRegistry.has(item.__className)) {
							const itemClass = SerializableBase.__classRegistry.get(item.__className);
							if (hasFromJSON(itemClass)) {
								return itemClass.fromJSON(item);
							}
						}
					}
					return item;
				});
			} else if (value && typeof value === 'object' && !Array.isArray(value)) {
				const deserializedDict: SerializableDictionary = {};
				for (const dictKey in value) {
					if (Object.prototype.hasOwnProperty.call(value, dictKey)) {
						const dictValue = (value as SerializableDictionary)[dictKey];
						if (
							dictValue &&
							typeof dictValue === 'object' &&
							hasClassName(dictValue) &&
							SerializableBase.__classRegistry.has(dictValue.__className)
						) {
							const itemClass = SerializableBase.__classRegistry.get(dictValue.__className);
							deserializedDict[dictKey] = hasFromJSON(itemClass)
								? itemClass.fromJSON(dictValue)
								: dictValue;
						} else {
							deserializedDict[dictKey] = dictValue;
						}
					}
				}
				writableInstance[key] = deserializedDict;
			} else if (
				typeof value === 'string' &&
				['createdAt', 'updatedAt', 'lastUpdated'].includes(key) &&
				SerializableBase.isDateString(value)
			) {
				writableInstance[key] = new Date(value);
			} else {
				writableInstance[key] = value;
			}
		}

		return instance;
	}

	/**
	 * Methode utilitaire pour deserialiser automatiquement n'importe quel objet
	 * sans avoir a specifier la classe.
	 */
	static deserialize(data: unknown): unknown {
		if (!data || typeof data !== 'object') {
			return data;
		}

		if (Array.isArray(data)) {
			return data.map((item) => SerializableBase.deserialize(item));
		}

		if (hasClassName(data) && SerializableBase.__classRegistry.has(data.__className)) {
			const targetClass = SerializableBase.__classRegistry.get(data.__className);
			if (hasFromJSON(targetClass)) {
				return targetClass.fromJSON(data);
			}
		}

		return data;
	}

	/**
	 * Clone l'objet en passant par la serialisation/deserialisation.
	 */
	clone<T extends SerializableBase>(this: T): T {
		const constructorFn = this.constructor as unknown as {
			fromJSON(data: SerializableDictionary): T;
		};
		const data = this.toJSON();
		return constructorFn.fromJSON(data);
	}

	/**
	 * Verifie si une chaine de caracteres represente une date ISO valide.
	 */
	private static isDateString(value: string): boolean {
		const isoDateRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z?$/;
		if (!isoDateRegex.test(value)) {
			return false;
		}

		const date = new Date(value);
		return !Number.isNaN(date.getTime());
	}
}
