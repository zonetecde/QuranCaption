# Video regressions

Use Windows x64, Node 22, Rust MSVC, Python 3.13, FFmpeg and FFprobe on PATH. Run `npm ci`,
`python -m pip install numpy==2.3.5 Pillow==13.0.0` and `./scripts/distribution/windows-warp.ps1`
from the repository root. Use the Gyan 8.0 full build of both FFmpeg and FFprobe pinned in the
workflow. Changing versions can alter encoded outlines and the colors of transparent pixels.

## Run and review

- `python scripts/render-regression.py list` reads the editor catalogues without encoding.
- CI splits the full catalogue across four Windows runners by exported frame count. Use
  `python scripts/render-regression.py list --shard 2 4` to see the second group or replace `list`
  with `check` to reproduce it. If that group fails, inspect the `video-differences-2` artifact.
- `python scripts/render-regression.py check video image layers transitions` exports just these
  projects and checks every frame. Choose the smallest directly affected subset by name.
- `python scripts/render-regression.py render verse-portrait` creates a candidate in
  `src-tauri/target/visual/candidates/` and tests its layout independently of the baseline.
- Inspect the candidate, including the frames around cuts. On a mismatch, inspect the PNG showing
  the reference, actual frame and amplified difference. Fix accidental regressions. For an
  intentional change, run `python scripts/render-regression.py approve verse-portrait` only after
  reviewing the new render. Repeat the targeted check and include the reviewed video under
  `tests/fixtures/videos/` in the same change.

Every push and pull request runs the full comparison and fails on missing references. CI never
approves candidates. Reserve `approve --all` for a fully reviewed baseline.

## Coverage

The server test loads the real editor catalogues and serializes speech and preset examples. The
Python generator builds small projects at the native export boundary. They exercise the Rust
exporter and FFmpeg with software rendering at 10 fps. Use browser tests for editing, project import
and preview controls. Device encoders still need platform tests.

| Change                                  | Projects                                                                                                                                           |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Text entrances and exits                | `qaf-edges` (32 pairs on Qaf 50:9, two lines with a verse marker, 1,874 ms per edge)                                                               |
| Progressive Ink                         | `progressive-ink` (Arabic and English, 48 combinations of timing, grouping, direction and edge, then a 1,874 ms entrance and exit)                 |
| Animation keyframes                     | `keyframes-text` (14 families), `keyframes-video` (20 layered shots, five easing modes), `keyframes-scene` (ambient speed, lighting and particles) |
| Text layout and fonts                   | `verse-portrait`, `fonts`, `speech`, `speech-brackets`, `speech-bracket-cases`, `square`, `compositions`                                           |
| Translation numbers                     | `numbers-before`, `numbers-after`, `numbers-current`, `numbers-fit`                                                                                |
| Arabic Orbit and translation collisions | `orbit-free`, `orbit-resolved`                                                                                                                     |
| Text animation                          | `enter`, `exit`, `loop`, `echo`, `word`, `translation-word`, `arabic-3d`, `translation-3d`, `spiral-groups`                                        |
| Appearance                              | `line`, `glow`, `background`, `border`, `outline`, `shadow`, `neon`, `filters`                                                                     |
| Combined styles and 3D                  | All ten `stack-*` projects, `duet`, `duet-cut`                                                                                                     |
| Background and camera                   | `image`, `video`, `video-pan`, `camera`, `environment-00`, `environment-02`, `environment-22`, `environment-38`                                    |
| Compositing and timing                  | `layers`, `transitions`, `media-gaps`, `screen`, `overlays`, `audio-ranges`, `alpha`                                                               |

Leave the full suite to CI, even for shared changes. Each animation variant occupies one second in
catalogue order. The stacked scenes combine 3D, local styles and four timed effects. For example,
run `python scripts/render-regression.py check stack-spiral stack-shared duet-cut`. For each stack
the renderer removes one component at a time and requires a visible difference at one or more of
five sample times. The bilingual scenes exercise both tracks over layered video and a cross
dissolve.

Independent pixel checks catch obscured progressive underlines, intersections between automatic
underlines and Arabic glyphs, and internal outlines at the Madd Stretch join.

The `speech-brackets` project checks Arabic and French across consecutive verses, speech
interruptions, pauses and hidden numbers. At 7.5 s, verses 102:6 and 102:7 share one pair outside
the export selection. At 9.5 s the same quotation spans two subtitles and a pause.

In `speech-bracket-cases`, check the following times in the exported video.

- 0.0–1.8 s: cuts inside subtitles remove intervening speech. One pair spans both retained clips.
- 1.8–4.8 s: a comma, a period and a line break each keep the quotation open.
- 4.8–7.8 s: repetition, nonconsecutive verses in a narrow column and a chapter change.
- 7.8–15.2 s: an empty subtitle, then one verse split across five subtitles with pauses.
- 15.2–17.2 s: missing first or last translation. French brackets follow the visible words.
- 17.2–20.2 s: a clip without brackets separates two complete pairs.
- 20.2–22.2 s: each bracket highlights with its adjacent word. The export ends inside the clip.

The translation cases reopen a project before exporting the word associations. They check prefixes
and suffixes in reading order with reordered, linked, shared, partially mapped, right-to-left and
untimed text. The server test also checks hidden numbers and split verse boundaries. The portrait
translations compare wrapping and single-line shrinking at the center and both edges.

`verse-3d` compares Al-Fatiha 6 and 7 with text fitting off and on. The medallion must stay beside
the last word and retain its height as the verse grows from three to nine words.

Orbit samples 19 successive vertical positions across two lines of translation. With collision
avoidance off, both the active word and its neighbor must move with the requested offset. With it
on, the settled text must clear the translation. The native preview test checks the live drag,
warnings and release separately. Chromium exercises the gestures and the inspector search for
anti-collision.

Golden Hall, Enchanted Forest and Sunset Clouds exercise depth. The camera holds still, advances in
Z, turns slightly with a tighter field of view and returns. Static sources have four corner markers.
The video also has a moving target to catch frozen or mistimed decoding. `media-gaps` switches from
video to a still and back, checks two empty intervals and seeks to the beginning of a previously
used source.

The portrait test checks the four combinations of fit and keep at the center and both edges of a
1080 × 1920 frame, plus a forced break. It measures the numeral and final glyph separately. The
other comparisons check frame count, dimensions, rate, duration, audio and decoded pixels including
alpha. A mean error above 1 on a 0–255 scale or eight pixels differing by more than 24 in a 16 × 16
block fails the frame.

When adding a feature, extend `projects()` in `scripts/render-regression.py` or the catalogue in
`tests/server/lib/render/VisualProjects.spec.ts`. Check variant counts, add a meaningful visual
assertion where possible, render and review the affected videos, then approve them. Keep the
generated test media synthetic and independent of local user files.
