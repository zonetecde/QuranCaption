# Test supported subtitle CSS

Work on a copy and a single target. Start with a visible declaration, then check the preview and a
short render. The video engine supports a limited set of properties. If something differs, remove
the last declaration and use the corresponding native control instead.

## English-interface reference workflow

### Isolate an English subtitle

Make a copy of the project and choose one text target. Start with one declaration whose result is
easy to recognize.

1. Open **Style** and click one clip on the English translation row. In the Inspector, check that
   the target is your English edition and choose **Selected Clips**.
2. Use the Inspector search field to find **Custom CSS**. Open the text control. Enter declarations
   directly in the field. Omit the selector and braces you would use for a whole rule in a
   stylesheet.

### Build and check the treatment

1. Start by setting **color** to the pale gold value **#f2d399**. Add **font-weight** with a value
   of 700 if your chosen font supports a heavier weight. Try a short **text-shadow** to improve
   contrast against the footage.
2. Read any warning under the CSS field. The preview and export use a supported subset of
   declarations. A transform such as skew can be ignored. If you enter separate left and right
   padding values, make them equal.
3. Use the animation controls for movement. Check the preview after each CSS change so you can
   identify the declaration responsible for the difference.

### Compare adjacent captions

1. Seek to the next English subtitle and check that its regular style is still in place. Clear the
   CSS field to compare the edited subtitle with its inherited look. Restore the useful declarations
   and render a short sample before applying the treatment more widely.

The editing preview and native export can differ. Render a short sample and use built-in controls if
a declaration is ignored.

## Further reading

- [Choose the target, typography, position, and contrast](../style/texte.md)
- [Index of text and composition controls](../style/controles.md)

**V4 references** —
[TextControl.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/controls/TextControl.svelte),
[StyleEditor.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/StyleEditor.svelte).

[Manual contents](../README.md)
