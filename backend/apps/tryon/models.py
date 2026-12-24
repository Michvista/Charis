import uuid

from django.conf import settings
from django.db import models

from common.models import TimeStampedModel


class PersonPhoto(TimeStampedModel):
    """A consented reference to a photo held by the try-on provider.

    The photo itself is never stored by Charis. ``image_ref`` stops working 24
    hours after upload.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="tryon_photos"
    )
    image_ref = models.TextField()
    digest = models.CharField(max_length=64)
    consented_at = models.DateTimeField()
    expires_at = models.DateTimeField()

    class Meta:
        ordering = ["-created_at"]


class TryOn(TimeStampedModel):
    """One look: a stack of garments rendered onto a person, one layer at a time."""

    class Status(models.TextChoices):
        RUNNING = "running", "Running"
        SUCCESS = "success", "Success"
        PARTIAL = "partial", "Partial"
        FAILED = "failed", "Failed"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="tryons"
    )
    photo = models.ForeignKey(PersonPhoto, on_delete=models.CASCADE, related_name="tryons")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.RUNNING)
    error_code = models.CharField(max_length=40, blank=True, default="")
    error_message = models.CharField(max_length=300, blank=True, default="")
    # Set while one request is advancing the look, so overlapping polls don't.
    lease_until = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    saved_image_url = models.URLField(max_length=500, blank=True, default="")
    saved_image_id = models.CharField(max_length=255, blank=True, default="")

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["user", "-created_at"], name="tryon_user_recent")]


class TryOnLayer(TimeStampedModel):
    class Status(models.TextChoices):
        WAITING = "waiting", "Waiting"
        PENDING = "pending", "Pending"
        SUCCESS = "success", "Success"
        SKIPPED = "skipped", "Skipped"

    tryon = models.ForeignKey(TryOn, on_delete=models.CASCADE, related_name="layers")
    position = models.PositiveSmallIntegerField()
    wardrobe_item = models.ForeignKey(
        "wardrobe.WardrobeItem", on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    title = models.CharField(max_length=120)
    category = models.CharField(max_length=20)
    garment_url = models.URLField(max_length=1000)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.WAITING)
    note = models.CharField(max_length=300, blank=True, default="")
    # Reused on every retry of this layer so the provider never charges twice.
    idempotency_key = models.UUIDField(default=uuid.uuid4, editable=False)
    provider_id = models.CharField(max_length=200, blank=True, default="")
    # Identifies "this photo wearing exactly these garments in this order".
    cache_key = models.CharField(max_length=64, blank=True, default="", db_index=True)
    from_cache = models.BooleanField(default=False)
    result_url = models.URLField(max_length=1000, blank=True, default="")
    result_expires_at = models.DateTimeField(null=True, blank=True)
    # The rendered image re-uploaded as the "person" for the next garment.
    result_ref = models.TextField(blank=True, default="")
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["position"]
        constraints = [
            models.UniqueConstraint(fields=["tryon", "position"], name="tryon_layer_position")
        ]


class SkippedPurchase(TimeStampedModel):
    """Something the user decided not to buy after checking it against their wardrobe."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="skipped_purchases"
    )
    name = models.CharField(max_length=120)
    image_url = models.URLField(max_length=1000, blank=True, default="")
    price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
