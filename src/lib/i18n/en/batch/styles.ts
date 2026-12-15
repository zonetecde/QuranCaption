export default {
	globalActions: 'Global actions',
	setBackground: 'Set background',
	setBackgroundForSelectedProjects: 'Set background for selected projects',
	setBackgroundScope:
		'Replace the video track of the {count:number} selected {{count:project|projects}}.',
	chooseBackgroundImage: 'Choose an image',
	chooseBackgroundVideo: 'Choose a video',
	backgroundImage: 'Background image',
	backgroundVideo: 'Background video',
	backgroundSet: 'Background set for all selected projects.',
	backgroundSetWithFailures:
		'Background replacement finished with {failed:number} {{failed:failure|failures}}.',
	applyStyle: 'Apply style',
	applyStyleToSelectedProjects: 'Apply style to selected projects',
	selectSavedPreset: 'Select a saved preset',
	noSavedPresets: 'No saved preset is available.',
	styleSelectedProjectsScope:
		'This action will update the {count:number} selected {{count:project|projects}}.',
	existingStylesReplaced: 'Existing styles will be replaced by the selected preset.',
	applyingStyleProgress: 'Applying style: {completed} / {total} completed · {failed} failed',
	styleApplied: 'Style applied to all selected projects.',
	styleAppliedWithFailures:
		'Style application finished with {failed:number} {{failed:failure|failures}}.'
} as const;
