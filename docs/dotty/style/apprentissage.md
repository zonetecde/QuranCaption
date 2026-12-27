# Display phonetics and meaning beneath Arabic words

Prepare a Hafs recitation with the necessary resources. Distinguish pronunciation, word meanings,
and the translated sentence. Start with a short verse, then reduce the density or increase spacing
if diacritics or lines overlap.

## Reference workflow in the English interface

### Prepare the Arabic track

Use a Hafs project with timed verses. Choose a language for the word meanings and an edition for the
sentence translation.

1. Open **Style** in a recitation project and select the **Arabic** target in the Inspector. Use
   **Global** to work across the Arabic track. Pause on a short caption, such as the opening of
   Al-Waqi’ah.
2. Open the **Quran** controls and check **Riwayah**. Use these pronunciation and word meaning
   guides with a Hafs recording. The full translation in its own track behaves independently.

### Add pronunciation and meanings

1. Turn on **Phonetics** and read the first verse in the preview. Set **Text size (%)** near 23 and
   **Text opacity (%)** near 84 to start. Increase **Gap below Arabic (px)** if the pronunciation is
   close to the vowel marks.
2. Enable **Word-by-word translation** and use **Translation language** to try English and French.
   The short glosses beneath the Arabic change language, while the full sentence in the English
   translation track stays in place. Adjust the gloss size and the gap above it.

### Check a longer verse

1. Seek to a caption with several words and check the smallest type at actual playback size. If the
   guides crowd the sentence translation, open **Position and size** and give the rows more room.
2. For an audience already comfortable reading Arabic, compare a version with **Phonetics** switched
   off and the word meanings enabled. Export a short sample and review it on the device your
   audience will use.

Check the longest line at the intended viewing size. Increase the gap between layers or remove an
aid that makes the verse hard to read.

## Further reading

- [Match translated words to the Arabic rhythm](../traductions/lier-les-mots.md)
- [Text and layout controls index](../style/controles.md)

**V4 references** —
[StyleEditor.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/StyleEditor.svelte),
[Resources.svelte](../../../src/lib/components/settings/Resources.svelte).

[Manual contents](../README.md)
