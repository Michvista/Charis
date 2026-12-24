import json
import logging
import time
import uuid
from functools import lru_cache
from typing import Any

import cloudinary.uploader
import redis
import requests
from django.conf import settings

from .garment_color import garment_color

logger = logging.getLogger(__name__)


def _is_background_like(hex_color: str) -> bool:
    """Heuristic: very light/white, very dark/black, or low-saturation grays are
    usually photo backdrops rather than the garment."""
    normalized = hex_color.strip().lower()
    if normalized.startswith("#") and len(normalized) == 9:
        normalized = normalized[:7]
    if not (normalized.startswith("#") and len(normalized) == 7):
        return False

    try:
        r, g, b = (int(normalized[i : i + 2], 16) for i in (1, 3, 5))
    except ValueError:
        return False

    maximum, minimum = max(r, g, b), min(r, g, b)
    saturation = 0.0 if maximum == 0 else (maximum - minimum) / maximum
    brightness = (maximum + minimum) / 2 / 255

    if brightness > 0.9 and saturation < 0.15:  # near-white backdrop
        return True
    if brightness < 0.08:  # near-black backdrop
        return True
    if saturation < 0.08:  # flat gray backdrop
        return True
    return False


def _extract_garment_color(response: dict[str, Any]) -> str | None:
    """Pick the most dominant palette color that isn't a background.

    Cloudinary sorts ``colors`` by dominance, so the #1 color is often a white,
    black, or gray studio backdrop. We walk the palette and return the highest-
    percentage color that is not background-like, falling back to the top color
    when everything looks neutral (e.g. a white garment on a white backdrop).
    """
    colors = response.get("colors")
    if not isinstance(colors, list) or not colors:
        return None

    candidates: list[tuple[str, float]] = []
    for entry in colors:
        if not isinstance(entry, (list, tuple)) or len(entry) < 2:
            continue
        hex_color = str(entry[0]).strip().lower()
        if hex_color.startswith("#") and len(hex_color) == 9:
            hex_color = hex_color[:7]
        if not (hex_color.startswith("#") and len(hex_color) == 7):
            continue
        try:
            percentage = float(entry[1])
        except (TypeError, ValueError):
            percentage = 0.0
        candidates.append((hex_color, percentage))

    if not candidates:
        return None

    for hex_color, _percentage in candidates:
        if not _is_background_like(hex_color):
            return hex_color

    return candidates[0][0]


def _extract_primary_color(response: dict[str, Any]) -> str | None:
    """Normalize Cloudinary's dominant color response into a 6-digit hex string."""
    colors = response.get("colors")
    if not isinstance(colors, list) or not colors:
        return None

    top_color = colors[0]
    candidate: Any = None

    if isinstance(top_color, (list, tuple)) and top_color:
        candidate = top_color[0]
    elif isinstance(top_color, dict):
        candidate = top_color.get("color") or top_color.get("hex")
    elif isinstance(top_color, str):
        candidate = top_color

    if not isinstance(candidate, str):
        return None

    normalized = candidate.strip().lower()
    if normalized.startswith("#") and len(normalized) == 9:
        normalized = normalized[:7]

    if normalized.startswith("#") and len(normalized) == 7:
        return normalized

    if len(normalized) == 6:
        return f"#{normalized}"

    return None


def _measure_garment_color(secure_url: str) -> str | None:
    """Read the garment's colour from a small copy, or None if that isn't possible.

    Cloudinary's own colours describe the whole photo, floor and bedding included.
    """
    small = secure_url.replace("/image/upload/", "/image/upload/c_limit,w_240,h_240,f_png/", 1)
    try:
        reply = requests.get(small, timeout=10)
        reply.raise_for_status()
        return garment_color(reply.content)
    except (requests.RequestException, OSError, ValueError) as exc:
        logger.warning("[wardrobe] could not measure garment colour: %s", exc)
        return None


def upload_image_to_cloudinary(source: Any) -> dict[str, str]:
    """Upload an image file or URL to Cloudinary and return the hosted URL plus garment color."""
    response = cloudinary.uploader.upload(source, folder="charis/wardrobe", colors=True)
    secure_url = response.get("secure_url")
    if not secure_url:
        raise ValueError("Cloudinary upload did not return a secure_url")

    primary_color = (
        _measure_garment_color(secure_url)
        or _extract_garment_color(response)
        or _extract_primary_color(response)
        or "#808080"
    )

    return {
        "secure_url": secure_url,
        "primary_color": primary_color,
    }


def normalize_image_source_to_cloudinary(source: Any) -> dict[str, str]:
    """
    Normalize a wardrobe image source to a Cloudinary-hosted asset whenever possible.

    This helps avoid blocked hotlink URLs reaching downstream vision workers.
    """
    return upload_image_to_cloudinary(source)


def is_cloudinary_url(source: str) -> bool:
    return "res.cloudinary.com" in source


@lru_cache(maxsize=1)
def _redis_client():
    return redis.from_url(settings.REDIS_URL, decode_responses=True, socket_connect_timeout=3)


def enqueue_tagging_job(item_id: str, image_url: str = "", name: str = "", category: str = "") -> None:
    """Push a wardrobe-tagging job onto the BullMQ Redis queue for the job-worker."""
    queue = "bull:wardrobe-tagging"
    job_id = str(uuid.uuid4())
    job = {
        "name": "tag-item",
        "data": json.dumps(
            {"itemId": item_id, "imageUrl": image_url or "", "name": name, "category": category}
        ),
        # A single attempt, so a permanent failure can't repeat Gemini calls.
        "opts": json.dumps({"attempts": 1}),
        "timestamp": int(time.time() * 1000),
        "delay": 0,
        "priority": 0,
    }
    try:
        pipe = _redis_client().pipeline()
        pipe.hset(f"{queue}:{job_id}", mapping=job)
        pipe.lpush(f"{queue}:wait", job_id)
        # Wakes a blocked BullMQ worker now instead of at its next poll.
        pipe.zadd(f"{queue}:marker", {"0": 0})
        pipe.execute()
    except redis.RedisError as exc:
        # Non-critical: the item just stays untagged if Redis is unavailable.
        logger.warning("[wardrobe] could not queue tagging for %s: %s", item_id, exc)


class StylingServiceUnavailable(Exception):
    """Raised when the styling service cannot be reached."""


class StylingServiceClient:
    """HTTP Client responsible for making cross-service calls to DolphJS Styling Service."""
    BASE_URL = getattr(settings, "STYLING_SERVICE_URL", "http://localhost:3300")
    INTERNAL_TOKEN = getattr(settings, "STYLING_SERVICE_INTERNAL_TOKEN", "")

    @classmethod
    def get_outfit_by_id(cls, outfit_id: str) -> dict | None:
        """Calls DolphJS GET /verdict/:id endpoint using the stored outfit_id UUID."""
        try:
            url = f"{cls.BASE_URL}/verdict/{outfit_id}"
            headers = {}
            if cls.INTERNAL_TOKEN:
                headers["Authorization"] = f"Bearer {cls.INTERNAL_TOKEN}"
            response = requests.get(url, headers=headers, timeout=3.0)

            if response.status_code == 200:
                body = response.json()
                return body.get("body") or body.get("data") or body
            if response.status_code == 404:
                return None
            raise StylingServiceUnavailable(
                f"Unexpected response from styling-service: {response.status_code}"
            )
        except requests.RequestException as e:
            raise StylingServiceUnavailable(
                f"Failed to fetch outfit from DolphJS styling-service: {e}"
            ) from e
