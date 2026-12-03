"""Reprocess the shared 60-second export fixture with FFmpeg on Windows."""

import argparse
import ctypes
import json
import os
import platform
import re
import subprocess
import time
import winreg
from ctypes import wintypes
from fractions import Fraction
from pathlib import Path


FPS = 30
PERIOD = 60
CAPTION_FADE_SECONDS = 0.25
BITRATE = "8M"
HERE = Path(__file__).resolve().parent
ASSETS = HERE.parent / "assets"
OUTPUT = HERE / "results"
VIDEO_CODECS = {
    "libx264": ["-preset", "veryfast"],
    "h264_qsv": ["-preset", "veryfast"],
    "h264_nvenc": ["-preset", "p4", "-tune", "hq", "-rc", "cbr"],
    "h264_amf": ["-quality", "speed", "-rc", "cbr"],
    "h264_mf": ["-hw_encoding", "1"],
}


class ProcessMemory(ctypes.Structure):
    """Fields of Windows PROCESS_MEMORY_COUNTERS."""

    _fields_ = [
        ("cb", wintypes.DWORD),
        ("PageFaultCount", wintypes.DWORD),
        ("PeakWorkingSetSize", ctypes.c_size_t),
        ("WorkingSetSize", ctypes.c_size_t),
        ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
        ("QuotaPagedPoolUsage", ctypes.c_size_t),
        ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
        ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
        ("PagefileUsage", ctypes.c_size_t),
        ("PeakPagefileUsage", ctypes.c_size_t),
    ]


def window(start: int, end: int) -> str:
    """Return a half-open filter expression repeated at the fixture period."""
    return f"gte(mod(t,{PERIOD}),{start})*lt(mod(t,{PERIOD}),{end})"


def filter_graph(caption_fades: bool = False) -> str:
    """Build the real video composition and stereo audio mix."""
    pip_windows = "+".join(window(start, end) for start, end in [(8, 20), (32, 44), (50, 58)])
    filters = [
        f"[0:v][1:v]overlay=160:140:enable='{pip_windows}'[pip]",
    ]
    previous = "pip"
    for index in range(6):
        start = 10 * index + 1
        end = 10 * index + 9
        destination = f"sub{index}"
        overlay = f"{index + 4}:v"
        if caption_fades:
            cue_frames = FPS * (end - start)
            fade_out = end - start - CAPTION_FADE_SECONDS
            filters.append(
                f"[{overlay}]format=yuva420p,loop=loop={cue_frames - 1}:size=1,"
                f"settb=1/30000,setpts=N*1000,"
                f"fade=t=in:d={CAPTION_FADE_SECONDS}:alpha=1,"
                f"fade=t=out:st={fade_out}:d={CAPTION_FADE_SECONDS}:alpha=1,"
                f"setpts=PTS+{start}/TB[fade{index}]"
            )
            overlay = f"fade{index}"
        filters.append(
            f"[{previous}][{overlay}]overlay=40:1430:"
            f"eof_action=repeat:repeatlast=1:enable='{window(start, end)}'[{destination}]"
        )
        previous = destination
    filters.extend([
        "[2:a]volume=0.8[a]",
        "[3:a]volume=0.25[b]",
        "[a][b]amix=inputs=2:duration=first:normalize=0,pan=stereo|c0=c0|c1=c0[aout]",
    ])
    return ";".join(filters)


def make_command(duration: int, codec: str | None, destination: Path | None,
                 caption_fades: bool = False) -> list[str]:
    """Construct an export or a composition pass with a null sink."""
    command = ["ffmpeg", "-hide_banner", "-nostdin", "-y", "-benchmark"]
    for name in ("base.mp4", "overlay.mp4", "recitation.wav", "ambience.wav"):
        command.extend(["-stream_loop", "-1", "-i", str(ASSETS / name)])
    for index in range(6):
        command.extend(["-i", str(ASSETS / f"sub{index}.png")])
    command.extend([
        "-filter_complex", filter_graph(caption_fades), "-map", "[sub5]", "-map", "[aout]",
        "-t", str(duration), "-r:v", str(FPS), "-fps_mode:v", "cfr",
    ])
    if codec is None:
        return command + ["-c:v", "wrapped_avframe", "-pix_fmt", "nv12",
                          "-c:a", "pcm_s16le", "-f", "null", "-"]
    pixel_format = "nv12" if codec == "h264_qsv" else "yuv420p"
    return command + [
        "-c:v", codec, *VIDEO_CODECS[codec], "-pix_fmt", pixel_format,
        "-b:v", BITRATE, "-maxrate", BITRATE, "-bufsize", "16M", "-g", str(FPS * 2), "-bf", "0",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
        "-movflags", "+faststart", str(destination),
    ]


def peak_working_set(process: subprocess.Popen) -> int | None:
    """Read the child's process-lifetime peak resident bytes from Windows."""
    memory = ProcessMemory()
    memory.cb = ctypes.sizeof(memory)
    counters = ctypes.windll.psapi.GetProcessMemoryInfo
    counters.argtypes = [wintypes.HANDLE, ctypes.POINTER(ProcessMemory), wintypes.DWORD]
    counters.restype = wintypes.BOOL
    # Popen retains the original Windows handle after wait().
    if counters(wintypes.HANDLE(int(process._handle)), ctypes.byref(memory), memory.cb):
        return memory.PeakWorkingSetSize
    return None


def system_cpu_ticks() -> tuple[int, int, int] | None:
    """Return idle, kernel and user time counters for the host."""
    times = (wintypes.FILETIME * 3)()
    get_times = ctypes.windll.kernel32.GetSystemTimes
    get_times.argtypes = [ctypes.POINTER(wintypes.FILETIME)] * 3
    get_times.restype = wintypes.BOOL
    if get_times(*(ctypes.byref(tick) for tick in times)):
        return tuple((tick.dwHighDateTime << 32) + tick.dwLowDateTime for tick in times)
    return None


def run_pass(command: list[str], log: Path) -> dict:
    """Measure one FFmpeg process and preserve its exact command and stderr."""
    start = time.perf_counter()
    cpu_start = system_cpu_ticks()
    with log.open("wb") as stream:
        process = subprocess.Popen(
            command, stdout=subprocess.DEVNULL, stderr=stream, creationflags=subprocess.CREATE_NO_WINDOW,
        )
        peak = 0
        while True:
            peak = max(peak, peak_working_set(process) or 0)
            try:
                status = process.wait(timeout=0.1)
                break
            except subprocess.TimeoutExpired:
                pass
        wall = time.perf_counter() - start
        peak = max(peak, peak_working_set(process) or 0)
    cpu_end = system_cpu_ticks()
    message = log.read_text(encoding="utf-8", errors="replace")
    benchmark = re.search(
        r"utime=([\d.]+)s stime=([\d.]+)s rtime=([\d.]+)s", message,
    )
    ffmpeg_peak = re.search(r"maxrss=(\d+)KiB", message)
    if ffmpeg_peak:
        peak = max(peak, int(ffmpeg_peak.group(1)) * 1024)
    run = {"exit_code": status, "wall_s": wall, "peak_working_set_bytes": peak or None,
           "command": command, "log": log.name}
    if cpu_start is not None and cpu_end is not None:
        idle, kernel, user = (end - begin for begin, end in zip(cpu_start, cpu_end))
        if kernel + user > 0:
            run["host_cpu_percent_mean"] = 100 * (kernel + user - idle) / (kernel + user)
    if benchmark:
        user, kernel, ffmpeg_wall = map(float, benchmark.groups())
        run.update(cpu_user_s=user, cpu_kernel_s=kernel, ffmpeg_wall_s=ffmpeg_wall)
    return run


def probe(path: Path) -> dict:
    """Inspect an output or fixture without decoding it."""
    output = subprocess.check_output([
        "ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", str(path),
    ], text=True, encoding="utf-8")
    return json.loads(output)


def verify_video(path: Path, duration: int) -> dict:
    """Verify exported tracks, exact frame count and successful full decoding."""
    data = probe(path)
    video = next(row for row in data["streams"] if row["codec_type"] == "video")
    audio = next(row for row in data["streams"] if row["codec_type"] == "audio")
    errors = []
    if (
        (video["codec_name"], video["width"], video["height"]) != ("h264", 1080, 1920)
        or Fraction(video["avg_frame_rate"]) != FPS
        or int(video["nb_frames"]) != duration * FPS
    ):
        errors.append("Unexpected video format, cadence or number of frames")
    if (audio["codec_name"], int(audio["sample_rate"]), audio["channels"]) != ("aac", 48000, 2):
        errors.append("Unexpected audio format")
    if abs(float(data["format"]["duration"]) - duration) > 1 / FPS:
        errors.append("Unexpected duration")
    decode = subprocess.run([
        "ffmpeg", "-hide_banner", "-nostdin", "-v", "error", "-xerror", "-i", str(path),
        "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-",
    ], capture_output=True, check=False, text=True, encoding="utf-8")
    if decode.returncode:
        errors.append(decode.stderr)
    return {"ok": not errors, "errors": errors, "decode_exit_code": decode.returncode,
            "size_bytes": path.stat().st_size, "ffprobe": data}


def run_export(duration: int, codec: str | None) -> dict:
    """Run and verify one workload before a later pass can start."""
    label = f"{codec or 'composition-only'}-{duration}s"
    print(f"Starting {label}", flush=True)
    destination = OUTPUT / f"{label}.mp4" if codec else None
    measurement = run_pass(
        make_command(duration, codec, destination), OUTPUT / f"{label}.log",
    )
    measurement.update(codec=codec, timeline_s=duration)
    if measurement["exit_code"] == 0:
        measurement["fps"] = duration * FPS / measurement["wall_s"]
        if destination is not None:
            print(f"Checking {label}", flush=True)
            measurement["validation"] = verify_video(destination, duration)
    (OUTPUT / f"{label}.json").write_text(json.dumps(measurement, indent=2), encoding="utf-8")
    print(
        f"{label}: {measurement['wall_s']:.3f}s "
        f"(exit {measurement['exit_code']}, "
        f"validated {measurement.get('validation', {}).get('ok')})",
        flush=True,
    )
    return measurement


def compare_caption_fades(codec: str) -> int:
    """Time three paired one-minute exports and verify both rendered versions."""
    passes = []
    outputs = {
        False: OUTPUT / f"{codec}-60s-fade-control.mp4",
        True: OUTPUT / f"{codec}-60s-fades.mp4",
    }
    for pair, order in enumerate([(False, True), (True, False), (False, True)], start=1):
        for fades in order:
            destination = outputs[fades]
            log = OUTPUT / f"{destination.stem}-pair{pair}.log"
            measurement = run_pass(make_command(PERIOD, codec, destination, fades), log)
            measurement.update(pair=pair, caption_fades=fades)
            passes.append(measurement)
            print(f"{log.stem}: {measurement['wall_s']:.3f}s", flush=True)
            if measurement["exit_code"]:
                print(log.read_text(encoding="utf-8", errors="replace"), flush=True)
                return 1
    validation = {path.name: verify_video(path, PERIOD) for path in outputs.values()}
    comparison = {"caption_fade_each_s": CAPTION_FADE_SECONDS,
                  "passes": passes, "validation": validation}
    (OUTPUT / f"{codec}-60s-fade-comparison.json").write_text(
        json.dumps(comparison, indent=2), encoding="utf-8",
    )
    return int(any(not probe["ok"] for probe in validation.values()))


def check_hardware() -> dict:
    """Test whether advertised hardware encoders can actually encode a portrait MP4."""
    listing = subprocess.check_output(["ffmpeg", "-hide_banner", "-encoders"], text=True)
    result = {}
    for codec, settings in VIDEO_CODECS.items():
        if codec == "libx264":
            continue
        if not re.search(rf"\s{codec}\s", listing):
            result[codec] = {"available": False, "reason": "not built into FFmpeg"}
            continue
        destination = OUTPUT / f"probe-{codec}.mp4"
        pixel_format = "nv12" if codec == "h264_qsv" else "yuv420p"
        command = [
            "ffmpeg", "-hide_banner", "-nostdin", "-y", "-f", "lavfi",
            "-i", "testsrc2=s=1080x1920:r=30", "-frames:v", "30",
            "-c:v", codec, *settings, "-pix_fmt", pixel_format, "-b:v", BITRATE, "-maxrate", BITRATE,
            "-bufsize", "16M", str(destination),
        ]
        attempt = run_pass(command, OUTPUT / f"probe-{codec}.log")
        attempt["available"] = False
        if attempt["exit_code"] == 0:
            video = next(row for row in probe(destination)["streams"] if row["codec_type"] == "video")
            attempt["available"] = video["codec_name"] == "h264" and video.get("nb_frames") == "30"
        result[codec] = attempt
    (OUTPUT / "hardware.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    return result


def record_environment() -> None:
    """Record the host, FFmpeg builds and the stream specifications of the shared inputs."""
    with winreg.OpenKey(
        winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0",
    ) as key:
        processor = winreg.QueryValueEx(key, "ProcessorNameString")[0].strip()
    specs = [*ASSETS.glob("*.mp4"), *ASSETS.glob("*.wav"), *ASSETS.glob("sub*.png")]
    data = {
        "windows": platform.platform(),
        "cpu": processor,
        "logical_processors": os.cpu_count(),
        "ffmpeg": subprocess.check_output(["ffmpeg", "-version"], text=True),
        "ffprobe": subprocess.check_output(["ffprobe", "-version"], text=True),
        "inputs": {entry.name: probe(entry) for entry in sorted(specs)},
    }
    (OUTPUT / "environment.json").write_text(json.dumps(data, indent=2), encoding="utf-8")


def main() -> int:
    """Run the requested measurements serially and exit nonzero on any failure."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--encoder", choices=VIDEO_CODECS, default="h264_qsv")
    parser.add_argument("--probe-hardware", action="store_true", help="test available hardware encoders only")
    parser.add_argument("--compose-only", action="store_true", help="run composition to a null sink")
    parser.add_argument("--compare-fades", action="store_true", help="compare one-minute exports with caption fades")
    parser.add_argument("--durations", nargs="+", type=int, default=[60, 600])
    options = parser.parse_args()
    OUTPUT.mkdir(exist_ok=True)
    if options.probe_hardware:
        check_hardware()
        return 0
    if options.compare_fades:
        return compare_caption_fades(options.encoder)
    record_environment()
    for duration in options.durations:
        codec = None if options.compose_only else options.encoder
        result = run_export(duration, codec)
        if result["exit_code"] or (codec and not result.get("validation", {}).get("ok")):
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
