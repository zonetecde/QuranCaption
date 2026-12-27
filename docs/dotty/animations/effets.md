# Distinguishing text effects from screen effects

To animate a shadow, neon glow, or the word being read, choose text. For droplets over the image,
choose screen. **Rain on Glass** simulates a windowpane. **Light Rain** simulates a light drizzle.
Adjust subtitle protection independently of text color and layer placement.

## Reference workflow in the English interface

### Animate a text property

Open **Animations → Animated effects**. Choose Background, Border, Outline, Line, Shadow, Glow,
Neon, or Filters. For spoken words, use **Text motion → Word by Word**. Appearance settings change
the look. Timing changes when it appears and fades.

Try a short underline in **Line**. Adjust thickness and offset before changing the motion duration.
Recheck a long verse that shrinks to fit. Use the eye to compare, or choose **No animation** to
clear that effect family.

### Add light behind a recitation

Choose **Video → Screen effects → Light Rays**. Move **Source X** and **Source Y** toward the light
source in the shot. Under **Advanced**, reduce **Opacity** until the white text remains clear. Turn
on **Protect subtitles** to reveal **Strength** and **Margin** under **Advanced**. Increase the
margin to cover nearby vowel marks. Compare the result on a frame with no captions.

### Choose and mix effects

For weather, try Light Rain, Rain on Glass, Snowfall, Moving Fog or Heat Distortion. For drifting
details, try Floating Dust, Fireflies, Falling Leaves, Embers, Bokeh, Twinkling Stars or Shooting
Stars. Northern Lights and Light Leaks change the lighting. Film Grain, TV Static, VHS, Glitch and
Old Film add texture.

Where **Blend mode** is available, use **Normal** for a standard overlay, **Screen** or **Add** to
brighten, and **Multiply** to darken. Adjust **Density** for the amount of detail and **Speed** for
movement. Change **Seed** to rearrange generated details. For **Rain on Glass**, adjust
**Refraction** and **Condensation** to control how strongly the droplets alter the picture.

Try **Floating Dust** on a dark shot. Toggle the eye beside the effect in the Inspector to compare
the same frame. Look to the left of the moon for the small points of light.

### Limit an effect to one scene

Under **Timing**, disable **Entire project**, set the start and end of each range, and add short
fades. The ranges appear on the **Animations** track. Drag a range or trim an edge to move it.
Right-click a range to open its inspector or remove that individual range. Use intensity keyframes
to vary the strength.

Use **Active effects** to select a layer and change its order. Click **Without effects** to compare
in the preview. Use **Save combination** to reuse visible screen effects. Applying a screen
combination prompts you to replace all unlocked screen effects, so lock any you need to keep.

## Learn more

- [Screen effects and settings for each effect](../animations/catalogue-ecran.md)
- [Background, outline, and light animations](../animations/catalogue-texte.md)
- [Word-by-word animations and text echoes](../animations/catalogue-mot-a-mot.md)
- [Layering, limiting, and animating multiple screen effects](../animations/calques-effets.md)
- [Combining entrance, loop, and exit](../animations/entree-boucle-sortie.md)

**V4 references** —
[ScreenLibrary.svelte](../../../src/lib/components/projectEditor/tabs/animations/ScreenLibrary.svelte),
[ScreenInspector.svelte](../../../src/lib/components/projectEditor/tabs/animations/ScreenInspector.svelte),
[EffectControls.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/EffectControls.svelte).

[Manual contents](../README.md)
