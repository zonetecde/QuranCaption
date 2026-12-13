"""Prépare un pack et actualise sa seule entrée dans une copie du manifeste publié."""
import hashlib
import json
import sys
import zipfile
from pathlib import Path
from urllib.request import urlopen

output, key, version = Path(sys.argv[1]), sys.argv[2], int(sys.argv[3])
manifest = output / "catalog.json"
catalog = json.loads(manifest.read_text(encoding="utf-8"))
if key not in ("qpc1", "qpc2", "qpc4", "riwayat", "wbw") or version <= catalog[key]["version"]:
    raise ValueError("Pack inconnu ou version déjà publiée")

source = Path(__file__).resolve().parents[1] / "resources" / key
files = [p for p in sorted(source.rglob("*")) if p.suffix in (".json", ".ttf")]
if not files and key != "qpc4":
    raise ValueError(f"Sources manquantes pour {key}")

# Les pages restent dans le cache privé de préparation. Seules leurs empreintes sont publiées.
pages = []
if key.startswith("qpc"):
    cache = output / key
    cache.mkdir(exist_ok=True)
    for n in range(1, 605):
        path = cache / str(n)
        if path.exists():
            raw = path.read_bytes()
        else:
            rel = f"v4/colrv1/ttf/p{n}.ttf" if key == "qpc4" else f"v{key[-1]}/woff2/p{n}.woff2"
            with urlopen(f"https://verses.quran.foundation/fonts/quran/hafs/{rel}", timeout=30) as response:
                raw = response.read(2 * 1024 * 1024 + 1)
        if len(raw) > 2 * 1024 * 1024 or not raw.startswith(b"\x00\x01\x00\x00" if key == "qpc4" else b"wOF2"):
            raise ValueError(f"{key} / {n}")
        if not path.exists():
            path.write_bytes(raw)
        pages.append([len(raw), hashlib.sha256(raw).hexdigest()])

archive = output / f"{key}-{version}.zip"
with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as bundle:
    for path in files:
        bundle.writestr(path.relative_to(source).as_posix(), path.read_bytes())
    if pages:
        bundle.writestr("pages.json", json.dumps(pages))
raw = archive.read_bytes()
catalog[key] = dict(version=version, sha256=hashlib.sha256(raw).hexdigest(), size=len(raw),
                    fonts=sum(row[0] for row in pages))
manifest.write_text(json.dumps(catalog, indent=2), encoding="utf-8", newline="\n")
