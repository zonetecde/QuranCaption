# Style Arabic and translation text — color, typography, position and contrast

Identify the text and scope before changing its style. Compare a short and a long line against light
and dark backgrounds. If only one passage still looks different, check its local settings, word
styles, and animations. Preserve readability and Quranic marks.

## Reference workflow in the English interface

### Choose the target and scope

Open **Style**. Use the target picker below **Search settings** to select **Arabic**, an added
translation or another text layer. The same picker is available in **Animations**. Use **Global**
for all its subtitles. For a single exception, select the clips first, then choose **Selected
Clips**. Check the count before changing a property.

Ctrl-click compatible Arabic and translation clips and select **Selected Clips** to adjust them
together. A local value can override the global setting. Reset that property on the selected clips
to return to the shared look. If a control such as **Mushaf** or **Max Line** is missing, switch
back to **Global** for the relevant track. Search the inspector to jump directly to a control.

For a title or a custom text clip, use **Entire track** for the shared style or **Selected clip** to
adjust that one item. Unlock the target layer if its controls are disabled.

### Find a setting or open a preset

Use **Search settings** for a property in the current library. Check the path under each result. Use
**Presets** beside the search box for saved looks. Choose **Video → Composition** for the frame,
**Video → Elements** for labels and **Video → Overlay** for shading. On compact screens, select a
row to open the inspector. Use [F1](../projets/raccourcis.md) to search across workspaces.

[Library and search](../../../src/lib/components/projectEditor/tabs/styleEditor/LibraryHeader.svelte)
and [target picker](../../../src/lib/components/projectEditor/tabs/styleEditor/StyleTarget.svelte).

### Set typography

1. Check **Show Subtitles** in the global style, then choose a **Font Family** under **Font and
   text** that contains the glyphs you need. Try Madina Mushaf for the Arabic in this example. Set
   **Font Size**, weight, italic, and text color.
2. For English, switch the target and try a smaller serif face. Use **Text Transform** for
   capitalization. Keep the text direction appropriate to each language.
3. Increase line height until vowels and marks clear the line above. Word spacing separates words.
   Letter spacing changes spacing within text, so check Arabic joins carefully. Use a short line
   break instead of shrinking every passage.

### Fit and position

Under **Position and size**, adjust the box width and height, anchors, alignment, and position. The
anchor is the point the box moves around as its size changes. Alignment places the text within it.
For the example, put the Arabic on the dark right side and the English just below.

**Fit text to box** can reduce the rendered font size when a long caption would overflow. If
increasing **Font Size** stops making a visible difference, widen the box, increase its height,
check **Max Line**, or split the phrase. Check the longest caption before disabling fitting.

### Separate the text from the background

In the Library’s **Style** tab, choose **Line**. Pick a gold bar, adjust **Bar Position** and **Bar
Height**, then use **Bar Horizontal Padding** to extend both ends without making the bar taller.
Adjust **Bar Roundness (%)** to soften the ends. Use a light **Shadow** to keep the marks sharp.

**Background** adds a container behind the text. Set padding and corner radius before adding
**Border** around it. **Outline** follows the glyph contours. Use **Glow** for diffuse light or
**Neon** for a bright core. **Filters** adjust blur, brightness, and contrast. Test on a light frame
and a dark frame. Click **None** on the relevant effect to remove it.

In the background controls, **Follow Subtitles** shows the container with the caption. **Always
Visible** keeps it visible between captions. Choose **Custom Timing** and enter time ranges for an
opening panel. The border and container shadow follow this timing.

### Choose Quran details

Under **Quran**, check Riwayah and Mushaf, then decide whether to show decorative brackets or a
verse number. Set the numeral system, format, and position. Use a separate color if the number
should recede. With **Keep Verse Number with Last Word** and **Fit text to box** enabled, the text
shrinks to fit the number on the same line. Without fitting, the number can extend past the subtitle
box and wraps if it would cross the video edge. Check the last word when the number shares its
animation.

Add a predefined Basmala or Istiadha in **Subtitles** to reveal its style controls. Set its
calligraphy independently of the caption font. For a Hafs learning video, enable **Phonetics** or
**Word-by-word translation** on the Arabic track. Choose a language for the word-by-word
translation, then adjust size, opacity, and gap. These two aids use Hafs word data. The separate
translation track is available for other readings.

### Choose a script and import a font

On the global **Arabic → Quran** target, set **Riwayah** to the reading you hear. For Hafs,
**Mushaf** offers Uthmani, Indopak, Tajweed, and Minimal Quran. Choose **Tajweed** for recitation
colors. If its font download failed, select **Tajweed** again to retry or repair the resource in
**Settings → Resources**. Return to the same verse to check the colors and glyphs.

In **Font Family**, hover over a font to try it in the video. Arabic fonts may download on first
use. Move the pointer away to restore the current font, or click to apply your choice.

For a translation, select that language in the Inspector. Open **Font and text → Font Family →
Import from file**. Choose a TTF, OTF, WOFF, or WOFF2 file. The editor selects the imported font.
Check a line with accents or joined letters and play through a line break. If characters are
missing, choose a font that includes them.

> A video includes the rendered letters. An SRT or WebVTT file does not carry the Mushaf page fonts.
> Test the file in the intended player before distributing it.

### Test custom CSS

Select a single translation clip and choose **Selected Clips**. Expand **Custom CSS** under
**Text**. Try **color: #f2d399** to turn the letters pale gold. Check a second clip to confirm the
change is local. Clear the declaration to return to the regular text color.

Enter declarations without selectors or braces. The native renderer interprets a subset of CSS. It
ignores rules such as **@keyframes**. Use **Animations** for motion. Keep left and right padding
equal. The current-word field accepts only color, background color, opacity, and underline or none
for text decoration. Check any ignored properties before exporting.

## Further reading

- [Reading, numbering, and typography](../style/lecture-et-typographie.md)
- [Text placement, box, border, and effects](../style/boite-et-effets.md)
- [Adjusting the frame, layers, overlay, and verse elements](../style/composition.md)
- [Highlighting selected words](../style/mots.md)
- [Text and composition controls index](../style/controles.md)

**V4 references** —
[StyleEditor.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/StyleEditor.svelte),
[StyleTarget.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/StyleTarget.svelte),
[FontFamilyControl.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/controls/FontFamilyControl.svelte).

[Manual contents](../README.md)
