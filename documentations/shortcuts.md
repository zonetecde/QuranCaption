# Ajouter un raccourci desktop

1. Dans `src/lib/services/shortcutKeys.ts`, ajoute un identifiant unique au groupe de `catalog`. Le
   premier élément est le contexte, suivi des combinaisons par défaut. Par exemple,
   `CENTER_PLAYHEAD: ['timeline']` laisse la touche libre. Réutilise un contexte existant si
   possible. Garde les identifiants stables. Au démarrage, `restoreShortcuts` complète les actions
   absentes de `settings.json` et conserve les touches existantes (`keys: []` désactive l’action).
   Aucun changement de version ni ajout dans `MigrationService` n’est nécessaire.
2. Dans `src/lib/i18n/shortcutKey.ts`, associe l’action à un libellé traduit via `actionLabel`.
   Vérifie que `actionDescription` décrit son effet et que `contextLabel` indique les onglets et
   conditions d’utilisation. Complète les libellés et les aides dans
   `src/lib/i18n/{en,ar,fr,id}/settings/shortcuts.ts` et `shortcutActions.ts`.
3. Dans le composant qui porte l’action, réutilise la fonction du bouton et retourne la
   désinscription depuis `$effect`, comme dans `TimelineNavigation.svelte`.

```svelte
<script lang="ts">
	const key = $derived(globalState.settings?.shortcuts.TIMELINE.CENTER_PLAYHEAD);
	$effect(() => {
		if (desktopShortcuts && key)
			return ShortcutService.registerShortcut({ key, onKeyDown: center });
	});
</script>

<button onclick={center} title={shortcutTitle($labels.centerPlayhead(), key?.keys)}>
	{$labels.centerPlayhead()}
</button>
```

Dans un menu, passe `shortcut={key?.keys}` à `MenuItem`. Évite les touches en dur et les écouteurs
globaux supplémentaires. Vérifie que la réaffectation change à la fois l’affichage et l’action, et
que le bouton reste utilisable sur mobile sans indication clavier.
