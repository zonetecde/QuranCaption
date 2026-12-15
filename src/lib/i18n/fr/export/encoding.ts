export default {
	exportPerformance: 'Performance d’export',
	chooseCpuUsage:
		'Choisissez le profil adapté à votre objectif : tests rapides, export final plus propre ou CPU moins sollicité.',
	videoCodec: 'Codec vidéo',
	h264Compatibility: 'H.264 - compatibilité maximale',
	h265SmallerFiles: 'H.265 / HEVC - fichiers plus petits',
	videoCodecDescription:
		'H.265 peut réduire la taille du fichier, mais H.264 reste l’option la plus compatible. Les exports transparents utilisent leur propre codec.',
	parallelCaptureWorkers: 'Workers de capture parallèle',
	fastest: 'Le plus rapide',
	balanced: 'Équilibré',
	balancedDescription:
		'Utilise l’encodage GPU pour exporter plus rapidement, mais peut provoquer de légères déformations visuelles.',
	lowCpu: 'Qualité maximale',
	lowCpuDescription:
		'Garantit la meilleure qualité grâce à un encodage logiciel uniquement par le CPU, mais exporte plus lentement.',
	fileNotFound: 'Fichier introuvable',
	exportedFileNotFound:
		'Le fichier exporté est introuvable. Il a peut-être été déplacé ou supprimé.',
	overwriteExistingVideo:
		'Une vidéo exportée portant le même nom existe déjà. Elle sera écrasée. Continuer ?'
} as const;
