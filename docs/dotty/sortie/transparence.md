# Produce subtitles with an alpha channel

Check the output format and compatibility with the destination software. Remove any unwanted opaque
elements. Export a range with animation, place the result over a bright color, and inspect the
edges. A player that displays black is not enough to conclude that transparency is absent.

## Reference workflow in the English interface

### Select a representative test range

Use a supported renderer and a project with an animated caption. Start with a short range to check
compatibility.

1. Finish the caption placement and animation in the source edit. Check the Arabic and any visible
   translation both during a highlight and at a caption boundary.
2. Open **Export**, choose **Video**, and use **By time** to select a few seconds. Set
   **Resolution** and **Frame rate** to match the receiving timeline so the overlay fits the picture
   precisely.

### Render with an alpha channel

1. Expand **Advanced Settings** and enable **Export without background**. Check the message below
   the switch confirming that the output includes the overlay with transparency.
2. Under **Transparent export format**, select **MOV (ProRes 4444 alpha)** for an editor that reads
   that format. Choose **WEBM (VP9 alpha)** when the destination confirms support for its alpha
   channel. Format availability varies by device.

### Test the resulting composite

1. Set **File Name** and **Save to**, confirm the extension and marked duration, and choose **Export
   Video**.
2. Place the rendered overlay on a track above a contrasting clip in your receiving editor. Align
   its first frame with the original export range and listen through a highlight boundary. The
   lesson compares the same animated Arabic and English overlay over two different backgrounds.
3. Check the areas between letters and any soft edges. Once the proof looks right, return to
   **Export**, select the full range, and render with the same format.

A black preview alone does not tell you whether transparency is present. Place a colored clip
underneath and check the soft edges.

## Further reading

- [Export subtitles, data, images, thumbnails, or projects](../sortie/formats.md)
- [Adjust the frame, layers, veil, and verse elements](../style/composition.md)

**V4 references** —
[ExportVideo.svelte](../../../src/lib/components/projectEditor/tabs/export/ExportVideo.svelte).

[Manual contents](../README.md)
