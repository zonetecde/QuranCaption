export default {
	globalActions: 'Actions globales',
	setBackground: 'Définir le fond',
	setBackgroundForSelectedProjects: 'Définir le fond des projets sélectionnés',
	setBackgroundScope:
		'Remplacer la piste vidéo de la sélection ({count} {{count:projet|projets}}).',
	chooseBackgroundImage: 'Choisir une image',
	chooseBackgroundVideo: 'Choisir une vidéo',
	backgroundImage: 'Image de fond',
	backgroundVideo: 'Vidéo de fond',
	backgroundSet: 'Fond défini pour tous les projets sélectionnés.',
	backgroundSetWithFailures: 'Remplacement du fond terminé avec {failed} {{failed:échec|échecs}}.',
	applyStyle: 'Appliquer un style',
	applyStyleToSelectedProjects: 'Appliquer un style aux projets sélectionnés',
	selectSavedPreset: 'Sélectionner un preset sauvegardé',
	noSavedPresets: 'Aucun preset sauvegardé n’est disponible.',
	styleSelectedProjectsScope:
		'Cette action modifiera la sélection ({count} {{count:projet|projets}}).',
	existingStylesReplaced: 'Les styles existants seront remplacés par le preset sélectionné.',
	applyingStyleProgress:
		'Application du style : {completed} / {total} terminés · {failed} en échec',
	styleApplied: 'Style appliqué à tous les projets sélectionnés.',
	styleAppliedWithFailures: 'Application du style terminée avec {failed} {{failed:échec|échecs}}.'
} as const;
