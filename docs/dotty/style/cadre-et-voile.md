# Format, Anti-Collision, Overlay and Video Frame

Set the format under **Style → Composition**, then open **Style → Overlay**. Select a thumbnail to
open its settings. Use **Add** to open the gallery again. Choose another zone or use the back arrow
to return without changes. **Top & Bottom Fade** creates two independent cards. Drag a guide in the
preview or adjust the height on its card. Set each color, opacity and gradient separately. Use the
pencil to edit a custom curve and the eye to hide a zone without losing its settings. **Video
Frame** has its own switch below the zones. The blue dot beside **Overlay** means that the overlay,
the frame or both are on.

**Guides** toggles the handles on the preview. **View original** temporarily hides the overlay in
the preview. Open **First zone settings** for keyframes, the eyedropper and the advanced mask
controls. Blur and custom CSS are separate sections. A V3 fade with a tinted center may have an
extra **Uniform** card to keep the center opacity unchanged.

The labels below match the interface groups and controls. The controls shown depend on the project
type, target, and whether parent options are enabled.

| Français                           | English                     | Role                                                                  |
| ---------------------------------- | --------------------------- | --------------------------------------------------------------------- |
| Qualité et orientation de la vidéo | Video Quality & Orientation | Video quality and orientation                                         |
| Durée du fondu des sous-titres     | Subtitle Fade Duration      | Subtitle fade-in/out duration in milliseconds                         |
| Anti-collision des sous-titres     | Subtitles Anti-Collision    | Prevent subtitles from overlapping                                    |
| Espacement des sous-titres         | Subtitle Spacing            | Minimum spacing between subtitles (in pixels)                         |
| Superposition                      | Overlay                     | Add a color overlay to the video                                      |
| Activer la superposition           | Enable Overlay              | Enable or disable the overlay                                         |
| Couleur de superposition           | Overlay Color               | Overlay color                                                         |
| Opacité de la superposition        | Overlay Opacity             | Overlay opacity                                                       |
| Mode de superposition              | Overlay Mode                | Choose the direction or shape of the overlay fade                     |
| Intensité du fondu                 | Fade Intensity              | Controls the fade intensity when the mode is not uniform              |
| Couverture du fondu                | Fade Coverage               | Controls how much of the overlay is covered by the fade               |
| Douceur du fondu                   | Fade Softness               | Controls how gradual the transition is between light and strong areas |
| Courbe du fondu                    | Fade Curve                  | Choose how opacity changes during the transition                      |
| Inverser le fondu                  | Invert Fade                 | Swap the strong and light areas of the fade                           |
| Position horizontale du fondu      | Fade Horizontal Position    | Move the center of the fade horizontally                              |
| Position verticale du fondu        | Fade Vertical Position      | Move the center of the fade vertically                                |
| Largeur du fondu                   | Fade Width                  | Control the horizontal size of radial and corner fades                |
| Hauteur du fondu                   | Fade Height                 | Control the vertical size of radial and corner fades                  |
| Flou de superposition              | Overlay Blur                | Overlay blur level                                                    |
| Cadre vidéo                        | Video Frame                 | Enable or disable a global frame around the video                     |
| Couleur du cadre                   | Frame Color                 | Choose the color of the global video frame                            |
| Épaisseur haut et bas              | Top & Bottom Thickness      | Set the frame thickness at the top and bottom as a percentage         |
| Épaisseur gauche et droite         | Left & Right Thickness      | Set the frame thickness on the left and right as a percentage         |
| Arrondi des angles                 | Corner Roundness            | Round the inner corners of the video frame as a percentage            |
| Lissage des bords                  | Edge Softness               | Soften the inner edge of the video frame as a percentage              |
| CSS personnalisé                   | Custom CSS                  | Add custom CSS to the overlay (e.g., animations)                      |

[Other groups](controles.md) and [applying a style](texte.md).

**V4 references** — [labels](../../../src/lib/i18n/fr/editor/styles/namesVideo.ts),
[descriptions](../../../src/lib/i18n/fr/editor/styles/descriptionsVideo.ts),
[OverlayPanel.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/OverlayPanel.svelte),
[StyleCategoryBlock.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/StyleCategoryBlock.svelte).

[Manual contents](../README.md)
