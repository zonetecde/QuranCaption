# Choosing the 3D Text Path

In **Animations → 3D Motion**, select the text layer and scope, then choose a path. The
path-specific settings change with the scene. If the selection includes multiple paths, isolate a
clip to see the settings shared by its variant. Changing the text path and scrolling a parallax
landscape are two separate actions.

| Path FR / EN                             | Path-specific settings                                              | Visual check                                                                            |
| ---------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Orbite / Orbit                           | Radius, Positions, Angle, Height                                    | Keep the central word facing the viewer. Reduce the angle if neighboring words overlap. |
| Tunnel infini / Infinite tunnel          | Depth, Vanishing point, Lateral offset, Height                      | Watch words approaching the vanishing point and those leaving the edge.                 |
| Spirale / Spiral                         | Radius, Angle, Height, Horizontal axis                              | Check the reading direction and the height difference between two turns.                |
| Mots flottants / Floating words          | Spacing, Dispersion, Height, Depth, Floating amplitude, Random seed | Keep the same seed to compare two dispersion settings.                                  |
| Mur typographique / Type wall            | Columns, Spacing, Height, Curvature                                 | Test a long sentence across several columns. Check readability at the sides.            |
| Escalier / Staircase                     | Height, Depth, Spacing, Angle                                       | Check the step between two words and the space at the top and bottom.                   |
| Constellation / Constellation            | Spacing, Dispersion, Depth, Maximum distance, Random seed           | Avoid dispersion that separates two consecutive words. Compare with the same seed.      |
| Trajectoire cinématique / Cinematic path | Waypoints, Curvature, Spacing, Height                               | Check turns during short syllables. Smooth the curvature.                               |
| Galerie / Gallery                        | Spacing, Depth, Angle                                               | Compare both sides of the corridor using the longest line.                              |
| Livre ouvert / Open book                 | Spacing, Angle                                                      | Watch the fold in the center and try a grouped rhythm.                                  |
| Carrousel / Carousel                     | Radius, Angle                                                       | Watch the side letters as the face changes.                                             |
| Vague / Wave                             | Spacing, Height, Depth, Curvature                                   | Check the peaks and troughs with diacritics.                                            |
| Parallaxe / Parallax                     | Spacing, Height, Depth                                              | Visually separate the planes without losing the active word.                            |
| Arc panoramique / Panoramic arc          | Radius, Angle, Height, Curvature                                    | Check both ends of the arc on a vertical image.                                         |
| Mise au point / Focus                    | Spacing, Depth                                                      | Keep one word sharp with enough context around it.                                      |

## Twelve depth paths

Choose one of these paths for the text. For a move between two hand-picked frames, use
[Free Camera](mouvements-camera.md). Check a cut in motion, including the first and last words.

| Path              | Controls            | What to check                                  |
| ----------------- | ------------------- | ---------------------------------------------- |
| From Infinity     | Height              | Where the arriving text settles                |
| Through Camera    | Angle               | The angle as the words pass the lens           |
| Fly Through       | Spacing             | Room between the words during the crossing     |
| Into Infinity     | Height              | The direction of the retreat                   |
| Depth Exchange    | Spacing, Angle      | Separation as words trade places               |
| Hyperspace        | Radius, Angle       | Legibility near the center                     |
| Depth Wave        | Height, Curvature   | The rise and fall across a long line           |
| Magnetic Assembly | Spread, Random seed | Where the letters gather                       |
| Depth Explosion   | Spread, Random seed | When the text disperses                        |
| Rotating Gateway  | Angle, Spacing      | Clearance as the text turns                    |
| Infinite Stairway | Height, Spacing     | Overlap between levels                         |
| Breathing Depth   | Float amplitude     | Whether the depth pulse distracts from reading |

These bring the number of 3D text paths to 27. The environment and its background mode are separate.
Changing the export range should preserve the neighboring subtitles' transitions in the editor
preview.

## If the words do not separate

1. Check the track at the current time. Isolate a clip containing multiple words. Check the selected
   rhythm and any manual word links.
2. Review [word timings](../coran/temps-des-mots.md). A word must end after it starts and must not
   overlap the next word. For translations, also check
   [links to the source text](../traductions/lier-les-mots.md).
3. If the whole subtitle is used as a fallback, correct the markers before adjusting the motion. Use
   subtitle mode deliberately if you want the whole sentence to move as one unit.
4. If words are cut off, enable automatic framing, then adjust the margin. To select words in the 2D
   view, compare with 3D temporarily disabled. For a local exception, **Inherit from track** uses
   the track’s choice. **No 3D** removes 3D text from the selected scope.

[Settings and available values](reglages-3d.md) and [following the scenery](suivi-lecture.md).

**V4 references** — [cameraLayouts](../../../src/lib/classes/styles/definitions/animations.ts),
[CameraControls.svelte](../../../src/lib/components/projectEditor/tabs/animations/CameraControls.svelte).

[Manual contents](../README.md)
