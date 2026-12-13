"""Prépare les archives de données et les empreintes des pages QPC sans redistribuer les polices QF."""
import hashlib
import json
import sys
import zipfile
from pathlib import Path

output, cache, version = Path(sys.argv[1]), Path(sys.argv[2]), int(sys.argv[3])
output.mkdir(exist_ok=True, parents=True)
catalog = {}
for key in ("qpc1", "qpc2", "qpc4", "riwayat", "wbw"):
    source = Path("resources") / key
    archive = output / f"{key}-{version}.zip"
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as bundle:
        for path in sorted(source.rglob("*")):
            if path.is_file() and path.suffix in [".json", ".ttf"]:
                bundle.writestr(path.relative_to(source).as_posix(), path.read_bytes())
        if key.startswith("qpc"):
            pages = []
            for n in range(1, 605):
                raw = (cache / key / str(n)).read_bytes()
                if not raw.startswith(bytes([0,1,0,0]) if key == "qpc4" else b"wOF2"):
                    raise ValueError(f"{key} / {n}")
                pages.append([len(raw), hashlib.sha256(raw).hexdigest()])
            bundle.writestr("pages.json", json.dumps(pages))
    raw = archive.read_bytes()
    catalog[key] = dict(version=version, sha256=hashlib.sha256(raw).hexdigest(), size=len(raw),
                        fonts=sum(row[0] for row in pages) if key.startswith("qpc") else 0)
catalog["quranenc"] = json.loads(Path("resources/quranenc.json").read_text(encoding="utf-8"))
(output / "catalog.json").write_text(json.dumps(catalog,indent=2), encoding="utf-8")
