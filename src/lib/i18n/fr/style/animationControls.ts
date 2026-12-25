export default {
	animationControls: {
		designcolor: 'Couleur',
		designaccent: 'Couleur secondaire',
		designsecondary: 'Troisième couleur',
		designopacity: 'Opacité',
		designweight: 'Épaisseur',
		designoffset: 'Position verticale',
		designreach: 'Amplitude',
		designsoftness: 'Diffusion',
		designradius: 'Arrondi',
		designcount: 'Nombre de motifs',
		designtravel: 'Durée du mouvement',
		designpadX: 'Marge horizontale',
		designpadY: 'Marge verticale',
		designstretch: 'Étirement',
		designborderEnabled: 'Afficher la bordure',
		designborderWidth: 'Épaisseur de la bordure',
		designborderOpacity: 'Opacité de la bordure',
		designborderColor: 'Couleur de la bordure',
		designLook: 'Apparence de l’animation',
		designHint:
			'Les dimensions suivent la taille de police. Mets l’épaisseur de la bordure à zéro pour la retirer.',
		designScale: 'Les dimensions sont exprimées en pourcentage de la taille de police.',
		cameratransition: 'Transition',
		cameraNatural: 'Déplacement naturel',
		cameraFade: 'Fondu',
		cameraBoth: 'Déplacement + fondu',
		camerapersist: 'Persistance du mot précédent (%)',
		camerafadeDuration: 'Durée du fondu (%)',
		camerafadeIntensity: 'Intensité du fondu (%)',
		cameragroupHighlight: 'Surligner le groupe entier',
		cameraprevious: 'Mots précédents',
		camerafollowing: 'Mots suivants',
		cameraLink: 'Lier les mots',
		cameraUnlink: 'Délier les mots',
		camerarhythmHelp:
			'Choisit ce que la caméra suit. En automatique, elle suit les mots si leurs horaires sont fiables, sinon le sous-titre entier.',
		cameracountHelp:
			'Nombre de mots cadrés ensemble. Les mots liés à la main restent toujours ensemble.',
		cameratransitionHelp:
			'Le déplacement fait entrer et sortir les mots du cadre. Le fondu les fait apparaître et disparaître progressivement. Tu peux combiner les deux.',
		cameragroupHighlightHelp:
			'Avec la surbrillance mot à mot, tout le groupe s’éclaire en même temps. Désactive cette option pour suivre seulement le mot récité.',
		camerastrengthHelp:
			'Amplifie les mouvements de la scène. Réduis cette valeur pour un trajet plus discret.',
		camerasizeHelp:
			'Taille souhaitée du texte au centre. Le cadrage automatique peut la réduire pour éviter de couper des lettres.',
		camerafovHelp:
			'Un angle plus large montre davantage de la scène et fait paraître les mots plus petits.',
		cameradistanceHelp: 'Augmente cette valeur pour éloigner le texte de la caméra.',
		cameracameraXHelp:
			'Déplace la caméra horizontalement. Les mots proches se décalent davantage que les mots éloignés.',
		cameracameraYHelp: 'Monte ou descend la caméra. Le décalage est plus marqué au premier plan.',
		camerayawHelp:
			'Tourne le texte vers la gauche ou la droite, comme une porte qui pivote. Un côté se rapproche de toi.',
		cameratiltHelp:
			'Incline le texte vers l’avant ou l’arrière. Le haut ou le bas se rapproche de toi.',
		camerarollHelp:
			'Fait tourner le texte à plat, comme les aiguilles d’une montre. À 0°, la ligne reste horizontale.',
		cameraxHelp:
			'Décale tout le texte à gauche ou à droite dans l’image, quelle que soit sa profondeur.',
		camerayHelp:
			'Décale tout le texte vers le haut ou le bas de l’image, quelle que soit sa profondeur.',
		camerareverseHelp:
			'En mode automatique, les mots se déplacent de gauche à droite pour l’arabe et les autres textes lus de droite à gauche, et dans l’autre sens sinon. L’ordre des mots reste le même.',
		cameratravelHelp:
			'Augmente cette durée pour ralentir les entrées et les sorties. Le trajet se raccourcit si la récitation est rapide.',
		camerarelativeHelp:
			'Adapte la durée du trajet à celle de chaque mot ou groupe. Désactive pour choisir une durée en millisecondes.',
		cameraratioHelp:
			'Part de la durée du mot ou du groupe utilisée pour calculer la transition. Plus elle est grande, plus le mouvement est lent.',
		cameraanticipateHelp:
			'Augmente cette valeur pour faire arriver le mot suivant plus tôt, avant le début de sa récitation.',
		camerapersistHelp:
			'Augmente cette valeur pour laisser le mot précédent visible plus longtemps après le début du suivant.',
		camerafadeDurationHelp:
			'Part de la transition consacrée au fondu. À 100 %, le fondu s’étale sur tout le trajet.',
		camerafadeIntensityHelp:
			'Augmente cette valeur pour rendre les mots plus transparents au milieu du fondu.',
		cameraeaseHelp:
			'À 0 %, la progression est régulière. Augmente pour adoucir le départ et l’arrêt de la caméra.',
		cameraholdHelp:
			'Part minimale du temps réservée à la lecture entre deux mouvements. Un palier plus long laisse moins de temps au trajet.',
		cameradriftHelp: 'Ajoute un léger va-et-vient de la caméra, même quand elle reste sur un mot.',
		cameraradiusHelp:
			'Règle le rayon du cercle sur lequel les mots sont disposés autour de la caméra.',
		camerapositionsHelp:
			'Nombre de places sur un tour complet. Plus il y en a, plus les mots sont rapprochés.',
		cameraangleHelp: 'Règle l’angle entre les mots ou leur orientation selon la scène.',
		camerariseHelp: 'Règle l’écart vertical entre les mots. Une valeur négative inverse le relief.',
		cameradepthHelp: 'Accentue l’écart entre les mots proches et ceux qui semblent loin derrière.',
		cameragapHelp: 'Écarte ou rapproche les mots le long du trajet.',
		cameraspreadHelp:
			'Augmente les écarts aléatoires de position pour une disposition moins régulière.',
		cameraoffsetHelp: 'Règle l’amplitude des déplacements latéraux dans le tunnel.',
		cameravanishHelp:
			'Déplace à gauche ou à droite le point d’où semblent surgir les mots au loin.',
		camerabendHelp:
			'Accentue la courbe du trajet. Une valeur négative la courbe dans l’autre sens.',
		cameracolumnsHelp: 'Nombre de mots ou groupes sur chaque ligne avant de passer à la suivante.',
		cameraseedHelp:
			'Change la disposition aléatoire des mots. Reprends le même nombre pour retrouver la même disposition.',
		camerapointsHelp: 'Nombre d’étapes avant que la courbe du trajet se répète.',
		cameraaxisHelp: 'Fait tourner la spirale autour d’un axe horizontal au lieu d’un axe vertical.',
		cameralimitHelp: 'Limite l’éloignement des mots dans la scène pour éviter de grands écarts.',
		camerafloatHelp: 'Règle la distance que les mots parcourent en flottant de haut en bas.',
		camerafitHelp:
			'Ajuste la taille et la position du texte pour le garder dans le cadre pendant la lecture.',
		cameramarginHelp: 'Espace libre que le cadrage automatique réserve autour du texte.',
		cameralightHelp: 'Éclaircit ou assombrit le texte au premier plan.',
		camerawarmthHelp:
			'Une valeur positive tire le texte vers le rouge, une valeur négative vers le bleu.',
		camerapreviousHelp:
			'Nombre de mots ou groupes précédents à garder visibles en plus du croisement.',
		camerafollowingHelp: 'Nombre de mots ou groupes à montrer en avance, avant même la transition.',
		cameraopacityHelp:
			'Réduis cette valeur pour estomper les mots voisins. À 0 %, ils sont masqués hors transition.',
		camerasmallHelp:
			'Taille des mots voisins par rapport au mot suivi. À 50 %, leur taille est réduite de moitié avant la perspective.',
		camerablurHelp: 'Floute les mots voisins pour attirer le regard sur le mot récité.',
		camerafalloffHelp:
			'Plus cette valeur est élevée, plus les mots éloignés deviennent transparents.',
		cameraGuide:
			'Pour cadrer le texte en 3D, utilisez Écran X et Y. La sélection des mots se fait en 2D.',
		cameraTab: '3D',
		cameraNone: 'Aucune 3D',
		cameraInherit: 'Hériter de la piste',
		cameraCompare: 'Désactiver temporairement la 3D',
		cameraEnd: 'Rétablir la 3D',
		cameraPaused: 'Mouvement suspendu par la 3D',
		cameraMissing: 'Sous-titres animés en bloc faute de repères fiables',
		cameraAuto: 'Automatique',
		cameraBlock: 'Par sous-titre',
		cameraWord: 'Mot par mot',
		cameraGroup: 'Groupes de mots',
		camerarhythm: 'Rythme',
		cameracount: 'Mots par groupe',
		camerastrength: 'Amplitude du mouvement',
		camerasize: 'Taille de la cible',
		cameraView: 'Caméra',
		cameraPath: 'Mouvement',
		cameraLook: 'Lisibilité',
		camerafov: 'Champ de vision',
		cameradistance: 'Distance',
		cameracameraX: 'Caméra X',
		cameracameraY: 'Caméra Y',
		camerayaw: 'Rotation horizontale',
		cameratilt: 'Inclinaison',
		cameraroll: 'Roulis',
		camerareverse: 'Direction',
		cameratravel: 'Transition (ms)',
		camerarelative: 'Durée relative',
		cameraratio: 'Transition (%)',
		cameraanticipate: 'Anticipation',
		cameraease: 'Adoucissement',
		camerahold: 'Maintien minimum',
		cameradrift: 'Flottement au repos',
		cameraradius: 'Rayon',
		camerapositions: 'Positions',
		cameraangle: 'Angle',
		camerarise: 'Hauteur',
		cameradepth: 'Profondeur',
		cameragap: 'Espacement',
		cameraspread: 'Dispersion',
		cameraoffset: 'Décalage latéral',
		cameravanish: 'Point de fuite',
		camerabend: 'Courbure',
		cameracolumns: 'Colonnes',
		cameraseed: 'Graine aléatoire',
		camerapoints: 'Points de passage',
		cameraaxis: 'Axe horizontal',
		cameralimit: 'Distance maximale',
		camerafloat: 'Amplitude du flottement',
		cameraneighbors: 'Voisins de chaque côté',
		camerapast: 'Afficher les précédents',
		camerafuture: 'Afficher les suivants',
		cameramargin: 'Marge de sécurité',
		camerafit: 'Cadrage automatique',
		camerax: 'Écran X',
		cameray: 'Écran Y',
		cameraopacity: 'Opacité des voisins',
		camerasmall: 'Taille des voisins',
		camerablur: 'Flou de profondeur',
		cameralight: 'Luminosité',
		camerawarmth: 'Chaleur',
		camerafalloff: 'Atténuation à distance',
		title: 'Animations',
		mix: 'Compositions',
		enterHint: 'Choisissez comment le sous-titre apparaît à l’écran.',
		loopHint: 'Ces animations se répètent pendant toute la durée du sous-titre.',
		outHint: 'Choisissez comment le sous-titre disparaît de l’écran.',
		effectsHint: 'Animez les effets du sous-titre, comme l’ombre, le contour ou la lueur.',
		wholeSubtitle: 'Échos du texte',
		echoColors: 'Couleur de la copie',
		echoSize: 'Taille des copies',
		echoOpacity: 'Opacité des copies',
		echoX: 'Décalage horizontal',
		echoY: 'Décalage vertical',
		echoSizeHelp: '100 % reprend la taille du texte original.',
		echoOpacityHelp: 'Règle la visibilité des copies derrière le sous-titre.',
		echoXHelp: 'Décale les copies horizontalement en pourcentage de la taille de police.',
		echoYHelp: 'Décale les copies verticalement en pourcentage de la taille de police.',
		sceneHint:
			'En mode global, appliquez le rendu complet pour inclure les effets d’écran avec l’arabe et sa traduction.',
		mixHint: 'Ces préréglages regroupent plusieurs animations prêtes à l’emploi.',
		enter: 'Entrée',
		out: 'Sortie',
		loop: 'Continu',
		motion: 'Déplacements',
		scale: 'Échelle et rotation',
		reveal: 'Révélations',
		light: 'Lumière et mots',
		only: 'Animations seules',
		full: 'Style complet',
		replace: 'Remplace',
		active: 'Animations actives',
		empty: 'Sélectionnez un préréglage',
		emptyAnimation: 'Sélectionnez une animation',
		emptyEffect: 'Sélectionnez un effet',
		emptyCamera: 'Sélectionnez un effet 3D',
		inherit: 'Hériter de l’animation globale',
		ms: 'ms',
		clipShort: 'Clip',
		ayahShort: 'Verset',
		wordShort: 'Mot',
		timing: 'Minutage',
		noMatches: 'Aucune animation ni aucun réglage ne correspond à votre recherche.',
		search: 'Rechercher dans les animations',
		sync: 'Synchronisation',
		fixed: 'Durée fixe',
		clip: 'Durée du clip',
		ayah: 'Durée du verset',
		word: 'Repères des mots',
		wholeAyah: 'Une fois par verset',
		duration: 'Durée',
		delay: 'Délai',
		endDelay: 'Avant la fin',
		repeat: 'Cycles',
		continuous: 'En continu',
		pingPong: 'Aller-retour',
		direction: 'Direction',
		textDirection: 'Sens du texte',
		ltr: 'Gauche à droite',
		rtl: 'Droite à gauche',
		reverse: 'Inverser',
		intensity: 'Intensité',
		distance: 'Distance',
		easing: 'Accélération',
		linear: 'Linéaire',
		easeIn: 'Départ lent',
		easeOut: 'Arrivée lente',
		easeInOut: 'Départ et arrivée lents',
		instant: 'Instantané',
		bezier: 'Bézier personnalisée',
		origin: 'Origine',
		unit: 'Animer par',
		block: 'Bloc',
		line: 'Ligne',
		words: 'Mot',
		stagger: 'Décalage',
		fadeIn: 'Fondu d’entrée',
		fadeOut: 'Fondu de sortie',
		glowFadeOut: 'Extinction de la lueur',
		clipFadeOut: 'Fondu en fin de clip',
		moveDuration: 'Durée du déplacement',
		fadeInHelp:
			'Durée d’apparition de l’effet. La capsule reste visible entre deux mots enchaînés. À 0 ms, l’effet apparaît immédiatement.',
		fadeOutHelp:
			'Durée du fondu avant la fin du mot. La capsule s’estompe avant une pause ou à la fin du dernier mot. À 0 ms, la disparition est immédiate.',
		glowFadeOutHelp:
			'Durée pendant laquelle la lueur s’estompe après chaque mot. À 0 ms, elle s’éteint immédiatement.',
		clipFadeOutHelp:
			'L’effet cumulé s’estompe à la fin du sous-titre. À 0 ms, il reste visible jusqu’à la coupe.',
		moveDurationHelp:
			'Temps mis par la capsule pour rejoindre le mot suivant, même sur une autre ligne. À 0 ms, elle s’y place immédiatement.',
		syncHelp:
			'La durée fixe utilise le temps choisi. La durée du clip couvre un seul clip, celle du verset couvre tous ses clips. Les repères des mots suivent la récitation.',
		durationHelp:
			'Temps de l’animation en millisecondes. 500 ms valent une demi-seconde. En continu, cette durée correspond à un cycle.',
		delayHelp: 'Temps à attendre après le début avant de lancer l’animation, en millisecondes.',
		endDelayHelp:
			'La sortie se termine ce nombre de millisecondes avant la fin. Le texte reste masqué pendant le temps restant.',
		wholeAyahHelp:
			'Joue l’entrée sur le premier clip du verset ou la sortie sur le dernier, même si le verset est découpé en plusieurs clips.',
		repeatHelp:
			'Nombre de répétitions dans le temps disponible. Deux cycles en quatre secondes durent deux secondes chacun.',
		continuousHelp: 'Répète l’animation jusqu’à la fin. La durée règle le temps de chaque cycle.',
		pingPongHelp:
			'Chaque cycle joue l’animation à l’aller puis au retour. Sur deux secondes, chaque trajet dure une seconde.',
		directionHelp:
			'Choisit le sens de l’effet. « Sens du texte » suit la lecture, de droite à gauche pour l’arabe.',
		reverseHelp:
			'Inverse le mouvement ou l’ordre d’animation des lignes ou des mots, selon l’effet.',
		intensityHelp:
			'Règle la force de l’effet. La valeur 100 % correspond à son intensité d’origine.',
		distanceHelp:
			'Distance parcourue par le texte. La valeur 100 % conserve la distance du modèle et 50 % la divise par deux.',
		easingHelp:
			'Règle la vitesse au fil de l’animation. Le mode linéaire garde une vitesse constante. On peut aussi ralentir au début, à la fin ou aux deux.',
		unitHelp:
			'Anime le texte en un seul bloc, ligne par ligne ou mot par mot. Le réglage du temps détermine quand ces éléments bougent.',
		staggerHelp:
			'Décale les lignes ou les mots dans le temps. À 0 %, ils bougent ensemble. À 50 %, le dernier est décalé d’un demi-cycle par rapport au premier.',
		originHelp:
			'Point autour duquel le texte tourne ou change de taille. Choisis le centre pour garder le milieu fixe.',
		firstPointHelp:
			'Le premier point règle le début de la courbe. X représente le temps et Y la progression, de 0 à 1.',
		secondPointHelp:
			'Le second point règle la fin de la courbe. X représente le temps et Y la progression, de 0 à 1.',
		scheduleHelp:
			'Clique ou fais glisser le curseur sur une piste pour parcourir la vidéo. Déplace les poignées pour ajuster le début ou la fin de l’animation.',
		schedule: 'Chronologie',
		custom: 'Mes compositions',
		animation: 'Animation',
		missing: 'Repères temporels des mots requis',
		incompatible: 'Indisponible sur ce calque',
		play: 'Aperçu',
		disabled: 'Désactivée',
		enabled: 'Activée'
	}
};
