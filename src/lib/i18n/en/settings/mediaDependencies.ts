export default {
	mediaDependencies: {
		title: 'Media tools',
		description: 'Install the tools you need. They stay available when Quran Caption is updated.',
		media: 'Required for preview, import, audio processing and video export.',
		youtube: 'Optional. Downloads audio and video from supported sites.',
		runtime: 'Optional. YouTube downloads use Deno or a compatible Node.js installation.',
		checking: 'Checking media tools…',
		install: 'Install',
		repair: 'Repair',
		update: 'Update',
		recheck: 'Detect again',
		checkUpdates: 'Check for updates',
		noUpdates: 'Your installed media tools are up to date.',
		requiredForYouTube: 'Install the media and YouTube tools to download from this site.',
		state: {
			installed: 'Installed',
			detected: 'Detected on this device',
			missing: 'Missing',
			incompatible: 'Incompatible or damaged'
		},
		phase: {
			downloading: 'Downloading…',
			verifying: 'Verifying integrity…',
			extracting: 'Extracting…',
			testing: 'Testing the installation…'
		},
		skip: 'Continue without installing',
		manual: {
			title: 'Install FFmpeg manually',
			windows: 'Open PowerShell, paste this command and press Enter. Requires WinGet.',
			macos: 'Open Terminal, paste this command and press Return. Requires Homebrew.',
			linux: 'Run this command in a terminal. Some distributions limit the available codecs.',
			other: 'Use your package manager to install FFmpeg and FFprobe.',
			after: 'Once finished, click “{button}” here, even if FFmpeg was already installed.'
		},
		skipWarning:
			'Preview, import, audio processing and export may be unavailable until you install the media tools in Settings.',
		error: {
			unavailable: 'Media tool installation is unavailable on this device.',
			busy: 'This component is already being installed.',
			catalogue_changed: 'The catalogue changed. Check the version and try again.',
			network: 'The download could not be completed. Check your connection and try again.',
			verification: 'The integrity check failed. Try the download again.',
			installation: 'Installation failed. Open the details below to see what went wrong.'
		}
	}
} as const;
