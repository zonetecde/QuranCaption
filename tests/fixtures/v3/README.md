# Références de rendu avant retrait du DOM

Ces suites de navigateur comparent des comportements du rendu HTML historique. L'export V4 utilise
Rust/wgpu. Un succès de ces tests ne démontre ni la parité avec l'export ni le bon fonctionnement de
la surface macOS.

- `previewDrag.spec.ts` teste les gestes, les poignées et l'historique sans texte HTML.
  `NativeGeometry.svelte.spec.ts` et `previewInteractions.spec.ts` vérifient le lien avec le
  lecteur, les cibles et les guides.
- `VideoOverlay.svelte.spec.ts` garde les références HTML et les menus de la vue. Transférer les cas
  de fusion, WBW, RTL, éditions et styles inline aux tests de scène et de géométrie native.
  Remplacer les observations d'opacité du DOM par la validité de l'image présentée après déplacement
  temporel. Les glyphes injectés testent la sélection des familles, sans solliciter le catalogue
  Tauri.
- `ExportScreenshot.spec.ts` conserve temporairement les 29 comparaisons. Neuf scénarios
  d'alignement et de transformation, sept lectures avec voyelles et un changement de contenu servent
  de références pour des tests natifs. Vérifier les trois variantes de casse avec les styles pris en
  charge. Les neuf cas propres au cache, au clone et au contexte de capture sont retirables avec ce
  chemin après vérification de la reprise sur erreur dans l'export réel.
- `TextEffects.spec.ts` sert de référence pour les contours, les halos, le redimensionnement et les
  transformations. Protéger les résultats visibles côté moteur avant de retirer les tests
  spécifiques aux nœuds HTML et au canvas.

Les trois fichiers WOFF2 proviennent de `static/QPC2/fonts` au commit `d29d4f291` (KFGQPC).
`tafsir-20.json` reprend seulement les textes 3 et 23 de
`static/translations/ara-tafsir-al-saadi/20.json` du même commit. Le serveur de test lit les autres
fichiers directement dans `resources/qpc2` et `resources/riwayat`. Aucune copie dans `static`, aucun
besoin de compte, de réseau ou d'historique Git pour exécuter les tests.

## Reproduire les mesures de la couche historique

Depuis la racine du dépôt sous PowerShell avec le navigateur Playwright installé.

```powershell
$env:VITE_BENCH_PREVIEW = '1'
npm run test:browser -- --run VideoOverlay.svelte.spec.ts -t 'benchmark overlay'
Remove-Item Env:VITE_BENCH_PREVIEW
```

La fixture emploie 100 clips d'une seconde avec arabe et traduction sur 1 280 × 720. Elle applique
le masquage des textes et des fonds avec des doublures pour les styles et les décorations. Les trois
variantes sont un témoin sans montage, un cas standard et une contrainte à une ligne avec
anticollision. Pour chaque série de 60 mises à jour du curseur par pas de 30 ms, 20 sauts ou 20
changements de taille, relever les médianes `tickMs` et `elapsedMs`, ainsi que le total des lectures
`Range.getClientRects`. Le second délai inclut les minuteries jusqu'au retour de l'opacité. Le
premier mesure le retour de Svelte. Aucun ne mesure le temps CPU, les IPC ou le décodage. Comparer
plusieurs passes dans le même navigateur et à charge équivalente.
