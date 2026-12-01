# Prompt prêt à lancer • J1

Implémente la première tranche verticale de Quran Caption V4 dans un sous-projet neuf v4/, en C++ et
Qt Quick/QML. Préserve la branche, les projets et le code V3. Lis les règles du dépôt et
docs/v4/{architecture,editor-ux,rendering-and-export,validation,implementation-roadmap}.md. Livre
J1a–J1e, correspondant à P01, M01, M04, Q01, L03, X01, X03 et MB01. Le résultat attendu est une
application utilisable, pour les deux parcours manuels, du sélecteur de média à la lecture externe
des deux MP4.

1. Relever les kits Qt 6/CMake et Android SDK/NDK disponibles, les encodeurs AVC/AAC réellement
   inclus et les conditions de distribution. Épingler les versions qui passent la compilation.
   Prévoir des cibles desktop Windows/macOS/Linux et Android ARM64, avec un moteur commun. Utiliser
   un projet et des données de test isolés.
2. À « Nouveau projet », proposer « Récitation du Coran » et « Vidéo à sous-titrer ». Persister
   cette préférence d’outils initiaux dans le manifeste commun. Utiliser une seule session, une
   timeline, un inspecteur et une sauvegarde atomique. Importer soit un fichier audio local, soit un
   court MP4 parlé 720p30 avec ses flux image et audio, y compris via URI Android.
3. Donner au clip son ID, ses temps et son style communs, puis une charge FreeText éditable ou
   QuranFragment avec lecture, référence, plage de mots et version de corpus. Les deux contenus sont
   autorisés dans tout projet. Permettre saisie, correction, placement et undo/redo. Charger
   l’extrait de corpus et sa police à la première demande coranique. Préparer les runs avant le
   rendu et tester le chemin entièrement libre avec corpus inaccessible.
4. Mettre le fond uni sous la récitation et conserver l’image animée du MP4 parlé. Utiliser un seul
   évaluateur de timeline et raster pour l’aperçu QML et l’export. Montrer les outils de mots ou le
   champ de texte en fonction de la sélection ; prévoir inspecteur desktop et feuille tactile.
   Localiser les commandes dans toutes les langues prises en charge.
5. Exporter le projet court en MP4 AVC/AAC 720p30, progression par PTS, worker annulable, fichiers
   temporaires privés et publication seulement après validation. Supporter un encodeur AVC
   utilisable sur chaque plateforme sélectionnée, vérifier à l’ouverture du job. Sur Android copier
   le flux de l’URI d’entrée une fois, publier via sélecteur système et proposer ouvrir/partager.
   Expliquer refus de permission, disque plein ou codec indisponible et permettre une nouvelle
   tentative.
6. Rejouer depuis l’interface les cas V1 (Court) et V1b (MP4 parlé avec phrase saisie à la main) de
   validation.md sur desktop et téléphone Android physique. Contrôler par ffprobe les deux flux et
   la durée, décoder une image avant, pendant et après chaque sous-titre et comparer au moniteur.
   Tester également une annulation, un second export, la réouverture et un undo/redo. Ajouter les
   tests ciblés du temps et des commandes, vérifier hors ligne. Capturer pour chaque cible la
   commande de build, l’OS, le kit, le résultat de lecture, la durée et l’écart de synchronisation.
   Si un kit, un appareil ou une signature manque, terminer les vérifications disponibles et
   identifier précisément la qualification restante.

Remettre le sous-projet, les commandes reproductibles et une matrice V1/V1b par plateforme. Les deux
projets doivent se sauvegarder, se rouvrir, s’afficher dans le même moniteur et s’exporter via le
même pipeline. Réserver au J3 le choix d’un extrait de traduction publiée ; la transcription, la
correction assistée, la traduction automatique et la détection sont des tâches J4. Ne créer aucun
commit sans demande explicite.
