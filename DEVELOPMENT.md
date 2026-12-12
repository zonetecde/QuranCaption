# Development Documentation — Quran Caption

Welcome to the **Quran Caption** development guide. This document provides a comprehensive overview
of the project's architecture, tech stack, and development workflows to help you get started quickly
and maintain consistency across the codebase.

---

## 🚀 Tech Stack

Quran Caption is a desktop application built with the following modern technologies:

| Layer                     | Technology                                    |
| :------------------------ | :-------------------------------------------- |
| **Frontend Framework**    | [Svelte 5](https://svelte.dev/) (using Runes) |
| **Desktop Environment**   | [Tauri 2.0](https://tauri.app/) (Rust-based)  |
| **Styling**               | [Tailwind CSS v4](https://tailwindcss.com/)   |
| **Programming Languages** | TypeScript, Rust, Python                      |
| **AI/ML**                 | PyTorch, Transformers (via Python sidecars)   |
| **State Management**      | Svelte Runes + Class-based reactive models    |
| **Build Tool**            | [Vite](https://vitejs.dev/)                   |
| **Testing**               | [Vitest](https://vitest.dev/)                 |

---

## 🏗️ Architecture Overview

See the [V4 architecture and sequence diagrams](documentations/architecture-v4.md) and the
[validation log](documentations/v4-suivi.md). The TypeScript core runs in memory. The editor
shares its reactive document with a session and calls native adapters for storage and rendering.

1.  **Frontend (Svelte 5)**: Manages the user interface, video editor timeline, and visual styling.
    It uses Svelte 5's **Runes** (`$state`, `$derived`, `$effect`) for fine-grained reactivity.
2.  **Backend (Tauri/Rust)**: Handles file system operations, window management, and acts as a
    bridge to the operating system. It also manages **Sidecars**.
3.  **Sidecars (Python & Binaries)**:
    - **Python**: Executes heavy AI tasks like audio segmentation and subtitle alignment using
      pre-trained models.
    - **FFmpeg/FFprobe**: Used for media processing, extraction, and exporting.
    - **yt-dlp**: Handles video/audio downloading from external sources.

---

## 📂 Project Structure

```text
├── src/                    # Frontend source (SvelteKit)
│   ├── lib/
│   │   ├── core/           # Documents, tracks, timings, sessions and history
│   │   ├── editor/         # Project adapters, preferences and editor geometry
│   │   ├── classes/        # Reactive models and Quran-specific behavior
│   │   ├── platform/       # System capabilities, Android bridge and file operations
│   │   ├── render/         # Shared scene preparation for preview and export
│   │   ├── components/     # UI Components
│   │   ├── services/       # Business logic & stateful services
│   │   └── runes/          # Global runes or shared state
│   └── routes/             # SvelteKit pages
├── src-tauri/              # Rust source & Tauri configuration
│   ├── src/                # Rust backend modules
│   │   ├── commands/       # IPC Commands callable from frontend
│   │   ├── segmentation/   # Logic for audio/video cutting
│   │   └── native_preview/ # Rust/wgpu preview, composition and export
│   ├── python/             # Python-based AI logic (Sidecars)
│   ├── binaries/           # External executables (ffmpeg, yt-dlp)
│   └── tauri.conf.json     # Main configuration for Tauri
├── static/                 # Static assets (fonts, icons, default images)
└── scripts/                # Helper scripts for development/build
```

---

## 🛠️ Setup & Installation

### Prerequisites

- **Node.js**: v18+ (latest LTS recommended)
- **Rust**: Latest stable (via [rustup](https://rustup.rs/))
- **Python**: 3.10+ (for AI features)
- **FFmpeg & FFprobe**: Required for media processing.

### Steps

1.  **Clone the repository**:
    ```bash
    git clone https://github.com/zonetecde/QuranCaption.git
    cd QuranCaption
    ```
2.  **Install Frontend Dependencies**:
    ```bash
    npm install
    ```
3.  **Setup Tauri Binaries**: Follow the instructions in
    [`src-tauri/binaries/README.md`](src-tauri/binaries/README.md) to add `ffmpeg`, `ffprobe`, and
    `yt-dlp` for your OS.
4.  **Setup Python Environment** (If working on AI features):
    ```bash
    cd src-tauri/python
    python -m venv venv
    source venv/bin/activate  # or venv\Scripts\activate on Windows
    pip install -r requirements.txt
    ```

---

## 💻 Development Workflow

### Commands

- `npm run tauri dev`: Start the Svelte dev server and launches the Tauri desktop window.
- `npm run dev`: Starts ONLY the Vite development server (useful for browser-only debugging).
- `npm run tauri build`: Build the production application.
- `npm run check`: Check dependency boundaries and Svelte types.
- `npm run lint`: Lint the project using ESLint and Prettier.
- `npm run test:unit`: Run unit tests with Vitest.

### Svelte 5 & Runes

Use Svelte 5 runes for interface state. Keep the TypeScript core independent of the UI.

- Files ending in `.svelte.ts` in `src/lib/classes` contain reactive domain logic.
- Avoid using `writable` stores; prefer classes with `$state()` properties.

### Tauri Commands (IPC)

When adding new backend functionality:

1.  Define a function in `src-tauri/src/commands/`.
2.  Register it in `src-tauri/src/app/invoke.rs`.
3.  Call it from the frontend using `@tauri-apps/api/core`:
    ```typescript
    import { invoke } from '@tauri-apps/api/core';
    const result = await invoke('my_custom_command', { arg1: 'value' });
    ```

---

## 🧩 Key Implementation Details

### 1. Project Persistence

`core/document.ts` validates versioned project files. Use `editor/projectFile.ts` for JSON
and `ProjectService` for storage under `v4/`. The reactive class registry stays internal.
`ProjectStore` orders reads, writes and deletes per file for clients sharing a `ProjectFiles`
adapter. The session owns the [change journal](documentations/history.md). Capture a
`history.checkpoint()` before asynchronous work. Stage results separately, check the guard
and apply them synchronously with `history.track`. Never keep a transaction open across an
await. Use `getRecitationTrack()` for Quran text, `getTrack(type, id)` to target edits and
`getMediaTrack(type)` to read the single populated media track. Editor selections and playback
state are transient.

### 2. Audio Segmentation

The [provider contracts](documentations/providers.md) separate local desktop segmentation
from explicit remote requests. Pass the project to `runAutoSegmentationForProject`. Keep local
audio offline and check cancellation before applying a result.

### 3. Video Rendering

Start with the [V4 rendering guide](documentations/rendering.md) for branch locations,
the Xiaomi prototype, the Svelte/Rust data contract and platform differences. See
[native export](documentations/video-export.md) for the MP4 pipeline, device validation
and diagnostics. The [font guide](documentations/system-font-export.md) covers typefaces
and the supported CSS subset. The native engine is enabled by default on this branch.

---

## 🛠️ Utilities & Scripts

The `scripts/` directory contains various Node.js scripts for data maintenance and preprocessing:

- **Data Downloaders**: Scripts to fetch translations (German, Spanish, Wolof) and Surah SVGs.
- **SVG Processing**: Tools to add padding, crop, or replace SVG images used for Quranic text.
- **Reciter Management**: Scripts to sort, translate, and transform reciter metadata.
- **JSON Optimization**: Tools like `simplify-qpc-json.js` to minimize the size of Quran data files.

To run these scripts, use `node scripts/<script-name>.js`.

---

## 🚀 CI/CD

The project uses **GitHub Actions** for continuous integration and automated releases.

- The configuration is located in `.github/workflows/build.yml`.
- It automatically builds and packages the application for Windows, macOS, and Linux whenever a new
  tag is pushed.

---

## 🤝 Contribution Guidelines

- **Atomic Commits**: Keep your commits small and focused.
- **Code Style**: Run `npm run lint:fix` before pushing.
- **TypeScript**: Always use strict typing. Avoid `any`.
- **Docs**: Update this document if you change the architecture or add major modules.

---

## 📖 Useful Resources

- [Svelte 5 Documentation](https://svelte-5-preview.vercel.app/)
- [Tauri 2.0 Documentation](https://v2.tauri.app/)
- [Tailwind CSS v4 Docs](https://tailwindcss.com/blog/tailwindcss-v4-alpha)
