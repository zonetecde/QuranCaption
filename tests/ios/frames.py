"""Contrôle les pixels décodés du MP4, indépendamment de l'état du lecteur."""
import sys

size = 640 * 360 * 3
frames = []
while data := sys.stdin.buffer.read(size):
    assert len(data) == size, "Incomplete video frame"
    # Le fond bleu ne contient aucun pixel blanc.
    assert data[(30 * 640 + 16) * 3 + 2] > 45, "Missing source video"
    white = [sum(v > 145 for v in data[y * 640 * 3:(y + 90) * 640 * 3:3]) for y in (90, 180)]
    frames.append(white)

print("Decoded frames", len(frames), "white pixels per caption", frames[::6])
assert len(frames) == 72, "Expected 3 seconds at 24 fps"
assert min(frames[36]) > 50, "Missing Arabic or French text"
assert frames[0][0] < frames[36][0] * 0.7, "Missing entry animation"
