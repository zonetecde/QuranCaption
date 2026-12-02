# Préparation 00 · Libérer la racine pour la V4

Cette tâche prépare la branche de travail V4. Le projet C++/Qt Quick sera créé directement à la
racine au jalon 01.

1. Vérifier la racine, la branche et l’état du travail local, y compris les éléments masqués,
   ignorés et non suivis. Vérifier que les révisions D, A et M du [dossier](README.md) sont
   consultables dans Git. Les futures recettes pourront récupérer des ressources de test autorisées
   à ces révisions.
2. Identifier les fichiers suivis qui appartiennent à l’application V3 et ses produits de
   compilation régénérables. Vérifier que chaque cible reste sous la racine et se trouve hors de
   `.git`, de `docs/` et des fichiers conservés. Si une cible contient un changement inédit, une
   configuration locale utile ou des données personnelles, laisser cette cible en place jusqu’à
   décision et indiquer son chemin dans le bilan.
3. Retirer les sources, ressources, tests, scripts, configurations et produits de compilation V3
   identifiés. Conserver le README racine, `docs/`, les métadonnées Git, `AGENTS.md`, `LICENCE` et
   `BRANDING.md`. Les règles et le README seront adaptés au socle V4 au jalon 01. L’historique Git
   reste la référence pour consulter la V3.

**Contrôle de fin.** La racine ne contient plus de code, de configuration de build ou de dépendances
V3. Le contenu des fichiers conservés correspond à leur état de départ. Présenter le statut Git et
les éléments locaux mis de côté, puis arrêter le travail de préparation.

[Feuille de route](implementation-roadmap.md)
