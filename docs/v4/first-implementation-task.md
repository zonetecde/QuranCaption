# Préparation 00 · Libérer la racine pour la V4

> Sur la branche de travail V4 du dépôt Quran Caption, prépare uniquement la racine pour la
> réécriture. Conserve le fichier `README.md`, tout le dossier `docs/` et les métadonnées Git
> `.git`. Retire de l’arbre de travail les autres éléments de la V3, y compris sources, tests,
> ressources, scripts, configurations, dépendances installées et anciens dossiers de build.
> L’historique Git reste la référence pour consulter la V3.
>
> Avant toute suppression, vérifie la racine et la branche actives, puis inventorie les cibles, y
> compris les éléments cachés. Si une cible contient du travail local inédit ou des données
> personnelles, signale le chemin avant de l’effacer. Vérifie que chaque cible résolue appartient à
> cette racine et se trouve hors des trois entrées conservées.
>
> **Contrôle de fin.** La racine contient uniquement `README.md`, `docs/` et `.git`. Vérifie que le
> README et les fichiers de documentation ont gardé leur contenu, puis présente le statut Git et
> arrête-toi pour revue.

Après cette revue, l’étape 01 créera le projet Qt avec son `CMakeLists.txt` directement à la racine.
[Feuille de route](implementation-roadmap.md)
