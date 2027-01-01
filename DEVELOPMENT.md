# Developing Quran Caption V4

Use `main` for the shared Windows, macOS and Android application. The editor uses Svelte 5,
TypeScript and Tailwind CSS. Tauri 2 hosts the WebView, Rust services and the wgpu renderer.

## Editor controls

Use `workspaceWidths(layout, display.width)` for desktop columns and `previewSplit` for compact
layouts. Bind dividers to the preferred dimension and pass its clamped size as `displayedValue`.
Place the viewer in `.workspace-viewer` and the desktop tracks in `TimelineRow`. Supply
`exportRange` and the two range snippets to `Timeline` for read-only navigation. Only explicit zoom
or pan changes the export framing saved for the open project.

Use native buttons with `.btn`, `.btn-accent` or `.icon-button`, an accessible name and
`aria-pressed` for persistent choices. Use `use:choiceKeys` on exclusive button groups. Use
`CloseButton`, `FavoriteButton`, `ContextMenu` and `MenuItem` for common actions, `Progress` for
percentages and `Dialog` for short modal forms. Use a checkbox for inclusion and add `role="switch"`
for an immediate setting. Use the theme tokens in `app.css` for controls, including
`--panel-header`, `--control-height`, `--ui-label` and `--ui-meta`. Leave timeline and video content
typography to their renderers.

## Start locally

Use Node 22 (as in Verify), npm, Git LFS, stable Rust and the Tauri prerequisites for your host. Run
from the repository root.

```sh
npm ci
npm run verify
npm run tauri dev
```

`npm ci` runs `scripts/prepare.cjs` to sync SvelteKit and install the repository hooks.
`npm run dev` runs the UI alone. Use Tauri for IPC, file access and native preview. On Windows use
Settings → Media tools or the system PATH. See the [media tools guide](src-tauri/binaries/README.md)
and [distribution details](documentations/distribution/windows-distribution.md) for desktop
packaging. Recitation alignment uses [QUD or QuranReciteToText](documentations/providers.md). Keep
audio on device for local runs, including edits and word timing corrections.

On Windows x64, run `./scripts/distribution/windows-warp.ps1` once before testing CPU rendering or
packaging locally. It prepares the same pinned Microsoft WARP runtime as the release workflow.
Without it, the system driver can fail on complex shaders on older Windows installations.

For Android, configure the SDK, NDK, JDK and Rust target. The `android:dev` and `android:build` npm
scripts target a Windows host. Preserve the manually maintained Kotlin and Gradle sources under
`src-tauri/gen/android/`. Test platform aliases in `vite.config.ts` with an Android build.
[Rendering and device checks](documentations/video/rendering.md) cover the surface and media paths.

## Find the owner of a change

Start with the [architecture diagrams](documentations/architecture-v4.md) for persistence, editing
and rendering. Within `src/lib/` use the following boundaries.

| Area                    | Responsibility                                                                                                                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core/`                 | Pure TypeScript time, tracks, document validation, storage contracts, history and sessions. Imports stay in core.                                                                                             |
| `classes/`              | Reactive models in `project/`, `timeline/{clips,tracks}/`, `media/`, `styles/`, `quran/`, `translations/`, `settings/` and `export/`. `serialization/` restores concrete instances.                           |
| `editor/`               | Document operations and adapters. `session/` handles opening and the V4 codec. `timeline/` plans edits. `media/`, `selection/`, `subtitles/`, `styles/` and `translations/` own their commands.               |
| `services/`             | Feature workflows such as `project/`, `batch/`, `export/`, `segmentation/` and `ai/`. Put transport contracts in `providers/`. Keep interactive coordination separate from the operations used by batch jobs. |
| `components/`, `runes/` | Screens, controls and interaction state. Start in `projectEditor/` for tabs, preview and timeline. Share controls in `shared/` only when multiple features use them. `globalState` exposes the active view.   |
| `render/`, `platform/`  | Project-to-scene conversion shared by preview and export. Platform capabilities, selected files and Android bridges live in `platform/`.                                                                      |
| `i18n/`, `types/`       | Translated UI modules and shared type declarations. Keep feature-specific types beside their owner.                                                                                                           |

Use `PascalCase.svelte` for components, `PascalCase.ts` for classes, `camelCase.ts` for functions
and `.svelte.ts` when a TypeScript module uses runes. Import siblings relatively and other domains
through `$lib/<domain>/<module>`. Use `import type` for type-only dependencies. Import concrete
modules instead of adding catch-all re-exports. Preserve the child registrations in the style and
track entry points. Before deleting code, check serialization keys, dynamic imports, IPC names, Vite
aliases, bundled data and native entry points.

## Add an editing command

1. Put a deterministic calculation in `core/` if it only depends on core data. Put project-specific
   decisions in the matching `editor/` domain. For a timeline operation, follow `planTimelineMove`
   and `applyTimelineEdit`. Pass the project, track identity, clip and time in milliseconds. Check
   membership, locks, linked streams and dependent subtitles. Multiple tracks can have the same
   type.
2. Resolve dialogs, pointer geometry and device capabilities in the calling UI. Prepare asynchronous
   data outside the transaction. Capture `projectTask(project)` before waiting and check it after
   the last await. A headless batch uses `projectTask(project, true)`.
3. Commit one synchronous `getProjectSession(project).history.track(label, mutation)` or reuse the
   existing command that does so. Use `editDocument` on owned models. Notify affected views via
   `projectChanged`. Selection and zoom stay transient. See [history](documentations/history.md).
4. Call that command from the button, touch gesture and
   [desktop shortcut](documentations/shortcuts.md). Read layout from `display` and native support
   from `platform/capabilities.ts`. Keep the same player and session when the layout changes.
5. Exercise both project kinds. Use `getSubtitleTrack()` for shared timing and
   `getRecitationTrack()` for Quran-only operations. [Speech](documentations/speech/minbar-v4.md)
   uses structured parts for text, quotations and Quran references. Preserve their identity and
   translations.

For a new persisted class, update the registry and any child mappings, the V4 document contract and
`editor/session/projectFile.ts` where needed. Test a fresh registry, encode/decode and reopen.
Update the tutorial fixture whenever the current format changes. See the V4 policy in `AGENTS.md`.

## Native features and assets

Register a Tauri command once in `src-tauri/src/app/invoke.rs` and implement it beside its domain.
Check platform gates, permissions and the calling adapter. `storage/` handles files and archives,
`media/` handles media utilities, `exports/` owns job persistence and reservations. `render/` owns
preview, output composition, `shaders/` and `encoding/`. The IPC name `native_preview` is stable.
Keep the macOS smoke harness at `tests/macos/preview.js` in sync with `render/macos.rs`. Use
`segmentation/` for local and cloud commands, `ai/` for assistants and `android/` for
Android-specific adapters. `quran_resources.rs` manages downloaded resource packs.

Use [the style catalogue](documentations/video/style-json.md) for shared metadata and
[the font guide](documentations/video/system-font-export.md) for glyph resolution. Compare the same
scene at the same time in preview and [native export](documentations/video/video-export.md). Verify
any new media input is reserved while queued and rendering.

Bundled web assets live under `static/`. Keep the favicon at the root and group the rest by use.

- `fonts/` contains bundled fonts and their licenses. Keep CSS and the native renderer in sync.
- `ui/` contains icons, flags and interface images.
- `people/` contains reciter and speaker catalogs and the portrait sheet.
- `quran/` contains the chapter index, chapters, division metadata, localized surah names and
  offline data.
- `styles/` contains verse banners and generated effect and animation previews.

`resources/` contains pack inputs. `src-tauri/resources/` holds native assets selected by Tauri
manifests. Update the pinned sizes and hashes in `src-tauri/src/segmentation/qrtt.json` when
changing the local engine. Android ships a separate resource list. Check
[Quran resources](documentations/distribution/quran-resources.md) and the
[translation inventory](documentations/distribution/translation-inventory.md) before changing
offline content. In `scripts/quran/`, the sync scripts update the IndoPak and riwayat data,
`sort-reciters.js` orders reciter metadata and `quran-packs.py` prepares packs for publication. In
`scripts/distribution/`, `macos-media.sh` prepares desktop binaries and `dev-vierge.ps1` uses an
isolated Windows profile.

## Choose checks by risk

`npm run verify` runs architecture checks, Svelte type checking and server tests. When moving files,
check `scripts/check-architecture.js` against the new tree and make sure a forbidden import still
fails. Include indirect imports from the renderer and codec. `npm run lint` checks formatting and
ESLint. Run browser and native checks separately.

Run `npm run test:simulate` for a short
[reproducible editor campaign](documentations/simulation.md). The simulation runs independently of
the server tests and the pre-commit hook.

| Change                        | Additional checks                                                                                                                                                                                                                              |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Models, opening, storage      | `npm run test:unit -- --run ProjectFile ProjectSession ProjectHistoryManager`. Create, save and reopen recitation and speech projects in a fresh process.                                                                                      |
| Timeline, selection, gestures | `npm run test:unit -- --run TimelineEdits StylesEditorState`. Verify undo/redo, a locked track, stale selections, Escape and pointer cancellation.                                                                                             |
| UI, styles, translations      | Install Chromium with `npx playwright install chromium`. Run `npm run test:browser -- --run V4Flow StyleEditor timeline/` and affected previews. Run `npm run i18n:audit` for strings.                                                         |
| Batch and export              | `npm run test:unit -- --run Batch Export`. Check cancellation, concurrent edits, interrupted writes, cleanup and playback of a decoded sample.                                                                                                 |
| Rust, shaders, packaging      | `cargo test --manifest-path src-tauri/Cargo.toml --lib` on a supported host. Run `npm run build` and check the affected native builds and bundled resources.                                                                                   |
| Performance                   | With `QC_BENCH=1` run `HistoryBenchmark` and `TimelineEdits` separately. Use the same hardware and datasets. Compare [history](documentations/history.md) and [projection](documentations/video/rendering.md) independently from GPU playback. |

Mirror the affected domain under `tests/server/lib/` or `tests/client/lib/`. Test scene data in
`nativeCaptions.spec.ts` and visual rules in `src-tauri/src/render/`. Preview controls use the
presented frame geometry. Keep font measurement, fitting and collision handling in Rust. Report
missing resources or hardware when a check cannot run. Keep established reference outputs unless
behavior intentionally changes.

## Builds and releases

[Verify](.github/workflows/verify.yml) runs on pushes and pull requests. Use
[V4 releases](documentations/distribution/releases-v4.md) to launch a private build from the
administration, write the changelog and authorize each distribution channel separately.
[Media tools](.github/workflows/publish-windows-media-tools.yml) have their own release. The old
desktop, Android and Minbar workflows remain available for historical branches.
