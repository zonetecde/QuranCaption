# Quran Caption V4 — software guide

This table of contents brings together 108 guides in 11 sections. Workflows describe operations,
their requirements, and how to check the results. Catalogs detail the settings that vary by text,
project type, platform, selection, or chosen effect.

## Quick access

| I want to…                                                    | Starting point                                                                                                                     |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Make a video from start to finish                             | [Recitation or speech](demarrage/parcours-complets.md)                                                                             |
| Understand why a command or result is missing                 | [Troubleshooting by symptom](demarrage/questions-frequentes.md)                                                                    |
| Identify which translation to style                           | [Editions actually added](traductions/diagnostic-langues.md), then [target and scope](style/texte.md)                              |
| Keep an entire translation on screen across several fragments | [Visual merging](coran/fusion-visuelle.md) and [continuity conditions](coran/conditions-fusion.md)                                 |
| Align words or split a translation                            | [Arabic timings](coran/temps-des-mots.md), [splitting](traductions/decoupage.md), [translated words](traductions/lier-les-mots.md) |
| Combine movement and a setting                                | [3D reading presets](animations/presets-3d.md), [camera](animations/reglages-3d.md), [settings](animations/catalogue-decors.md)    |
| Make a lesson available in multiple languages                 | [Mixed sentence](discours/phrase-mixte.md), then [translation](discours/traduire.md)                                               |
| Deliver a file or a series                                    | [Output formats](sortie/formats.md), [clips](sortie/extraits.md), [variants](lots/variantes.md)                                    |

## How to read the guides

- Check the project type, version, platform, track, and passage involved. Examples of languages,
  times, and values do not describe any particular project.
- Distinguish between an available resource, an added edition, a passage with content, and the
  visible result. The same check applies to imported media: it must be placed before it appears at
  the playhead.
- Answer in the user's language using the controls visible in their UI. For a relevant how-to,
  include the most specific public guide and matching tutorial from the client handbook. The link
  opens the article and the video can play inside the chat. Never guess a URL or an episode.
- Use [Find a feature](projets/raccourcis.md) to locate a control. Check the target, scope and
  prerequisites before telling someone to apply it.
- Replacing an edition, regenerating, batch processing, or changing a duration can affect existing
  work. Check the scope and keep a copy if you need to preserve the previous result.
- Check the current source for each workflow. **V4 reference points** links help locate related
  components, catalogs, and conditions. An option’s availability depends on the version and project
  state. Catalog defaults may be overridden by a preset or local settings.

## Getting started and production workflows

- [Two end-to-end production workflows](demarrage/parcours-complets.md)
- [Find the right operation from a symptom](demarrage/questions-frequentes.md)
- [Choose between recitation and speech](demarrage/choisir-le-projet.md)
- [Install, prepare tools, and update](demarrage/installation.md)
- [Transfer from V3 or Minbar Caption](demarrage/transfert.md)
- [Create your first Quran video](demarrage/premiere-recitation.md)
- [Subtitle a lesson, khutba, or supplication](demarrage/premier-discours.md)
- [Recompose in 9:16 for phones](demarrage/vertical.md)

## Projects, backups, mobile, and settings

- [Organize, search, duplicate, and move projects](projets/bibliotheque.md)
- [Back up, restore, or find a missing file](projets/sauvegarde.md)
- [Edit on Android and use touch controls](projets/mobile.md)
- [Set the language, editor, resources, and accounts](projets/reglages.md)
- [Find and customize shortcuts](projets/raccourcis.md)
- [Troubleshoot a black screen, silence, or a stalled export](projets/diagnostic.md)
- [Install resources and link useful accounts](projets/comptes-et-ressources.md)
- [Search settings, get help, and send feedback](projets/aide-et-retour.md)

## Media, tracks, editing, and audio

- [Import, find, and replace media](montage/medias.md)
- [Tracks, editing, trimming, loops, and links](montage/timeline.md)
- [Transform, crop, remove backgrounds, and add a title](montage/inspecteur.md)
- [Animate a property and smooth keyframes](montage/images-cles.md)
- [Add an audio or video transition and adjust the cut](montage/transitions.md)
- [Mix, fade, clean up, and change speed](montage/audio.md)
- [Slow down a recitation with its subtitles](montage/vitesse.md)
- [Transitions, their families, and the required margins](montage/catalogue-transitions.md)
- [Clean up the voice and check the audio source](montage/traitement-audio.md)
- [Move a cut, link elements, and manage gaps](montage/gestes-et-limites.md)
- [View the preview, select the right layer, and compare two renders](montage/apercu.md)

## Recitation, segmentation, timing, splitting, and merging

- [Add manual subtitles and correct a reference](coran/manuel.md)
- [Add the istiʿādha or basmala before the recitation](coran/introduction.md)
- [Check readings, references, and aligned words](coran/lectures.md)
- [Automatically segment locally or in the cloud](coran/segmentation.md)
- [Realign the same text and preserve work already corrected](coran/alignement-et-reprises.md)
- [Retrieve and correct word-by-word timings](coran/temps-des-mots.md)
- [Choose between splitting, merging, and linking words](coran/decouper-ou-fusionner.md)
- [Merge or separate the display track by track](coran/fusion-visuelle.md)
- [Why is the merge point missing or rejected?](coran/conditions-fusion.md)
- [Split at stop signs and by length](coran/waqf.md)
- [Suggest breaks based on meaning](coran/decoupe-par-sens.md)
- [Shift, crop by verse, and prepare Hifz repetition](coran/outils.md)
- [Generate Hifz memorization repetitions](coran/hifz.md)

## Editions, verse translations, review, and synchronization

- [Which translations does this project actually contain?](traductions/diagnostic-langues.md)
- [Install, add, display, and check a translation](traductions/editions.md)
- [Create a custom translation or import verses](traductions/personnelles.md)
- [Import a translation SRT and check the matches](traductions/import-srt.md)
- [Distribute a translation manually, by recovery, or with AI](traductions/decoupage.md)
- [Link translated words to the Arabic rhythm](traductions/lier-les-mots.md)
- [Generate and review word-by-word matches](traductions/liaisons-ia.md)
- [Check coverage, meaning errors, and bold text](traductions/controle.md)
- [Reuse a split, manage notes, and preserve corrections](traductions/recuperation-et-notes.md)

## Speech, lessons, supplications, and quotations

- [Transcribe, correct, and time a recording](discours/transcrire.md)
- [Insert an oral quotation or Quran reference](discours/citations.md)
- [Detect and validate references in a speech](discours/detection.md)
- [Translate a lesson and its quoted verses](discours/traduire.md)
- [Correct a transcript, then reorganize the sentences](discours/correction.md)
- [Complete example of a sentence with speech, a verse, and commentary](discours/phrase-mixte.md)

## Style, typography, word-by-word display, and composition

- [Choose the target, typography, position, and contrast](style/texte.md)
- [Set the frame, layers, overlay, and verse elements](style/composition.md)
- [Emphasize selected words](style/mots.md)
- [Reuse a style with the word brush](style/pinceau.md)
- [Show phonetics and meaning beneath Arabic words](style/apprentissage.md)
- [Apply, save, share, or publish a style](style/presets.md)
- [Test supported subtitle CSS](style/css.md)
- [Index of text and composition controls](style/controles.md)
- [Reading, numbering, and typography](style/lecture-et-typographie.md)
- [Highlighting, background, and revealing the active word](style/surlignage.md)
- [Text placement, box, border, and effects](style/boite-et-effets.md)
- [Format, collision avoidance, overlay, and video frame](style/cadre-et-voile.md)
- [Surah, reciter, verse number, and styling](style/identification.md)
- [Images, custom text, and speaker name](style/personnalises.md)

## Animations, effects, cameras, and 3D environments

- [Combine entrance, loop, and exit](animations/entree-boucle-sortie.md)
- [Animation timing, movement, and appearance](animations/reglages-animation.md)
- [Entrance, exit, and loop movements](animations/catalogue-mouvement.md)
- [Background, outline, and lighting animations](animations/catalogue-texte.md)
- [Word-by-word animations and text echoes](animations/catalogue-mot-a-mot.md)
- [Madd Stretch, phoneme analysis and vowel timing](animations/madd-stretch.md)

- [Create and reuse an animated combination](animations/presets-animation.md)
- [The fourteen text and screen combinations](animations/combinaisons.md)
- [Distinguish text effects from screen effects](animations/effets.md)
- [Layer, limit, and animate multiple screen effects](animations/calques-effets.md)
- [Screen effects and settings for each effect](animations/catalogue-ecran.md)
- [Animate a 3D reading](animations/texte-3d.md)
- [Choose the path for 3D text](animations/trajectoires-3d.md)
- [Adjust 3D text, field by field](animations/reglages-3d.md)
- [The 21 3D reading presets](animations/presets-3d.md)
- [Make the 3D camera follow the reading](animations/suivi-lecture.md)
- [Choose a scene, palette, and background mode](animations/environnements.md)
- [The 63 3D settings and the no-setting mode](animations/catalogue-decors.md)
- [Adjust the setting, lighting, and video background](animations/reglages-decor.md)
- [Keep your video and add depth](animations/parallaxe.md)
- [Move the background, text, or composition](animations/mouvements-camera.md)
- [Free Camera and the seventeen preset movements](animations/catalogue-camera.md)

## Assistance tools and background tasks

- [Choose between community AI, a personal key, and copy-paste](assistance/acces-ia.md)
- [Track, minimize, and resume a process](assistance/taches.md)
- [Use the assistant in the editor](assistance/assistant.md)
- [Estimate requests, check a response, and resume a task](assistance/requetes.md)

## Export, formats, tracking, and publishing

- [Export a full video, a range, or clips](sortie/video.md)
- [Keep the recitation and handle prayer pauses](sortie/tarawih.md)
- [Export subtitles, data, images, thumbnails, or projects](sortie/formats.md)
- [Export subtitles with an alpha channel](sortie/transparence.md)
- [Create and check YouTube chapters](sortie/chapitres.md)
- [Monitor renders, find the result, and publish it](sortie/suivi.md)
- [Create, review, and export a batch of projects](sortie/lots.md)
- [Keep a note or publish a reflection after export](sortie/reflexion.md)
- [Create multiple clips by meaning without splitting the project](sortie/extraits.md)
- [Publish a rendered video to YouTube](sortie/youtube.md)

## Processing multiple projects and variants

- [Prepare sources and correct a batch CSV import](lots/import.md)
- [Process a batch and resume projects that need review](lots/revision.md)
- [Share a style and produce multiple variants](lots/variantes.md)
