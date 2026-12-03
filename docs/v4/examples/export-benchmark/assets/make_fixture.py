"""Generate the shared 60-second synthetic timeline media."""

import io
import subprocess
from pathlib import Path

from PIL import Image, ImageChops, ImageMath


ASSETS = Path(__file__).resolve().parent
CAPTIONS = [
    ("نبدأ تجربة الفيديو", "Début de l’essai vidéo"),
    ("نضيف طبقة ثانية", "Une deuxième image apparaît"),
    ("يتغير النص على الشاشة", "Le texte change à l’écran"),
    ("الصوت والصورة معًا", "Le son accompagne l’image"),
    ("نشاهد لونًا جديدًا", "Les couleurs évoluent"),
    ("انتهت الدقيقة الأولى", "Fin de la première minute"),
]


def ffmpeg(*args: str, capture: bool = False) -> bytes:
    """Run FFmpeg from the asset directory and return captured media bytes."""
    return subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostdin", "-loglevel", "error", "-y", *args],
        cwd=ASSETS, stdout=subprocess.PIPE if capture else None, check=True,
    ).stdout


def make_video(name: str, source: str) -> None:
    """Encode a one-minute constant-rate H.264 source with no frame reordering."""
    ffmpeg(
        "-f", "lavfi", "-i", source, "-frames:v", "1800", "-an", "-c:v", "libx264",
        "-preset", "veryfast", "-crf", "27", "-threads", "4", "-g", "60", "-bf", "0",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", name,
    )


def make_audio(name: str, expression: str) -> None:
    """Write a 60-second mono 48 kHz PCM track from a synthetic signal."""
    ffmpeg(
        "-f", "lavfi", "-i", f"aevalsrc={expression}:s=48000:d=60",
        "-c:a", "pcm_s16le", "-ac", "1", name,
    )


def render_caption(background: str) -> Image.Image:
    """Render the current Arabic and French cue through libass on one matte."""
    png = ffmpeg(
        "-f", "lavfi", "-i", f"color=c={background}:s=1000x240,format=rgb24,ass=cue.ass",
        "-frames:v", "1", "-c:v", "png", "-threads", "1", "-f", "image2pipe", "-",
        capture=True,
    )
    return Image.open(io.BytesIO(png)).convert("RGB")


def make_caption(index: int, arabic: str, french: str) -> None:
    """Reconstruct straight alpha from black and white libass renders."""
    ass = ASSETS / "cue.ass"
    ass.write_text(
        "[Script Info]\nScriptType: v4.00+\nPlayResX: 1000\nPlayResY: 240\n"
        "ScaledBorderAndShadow: yes\n\n[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, "
        "BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, "
        "BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
        "Style: Arabic,Arial,76,&H00FFFFFF,&H00FFFFFF,&H191D1815,&H40000000,-1,0,0,0,"
        "100,100,0,0,1,3.8,3,8,0,0,0,1\n"
        "Style: French,Arial,47,&H00DBF3F4,&H00FFFFFF,&H191D1815,&H40000000,-1,0,0,0,"
        "100,100,0,0,1,3.2,3,8,0,0,0,1\n\n[Events]\n"
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
        f"Dialogue: 0,0:00:00.00,0:00:01.00,Arabic,,0,0,0,,{{\\pos(500,24)\\blur1.4}}{arabic}\n"
        f"Dialogue: 0,0:00:00.00,0:00:01.00,French,,0,0,0,,{{\\pos(500,135)\\blur1.2}}{french}\n",
        encoding="utf-8-sig",
    )
    black = render_caption("black")
    white = render_caption("white")
    alpha = ImageChops.invert(ImageChops.subtract(white, black).convert("L"))
    bands = [
        ImageMath.lambda_eval(lambda args: args["premul"] * 255 / args["alpha"],
                              premul=band, alpha=alpha).convert("L")
        for band in black.split()
    ]
    Image.merge("RGBA", (*bands, alpha)).save(ASSETS / f"sub{index}.png")
    ass.unlink()


def main() -> None:
    """Create source files and six styled bilingual caption textures."""
    make_video("base.mp4", "testsrc2=s=1080x1920:r=30,eq=saturation=0.56:brightness=-0.16")
    make_video("overlay.mp4", "testsrc2=s=640x360:r=30,hue=h=118+22*sin(t):s=0.8")
    make_audio("recitation.wav", "(0.19*sin(2*PI*223*t)+0.06*sin(2*PI*446*t))*(0.6+0.4*sin(2*PI*1.1*t))")
    make_audio("ambience.wav", "0.13*sin(2*PI*97*t)+0.05*sin(2*PI*157*t)")
    for index, (arabic, french) in enumerate(CAPTIONS):
        make_caption(index, arabic, french)


if __name__ == "__main__":
    main()
