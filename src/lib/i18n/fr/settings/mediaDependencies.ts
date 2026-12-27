export default {
	mediaDependencies: {
		title: 'Outils multimédias',
		description:
			'Installez les outils dont vous avez besoin. Ils restent disponibles après les mises à jour de Quran Caption.',
		media: 'Nécessaires pour l’aperçu, l’import, le traitement audio et l’export vidéo.',
		youtube: 'Facultatif. Télécharge l’audio et la vidéo depuis les sites pris en charge.',
		runtime:
			'Facultatif. Les téléchargements YouTube utilisent Deno ou une version compatible de Node.js.',
		checking: 'Détection des outils multimédias…',
		install: 'Installer',
		repair: 'Réparer',
		update: 'Mettre à jour',
		recheck: 'Relancer la détection',
		checkUpdates: 'Rechercher des mises à jour',
		noUpdates: 'Les outils multimédias installés sont à jour.',
		requiredForYouTube:
			'Installez les outils multimédias et les composants YouTube pour télécharger depuis ce site.',
		state: {
			installed: 'Installé',
			detected: 'Détecté sur cet appareil',
			missing: 'Manquant',
			incompatible: 'Incompatible ou endommagé'
		},
		phase: {
			downloading: 'Téléchargement…',
			verifying: 'Vérification de l’intégrité…',
			extracting: 'Extraction…',
			testing: 'Test de l’installation…'
		},
		skip: 'Continuer sans installer',
		manual: {
			title: 'Installer FFmpeg manuellement',
			windows: 'Ouvrez PowerShell, collez cette commande et appuyez sur Entrée. WinGet est requis.',
			macos: 'Ouvrez Terminal, collez cette commande et appuyez sur Entrée. Homebrew est requis.',
			linux:
				'Lancez cette commande dans un terminal. Certaines distributions limitent les codecs disponibles.',
			other: 'Installez FFmpeg et FFprobe avec votre gestionnaire de paquets.',
			after:
				'Une fois la commande terminée, cliquez ici sur « {button} », même si FFmpeg était déjà installé.'
		},
		skipWarning:
			'L’aperçu, l’import, le traitement audio et l’export peuvent être indisponibles jusqu’à l’installation des outils multimédias dans les paramètres.',
		error: {
			unavailable: 'L’installation des outils multimédias est indisponible sur cet appareil.',
			busy: 'L’installation de ce composant est déjà en cours.',
			catalogue_changed: 'Le catalogue a changé. Vérifiez la version et réessayez.',
			network: 'Le téléchargement a échoué. Vérifiez votre connexion et réessayez.',
			verification: 'La vérification de l’intégrité a échoué. Relancez le téléchargement.',
			installation: 'L’installation a échoué. Consultez les détails ci-dessous.'
		}
	}
} as const;
