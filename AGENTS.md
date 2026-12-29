# Quran Caption V4

V4 is in production. Protect existing users' work on desktop and Android.

- Before coding, briefly describe the smallest viable change. Reuse existing patterns and helpers.
  Avoid unrelated edits, new abstractions and dependencies unless necessary.
- Use UTF-8 and follow local conventions. Document each new function in the surrounding language.
  Include typed `@param` and `@returns` in JSDoc where applicable. Explain non-obvious decisions.
- Never commit, push or publish unless explicitly requested.

## Compatibility

- Preserve released V4 projects, presets, settings and backups. Keep IDs stable across renames.
  Default missing fields to previous behavior. Respect explicit `false`, `0` and empty values.
- Migrate at the read boundary. Leave unsupported or unreadable originals untouched. See
  `src/lib/core/document.ts` and `src/lib/editor/session/projectFile.ts` for project files. Support
  unreleased experimental formats only on request.
- Keep V3 and Minbar Caption imports in `src/lib/services/project/migration/`. Preserve originals.
  Retrying an import must avoid duplicates and respect existing V4 settings.
- For persistence changes, test open, save and reopen on fresh and released data. Keep released
  fixtures and update tutorial examples separately. Test interrupted and repeated imports when
  changing migration.

## Editing and rendering

Follow [DEVELOPMENT.md](DEVELOPMENT.md) for code ownership and commands. Check the
[architecture guide](documentations/architecture-v4.md) before changing boundaries.

- Under `src/lib/`, keep `core/` self-contained. Put reactive models in `classes/`, edits in
  `editor/`, workflows in `services/`, gestures in `components/` and OS capabilities in `platform/`.
  Keep `globalState` in application and view adapters.
- Use direct `$lib/` imports across domains, relative sibling imports and `import type`. Preserve
  class, style and track registrations. Check dynamic imports, IPC, resource paths, Python entry
  points and tracked Android sources before deleting apparently unused code.
- Share operations across recitation and speech, keyboard and touch. Pass the owning project. After
  the last await, recheck `projectTask` before applying results in one synchronous
  [history transaction](documentations/history.md) on that project's `ProjectSession.history`. Keep
  media reserved for queued and active jobs.
- Share scene projection in `render/`. Rust owns text shaping, layout, fitting, collisions and
  painting for preview, thumbnails and export. Use presented geometry for gestures. Keep guides out
  of rendered frames. Never use hidden DOM or HTML measurements for video output.

## Interface and translations

- Use `$lib/components/shared/Select.svelte` for ordinary dropdowns. Separate labels and values with
  spacing. Never use middle dots or bullets as separators.
- Make new desktop actions [bindable](documentations/shortcuts.md) where practical. Show the current
  binding and preserve touch access. Read the [style checklist](documentations/video/style-json.md)
  before changing video styles or their controls.
- Resolve UI strings through `LL` or `get(LL)`. Edit matching feature modules in
  `src/lib/i18n/{en,ar,fr,id}/` together. Keep locales independent, preserve parameters and RTL
  Arabic, and use typesafe-i18n plurals. Keep content languages separate.
- Run `npm run i18n:audit` for message changes. Check dynamic keys before removal. Leave type
  generation to the [pre-commit hook](.githooks/pre-commit). Never edit generated files. Inspect
  them only for concrete errors.

## Feature search and Dotty

- For every added, moved, renamed or removed control, check
  `src/lib/components/shell/search/catalogue.ts` in the same change. Reuse generated entries. Keep
  one stable ID, translated title, icon and route per destination. Remove stale aliases and routes.
- In `rank.ts`, support local search in English and the active locale, including natural phrases. In
  `navigate.ts`, explain unmet requirements or reveal and highlight the exact control. Never execute
  actions from results. Test ranking, navigation and unavailable states.
- Update `docs/dotty/` when workflows, prerequisites or limitations change enough to affect a task.
  Skip cosmetic edits. Use visible labels, verify platform differences, link sources and index new
  English guides.
- For public guide or tutorial changes, match `src/lib/services/ai/guides.ts` against site
  navigation and the [video catalog](https://videos.qurancaption.com/v4/catalog.json). Verify links
  and in-chat playback.

## Verification

- For code, run `npm run verify` and select additional
  [checks by risk](DEVELOPMENT.md#choose-checks-by-risk). Browser and Rust tests run separately.
  Cover both project types and layouts for shared changes. Mirror source paths under
  `tests/server/lib` or `tests/client/lib`.
- Run only affected [video reference tests](documentations/video/render-regression.md) by name when
  rendered frames change. Add a project and reference for new rendering features. Review differences
  before updating baselines. Leave the full suite to CI. Skip these tests and their CI wait for
  UI-only, audio-only and other changes that leave frames unchanged.
- Compare identical workloads for performance changes. For documentation alone, check accuracy,
  links and formatting.

## Publishing Quran resources

- Follow the [pack](documentations/distribution/quran-resources.md) or
  [QRTT](documentations/providers.md) procedure. Keep
  [quran-resources](https://github.com/zonetecde/QuranCaption/releases/tag/quran-resources) as a
  pre-release. GitHub is primary. The API mirror is the fallback. Validate SHA-256 on both.
- Stage packs from the latest catalog with a higher version. Upload and verify immutable ZIPs
  including QPC2 fonts before replacing `catalog.json` last. Recheck for concurrent updates first.
  For QRTT, pair hash-named assets with `src-tauri/src/segmentation/qrtt.json`.
- Update the generator, client and API sync allowlist for new filename patterns. Uploads do not sync
  the mirror. From the API repo on the VPS run
  `.runtime/python/bin/python3 scripts/sync-quran-resources.py` or use its **Deploy API** workflow
  on `main`. Verify the [live catalog](https://api.qurancaption.com/quran-resources/catalog.json)
  and compare each changed file's hash with GitHub even after a successful deployment.

## Handoff and commit messages

Summarize what changed, why the scope was sufficient, what you verified and what remains untested.
Distinguish physical device tests from emulation.

After every change, propose a complete commit message in English and an equally detailed version in
French. If the work spans several commits, provide both versions for each. Use the same structure
for authorized commits in the chosen language.

1. Write a specific subject describing the outcome. Prefer `type(scope): …` when appropriate.
2. Leave a blank line and write a substantial body. Explain the previous behavior or need, the
   changes made and their practical effect. Cover each significant change, including compatibility
   implications and trade-offs where relevant.
3. Describe what was actually tested and any meaningful gaps. Prefer enough detail to understand the
   commit without the conversation. Never reduce it to a one-line summary or a list of files.
