"""Contrôle les polices distantes sans modifier le catalogue validé de Quran Caption."""
import hashlib
import io
import json
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

RELEASE = "https://github.com/zonetecde/QuranCaption/releases/download/quran-resources"
FONTS = "https://verses.quran.foundation/fonts/quran/hafs"


def read(url, limit):
    """Limite la réponse et réessaie les erreurs transitoires."""
    for attempt in range(3):
        try:
            with urlopen(Request(url, headers={"User-Agent": "QuranCaption/resource-check"}), timeout=30) as response:
                return response.read(limit + 1)
        except (URLError, TimeoutError) as error:
            if attempt == 2 or (isinstance(error, HTTPError) and error.code < 500 and error.code not in (408, 429)):
                raise
            time.sleep(2 ** attempt)


def check(job):
    """Distingue les fichiers modifiés des erreurs de transport."""
    label, url, (size, digest) = job
    try:
        data = read(url, size)
    except OSError as error:
        return f"{label} indisponible ({getattr(error, 'code', type(error).__name__)})"
    if len(data) != size or hashlib.sha256(data).hexdigest() != digest:
        return f"{label} a changé"


def jobs():
    """Relit les empreintes des packs publiés, sans utiliser le cache de préparation."""
    catalog = json.loads(read(f"{RELEASE}/catalog.json", 4 * 1024 * 1024))
    for key in ("qpc1", "qpc2", "qpc4", "calligraphy"):
        item = catalog[key]
        body = read(f"{RELEASE}/{key}-{int(item['version'])}.zip", 64 * 1024 * 1024)
        if hashlib.sha256(body).hexdigest() != item["sha256"]:
            raise ValueError(f"{key} : archive invalide")
        with zipfile.ZipFile(io.BytesIO(body)) as archive:
            if key == "calligraphy":
                for name, font in json.loads(archive.read("fonts.json")).items():
                    host = "am9li9.com" if name.endswith(".woff2") else "quranfonts.com"
                    yield name, f"https://{host}/fonts/{font['path']}", (font["size"], font["sha256"])
                continue
            version = "v4/colrv1" if key == "qpc4" else "v" + key[-1]
            for filename in ("pages.json", "alternate.json"):
                if filename not in archive.namelist() and filename == "alternate.json":
                    continue
                ext = "ttf" if (key == "qpc4") == (filename == "pages.json") else "woff2"
                pages = json.loads(archive.read(filename))
                if len(pages) != 604:
                    raise ValueError(key)
                for n, meta in enumerate(pages, 1):
                    yield f"{key} {ext} p{n}", f"{FONTS}/{version}/{ext}/p{n}.{ext}", meta


if __name__ == "__main__":
    tasks = list(jobs())
    with ThreadPoolExecutor(4) as pool:
        errors = [error for error in pool.map(check, tasks) if error]
    print(f"{len(tasks)} fichiers contrôlés, {len(errors)} anomalies")
    for error in errors:
        print(error)
    if errors:
        raise SystemExit(1)
