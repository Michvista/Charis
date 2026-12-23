"""Buy or skip? Judge a shop item against the wardrobe someone already owns.

Everything here is plain arithmetic over the user's own data, so each verdict can
be explained, and nothing is estimated when there is no history to estimate from.
"""

from __future__ import annotations

import math
import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from itertools import product
from typing import Iterable

NEAR_DUPLICATE_DISTANCE = 18  # CIE76 delta-E: clearly the same colour family
MAX_FORMALITY_GAP = 1
MIN_HISTORY_DAYS = 30
MAX_PIECES_PER_SLOT = 40  # bounds the search for very large wardrobes

# What it takes to leave the house, for each kind of piece.
OUTFIT_TEMPLATES = (("top", "bottom", "shoes"), ("dress", "shoes"))
EXTRAS = ("outerwear", "bag", "accessory")

NAMED_COLORS = {
    "black": "#000000", "white": "#ffffff", "cream": "#fffdd0", "ivory": "#fffff0",
    "beige": "#d9c7a3", "camel": "#c19a6b", "tan": "#d2b48c", "brown": "#6f4e37",
    "grey": "#808080", "gray": "#808080", "charcoal": "#36454f", "navy": "#1b2a49",
    "blue": "#2f5fb3", "denim": "#4a6b8a", "red": "#c0282d", "burgundy": "#6d1a2d",
    "pink": "#eeaabb", "orange": "#e07b28", "yellow": "#e8c93a", "green": "#3f7d4a",
    "olive": "#6b6b34", "purple": "#6a4a8c", "silver": "#c0c0c0", "gold": "#cfa84a",
}


@dataclass(frozen=True)
class Piece:
    category: str
    color: str
    formality: int
    name: str = ""
    id: str = ""
    image_url: str = ""


def to_rgb(color: str) -> tuple[int, int, int] | None:
    value = NAMED_COLORS.get((color or "").strip().lower(), (color or "").strip())
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", value):
        return None
    return int(value[1:3], 16), int(value[3:5], 16), int(value[5:7], 16)


def to_lab(color: str) -> tuple[float, float, float] | None:
    rgb = to_rgb(color)
    if rgb is None:
        return None
    r, g, b = (
        c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in (v / 255 for v in rgb)
    )
    x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047
    y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883
    x, y, z = (t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116 for t in (x, y, z))
    return 116 * y - 16, 500 * (x - y), 200 * (y - z)


def color_distance(left: str, right: str) -> float | None:
    a, b = to_lab(left), to_lab(right)
    return None if a is None or b is None else math.dist(a, b)


def colors_work(left: str, right: str) -> bool:
    """Neutrals go with anything; otherwise hues must be close or opposite."""
    a, b = to_lab(left), to_lab(right)
    if a is None or b is None:
        return True  # unknown colour: don't hold it against the piece
    if math.hypot(a[1], a[2]) < 18 or math.hypot(b[1], b[2]) < 18:
        return True
    gap = abs(math.degrees(math.atan2(a[2], a[1]) - math.atan2(b[2], b[1]))) % 360
    gap = min(gap, 360 - gap)
    return gap <= 45 or gap >= 150


def pairs_with(left: Piece, right: Piece) -> bool:
    return abs(left.formality - right.formality) <= MAX_FORMALITY_GAP and colors_work(
        left.color, right.color
    )


def find_similar(candidate: Piece, owned: Iterable[Piece]) -> list[Piece]:
    matches = []
    for piece in owned:
        if piece.category != candidate.category:
            continue
        if abs(piece.formality - candidate.formality) > MAX_FORMALITY_GAP:
            continue
        distance = color_distance(piece.color, candidate.color)
        if distance is not None and distance <= NEAR_DUPLICATE_DISTANCE:
            matches.append((distance, piece))
    return [piece for _, piece in sorted(matches, key=lambda match: match[0])]


def outfits_unlocked(candidate: Piece, owned: Iterable[Piece]) -> tuple[int, list[str]]:
    """Count complete outfits this piece makes with owned pieces.

    Returns ``(count, missing)``. When no outfit is possible because a category has
    nothing that goes with the piece, ``missing`` names those categories.
    """
    by_category: dict[str, list[Piece]] = defaultdict(list)
    for piece in owned:
        if pairs_with(candidate, piece) and len(by_category[piece.category]) < MAX_PIECES_PER_SLOT:
            by_category[piece.category].append(piece)

    total, missing = 0, []
    for template in OUTFIT_TEMPLATES:
        if candidate.category not in EXTRAS and candidate.category not in template:
            continue
        slots = [category for category in template if category != candidate.category]
        lacking = [category for category in slots if not by_category[category]]
        if lacking:
            missing.append(lacking)
            continue
        total += sum(
            all(pairs_with(a, b) for i, a in enumerate(combo) for b in combo[i + 1 :])
            for combo in product(*(by_category[category] for category in slots))
        )
    return total, [] if total or not missing else min(missing, key=len)


def wears_per_year(category: str, items: Iterable, wears: dict, today: date) -> float | None:
    """Average yearly wears per owned piece in this category, or None without history."""
    rates = []
    for item in items:
        days = (today - item.created_at.date()).days
        if item.category == category and days >= MIN_HISTORY_DAYS:
            rates.append(wears.get(item.id, 0) * 365 / days)
    return sum(rates) / len(rates) if rates else None


def decide(
    candidate: Piece, owned: list[Piece], price: float | None, yearly_wears: float | None
) -> dict:
    similar = find_similar(candidate, owned)
    outfits, missing = outfits_unlocked(candidate, owned)
    reasons: list[dict] = []

    if similar:
        reasons.append(
            {
                "tone": "bad",
                "text": f"You already own {_count(len(similar), 'very similar piece')}, "
                f"starting with your {similar[0].name}.",
            }
        )
    else:
        reasons.append({"tone": "good", "text": "Nothing you own already does this job."})

    if outfits:
        reasons.append(
            {
                "tone": "good" if outfits >= 3 else "neutral",
                "text": f"It makes {_count(outfits, 'complete outfit')} with clothes you already own.",
            }
        )
    elif missing:
        reasons.append(
            {
                "tone": "bad",
                "text": f"You'd also need {' and '.join(missing)} to match before you could wear it.",
            }
        )
    else:
        reasons.append({"tone": "bad", "text": "It doesn't make a complete outfit with what you own."})

    cost_per_wear = None
    if price and yearly_wears:
        cost_per_wear = round(price / max(yearly_wears, 1), 2)
        reasons.append(
            {
                "tone": "neutral",
                "text": f"You wear pieces like this about {_count(round(yearly_wears), 'time')} a year, "
                f"so year one works out at {cost_per_wear:.2f} per wear.",
            }
        )
    elif price and yearly_wears == 0:
        reasons.append(
            {"tone": "bad", "text": "You haven't logged a single wear of anything like this."}
        )

    if not outfits or len(similar) >= 2:
        verdict = "skip"
    elif similar or outfits < 3 or yearly_wears == 0:
        verdict = "think"
    else:
        verdict = "buy"

    return {
        "verdict": verdict,
        "reasons": reasons,
        "outfits_unlocked": outfits,
        "similar_items": [
            {"id": piece.id, "name": piece.name, "image_url": piece.image_url}
            for piece in similar[:4]
        ],
        "yearly_wears": None if yearly_wears is None else round(yearly_wears, 1),
        "cost_per_wear": cost_per_wear,
    }


def _count(number: int, noun: str) -> str:
    return f"{number} {noun}{'' if number == 1 else 's'}"
