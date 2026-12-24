from __future__ import annotations

import logging

from django.db.models import Count, Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.wardrobe.models import WardrobeItem, WearLog
from apps.wardrobe.services import upload_image_to_cloudinary

from . import decision, services
from .clothsy import ClothsyError
from .images import InvalidImage, normalize_photo
from .models import PersonPhoto, SkippedPurchase, TryOn
from .serializers import (
    PersonPhotoSerializer,
    PurchaseCheckSerializer,
    SkippedPurchaseSerializer,
    TryOnCreateSerializer,
    TryOnSerializer,
)

logger = logging.getLogger("tryon")


def problem(message: str, code: str, http_status: int = status.HTTP_400_BAD_REQUEST) -> Response:
    return Response({"detail": message, "code": code}, status=http_status)


def provider_problem(exc: ClothsyError) -> Response:
    http_status = (
        status.HTTP_422_UNPROCESSABLE_ENTITY
        if exc.code in {"PERSON_PHOTO_REJECTED", "IMAGE_REJECTED", "UNSUPPORTED_IMAGE"}
        else status.HTTP_503_SERVICE_UNAVAILABLE
    )
    return problem(services.friendly_error(exc), exc.code, http_status)


class PersonPhotoView(APIView):
    """POST a photo of yourself, with consent, to use in the fitting room."""

    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]
    throttle_scope = "tryon_upload"

    def post(self, request):
        # Checked before we even look at the file: no consent, no processing.
        if str(request.data.get("consent", "")).lower() != "true":
            return problem(
                "Please confirm this is a photo of you, that you're 18 or over, and that you agree to Clothsy using it as described.",
                "CONSENT_REQUIRED",
                status.HTTP_403_FORBIDDEN,
            )
        image = request.FILES.get("image")
        if image is None:
            return problem("Please choose a photo.", "IMAGE_REQUIRED")
        try:
            photo = services.register_photo(request.user, image.read())
        except InvalidImage as exc:
            return problem(str(exc), "INVALID_IMAGE")
        except ClothsyError as exc:
            return provider_problem(exc)
        return Response(PersonPhotoSerializer(photo).data, status=status.HTTP_201_CREATED)


class ShopImageView(APIView):
    """Host a shop photo (file or link) and read its main colour."""

    permission_classes = [IsAuthenticated]
    throttle_scope = "tryon_upload"

    def post(self, request):
        image = request.FILES.get("image")
        link = str(request.data.get("image_url") or "").strip()
        if image is None and not link.startswith("https://"):
            return problem("Add a product photo, or a link starting with https://", "IMAGE_REQUIRED")
        try:
            source = normalize_photo(image.read()) if image else link
            uploaded = upload_image_to_cloudinary(source)
        except InvalidImage as exc:
            return problem(str(exc), "INVALID_IMAGE")
        except Exception as exc:  # the Cloudinary SDK raises many unrelated types
            logger.warning("[tryon] shop image upload failed: %s", exc)
            return problem(
                "We couldn't load that image. Save it to your device and upload it instead.",
                "IMAGE_UPLOAD_FAILED",
                status.HTTP_502_BAD_GATEWAY,
            )
        return Response(
            {"image_url": uploaded["secure_url"], "color": uploaded["primary_color"]},
            status=status.HTTP_201_CREATED,
        )


class PurchaseCheckView(APIView):
    """Should you buy it? Compare a shop item with the wardrobe you already own."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = PurchaseCheckSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        items = list(WardrobeItem.objects.filter(user=request.user))
        wears = dict(
            WearLog.objects.filter(wardrobe_item__user=request.user)
            .order_by()
            .values_list("wardrobe_item")
            .annotate(count=Count("id"))
        )
        owned = [
            decision.Piece(
                id=str(item.id),
                name=item.name,
                category=item.category,
                color=item.primary_color,
                formality=item.formality_level,
                image_url=item.image_url,
            )
            for item in items
        ]
        result = decision.decide(
            decision.Piece(
                category=data["category"],
                color=data["color"],
                formality=data["formality_level"],
                name=data["name"],
            ),
            owned,
            float(data["price"]) if data["price"] is not None else None,
            decision.wears_per_year(data["category"], items, wears, timezone.now().date()),
        )
        result["wardrobe_size"] = len(items)
        return Response(result)


class SkippedPurchaseViewSet(
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """What the user chose not to buy, and the money that kept in their pocket."""

    serializer_class = SkippedPurchaseSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return SkippedPurchase.objects.filter(user=self.request.user)

    def list(self, request, *args, **kwargs):
        skipped = self.get_queryset()
        return Response(
            {
                "count": skipped.count(),
                "total": f"{skipped.aggregate(total=Sum('price'))['total'] or 0:.2f}",
                "items": self.get_serializer(skipped[:12], many=True).data,
            }
        )

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


class TryOnViewSet(
    mixins.ListModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet
):
    serializer_class = TryOnSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return (
            TryOn.objects.filter(user=self.request.user)
            .select_related("photo")
            .prefetch_related("layers")
        )

    def get_throttles(self):
        self.throttle_scope = "tryon" if self.action == "create" else None
        return super().get_throttles()

    def list(self, request, *args, **kwargs):
        """Saved looks only; unsaved ones disappear with the provider's links."""
        saved = self.get_queryset().exclude(saved_image_url="")[:30]
        return Response(self.get_serializer(saved, many=True).data)

    def create(self, request):
        serializer = TryOnCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        photo = get_object_or_404(PersonPhoto, pk=data["photo_id"], user=request.user)
        item_ids = set(data["item_ids"])
        items = list(WardrobeItem.objects.filter(user=request.user, pk__in=item_ids))
        if len(items) != len(item_ids):
            return problem("One of those pieces is no longer in your wardrobe.", "ITEM_NOT_FOUND")

        garments = [
            services.Garment(item.name, item.category, item.image_url, item) for item in items
        ]
        if data["shop_item"]:
            shop = data["shop_item"]
            garments.append(services.Garment(shop["name"], shop["category"], shop["image_url"]))

        try:
            tryon = services.create_tryon(request.user, photo, garments)
        except services.TryOnRejected as exc:
            return problem(str(exc), "INVALID_OUTFIT")
        return self._respond(services.advance(tryon), status.HTTP_201_CREATED)

    def retrieve(self, request, pk=None):
        """Poll a look. Each poll also moves it forward."""
        return self._respond(services.advance(self.get_object()))

    @action(detail=True, methods=["post"])
    def save(self, request, pk=None):
        try:
            tryon = services.save_look(self.get_object())
        except services.TryOnRejected as exc:
            return problem(str(exc), "NOT_READY")
        except Exception as exc:  # the Cloudinary SDK raises many unrelated types
            logger.warning("[tryon] saving look failed: %s", exc)
            return problem(
                "We couldn't save this look. Please try again.",
                "SAVE_FAILED",
                status.HTTP_502_BAD_GATEWAY,
            )
        return self._respond(tryon)

    def perform_destroy(self, instance):
        services.delete_look(instance)

    def _respond(self, tryon: TryOn, http_status: int = status.HTTP_200_OK) -> Response:
        fresh = self.get_queryset().get(pk=tryon.pk)
        return Response(self.get_serializer(fresh).data, status=http_status)
