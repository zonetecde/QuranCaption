# Moteur vidéo V4 — point de reprise

Cette branche Android utilise le lecteur Vulkan de `src-tauri/src/native_preview/` avec une SurfaceView et ExoPlayer. Le prototype Xiaomi reste dans le worktree local `poc/wgpu-android` (`5e33db01`).

La [référence technique commune](https://github.com/zonetecde/QuranCaption/blob/qc/v4/documentations/rendering.md) est maintenue sur `qc/v4`. Lecture locale avec `git show qc/v4:documentations/rendering.md`.

Voir [Export vidéo natif V4](video-export.md) pour les optimisations Android mesurées sur le Xiaomi et les points à préserver lors de l’unification avec Windows et macOS.
