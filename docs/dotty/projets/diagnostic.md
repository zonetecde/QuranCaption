# Diagnose a black screen, silence, or a stuck export

Isolate an interval of a few seconds. Compare the media alone, then the subtitles alone, then the
combined render. Note when the problem appears. Keep the project and source files intact. To report
a bug, provide the version, platform, steps, and a redacted example.

## Reference workflow in the English interface

### Black preview or missing sound

Check whether the playhead actually crosses a visible video clip. Check hidden layers, overlay
opacity, mute buttons, and the source file. Choose **Relocate** for a moved file. Verify that FFmpeg
and FFprobe are available in Media tools on Windows. Try a short, known-good local file to
distinguish an import problem from a playback problem.

If timing looks correct but playback stutters, disable timeline thumbnails, reduce the number of
active effects, and try a short export. Check the exported video as well as the preview. A missing
waveform on a long clip may simply need manual generation.

For graphics failures, search for **Rendering engine** with F1. **Automatic (recommended)** tries
the GPU first and can retry on the CPU if the graphics device fails. **CPU (compatibility)** uses
the same effects and can be slower. It requires a compatible software driver and may be unavailable
on phones. **GPU** forces hardware rendering. This setting affects the preview and newly queued
exports. It is independent of the video encoder.

In **Settings → Report a bug → Recent preview and export errors**, check the rendering device,
operation and cause. On Windows, the main display adapter can differ from the rendering device. The
report may include a DirectX device removal code when the driver provides one.

### Missing text or unexpected position

Check the target in Style, **Show Subtitles**, font coverage, and resource downloads. Check local
overrides and layer visibility. If text moves, inspect anti-collision and the translation boxes. If
a font will not grow, increase the box height before switching off fitting.

### Empty results or failed AI

Clear filters using **Show all subtitles**. Check edition visibility. For alignment, confirm an
audible clip, reading, and local resource installation. For a provider failure, check the key for
the specific service, model access, network, and remaining quota. Retry a smaller range after
checking accepted results.

### Failed export

Read the monitor error. Verify write access, free space, and that the source media still exists.
Close any player or editor that is using the destination file. For a memory error, lower the
resolution or frame rate. For a Windows GPU error, try **Auto** or **CPU (software)**. Render a
short sample before repeating a batch.

### Send a useful report

Check [Settings → Report a bug](aide-et-retour.md) for recent preview and export diagnostics. If
errors are listed, you can copy the entries without sending a project or using Terminal.

Give a short title, exact steps, what happened, and what you expected. Mention the platform,
application version, and the smallest project that reproduces the issue. Copy export error details
if relevant.

If a project is open, a bug report includes its current JSON, which can contain text, translations,
and editing settings. Use a project with sample material to reproduce a sensitive issue. Attach only
the media needed to see the problem. Review the report before **Send** and keep the reference shown
after submission. For an idea, use **Suggest a feature** and describe the use case and expected
result.

## Further reading

- [Import, find, and replace media](../montage/medias.md)
- [Mix, fade, clean up, and change speed](../montage/audio.md)
- [Monitor renders, find, and publish the result](../sortie/suivi.md)

**V4 references** — [Feedback.svelte](../../../src/lib/components/settings/Feedback.svelte),
[DefaultValuesSettings.svelte](../../../src/lib/components/settings/DefaultValuesSettings.svelte),
[Support.svelte](../../../src/lib/components/settings/Support.svelte).

[Manual contents](../README.md)
