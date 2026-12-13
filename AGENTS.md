# Travailler sur Quran Caption V4

Pour reprendre une fonctionnalité de la V3, suivre son parcours complet dans le dépôt
`../qc-v3/qurancaption` (depuis la racine V4). Partir de l’écran dans `src/routes/` ou
`src/lib/components/`, puis suivre ses appels jusqu’aux services, au code natif dans
`src-tauri/` et aux tests concernés. Vérifier ce que voit l’utilisateur, les options,
les cas limites et les effets sur le projet ou l’export. La V3 sert de référence
fonctionnelle et visuelle. Adapter l’implémentation à Qt Quick et aux parcours propres à la V4.

Avant toute modification d’interface (écran, panneau, dialogue, menu ou état interactif),
consulter [DESIGN.md](DESIGN.md) et respecter ses règles. Reprendre le composant Qt partagé
et comparer le rendu au composant V3 indiqué, sur bureau et en disposition étroite.

Privilégier une fonctionnalité complète, lisible et facile à maintenir. Découper ou
réorganiser le code quand cela clarifie une responsabilité. Vérifier le résultat depuis
l’entrée utilisateur et avec les tests du domaine concerné.

- Les vues QML desktop et tactiles partagent les commandes et l’état d’édition en C++.
- Les modifications du montage passent par la session de projet pour être enregistrées et
  annulables. Les choix propres au projet vont dans `project.json`, les préférences
  communes dans `preferences.json`. Le développement cible le format V4 courant.
- L’interface est en anglais. Utiliser les identifiants de `i18n/QuranCaption_en.ts`
  avec `qsTrId()` ou `qtTrId()`. Les sources et les catalogues sont en UTF-8.
- Utiliser le build desktop pour les vérifications courantes. Compiler l’APK et créer
  un commit uniquement sur demande.
