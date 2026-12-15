export default {
	allEligibleProjectsExported: 'All eligible projects were exported.',
	someProjectsCouldNotBeExported: 'Some projects could not be exported.',
	exportAll: 'Export all',
	exportAllProjects: 'Export all projects',
	anotherBatchOperationActive: 'Another batch operation is modifying the projects.',
	exportCurrentlyRunning: 'Export is currently running.',
	usingEachProjectSavedSettings: "Using each project's saved export settings.",
	inspectingExportProjects: 'Inspecting projects before export…',
	readyToExport: 'Ready to export: {count}',
	notReadyToExport: 'Not ready to export: {count}',
	selectOutputFolder: 'Select output folder',
	exportReadyProjects: 'Export the {count} ready project(s)',
	exportSelectedProjects: 'Export {count} project(s)',
	exportNonReadyProjects: 'Include non-ready projects',
	exportNonReadyWarning:
		'They will be queued anyway and may fail. Missing projects and projects already exporting remain excluded.',
	exportReasonPROJECT_MISSING: 'Project not found',
	exportReasonMEDIA_NOT_READY: 'Media is missing',
	exportReasonAUDIO_TRACK_EMPTY: 'Audio track is empty',
	exportReasonINVALID_DURATION: 'Media duration is invalid',
	exportReasonSUBTITLES_MISSING: 'Subtitles are missing',
	exportReasonEXPORT_ACTIVE: 'An export is already active',
	exportReasonASSET_MISSING: 'A media asset file is missing',
	exportReasonEXPORT_SETTINGS_INVALID: 'Saved export settings are invalid',
	exportingProjectsProgress:
		'Exporting projects: {completed} / {total} completed · {failed} failed',
	currentExportProject: 'Current project: {project}'
} as const;
