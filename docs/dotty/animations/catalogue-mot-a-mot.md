# Word-by-Word Animations and Text Echoes

To follow the recitation, check the timing of the words. For a translation, link the translated
words to the source. For an echo of the entire line, adjust the scale and offset while checking the
edges. A graphic repetition of the text does not create a second translation.

Use [Madd Stretch](madd-stretch.md) to extend a vowel inside a recited word. Its timing uses phoneme
intervals. Use a word highlight for the spoken word as a whole.

## Word by Word

Open **Animations** and select **Word by Word Animation** below **3D Motion**. On a phone, the
button spans the full row below **Text echoes** and **3D Motion**.

Choose **Progressive Reading** on the Arabic track or a linked translation. Set **Unread color**
(grey) and **Read color** (white). Each word keeps the read color after it is spoken. In Style,
click the lock under Text color to open the two colors. Disabling or removing the animation restores
the original color. **Cumulative Reading** still uses the original color for unread words.

| French Name                | English Name          |
| -------------------------- | --------------------- |
| Mot éclairé                | Lit Word              |
| Lecture cumulative         | Cumulative Reading    |
| Lecture progressive        | Progressive Reading   |
| Soulignement glissé        | Progressive Underline |
| Capsule mobile             | Moving Capsule        |
| Élévation                  | Lift                  |
| Accent de taille           | Enlarge               |
| Révélation par mot         | Successive Reveal     |
| Lueur rémanente            | Afterglow             |
| Fond du mot                | Word Background       |
| Barre de lecture           | Reading Bar           |
| Opacité du mot             | Word Opacity          |
| Révéler les styles de mots | Reveal Word Styles    |
| CSS du mot actif           | Current Word CSS      |
| Mot actuel uniquement      | Current Word Only     |
| Passage de témoin          | Handoff               |
| Lecture perlée             | Reading Pearls        |
| Manuscrit                  | Manuscript            |
| Souffle                    | Breath                |
| Repères                    | Brackets              |
| Mémoire                    | Memory                |

## Text Echoes

| French Name            | English Name   |
| ---------------------- | -------------- |
| Écho agrandi           | Oversized Echo |
| Séparation chromatique | Split Tones    |
| Paliers dorés          | Gilded Steps   |
| Contre-courant         | Counterflow    |
| Orbites jumelles       | Twin Orbit     |
| Pulsation rose         | Heartbeat      |
| Marée d’encre          | Ink Tide       |
| Écho pendulaire        | Pendulum Echo  |
| Éventail de lumière    | Prism Fan      |

## Adjusting the Result

- For a word that remains readable in context, compare **Capsule mobile / Moving Capsule** with the
  word alone. If the first word appears before the voice, check its actual start time, the reveal
  setting, and its behavior during pauses.
- To make the second word change without moving the whole line, check the highlighting and group
  segmentation. If the translation does not advance, check
  [word-by-word links](../traductions/lier-les-mots.md).
- A shifted echo can spill beyond the frame. First reduce the offset, then the scale and opacity.
  For a full effect with mist, try [Afterimage](combinaisons.md).

[Animation settings](reglages-animation.md) and [test on a passage](entree-boucle-sortie.md).

**V4 reference** —
[animation menu](../../../src/lib/components/projectEditor/tabs/styleEditor/LibraryHeader.svelte),
[variant names](../../../src/lib/i18n/fr/style/animationNames.ts),
[families](../../../src/lib/classes/styles/definitions/animations.ts),
[AnimationInspector.svelte](../../../src/lib/components/projectEditor/tabs/animations/AnimationInspector.svelte).

[Manual contents](../README.md)
