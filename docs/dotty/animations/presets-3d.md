# The 21 3D Reading Presets

Under **Animations → Presets**, select the text track, then preview a combination on the actual
passage. Check the announced replacements, especially the environment and effects. For a complete
look, check the global scope and translation matches. To preserve the appearance, choose **Apply
Animation Only** and check the retained elements in the summary. An animated thumbnail is only an
example.

The columns show the main text’s trajectory, the environment set by the preset, the initial pacing,
and the movement duration in milliseconds. The two values after the screen effect are its intensity
and speed. They describe the original model. Project settings may differ.

| Preset FR / EN                          | 3D Text              | Environment       | Pacing       | Trajectory (ms) | Screen (intensity / speed) |
| --------------------------------------- | -------------------- | ----------------- | ------------ | --------------- | -------------------------- |
| Arches ambrées / Amber Arcade           | Carousel             | Andalusian palace | Auto         | 760             | Dust (26 / 42)             |
| Atlas céleste / Star Atlas              | Constellation        | Nebula            | Auto         | 720             | Twinkling stars (32 / 38)  |
| Pluie de pétales / Petal Drift          | Floating words       | Cherry blossoms   | Auto         | 820             | Bokeh (14 / 29)            |
| Pages dorées / Gilded Pages             | Open book            | Floating pages    | Groups of 2  | 850             | Film grain (12 / 35)       |
| Lueurs marines / Tidal Light            | Wave                 | Underwater        | Per subtitle | 800             | Light rays (17 / 26)       |
| Allée aux lanternes / Lantern Walk      | Cinematic trajectory | Lantern alley     | Auto         | 690             | Embers (14 / 30)           |
| Voile polaire / Polar Veil              | Panoramic arc        | Celestial ocean   | Auto         | 920             | Northern lights (19 / 26)  |
| Voûte émeraude / Emerald Vault          | Infinite tunnel      | Emerald palace    | Auto         | 780             | Moving mist (15 / 25)      |
| Sous-bois paisible / Quiet Grove        | Parallax             | Enchanted forest  | Auto         | 860             | Fireflies (34 / 41)        |
| Orbite à l’aube / Dawn Orbit            | Orbit                | Sunset clouds     | Auto         | 900             | Light leaks (15 / 22)      |
| Bleu infini / Blue Infinity             | Infinite tunnel      | Deep space        | Per subtitle | 940             | Shooting stars (24 / 46)   |
| Couronne solaire / Solar Crown          | Focus                | Solar eclipse     | Per subtitle | 840             | Embers (12 / 26)           |
| Valse orbitale / Orbital Waltz          | Orbit                | Planetary orbit   | Word by word | 740             | Film grain (9 / 34)        |
| Fleuve d’étoiles / Star River           | Panoramic arc        | Milky Way         | Per subtitle | 1050            | Twinkling stars (24 / 28)  |
| Tonnerre lointain / Distant Thunder     | Cinematic trajectory | Storm clouds      | Per subtitle | 980             | Light rain (29 / 64)       |
| Sous les voûtes / Vault Passage         | Fly Through          | Golden Hall       | Word by word | 840             | Floating Dust (19 / 35)    |
| Apparition cosmique / Cosmic Arrival    | From Infinity        | Deep Space        | Per caption  | 1360            | Twinkling Stars (25 / 37)  |
| Traversée stellaire / Stellar Rush      | Hyperspace           | Milky Way         | Groups of 2  | 840             | Twinkling Stars (21 / 68)  |
| Fragments d’éclipse / Eclipse Fragments | Magnetic Assembly    | Solar Eclipse     | Word by word | 980             | Floating Dust (16 / 29)    |
| Souffle des nuages / Cloud Breath       | Breathing Depth      | Above the Clouds  | Per caption  | 920             | Floating Dust (12 / 26)    |
| Portail des livres / Library Portal     | Rotating Gateway     | Infinite Library  | Groups of 2  | 880             | Floating Dust (21 / 32)    |

## Choosing for a Passage

- **Pages dorées** groups words in pairs. Check the timing, the break in the final pair, and the
  space available across both pages.
- **Valse orbitale** follows the words. Test a repeat and a silence. If the text remains grouped,
  check the alignment and, for a translation, the word matching.
- **Bleu infini** and **Tonnerre lointain** move the entire subtitle. These options let you read the
  sentence as a block.
- For the second verse to inherit the same movement, check the track scope and exceptions on both
  clips. Allow enough reading time before changing scenes.

These scenes preserve manual camera movements. When replacing a preset, check its accents,
especially those modified manually. If the result combines multiple movements, compare the manual
camera, 3D text, and ambient movement one at a time.

[Trajectories](trajectoires-3d.md), [settings](reglages-3d.md), [environments](catalogue-decors.md),
and [2D presets](combinaisons.md).

**V4 reference** —
[cameraCombinations et readingScene](../../../src/lib/editor/styles/animations.ts),
[AnimationLibrary.svelte](../../../src/lib/components/projectEditor/tabs/animations/AnimationLibrary.svelte).

[Manual contents](../README.md)
