# Quran Caption V4 • Dossier de conception

Quran Caption V4 est une nouvelle application C++ et Qt Quick pour Windows, macOS, Linux et Android.
Elle réunit Quran Caption et Minbar Caption dans un même logiciel de montage. À la création, «
Récitation du Coran » ouvre les ateliers d’alignement des versets et de traduction des fragments. «
Vidéo à sous-titrer » ouvre les ateliers de transcription, de correction et de traduction de la
parole. Le parcours et le statut du projet restent visibles dans la bibliothèque. Le panneau Texte
adapte ses outils au clip sélectionné, y compris dans une khutba mêlant parole et récitation.

## Parcours de construction

La [feuille de route](implementation-roadmap.md) est organisée en jalons révisables, de la
[préparation de la racine](first-implementation-task.md) à la livraison. Le premier montage parlé
doit pouvoir être enregistré, rouvert et exporté en MP4 sur desktop et Android physique. La
récitation et le montage mixte réutilisent ensuite le même moteur de composition. Les recettes
commencent à chaque jalon et se rejouent sur les paquets distribués.

## Décisions de conception

| Sujet            | Décision produit validée                                                                                                                                                                                                               | Preuve attendue                                                                                                                                                                                                    |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Édition mixte    | Une timeline, un panneau Texte et un éditeur dédié de traduction pour sélectionner les mots et ajuster intelligemment les extraits. Les extraits publiés référencent leur édition, sa version et ses unités.                           | Modifier une phrase, rattacher un autre clip à un verset, corriger l’extrait puis vérifier les deux clips après réouverture. [Éditeur](editor-ux.md) · [Navigation](organisation-editeur.md)                       |
| Montage et rendu | Commandes annulables, liens A/V persistants et composition commune à l’aperçu et à l’export. Les plages temporaires servent à préparer un clip ou à rendre un extrait. Hifz applique des répétitions et pauses configurées au montage. | Poser une plage depuis une āya, vérifier le rendu aux bornes, puis appliquer un plan Hifz et retrouver le montage initial après annulation. [Architecture](architecture.md) · [Rendu](rendering-and-export.md)     |
| Assistance       | Revue par proposition, échange manuel de texte avec une IA et application en une commande des changements interdépendants. Une réponse est revalidée contre l’état courant.                                                            | Modifier une cible pendant le calcul, vérifier le refus de la proposition périmée et annuler une application acceptée. [Moteurs et revue](moteurs-et-revue.md)                                                     |
| Sources média    | Le chutier donne accès à QUA et au stock. Pinterest est le fournisseur de stock par défaut, Pexels et Pixabay s’activent avec leurs clés.                                                                                              | Enregistrer un média choisi, puis le rouvrir dans le chutier. [Feuille de route](implementation-roadmap.md)                                                                                                        |
| Sorties          | MP4 et partage système. SRT/VTT en Unicode par défaut avec mode QPC explicite, PNG par sous-titre dans Avancé sur desktop et lien discret vers l’éditeur de miniature externe.                                                         | Ouvrir la vidéo dans un lecteur distinct et relire chaque format avec son mode d’encodage. [Rendu](rendering-and-export.md) · [Recette](validation.md)                                                             |
| Projet éditable  | Deux formes d’échange pour les projets créés en V4. L’une embarque les médias, l’autre conserve les références relocalisables. Les deux gardent le montage, les liens A/V et les versions d’édition.                                   | Ouvrir et reprendre le montage sur un autre poste, puis comparer le rendu avant retouche. [Format et propriétaires](format-projet.md) · [Recettes E1/E2](validation.md#recette-des-liens-et-du-transfert-éditable) |

Le dossier décrit les contrats de conception. Les essais servent à décider des seuils de
performance, des variantes de rendu, de l’alignement local sur Android et du comportement tactile.
La validation de la distribution du corpus, des polices et des codecs fait partie des premiers
jalons concernés.

## Galerie communautaire et Quran ID

La galerie communautaire fait partie de la livraison V4. **Bibliothèque de styles → Communauté**
permet de parcourir, prévisualiser, aimer, télécharger, appliquer et publier des styles. **Mes
styles** couvre les préréglages locaux. Les deux utilisent les mêmes cibles dans l’éditeur.

Le dépôt `qurancaption-style-library-api` à `dfc3279` distingue déjà le catalogue historique
`/presets` et les routes de Minbar Studio sous `/products/minbar-studio/presets`. La V4 prévoit un
espace dédié, par exemple `/products/quran-caption-v4/presets`, avec un identifiant produit et une
version de schéma de style propres. La liste, les tags, les téléchargements, les likes et la
publication opèrent dans cet espace. Le serveur valide les propriétés typées et les ressources
portables. Un style téléchargé doit pouvoir être appliqué à un autre projet V4. Le chantier de la
galerie inclut le registre des produits, la validation, les routes, les filtres d’administration et
les tests d’isolation des catalogues.

**Quran ID** se trouve dans le menu Compte. Les actions de verset donnent accès aux signets, aux
notes privées et à la publication volontaire d’une réflexion après relecture. Le backend actuel
possède les routes de création de notes et de publication avec un jeton Quran Foundation.

## Références de parité

L’[inventaire](feature-inventory.md) résume les capacités observées. Le
[registre](registre-parite.md) détaille les gestes et leurs preuves. La [recette](validation.md)
précise comment qualifier les deux sur les plateformes visées. La création de vidéos par prompt, le
téléchargement et la publication YouTube, les anciens panneaux MP3Quran/QDC et la présence Discord
relèvent des références historiques.
[Écarts de parité retenus](implementation-roadmap.md#écarts-de-parité-retenus)

| Repère             | Révision auditée                                    | Repère de publication                                                                                                                                                     |
| ------------------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D · Desktop V3     | `fbc2e77f9df4722856d03ddfc32aa3b58e28b67a` (3.8.82) | Trois commits après [QC-3.8.81](https://github.com/zonetecde/QuranCaption/releases/tag/QC-3.8.81), dont le nettoyage du tafsir As-Sa’di et la direction RTL du catalogue. |
| A · Android V3     | `e5326d6adbe18e7417b060c5e919121e7624e8ab`          | [QCM-1.2.61](https://github.com/zonetecde/QuranCaption/releases/tag/QCM-1.2.61), APK et AAB ARM64.                                                                        |
| M · Minbar Caption | `ffa8654daa1ce1281262acf8aab4691e32bf1bec`          | Les parcours de parole sont décrits à partir des entrées et services de cette révision.                                                                                   |

Les références sont arrêtées au 1er décembre 2026. Pour retrouver une preuve, utiliser
`git show <sha>:<chemin>` puis rechercher le symbole. Cet audit de la V3 et de Minbar repose sur les
sources, les tests existants et les publications. Le dossier de rendu rapporte également un
microbenchmark FFmpeg isolé. Les résultats applicatifs, Android physique et fournisseurs restent à
consigner lors des jalons correspondants.
