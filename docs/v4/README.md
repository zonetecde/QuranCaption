# Quran Caption V4 • Dossier de conception

Quran Caption V4 intègre Minbar Caption dans une seule application C++/Qt Quick. À la création, «
Récitation du Coran » ouvre les outils de versets, fragments, mot à mot et éditions publiées. «
Vidéo à sous-titrer » ouvre le travail sur la parole, la correction et la traduction. Le choix règle
les outils affichés au départ. La même piste peut porter une phrase libre puis une āya avec son
extrait traduit.

La [feuille de route](implementation-roadmap.md) comporte **60 étapes**, chacune avec un résultat et
un contrôle de fin. Une préparation préalable (00) conserve uniquement `README.md`, `docs/` et
`.git` à la racine de la branche V4. Initialiser ensuite le projet C++/Qt directement à cette racine
(01), vérifier le démarrage Android (02), puis construire l’accueil (03) et la page principale de
l’éditeur (07). La recette de l’éditeur en aperçu arrive à 54. Les exports occupent les dernières
étapes, avec le premier MP4 desktop à 57 et Android à 58. Les deux parcours restent testés de bout
en bout à la livraison.

## Décisions à relire avant réalisation

| Question                                               | Recommandation proposée                                                                                                                                                                                                                        | Alternative et condition de décision                                                                                                                        |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Où agir sur un verset, une phrase ou leur traduction ? | Conserver une timeline et une sélection ; changer l’inspecteur selon le contenu. L’édition publiée est liée par version et unités. [Navigation et constats N1–N9](organisation-editeur.md)                                                     | Des éditeurs séparés isoleraient mieux chaque domaine mais compliqueraient la khutba mixte. Tester la même correction sur ordinateur et téléphone.          |
| À quel niveau accepter une aide IA ?                   | File de revue partagée, validations propres à chaque outil, acceptation par groupe cohérent et révision contrôlée. [Contrats et séquence](moteurs-et-revue.md)                                                                                 | Une acceptation toujours par clip peut rompre la couverture d’une aya. Faire accepter deux fragments voisins pendant une édition concurrente.               |
| Qu’est-ce qui voyage avec le projet ?                  | Deux exports éditables : « Projet sans médias » conserve les références relocalisables ; « Projet avec médias » embarque les sources. Les deux conservent les liens A/V et les éditions épinglées. [Format et propriétaires](format-projet.md) | Inclure des corpus entiers gonflerait le paquet et dépend de leurs droits. Vérifier la réouverture sur un poste vierge avec une édition indisponible.       |
| Comment distribuer un aligneur et réécouter un effet ? | Auxiliaire isolé sur desktop, capacités sondées par ID ; pile d’effets ordonnée et non destructive par occurrence. [Distribution et plan audio](moteurs-et-revue.md)                                                                           | Évaluer un backend natif mobile si deux SoC passent les essais. Comparer les queues tronquées ou prolongées sur un raccord audible avant de figer ce choix. |

Les essais utilisateurs, les mesures sur appareil et l’implémentation restent à décider après revue.
Le premier prompt couvre uniquement la préparation 00.

**Montage à relire.** Les [gestes A/V](organisation-editeur.md#gestes-sur-un-média-son-et-image)
fixent la portée des coupes et déplacements de paire. Le
[socle de montage](implementation-roadmap.md#socle-de-montage) situe les commandes dans les étapes
de montage. Le [format du paquet](format-projet.md#échange-du-projet-éditable) décrit les deux modes
d’échange, qualifiés sur un second poste par E1/E2.

## Lecture

1. [Inventaire](feature-inventory.md) et [registre détaillé des commandes](registre-parite.md) —
   comportements observables, preuves et écarts.
2. [Éditeur](editor-ux.md) — création, montage mixte et deux postes de travail.
3. [Architecture](architecture.md) — contrats, temps, persistance et reprise.
4. [Rendu](rendering-and-export.md) — chemins V3 et composition commune.
5. [Validation](validation.md) — corpus et portes de sortie mesurables.
6. [Jalons](implementation-roadmap.md) — dépendances et couverture.
7. [Première tâche](first-implementation-task.md) — prompt de nettoyage avant l’initialisation Qt à
   la racine.

## Références arrêtées au 1er décembre 2026

| Repère | Référence analysée                                                    | Écart avec la publication vérifiée                                                                                                                                                                                                    |
| ------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D      | main et origin/main, fbc2e77f9df4722856d03ddfc32aa3b58e28b67a, 3.8.82 | Trois commits après eff13bb14829611a5da65466e055536543aa1fad : nettoyage du tafsir As-Sa’di, direction RTL du catalogue puis numéro de version. [Desktop QC-3.8.81](https://github.com/zonetecde/QuranCaption/releases/tag/QC-3.8.81) |
| A      | origin/mobile-qc, e5326d6adbe18e7417b060c5e919121e7624e8ab            | Même commit que [QCM-1.2.61](https://github.com/zonetecde/QuranCaption/releases/tag/QCM-1.2.61). APK et AAB ARM64. Présence en boutique non établie.                                                                                  |

Minbar audité sur la branche locale `minbar-caption` au commit
`ffa8654daa1ce1281262acf8aab4691e32bf1bec`. Observation statique des parcours, sans appel
fournisseur.

Ancêtre commun des deux références Quran Caption V3 : 45daeb81c6e04810a6de453a14a6cb27e9bb79f4. Pour
retrouver une preuve, utiliser `git show <sha>:<chemin>` puis rechercher le symbole. Aucun dossier
docs/v4 antérieur identifié dans le checkout. L’audit suit les entrées Svelte, services TypeScript,
commandes natives, tests, traductions, documentation et notes de publication. Les tests ont été lus.
La session ne comprend ni exécution instrumentée de la V3 ni prototype V4. Les observations locales
portent sur la structure des projets. Le document de rendu rapporte également un microbenchmark
FFmpeg isolé, distinct du comparatif applicatif à réaliser.

## Trois arbitrages prioritaires

1. **Composition et encodage.** Adopter une référence raster déterministe et porter le même
   affichage de texte sur Android. Conditionner le GPU et MediaCodec aux résultats de V2/V3 du
   protocole.
2. **Frontière de verset et travail traduit.** Adopter les intervalles temporels semi-ouverts et
   conserver les corrections humaines en brouillon à revoir lors d’un changement des mots. Vérifier
   la lisibilité de cette règle avec un traducteur (V4).
3. **Premier projet tactile.** Garder aperçu et fragment sélectionné visibles pendant la correction,
   puis publier un MP4 depuis une copie privée de la source. Vérifier le parcours complet sur
   appareil contraint et après interruption (V1/V5).
