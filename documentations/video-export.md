# Export vidéo natif V4

L'exporteur Android envoie un instantané Svelte via le pont de l'iframe à `render_project`. FFmpegKit et le plugin Android publient le résultat dans Téléchargements. Le paquet de test du prototype est distinct.

Le flux RGBA conserve les lignes alignées de wgpu. FFmpegKit rogne le bord droit avant la conversion couleur.
Android garde un seul tampon de lecture. Le dessin Vulkan suivant est soumis pendant l'écriture FIFO
de l'image précédente. Attendre la soumission de sa copie, libérer le tampon avant de le réutiliser
et vider la dernière image. Ce choix économise un tampon de 8 Mio en 1080 × 1920 sur le Xiaomi testé.

La [référence technique commune](https://github.com/zonetecde/QuranCaption/blob/qc/v4/documentations/video-export.md) est maintenue sur `qc/v4`. Lecture locale avec `git show qc/v4:documentations/video-export.md`.
