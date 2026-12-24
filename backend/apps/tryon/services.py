"""Dress a person in a whole outfit using a one-garment-at-a-time try-on API.

Each rendered image becomes the "person" photo for the next garment. The look is
a small state machine that moves forward whenever the client polls it, so there
is no background worker to keep awake and a dropped connection loses nothing.

Every layer is keyed by the photo plus all the garments under it. Swapping only
the jacket therefore reuses the finished top and trousers: faster, and free.
"""

from __future__ import annotations

import hashlib
import logging
from dataclasses import dataclass
from datetime import timedelta

import cloudinary.uploader
import requests
from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import F, Q, Sum
from django.utils import timezone

from .clothsy import ClothsyClient, ClothsyError
from .images import InvalidImage, garment_image_url, normalize_photo
from .models import PersonPhoto, TryOn, TryOnLayer

logger = logging.getLogger("tryon")

# Worn order, closest to the body first. Shoes go before outerwear because jackets
# are what people swap most, and only the layers after a swap are rendered again.
LAYER_ORDER = ("dress", "bottom", "top", "shoes", "outerwear", "bag", "accessory")
MAX_LAYERS = 4
PROVIDER_TTL = timedelta(hours=24)
# Stop using a 24-hour link a little early so it cannot expire mid-look.
SAFETY_MARGIN = timedelta(minutes=15)
LEASE = timedelta(seconds=120)
LAYER_TIMEOUT = timedelta(minutes=5)
MAX_RESULT_BYTES = 20 * 1024 * 1024


class TryOnRejected(ValueError):
    """The request can't be turned into a look; the message is safe to show."""


@dataclass(frozen=True)
class Garment:
    title: str
    category: str
    image_url: str
    wardrobe_item: object | None = None


def register_photo(user, raw: bytes, client: ClothsyClient | None = None) -> PersonPhoto:
    """Upload a consented photo. Callers must have checked consent already."""
    content = normalize_photo(raw)
    digest = hashlib.sha256(content).hexdigest()
    now = timezone.now()

    existing = PersonPhoto.objects.filter(
        user=user, digest=digest, expires_at__gt=now + timedelta(hours=1)
    ).first()
    if existing:
        return existing

    image_ref = (client or ClothsyClient()).upload_image(content)
    return PersonPhoto.objects.create(
        user=user,
        image_ref=image_ref,
        digest=digest,
        consented_at=now,
        expires_at=now + PROVIDER_TTL,
    )


def create_tryon(user, photo: PersonPhoto, garments: list[Garment]) -> TryOn:
    _check_outfit(garments)
    if photo.expires_at <= timezone.now() + SAFETY_MARGIN:
        raise TryOnRejected("Your photo has expired. Please add it again.")

    ordered = sorted(garments, key=lambda garment: LAYER_ORDER.index(garment.category))
    try:
        urls = [garment_image_url(garment.image_url) for garment in ordered]
    except InvalidImage as exc:
        raise TryOnRejected(str(exc)) from exc

    with transaction.atomic():
        tryon = TryOn.objects.create(user=user, photo=photo)
        TryOnLayer.objects.bulk_create(
            TryOnLayer(
                tryon=tryon,
                position=position,
                wardrobe_item=garment.wardrobe_item,
                title=garment.title[:120],
                category=garment.category,
                garment_url=url,
            )
            for position, (garment, url) in enumerate(zip(ordered, urls))
        )
    return tryon


def _check_outfit(garments: list[Garment]) -> None:
    if not garments:
        raise TryOnRejected("Choose at least one piece to try on.")
    if len(garments) > MAX_LAYERS:
        raise TryOnRejected(f"You can try on up to {MAX_LAYERS} pieces at once.")
    categories = [garment.category for garment in garments]
    if any(category not in LAYER_ORDER for category in categories):
        raise TryOnRejected("One of those pieces has a category we can't try on.")
    if len(set(categories)) != len(categories):
        raise TryOnRejected("Choose only one piece per category.")
    if "dress" in categories and {"top", "bottom"} & set(categories):
        raise TryOnRejected("Choose either a dress, or a top and bottom.")


def advance(tryon: TryOn, client: ClothsyClient | None = None) -> TryOn:
    """Move a running look forward by whatever can be done right now."""
    now = timezone.now()
    if tryon.status != TryOn.Status.RUNNING:
        return tryon

    claimed = (
        TryOn.objects.filter(pk=tryon.pk, status=TryOn.Status.RUNNING)
        .filter(Q(lease_until__isnull=True) | Q(lease_until__lt=now))
        .update(lease_until=now + LEASE)
    )
    if claimed:
        try:
            tryon.refresh_from_db()
            _advance(tryon, client or ClothsyClient())
        except ClothsyError as exc:
            if not exc.is_transient:
                _finish(tryon, exc.code, _friendly(exc))
            # Transient problems leave the look running; the next poll retries
            # with the same idempotency key.
        finally:
            TryOn.objects.filter(pk=tryon.pk).update(lease_until=None)

    tryon.refresh_from_db()
    return tryon


def _advance(tryon: TryOn, client: ClothsyClient) -> None:
    base_key = tryon.photo.digest
    base: TryOnLayer | None = None  # last layer that rendered

    for layer in tryon.layers.all():
        if layer.status == TryOnLayer.Status.SKIPPED:
            continue
        if layer.status == TryOnLayer.Status.SUCCESS:
            base_key, base = layer.cache_key, layer
            continue

        if layer.status == TryOnLayer.Status.WAITING:
            layer.cache_key = hashlib.sha256(
                f"{base_key}|{layer.garment_url}".encode()
            ).hexdigest()
            if _reuse(tryon, layer):
                base_key, base = layer.cache_key, layer
                continue
            try:
                _start(tryon, layer, base, client)
            except ClothsyError as exc:
                if not exc.is_garment_problem:
                    raise
                _skip(layer, _friendly(exc))
                continue
            return

        # PENDING: ask how it's going, and stop here unless it is finished.
        result = client.get_tryon(layer.provider_id)
        if result.status == "success" and result.result_url:
            layer.status = TryOnLayer.Status.SUCCESS
            layer.result_url = result.result_url
            layer.finished_at = timezone.now()
            layer.result_expires_at = layer.finished_at + PROVIDER_TTL
            layer.save()
            base_key, base = layer.cache_key, layer
        elif result.status == "failed":
            _skip(layer, result.message or "This piece could not be rendered.")
        elif timezone.now() - layer.started_at > LAYER_TIMEOUT:
            _skip(layer, "This piece took too long to render.")
        else:
            return

    _finish(tryon)


def _reuse(tryon: TryOn, layer: TryOnLayer) -> bool:
    cached = (
        TryOnLayer.objects.filter(
            tryon__user_id=tryon.user_id,
            cache_key=layer.cache_key,
            status=TryOnLayer.Status.SUCCESS,
            result_expires_at__gt=timezone.now() + SAFETY_MARGIN,
        )
        .order_by("-result_expires_at")
        .first()
    )
    if cached is None:
        return False
    layer.status = TryOnLayer.Status.SUCCESS
    layer.from_cache = True
    layer.result_url = cached.result_url
    layer.result_expires_at = cached.result_expires_at
    layer.started_at = layer.finished_at = timezone.now()
    layer.save()
    return True


def _check_demo_allowance(user) -> None:
    """Demo accounts are free to open, so their paid renders are capped."""
    if not user.is_demo:
        return
    demos = get_user_model().objects.filter(is_demo=True)
    used = demos.values_list("tryon_renders", flat=True).get(pk=user.pk)
    if used >= settings.DEMO_RENDERS_EACH:
        raise ClothsyError("Demo allowance used.", "DEMO_LIMIT")
    today = demos.filter(created_at__gt=timezone.now() - timedelta(hours=24))
    if (today.aggregate(total=Sum("tryon_renders"))["total"] or 0) >= settings.DEMO_RENDERS_PER_DAY:
        raise ClothsyError("Demo allowance used for today.", "DEMO_BUSY")


def _start(tryon: TryOn, layer: TryOnLayer, base: TryOnLayer | None, client: ClothsyClient) -> None:
    _check_demo_allowance(tryon.user)
    layer.provider_id = client.start_tryon(
        person_image_id=_person_ref(tryon, base, client),
        garment_image_url=layer.garment_url,
        title=layer.title,
        idempotency_key=str(layer.idempotency_key),
        consent=tryon.photo.consented_at is not None,
    )
    layer.status = TryOnLayer.Status.PENDING
    layer.started_at = timezone.now()
    layer.save()
    get_user_model().objects.filter(pk=tryon.user_id).update(tryon_renders=F("tryon_renders") + 1)


def _person_ref(tryon: TryOn, base: TryOnLayer | None, client: ClothsyClient) -> str:
    if base is None:
        return tryon.photo.image_ref
    if not base.result_ref:
        # Results may be WebP, which the API does not accept as input.
        base.result_ref = client.upload_image(normalize_photo(_download(base.result_url)))
        base.save(update_fields=["result_ref", "updated_at"])
    return base.result_ref


def _download(url: str) -> bytes:
    try:
        with requests.get(url, timeout=20, stream=True) as response:
            response.raise_for_status()
            content = bytearray()
            for chunk in response.iter_content(64 * 1024):
                content += chunk
                if len(content) > MAX_RESULT_BYTES:
                    raise ClothsyError("The rendered image was too large.", "BAD_RESULT")
            return bytes(content)
    except requests.RequestException as exc:
        raise ClothsyError("The rendered image could not be fetched.") from exc


def _skip(layer: TryOnLayer, note: str) -> None:
    layer.status = TryOnLayer.Status.SKIPPED
    layer.note = note[:300]
    layer.finished_at = timezone.now()
    layer.save()


def _finish(tryon: TryOn, code: str = "", message: str = "") -> None:
    statuses = list(tryon.layers.values_list("status", flat=True))
    rendered = statuses.count(TryOnLayer.Status.SUCCESS)
    if rendered == len(statuses):
        tryon.status = TryOn.Status.SUCCESS
    elif rendered:
        tryon.status = TryOn.Status.PARTIAL
    else:
        tryon.status = TryOn.Status.FAILED
        if not message:
            first = tryon.layers.first()
            code, message = "NOTHING_RENDERED", first.note if first else ""
    tryon.error_code = code
    tryon.error_message = message[:300]
    tryon.finished_at = timezone.now()
    tryon.save(update_fields=["status", "error_code", "error_message", "finished_at", "updated_at"])


FRIENDLY = {
    "DEMO_LIMIT": "You've used this demo's try-ons. Create a free account to keep going.",
    "DEMO_BUSY": "Today's demo try-ons are used up. Create a free account to keep going.",
    "NOT_CONFIGURED": "Virtual try-on isn't set up on this server yet.",
    "INVALID_API_KEY": "Virtual try-on isn't set up correctly on this server.",
    "INSUFFICIENT_CREDITS": "The fitting room is out of try-on credits. Please check back soon.",
    "PERSON_PHOTO_REJECTED": "We need a clear photo of exactly one adult, facing the camera.",
    "INVALID_IMAGE_ID": "Your photo has expired. Please add it again.",
    "GARMENT_REJECTED": "This piece isn't available for try-on.",
    "RATE_LIMITED": "The fitting room is busy. Give it a minute and try again.",
}


def _friendly(exc: ClothsyError) -> str:
    return FRIENDLY.get(exc.code, str(exc))


friendly_error = _friendly


def final_layer(tryon: TryOn) -> TryOnLayer | None:
    done = [layer for layer in tryon.layers.all() if layer.status == TryOnLayer.Status.SUCCESS]
    return done[-1] if done else None


def save_look(tryon: TryOn) -> TryOn:
    """Keep the result past the provider's 24-hour link.

    The original bytes are stored untouched because they carry the AI-generated
    label in their metadata.
    """
    if tryon.saved_image_url:
        return tryon
    layer = final_layer(tryon)
    if tryon.status == TryOn.Status.RUNNING or layer is None:
        raise TryOnRejected("This look isn't finished yet.")
    if layer.result_expires_at <= timezone.now():
        raise TryOnRejected("This look has expired. Please run it again to save it.")
    response = cloudinary.uploader.upload(layer.result_url, folder="charis/tryons")
    tryon.saved_image_url = response["secure_url"]
    tryon.saved_image_id = response["public_id"]
    tryon.save(update_fields=["saved_image_url", "saved_image_id", "updated_at"])
    return tryon


def delete_look(tryon: TryOn) -> None:
    if tryon.saved_image_id:
        cloudinary.uploader.destroy(tryon.saved_image_id, invalidate=True)
    tryon.delete()
