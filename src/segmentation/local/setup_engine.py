"""Install the pinned QuranReciteToText engine by AbdAllah Muhammed and its acoustic models."""

import hashlib
import shutil
import sys
import urllib.request
import zipfile
from pathlib import Path

REVISION = "6273847b5e37ab2edf0ab40762298176715f3bc5"
RUNNER = "app/src-tauri/python/local_word_timing_segmenter.py"


def download(url: str, target: Path, sha256: str) -> None:
    """Verify a download before publishing it to the private engine directory."""
    if target.is_file():
        with target.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() == sha256:
                return
    partial = target.with_suffix(".part")
    with urllib.request.urlopen(url, timeout=60) as source, partial.open("wb") as stream:
        shutil.copyfileobj(source, stream)
    with partial.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != sha256:
            raise OSError(f"Checksum mismatch: {target.name}")
    partial.replace(target)


def install(directory: Path) -> None:
    """Extract the upstream worker and reference tables, then install both verified models."""
    directory.mkdir(parents=True, exist_ok=True)
    archive = directory / "source.zip"
    download(f"https://codeload.github.com/Iam-Muslim/QuranReciteToText/zip/{REVISION}", archive,
             "c6a78077483ef9cd3a3b218299dd055234ee5e255c66d384cf75a3ec7832595f")
    with zipfile.ZipFile(archive) as source:
        for entry in source.infolist():
            name = entry.filename.removeprefix(f"QuranReciteToText-{REVISION}/")
            if entry.is_dir() or not (name.startswith(("src/", "data/")) or
                                      name in (RUNNER, "config.py", "requirements.txt")):
                continue
            target = directory / name
            target.parent.mkdir(parents=True, exist_ok=True)
            with source.open(entry) as reader, target.open("wb") as writer:
                shutil.copyfileobj(reader, writer)
    models = directory / "data/onnx"
    download("https://raw.githubusercontent.com/snakers4/silero-vad/"
             "1e261b036686cd0017d500ee96acd1c4ba572a9d/src/silero_vad/data/silero_vad_half.onnx",
             models / "silero_vad_half.onnx", "1e0b195ad4806595ef4466f419d16fca7e4afcfc6669b8c0b5f76ea87547c769")
    download("https://github.com/Iam-Muslim/Natlu/releases/download/models-latest/zipformer_p_arabic_v3.int8.onnx",
             models / "zipformer_p_arabic_v3.int8.onnx", "6a5ddafa9c5e5c01260d30264031b341785bdc152e9ef1d569b41c8c278508eb")
    archive.unlink()


if __name__ == "__main__":
    install(Path(sys.argv[1]))
