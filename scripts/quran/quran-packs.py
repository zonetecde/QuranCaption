"""Prépare un pack et actualise sa seule entrée dans une copie du manifeste publié."""
import hashlib
import json
import sys
import zipfile
from pathlib import Path
from urllib.request import urlopen

if len(sys.argv) < 4 or (sys.argv[2] == "qpc2" and len(sys.argv) != 5):
    raise SystemExit("Usage: quran-packs.py dossier pack version [dossier des polices originales QPC V2]")
output, key, version = Path(sys.argv[1]), sys.argv[2], int(sys.argv[3])
manifest = output / "catalog.json"
catalog = json.loads(manifest.read_text(encoding="utf-8"))
if key not in ("qpc1", "qpc2", "qpc4", "riwayat", "wbw", "calligraphy") or version <= catalog.get(key, {}).get("version", 0):
    raise ValueError("Pack inconnu ou version déjà publiée")

source = Path(__file__).resolve().parents[2] / "resources" / key
if key == "calligraphy":
    # Les originaux et leurs licences restent dans le dossier de préparation.
    source = output / key
extensions = (".json", ".ttf", ".txt") if key == "calligraphy" else (".json", ".ttf")
files = [p for p in sorted(source.rglob("*")) if p.suffix in extensions]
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
        if key == "qpc2":
            # ZIP_STORED, sans champ supplémentaire. Les positions sont couvertes par le SHA du pack.
            ranges = []
            offset = 0
            for n in range(1, 605):
                length = (Path(sys.argv[4]) / f"QPC2_p{n:03}.woff2").stat().st_size
                offset += 30 + len(str(n))
                ranges.append([offset, length])
                offset += length
            bundle.writestr("ranges.json", json.dumps(ranges))
        else:
            # Seulement les empreintes des variantes contrôlées avant publication.
            alternate = json.loads((output / f"{key}-alternate.json").read_bytes())
            if len(alternate) != 604:
                raise ValueError(key)
            bundle.writestr("alternate.json", json.dumps(alternate))
raw = archive.read_bytes()
catalog[key] = dict(version=version, sha256=hashlib.sha256(raw).hexdigest(), size=len(raw),
                    fonts=sum(row[0] for row in pages))
if key == "calligraphy":
    entries = json.loads((source / "fonts.json").read_bytes())
    catalog[key]["fonts"] = sum(row["size"] for row in entries.values())
if key == "qpc2":
    # Utiliser les fichiers QPC V2 du dépôt d'origine, indépendants du CDN.
    original = Path(sys.argv[4])
    fallback = output / f"qpc2-fonts-{version}.zip"
    alternatives = {}
    with zipfile.ZipFile(fallback, "w") as bundle:
        for n, (_, sha) in enumerate(pages, 1):
            page = (original / f"QPC2_p{n:03}.woff2").read_bytes()
            if not page.startswith(b"wOF2") or len(page) > 2 * 1024 * 1024:
                raise ValueError(f"QPC V2 / {n}")
            digest = hashlib.sha256(page).hexdigest()
            if digest != sha:
                alternatives[str(n)] = digest
            bundle.writestr(str(n), page)
            if bundle.fp.tell() != sum(ranges[n - 1]):
                raise ValueError(f"Position ZIP inattendue pour la page {n}")
    with fallback.open("rb") as stream:
        digest = hashlib.sha256()
        while chunk := stream.read(1024 * 1024):
            digest.update(chunk)
    catalog[key]["fallback"] = dict(size=fallback.stat().st_size, sha256=digest.hexdigest(),
                                     alternatives=alternatives)
manifest.write_text(json.dumps(catalog, indent=2), encoding="utf-8", newline="\n")
