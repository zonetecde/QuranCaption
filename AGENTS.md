# Minimal implementation rules

When implementing a feature, always prefer the smallest correct change.

Rules:

- Write as little code as possible.
- Reuse existing helpers, hooks, utilities, components, and patterns before creating anything new.
- Do not introduce new abstractions unless they are strictly necessary.
- Do not rename, move, or refactor unrelated code.
- Keep the diff as small as possible.
- Prefer modifying existing files over creating new ones.
- Avoid adding dependencies unless absolutely required.
- Preserve current behavior outside the requested feature.
- Follow the existing code style and architecture of the repository.
- Store native application sources under `src/` and QML under `qml/`, grouped by responsibility.
- Keep QML views focused. Give each editor panel (timeline, media bin, inspector, and program
  monitor) its own component file. Extract reusable controls or coherent delegates as views grow.
  Keep the editor shell focused on layout and coordination, and pass data through properties and signals.
- Split desktop and mobile QML views when they need different panel structures, navigation,
  or primary input flows. Keep a single responsive view when only size, spacing, labels, or
  styling changes. Choose the platform layout at the editor entry point, then adapt it to
  available space and orientation. Reuse shared controls and commands, and keep editing
  state, playback, and project rules in one place across layout changes.
- Use the shared `EditorMenu` and `EditorMenu.Command` for all application-defined QML menus,
  including toolbar drop-downs and right-click menus. Anchor toolbar menus to their trigger
  and right-click menus to the pointer. Set `shortcutText` to the shortcut's `nativeText` when
  the action has a shortcut.
- Always read and write files as UTF-8.
- Before persisting a setting, decide whether it follows the user or the project. Store shared reading
  preferences and account credentials in `preferences.json`. Store the selected segmentation tab,
  subtitle review progress and canvas decisions in that project's `project.json`. Verify project-scoped
  choices by switching between two projects and reopening them.
- English is the only supported UI language for now. Keep user-facing text in `i18n/QuranCaption_en.ts` and use stable IDs with `qsTrId()` in QML and `qtTrId()` in C++.
- Use the bundled Material Symbols Outlined font for new UI icons. Refer to symbols by name and reuse the Qt Quick font integration.
- When implementing a feature that mutates project state, use the project history so that
  undo and redo cover the complete operation.
- During active V4 development, target only the current project format. Do not add migrations, legacy readers, fallbacks, or tests to support projects created by earlier development versions.
- Stop at the requested scope. Do not add extra improvements.
- Never create a Git commit unless the user explicitly asks for it.
- Use the desktop build for routine verification. Build the Android APK only when the user explicitly requests it.
- When several solutions are possible, choose the most minimal one that is correct and maintainable.

## Architecture and file-size guardrails

- Read the relevant contracts in `docs/v4/architecture.md` before changing behavior. Identify
  the owner of the state or rule, its callers, and any persisted or QML-facing contract.
  Put the change in the module that owns the responsibility.
- Keep handwritten C++ source, headers, QML, and test files at or below **150 physical lines**,
  including comments and blank lines. If a change would exceed the limit, extract a cohesive
  responsibility as part of the same change. A boundary that would make the code harder to read
  or verify can justify an exception. State the reason in the change summary.
- For an existing file above the limit, extract a responsibility when the task adds one.
  Keep narrow fixes local. Justify any necessary growth before handing off the change.
- Organize files under named domain folders and use subfolders when a domain has distinct
  responsibilities. Name files for their role and keep related tests discoverable by domain.
- Give each rule and mutable state a single owner. Search for the existing rule before adding
  code. Share the same plan between timeline preview and commit, and keep project validation,
  persistence, and history behind one transaction boundary. Keep QML responsible for view state
  and route platform-specific behavior through its existing adapter boundary.
- Before handoff, check the full length of every new or modified source file, review the diff
  for new duplicate logic or misplaced responsibilities, and verify the affected paths against
  the current QML, persistence, and undo/redo contracts where applicable.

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
