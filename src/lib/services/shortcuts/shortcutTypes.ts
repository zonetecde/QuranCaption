export interface ShortcutActionDefinition {
	keys: string[];
}

export type ShortcutActionsMap = Record<string, Record<string, ShortcutActionDefinition>>;
