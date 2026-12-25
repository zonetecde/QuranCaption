"""Vérifie le DMG du runner sans installer l'application ni accéder à un projet existant."""
import array
import json
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tempfile

OUT = Path("artifacts").resolve()


def run(*cmd, **kwargs):
    """Exécute un outil du runner et signale tout code de sortie inattendu."""
    return subprocess.run(cmd, check=True, timeout=120, **kwargs)


def capability(code):
    """Interroge les périphériques réellement visibles depuis la VM."""
    return run("swift", "-e", code, capture_output=True, text=True).stdout.strip() == "1"


def check_mp4(ffmpeg, probe, movie, width, height, frames):
    """Contrôle le conteneur, le son et les pixels significatifs de la composition."""
    data = json.loads(run(probe, "-v", "error", "-show_streams", "-show_format",
                          "-of", "json", movie, capture_output=True).stdout)
    streams = {s["codec_type"]: s for s in data["streams"]}
    video = streams["video"]
    assert video["codec_name"] == "h264" and streams["audio"]["codec_name"] == "aac", data
    assert (video["width"], video["height"], int(video["nb_frames"])) == (width, height, frames)
    assert abs(float(data["format"]["duration"]) - frames / 24) < 0.04
    assert abs(float(video["duration"]) - float(streams["audio"]["duration"])) < 0.08
    pcm = array.array("h", run(ffmpeg, "-v", "error", "-i", movie, "-vn", "-ac", "1",
                               "-ar", "8000", "-f", "s16le", "-", capture_output=True).stdout)
    assert len(pcm) >= 15800 and max(pcm) > 500, "Audio vide"
    # La source contient une sinusoïde à 440 Hz. Vérifie aussi sa fréquence.
    rises = sum(a <= 0 < b for a, b in zip(pcm[2000:9999], pcm[2001:10000]))
    assert 430 <= rises <= 450, rises
    for time in ("0.5", "1.7", str((frames - 1) / 24)):
        rgb = run(ffmpeg, "-v", "error", "-ss", time, "-i", movie, "-frames:v", "1",
                  "-f", "rawvideo", "-pix_fmt", "rgb24", "-", capture_output=True).stdout
        assert len(rgb) == width * height * 3

        def pixel(x, y):
            """Retourne la couleur décodée dans la vidéo exportée."""
            i = (width * (y * height // 360) + x * width // 640) * 3
            return rgb[i:i + 3]

        red, green, blue = pixel(638, 40)
        assert blue > 160 and green < 80 and red < 80, "Le vert masque le fond bleu"
        red, green, blue = pixel(65, 65)
        assert red > 160 and green < 80 and blue < 80, "Premier plan rouge absent"
        for y in (90, 184):
            white = sum(min(pixel(x, yy)) > 170 for yy in range(y, y + 85) for x in range(125, 515))
            assert white > 80 if time == "0.5" else white == 0, (time, y, white)
    shutil.copyfile(movie, OUT / ("sample.mp4" if width == 640 else "padded.mp4"))


def prepare_clips(ffmpeg, directory):
    """Prépare les deux sources du test de composition. """
    run(ffmpeg, "-v", "error", "-f", "lavfi", "-i", "color=blue:s=640x360:r=24:d=3",
        "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=3",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", directory / "fond.mp4")
    run(ffmpeg, "-v", "error", "-f", "lavfi", "-i", "color=lime:s=640x360:r=24:d=3",
        "-vf", "drawbox=x=30:y=30:w=72:h=72:c=red:t=fill", "-c:v", "libx264",
        "-pix_fmt", "yuv420p", directory / "incrustation.mp4")


def smoke(app, directory):
    """Lance le binaire du DMG et valide la réponse IPC dans la WebView réelle."""
    plist = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    assert plist["CFBundleIdentifier"] == "com.qurancaption.v4test"
    binary = app / "Contents/MacOS" / plist["CFBundleExecutable"]
    tools = app / "Contents/Resources/binaries"
    ffmpeg, probe = tools / "ffmpeg", tools / "ffprobe"
    run("codesign", "--verify", "--deep", "--strict", app)
    run("lipo", binary, "-verify_arch", os.environ["ARCH"])
    metal = capability("import Metal; print(MTLCreateSystemDefaultDevice() == nil ? 0 : 1)")
    audio = capability("""
import CoreAudio
var address = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultOutputDevice,
    mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
var device = AudioDeviceID(0)
var size = UInt32(MemoryLayout<AudioDeviceID>.size)
let status = AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &device)
print(status == 0 && device != 0 ? 1 : 0)
""")
    print(f"Metal={metal}, CoreAudio={audio}", flush=True)
    (OUT / "capabilities.json").write_text(json.dumps({"metal": metal, "audio": audio}))
    prepare_clips(ffmpeg, directory)
    env = dict(os.environ, QC_V4_SMOKE=str(directory), QC_METAL=str(int(metal)),
               QC_AUDIO=str(int(audio)), RUST_BACKTRACE="1")
    # Les clips proviennent exclusivement des binaires présents dans le DMG.
    subprocess.run(["cargo", "test", "--manifest-path", "src-tauri/Cargo.toml",
                    "--release", "--target", os.environ["TARGET"], "--locked", "--lib",
                    "render::media::video::macos_media", "--", "--ignored", "--nocapture"],
                   env=env, check=True, timeout=300)
    app_log = OUT / "app.log"
    with app_log.open("wb") as stream:
        result = subprocess.run([binary], cwd=directory, env=env, timeout=150,
                                stdout=stream, stderr=subprocess.STDOUT)
    log = app_log.read_text(errors="replace")
    print(log[-4000:])
    result.check_returncode()
    report = json.loads(next(line.removeprefix("QC_MAC_RESULT ") for line in log.splitlines()
                             if line.startswith("QC_MAC_RESULT ")))
    assert not report["error"] and "WKWebView" in report["checks"] and "IPC" in report["checks"]
    if metal:
        assert "MP4" in report["checks"] and "pause/seek" in report["checks"]
        check_mp4(ffmpeg, probe, directory / "résultat.mp4", 640, 360, 48)
        check_mp4(ffmpeg, probe, directory / "padded.mp4", 1080, 608, 49)
        report["checks"].append("MP4 1080×608 / 49 frames")
        # CoreGraphics retourne les pixels de la fenêtre en BGRA, sans le cadre.
        red, blue = json.loads(next(line.removeprefix("QC_MAC_FRAME ") for line in log.splitlines()
                                    if line.startswith("QC_MAC_FRAME ")))
        assert red[2] > 160 and max(red[:2]) < 90, ("Premier plan masqué", red)
        assert blue[0] > 160 and max(blue[1:3]) < 90, ("Fond masqué", blue)
        report["checks"].append("AppKit pixels")
    else:
        print("::warning::Metal indisponible. Prévisualisation et export GPU non validés.")
    if not audio:
        print("::warning::Aucune sortie CoreAudio. Lecture audio non validée.")
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
        print(f"### {os.environ['ARCH']}\n\nValidé sur la VM — {', '.join(report['checks'])}", file=summary)
        if not metal:
            print("\n**À tester sur Mac** — Metal, lecture, composition et export MP4.", file=summary)
        elif not audio:
            print("\n**À tester sur Mac** — sortie audio physique.", file=summary)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="QC V4 ") as tmp:
        folder = Path(tmp)
        mount = folder / "DMG"
        run("hdiutil", "attach", "-readonly", "-nobrowse", "-mountpoint", mount, sys.argv[1])
        try:
            smoke(next(mount.glob("*.app")), folder)
        finally:
            logs = Path.home() / "Library/Logs/com.qurancaption.v4test"
            for log in logs.glob("video*.log"):
                shutil.copyfile(log, OUT / log.name)
            run("hdiutil", "detach", mount)
