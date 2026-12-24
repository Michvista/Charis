"""Find the colour of a garment in a photo, ignoring whatever it is lying on.

The edge of a product photo is nearly always floor, bed or studio backdrop. So the
edge colours are treated as background, and the garment is what remains in the
middle.
"""

from __future__ import annotations

import io
import math
from collections import Counter

from PIL import Image

from apps.tryon.decision import to_lab

SIZE = 72
EDGE = 5
BACKGROUND_DISTANCE = 16  # CIE76 delta-E from every edge colour
MIN_GARMENT_SHARE = 0.12


def _palette(pixels: list[tuple[int, int, int]], colors: int) -> list[tuple[tuple[int, int, int], int]]:
    """The main colours in ``pixels`` with their counts, most common first."""
    strip = Image.new("RGB", (len(pixels), 1))
    strip.putdata(pixels)
    reduced = strip.quantize(colors=colors, method=Image.Quantize.MEDIANCUT, kmeans=3).convert("RGB")
    return Counter(reduced.getpixel((x, 0)) for x in range(len(pixels))).most_common()


def _lab(rgb: tuple[int, int, int]) -> tuple[float, float, float]:
    return to_lab("#%02x%02x%02x" % rgb)


def garment_color(raw: bytes) -> str:
    """Return the garment's main colour as ``#rrggbb``."""
    with Image.open(io.BytesIO(raw)) as source:
        image = source.convert("RGBA")
    # Cut-outs with a transparent background count as being on white.
    canvas = Image.new("RGBA", image.size, "white")
    canvas.alpha_composite(image)
    image = canvas.convert("RGB").resize((SIZE, SIZE), Image.Resampling.BILINEAR)

    edge, middle = [], []
    for y in range(SIZE):
        for x in range(SIZE):
            pixel = image.getpixel((x, y))
            if min(x, y, SIZE - 1 - x, SIZE - 1 - y) < EDGE:
                edge.append(pixel)
            elif math.hypot(x - SIZE / 2, y - SIZE / 2) < SIZE * 0.36:
                middle.append(pixel)

    background = [
        _lab(color) for color, count in _palette(edge, 5) if count >= len(edge) * 0.08
    ]
    garment = [
        pixel
        for pixel in middle
        if all(math.dist(_lab(pixel), other) > BACKGROUND_DISTANCE for other in background)
    ]
    # Tone on tone, like a white shirt on white: nothing stands out, so use the middle.
    if len(garment) < len(middle) * MIN_GARMENT_SHARE:
        garment = middle
    return "#%02x%02x%02x" % _palette(garment, 4)[0][0]
