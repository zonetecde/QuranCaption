# Format, Anti-Collision, Overlay and Video Frame

Open **Style → Composition**. Adjust the final format before the overlay. To protect a reading area,
choose the gradient direction and coverage, then its opacity. Watch for automatic shifts when the
number of lines changes.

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
[StyleCategoryBlock.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/StyleCategoryBlock.svelte).

[Manual contents](../README.md)
