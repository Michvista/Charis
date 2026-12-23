"""Image preparation for the try-on API (JPEG/PNG, 4 MB max, ~1600 px long side)."""

from __future__ import annotations

import io
import re
import warnings
from urllib.parse import urlparse

from PIL import Image, ImageOps, UnidentifiedImageError

MAX_UPLOAD_BYTES = 12 * 1024 * 1024
MAX_PIXELS = 50_000_000
MAX_SIDE = 1600
PROVIDER_LIMIT_BYTES = 4 * 1024 * 1024
ALLOWED_FORMATS = ("JPEG", "PNG", "WEBP")


class InvalidImage(ValueError):
    pass


def normalize_photo(raw: bytes) -> bytes:
    """Return an upright JPEG with all metadata (including GPS) removed."""
    if len(raw) > MAX_UPLOAD_BYTES:
        raise InvalidImage("That photo is over 12 MB. Please choose a smaller one.")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw), formats=ALLOWED_FORMATS) as source:
                if source.width * source.height > MAX_PIXELS:
                    raise InvalidImage("That photo is too large. Please choose a smaller one.")
                # Phones store rotation in EXIF. Apply it before dropping the metadata.
                image = ImageOps.exif_transpose(source).convert("RGB")
    except InvalidImage:
        raise
    except (
        UnidentifiedImageError,
        OSError,
        SyntaxError,
        ValueError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
    ) as exc:
        raise InvalidImage("Please upload a JPEG, PNG or WebP photo.") from exc

    image.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
    for quality in (90, 80, 65):
        buffer = io.BytesIO()
        image.save(buffer, "JPEG", quality=quality, optimize=True)
        if buffer.tell() <= PROVIDER_LIMIT_BYTES:
            break
    return buffer.getvalue()


_CLOUDINARY_UPLOAD = re.compile(r"^(https://res\.cloudinary\.com/[^/]+/image/upload/)(.+)$")


def garment_image_url(url: str) -> str:
    """A URL the provider can read: HTTPS, JPEG, bounded size.

    Wardrobe photos live on Cloudinary, which can convert on delivery, so we never
    have to download and re-upload them ourselves.
    """
    match = _CLOUDINARY_UPLOAD.match(url or "")
    if match:
        return f"{match.group(1)}c_limit,h_{MAX_SIDE},w_{MAX_SIDE},q_85,f_jpg/{match.group(2)}"
    if urlparse(url or "").scheme != "https":
        raise InvalidImage("This piece needs a photo before it can be tried on.")
    return url
