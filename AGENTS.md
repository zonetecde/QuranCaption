## V4 development policy

Until V4 is released, support only the current project, preset and storage formats. Never add
backward compatibility, migrations or fallback readers for earlier experimental V4 versions unless
the user explicitly requests them. Breaking changes are expected. Update fixtures and tests to the
current format. Defer the single V3 to V4 migration until the end of development, once the V4
architecture and format are final.

# Minimal implementation rules

When implementing a feature, always prefer the smallest correct change.

Rules:

- Write as little code as possible.
- Reuse existing helpers, hooks, utilities, components, and patterns before creating anything new.
- Use `$lib/components/shared/Select.svelte` for dropdown choices instead of native `<select>`. Keep
  specialized pickers and free-text inputs when users need to enter their own values.
- Do not introduce new abstractions unless they are strictly necessary.
- Do not rename, move, or refactor unrelated code.
- Keep the diff as small as possible.
- Prefer modifying existing files over creating new ones.
- Avoid adding dependencies unless absolutely required.
- Preserve current behavior outside the requested feature.
- Follow the existing code style and architecture of the repository.
- Always read and write files as UTF-8.
- Use spacing to separate adjacent UI labels and values. Never use middle dots or bullets as
  separators.
- Keep UI messages in matching modules under `src/lib/i18n/{en,ar,fr,id}/`. Edit the feature file in
  all four languages together. Domain files assemble the modules. Never inherit another locale or
  edit generated files. Business languages (Quran editions, speech, resources) are independent.
- Preserve named parameters and let typesafe-i18n handle plurals. Use natural RTL Arabic. Check
  dynamic style IDs, shortcuts, provider names and constructed keys before removing messages.
- Run `npm run i18n:audit` for coverage and unused candidates. Investigate candidates manually.
  Verify checks module structure, non-empty messages and parameters via the server tests.
- Use `$lib/i18n/i18n-svelte` (`LL`) and `get(LL)` to resolve displayed strings — never hardcode
  user-facing text.
- Do not run the i18n type generation command manually. It is executed by the pre-commit hook.
- After the pre-commit hook runs the i18n generation command, assume generated i18n files are
  correct and do not inspect or double-check them unless there is a concrete error to fix.
- Use [DEVELOPMENT.md](DEVELOPMENT.md) to find a feature, add an editing command and choose tests.
  Read [the V4 diagrams](documentations/architecture-v4.md) when changing a boundary.
- Keep `src/lib/core/` independent of UI, native APIs and dependencies outside core. Store reactive
  data in `classes/<domain>`, editing operations in `editor/<domain>`, workflows in
  `services/<domain>` and gestures/dialogs in `components/`. Resolve OS capabilities in `platform/`.
  Keep `globalState` in the application and view adapters. Pass the owning project to commands.
- Use direct `$lib/` imports across domains, relative imports for siblings and `import type` for
  types. Avoid broad re-exports. Preserve registration effects in
  `classes/serialization/ClassRegistry.ts`, `classes/styles/index.ts` and
  `classes/timeline/tracks/index.ts`. Check IPC names, dynamic imports, Vite aliases, resource
  paths, Python entry points and tracked Android sources before cleanup.
- Use the owning `ProjectSession.history` for document commands. `ProjectHistoryManager` binds
  shortcuts to the visible session. Prepare async results separately and recheck `projectTask`
  before one synchronous transaction. See [history](documentations/history.md) and
  [providers](documentations/providers.md). Use `editor/session/projectFile.ts` for V4 storage.
- Share operations across `recitation` and `speech`, keyboard and touch. Keep scene projection in
  `render/` shared by preview and export. Preserve media reservations for queued and active jobs.
- Keep video layout, shaping, fitting, collision resolution and painting in Rust for preview,
  thumbnails and export. Use presented geometry for editor gestures. Never mirror project content in
  hidden DOM or measure HTML text for video output. Keep editor guides out of the scene.
- Mirror source domains under `tests/server/lib` or `tests/client/lib`. Run `npm run verify` and
  targeted browser or Rust tests for affected paths. Check both kinds after serialization changes.
  For performance work, measure the same workloads before and after the change.
- Run [video reference tests](documentations/video/render-regression.md) only when adding or
  changing what appears in the video preview or exported frames. Skip these tests and do not wait
  for their CI results for audio-only changes (including local alignment), editor UI changes or
  other work that leaves video rendering unchanged.
- For affected video output, run only the relevant tests by name. Leave the full suite to CI. Add a
  project and reference for each new video rendering feature. Review differences and update only
  references whose output intentionally changed.
- Make each new desktop action bindable when practical, even without a default key. Follow
  [the shortcut guide](documentations/shortcuts.md) to register it and show the current binding
  beside the action in its context menu, dropdown, or tooltip. Keep touch actions independent.
- Before adding, moving, renaming, or changing a video style or its editor layout, read
  `documentations/video/style-json.md` and follow its JSON metadata, localization, dependency,
  undo/redo, and persistence checklist.
- Stop at the requested scope. Do not add extra improvements.
- Never create a Git commit unless the user explicitly asks for it.
- When several solutions are possible, choose the most minimal one that is correct and maintainable.

## Dotty documentation

- Update `docs/dotty/` only for major functional changes that affect how users complete a task, such
  as a new workflow, a required step, a prerequisite or a significant limitation. Skip cosmetic
  changes, interface animations, minor label edits and routine fixes. If existing instructions would
  mislead users or prevent them from completing a task, correct those steps.
- When a guide needs updating, keep it focused on what users need to do. Prefer an existing guide.
  Link any new English guide from the index. Verify steps, prerequisites and platform differences.
  Use the visible control names and link the relevant source files with relative Markdown links.
  Check the index, related guides and links before finishing.
- When public guides or tutorials change, check the website navigation and the published
  `https://videos.qurancaption.com/v4/catalog.json` against `src/lib/services/ai/guides.ts`. Keep
  only confirmed page and episode pairs. Test the link and in-chat playback for changed pairs.

## Universal feature search (F1)

- Keep search coverage in the same change as every user-facing addition, rename, move or removal.
  This includes panels, tabs, dialogs, menu commands, settings, styles, nested inspector properties,
  effects, animations, tools and export options.
- Check `src/lib/components/shell/search/catalogue.ts` first. If an existing definition already
  generates the destination, verify it and avoid a duplicate. Otherwise extend the shared definition
  or register the destination with a stable ID, translated title, icon and full navigation path.
  Preserve IDs across renames and remove obsolete entries, aliases and navigation targets.
- In `navigate.ts`, reuse the existing route or extend `requirement` and `reveal`. Open the correct
  tab, panel, drawer and section, then scroll to and highlight the exact control. Explain missing
  prerequisites. Never execute the action, edit project content or start a job from a search result.
- Reuse the four locale dictionaries. Add useful synonyms, natural phrases and abbreviations to
  `rank.ts` where needed. Keep lookup local and support English alongside the active UI language.
- Before finishing, verify that each affected destination is unique, searchable and reachable. Add
  or update targeted ranking and navigation tests for new routes or matching rules. Check the
  applicable Quran and Speech contexts and desktop and touch layouts, including unavailable states.
  Use the TitleBar and V4Flow browser tests and the relevant workspace tests as examples.

Before coding:

- Briefly identify the smallest viable approach.

When done:

- Summarize exactly what changed.
- Mention why this was the most minimal valid implementation.
- Suggest 2 commit messages for the work:
  - 1 in English
  - 1 in French
- Keep both commit messages short, clear, and natural.
- Prefer conventional commit style when it fits (for example: `fix(...)`, `feat(...)`,
  `refactor(...)`).
- Make sure both commit messages describe the actual change, not a vague intention.
- Always make both commit messages sufficiently detailed and explicit to describe what changed and
  the concrete behavior it enables, even when this makes them longer.

Code quality requirements:

- Add docstrings to every new function created.
- Use JSDoc-style docstrings when applicable (with explicit types in `@param` and `@returns`).
- Write all docstrings in the language of the others docstring.
- Add inline comments in the language of the other comments when the logic is not immediately
  obvious.
- Keep comments concise and useful (no obvious comments).

Example:

- English: `fix(export): black glitches are now gone`
- French: `fix(export): suppression du glitch des vidéos noires`
- English feature: `feat(style): added a style to allow video text to be above the framed overlay`
- French feature:
  `feat(style): ajout d’un style pour afficher le texte vidéo au-dessus de l’overlay encadré`

## Quran resource publishing

- Publish downloadable Quran packs and QRTT assets to the dedicated
  [quran-resources GitHub pre-release](https://github.com/zonetecde/QuranCaption/releases/tag/quran-resources).
  Keep the tag, pre-release status and existing versioned files. The app tries GitHub first and uses
  [the API mirror](https://api.qurancaption.com/quran-resources/catalog.json) only on failure. Both
  use the same filenames. Keep SHA-256 validation enabled on both paths.
- For a new or changed file in `qpc1`, `qpc2`, `qpc4`, `riwayat` or `wbw`, edit `resources/<pack>/`.
  Follow [the pack publication commands](documentations/distribution/quran-resources.md) using the
  latest `catalog.json`, a fresh staging directory and a higher version. Run
  `python scripts/quran/quran-packs.py <stage> <pack> <version>` with the original fonts directory
  as a final argument for QPC2 only. Upload and verify the versioned ZIPs first, including
  `qpc2-fonts-<version>.zip` for QPC2. Check for concurrent catalog changes before replacing
  `catalog.json` last. Only the catalog may be overwritten.
- For QRTT, follow [the engine publication procedure](documentations/providers.md). Use
  `scripts/qrtt/stage.mjs`, upload the new hash-named assets and commit the matching
  `src-tauri/src/segmentation/qrtt.json` with the client changes.
- For a new pack or filename pattern, update the pack generator, client validation and retrieval in
  `src-tauri/src/quran_resources.rs` or `src-tauri/src/segmentation/resources.rs`, and the API
  allowlist in `scripts/sync-quran-resources.py` before publishing. Unmatched files are skipped.
- The VPS mirror lives in `/root/websites/qurancaption-style-library-api/.runtime/quran-resources/`.
  Always update the mirror from GitHub using the sync script. After uploading, run
  `cd /root/websites/qurancaption-style-library-api && .runtime/python/bin/python3 scripts/sync-quran-resources.py`
  on the VPS or run the API repository's **Deploy API** workflow on `main`. Each API deployment runs
  this sync. A GitHub release upload alone does not trigger it.
- Verify the live catalog and SHA-256 of each changed file at
  `https://api.qurancaption.com/quran-resources/<filename>` against GitHub. A successful API
  deployment can retain the previous mirror if synchronization failed.
