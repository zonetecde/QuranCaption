export default {
	styleDescription: {
		'video-dimension': 'Qualité et orientation de la vidéo',
		'media-fill': 'Recadrer les vidéos et images de fond pour remplir tout le cadre',
		'media-scale': 'Zoomer le média de fond',
		'media-rotation': 'Faire pivoter le média de fond en degrés',
		'media-position-x': 'Déplacer le média de fond horizontalement par rapport au centre',
		'media-position-y': 'Déplacer le média de fond verticalement par rapport au centre',
		'fade-duration': 'Durée de l’effet de fondu entrée/sortie en millisecondes',
		'video-and-audio-fade':
			'Configurer le fondu d’entrée/sortie pour la vidéo et l’audio à l’export.',
		'video-clip-transition': 'Transition entre les clips vidéo de la timeline.',
		'video-clip-transition-duration':
			'Durée par défaut des transitions entre clips vidéo en millisecondes. En mode Crossfade, chaque fondu croisé peut être ajusté individuellement en déplaçant les clips dans la timeline. Le résultat peut ne pas s’afficher correctement dans la prévisualisation vidéo, mais il sera correct dans la vidéo exportée.',
		'anti-collision': 'Empêcher le chevauchement des sous-titres',
		spacing: 'Espacement minimum entre les sous-titres (en pixels)',
		overlay: 'Ajouter une superposition de couleur sur la vidéo',
		'overlay-enable': 'Activer ou désactiver la superposition',
		'overlay-color': 'Couleur de la superposition',
		'overlay-opacity': 'Opacité de la superposition',
		'background-overlay-mode': 'Choisir la direction ou la forme du fondu de superposition',
		'background-overlay-fade-intensity':
			'Contrôle l’intensité du fondu lorsque le mode n’est pas uniforme',
		'background-overlay-fade-coverage': 'Contrôle la part de la superposition occupée par le fondu',
		'background-overlay-fade-softness':
			'Contrôle la progressivité de la transition entre les zones légères et fortes',
		'background-overlay-fade-curve': 'Choisir la progression de l’opacité pendant la transition',
		'background-overlay-fade-invert': 'Échanger les zones fortes et légères du fondu',
		'background-overlay-fade-position-x': 'Déplacer horizontalement le centre du fondu',
		'background-overlay-fade-position-y': 'Déplacer verticalement le centre du fondu',
		'background-overlay-fade-width':
			'Contrôler la taille horizontale des fondus radiaux et de coins',
		'background-overlay-fade-height':
			'Contrôler la taille verticale des fondus radiaux et de coins',
		'overlay-blur': 'Niveau de flou de la superposition',
		'video-frame-enable': 'Activer ou désactiver un cadre global autour de la vidéo',
		'video-frame-content-above':
			'Afficher les sous-titres et les éléments visuels au-dessus du cadre tout en conservant la superposition en dessous',
		'video-frame-color': 'Choisir la couleur du cadre global de la vidéo',
		'video-frame-vertical-size': 'Définir en pourcentage l’épaisseur du cadre en haut et en bas',
		'video-frame-horizontal-size':
			'Définir en pourcentage l’épaisseur du cadre à gauche et à droite',
		'video-frame-radius': 'Arrondir en pourcentage les angles intérieurs du cadre vidéo',
		'video-frame-softness': 'Adoucir en pourcentage le bord intérieur du cadre vidéo',
		'overlay-custom-css': 'Ajouter du CSS personnalisé à la superposition (ex. animations)',
		'surah-name': 'Contrôler l’affichage du nom de la sourate',
		'show-surah-name': 'Afficher ou masquer le nom de la sourate',
		'surah-name-always-show': 'Toujours afficher le nom de la sourate (ignorer le minutage)',
		'surah-name-time-appearance': 'Modifier l’heure d’apparition du nom de la sourate',
		'surah-name-time-disappearance': 'Modifier l’heure de disparition du nom de la sourate',
		'surah-name-vertical-position':
			'Modifier la position verticale du nom de la sourate (pixels depuis le centre)',
		'surah-name-horizontal-position':
			'Modifier la position horizontale du nom de la sourate (pixels depuis le centre)',
		'surah-name-format':
			'Format d’affichage du nom de la sourate. Balises prises en charge : <number>, <surah>, <transliteration>, <translation>, <min-range>, <max-range>, <translation-[language-code]>, <br>.',
		'surah-show-arabic': 'Afficher le nom de la sourate en arabe',
		'surah-show-latin': 'Afficher du texte latin supplémentaire (voir Format du texte latin)',
		'surah-calligraphy-style': 'Choisir la police de calligraphie du nom de la sourate',
		'surah-size': 'Échelle de la calligraphie de la sourate',
		'surah-latin-spacing':
			'Ajuster l’espacement entre le nom arabe de la sourate et son équivalent latin',
		'surah-opacity': 'Ajuster l’opacité du nom de la sourate',
		'surah-latin-text-style':
			'Apparence commune à la calligraphie arabe et au texte latin ; la police, sa taille et la casse concernent uniquement le texte latin.',
		'reciter-name': 'Contrôler l’affichage du nom du récitateur',
		'show-reciter-name': 'Afficher ou masquer le nom du récitateur',
		'reciter-name-always-show': 'Toujours afficher le nom du récitateur (ignorer le minutage)',
		'reciter-name-time-appearance': 'Modifier l’heure d’apparition du nom du récitateur',
		'reciter-name-time-disappearance': 'Modifier l’heure de disparition du nom du récitateur',
		'reciter-name-vertical-position':
			'Modifier la position verticale du nom du récitateur (pixels depuis le centre)',
		'reciter-name-horizontal-position':
			'Modifier la position horizontale du nom du récitateur (pixels depuis le centre)',
		'reciter-name-format':
			'Format d’affichage du nom du récitateur. Balises prises en charge : <number>, <transliteration>, <arabic>, <br>.',
		'reciter-show-arabic': 'Afficher le nom du récitateur en arabe',
		'reciter-show-latin': 'Afficher du texte latin supplémentaire (voir Format du texte latin)',
		'reciter-size': 'Taille de la calligraphie arabe du nom du récitateur',
		'reciter-latin-spacing':
			'Ajuster l’espacement entre le nom arabe du récitateur et son équivalent latin',
		'reciter-opacity': 'Ajuster l’opacité du nom du récitateur',
		'reciter-latin-text-style':
			'Apparence commune à la calligraphie arabe et au texte latin ; la police, sa taille et la casse concernent uniquement le texte latin.',
		'ayah-container': 'Ajouter une image d’arrière-plan décorative derrière le verset',
		'ayah-container-image': 'Sélectionner une image de conteneur décorative pour le verset',
		'ayah-container-vertical-position':
			'Modifier la position verticale du conteneur (pixels depuis le centre)',
		'ayah-container-horizontal-position':
			'Modifier la position horizontale du conteneur (pixels depuis le centre)',
		'ayah-container-width':
			'Largeur du conteneur en pourcentage (étire l’image si le ratio n’est pas respecté)',
		'ayah-container-height':
			'Hauteur du conteneur en pourcentage (étire l’image si le ratio n’est pas respecté)',
		'ayah-container-stretch':
			'Étirer l’image pour remplir le conteneur (sinon elle s’ajuste en préservant le ratio)',
		'verse-number-text-style': 'Modifier le style d’affichage du numéro de verset',
		'custom-text':
			'Ajouter un texte sur la vidéo. Balises prises en charge : <number>, <surah>, <verse>, <min-range>, <max-range>, <transliteration>, <translation>, <arabic>, <translation-[language-code]>, <br>.',
		'custom-text-composite': 'Personnaliser les styles de texte',
		'custom-image': 'Ajouter une image sur la vidéo',
		filepath: 'Chemin vers le fichier image',
		'above-overlay':
			'Faire apparaître l’image au-dessus/en dessous de la superposition d’arrière-plan',
		'always-show': 'Toujours afficher (ignorer le minutage)',
		'time-appearance': 'Modifier l’heure d’apparition',
		'time-disappearance': 'Modifier l’heure de disparition',
		'salawat-as-symbol':
			'Afficher les prières arabes complètes sur le Prophète avec ﷺ sans modifier le texte source ni les temps des mots. S’applique au texte normal et aux citations.',
		'text-orientation':
			'Choisissez le sens de lecture des sous-titres, de gauche à droite ou de droite à gauche.',
		'speaker-name': 'Contrôler l’affichage du nom de l’intervenant',
		'show-speaker-name': 'Afficher ou masquer le nom de l’intervenant',
		'speaker-name-always-show': 'Toujours afficher le nom de l’intervenant (ignorer le minutage)',
		'speaker-name-time-appearance': 'Modifier le moment d’apparition du nom de l’intervenant',
		'speaker-name-time-disappearance': 'Modifier le moment de disparition du nom de l’intervenant',
		'speaker-name-vertical-position':
			'Modifier la position verticale du nom du intervenant (pixels depuis le centre)',
		'speaker-name-horizontal-position':
			'Modifier la position horizontale du nom du intervenant (pixels depuis le centre)',
		'speaker-name-format':
			'Format du nom de l’intervenant. Utilisez <arabic> et <transliteration> pour le personnaliser.',
		'speaker-show-arabic': 'Afficher le nom de l’intervenant en arabe',
		'speaker-show-latin': 'Afficher du texte latin supplémentaire (voir Format du texte latin)',
		'speaker-size': 'Taille du nom calligraphié de l’intervenant en arabe',
		'speaker-latin-spacing':
			'Espacement entre le nom arabe de l’intervenant et son équivalent latin',
		'speaker-opacity': 'Ajuster l’opacité du nom de l’intervenant',
		'speaker-latin-text-style': 'Style de la translittération latine du nom de l’intervenant',
		'time-ranges': 'Configurer plusieurs plages d’apparition'
	}
} as const;
