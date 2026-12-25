"""Lance le binaire Tauri dans une session de test Linux isolée."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "macos"))
from smoke import check_mp4, run, OUT, prepare_clips

with tempfile.TemporaryDirectory(prefix="QC Linux ") as tmp:
    folder = Path(tmp)
    binary = Path(sys.argv[1]).resolve()
    package = "AppImage" if binary.suffix == ".AppImage" else "deb"
    prepare_clips("ffmpeg", folder)
    run("curl", "-fsSL", "--retry", "3", "https://server8.mp3quran.net/afs/001.mp3",
        "-o", folder / "recitation.mp3")
    env = dict(os.environ, QC_V4_SMOKE=tmp, XDG_DATA_HOME=tmp, XDG_CONFIG_HOME=tmp,
               XDG_CACHE_HOME=tmp, RUST_BACKTRACE="1")
    log = OUT / (package + ".log")
    with log.open("wb") as stream:
        result = subprocess.run([binary], cwd=folder, env=env, timeout=360,
                                stdout=stream, stderr=subprocess.STDOUT)
    lines = log.read_text(errors="replace")
    print(lines[-4000:])
    result.check_returncode()
    report = json.loads(next(line.removeprefix("QC_LINUX_RESULT ") for line in lines.splitlines()
                             if line.startswith("QC_LINUX_RESULT ")))
    second = subprocess.run([binary], cwd=folder, env=dict(env, QC_REOPEN="1"),
                            capture_output=True, text=True, timeout=120)
    print(second.stdout[-2000:], second.stderr[-1000:])
    second.check_returncode()
    reopened = json.loads(next(line.removeprefix("QC_LINUX_RESULT ") for line in second.stdout.splitlines()
                               if line.startswith("QC_LINUX_RESULT ")))
    assert not reopened["error"] and "reopen projects/settings" in reopened["checks"]
    assert not report["error"], report
    assert {"WebKitGTK", "IPC", "Canvas pixels", "MP4", "video+audio", "pause/seek",
            "save projects/settings", "JPEG", "local segmentation", "word timings"} <= set(report["checks"])
    check_mp4("ffmpeg", "ffprobe", folder / "résultat.mp4", 640, 360, 48)
    check_mp4("ffmpeg", "ffprobe", folder / "padded.mp4", 1080, 608, 49)
    report["checks"].extend(["reopen projects/settings", "editor preview"])
    for sample in ("sample.mp4", "padded.mp4"):
        (OUT / sample).rename(OUT / (package + "-" + sample))
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
        print("Ubuntu 24.04 " + package + " — " + ", ".join(report["checks"]), file=summary)
