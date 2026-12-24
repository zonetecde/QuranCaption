export default {
	animationControls: {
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
		empty: 'Choisissez un préréglage dans la bibliothèque',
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
