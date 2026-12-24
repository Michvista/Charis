import logging
import uuid

from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework import viewsets, status
from rest_framework.exceptions import APIException
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.decorators import action
from rest_framework.response import Response
from django.utils import timezone
from django.db.models import F
from django.db import transaction

from common.permissions import IsOwner
from common.authentication import InternalServiceAuthentication
from common.pagination import StandardResultsSetPagination

from .models import Season, WardrobeItem, WearLog
from .serializers import WardrobeItemSerializer, WearLogSerializer
from .services import (
    upload_image_to_cloudinary,
    normalize_image_source_to_cloudinary,
    is_cloudinary_url,
    enqueue_tagging_job,
    StylingServiceClient,
    StylingServiceUnavailable,
)

logger = logging.getLogger(__name__)


class ImageUploadFailed(APIException):
    status_code = status.HTTP_502_BAD_GATEWAY
    default_detail = "We couldn't upload that photo. Please try again."
    default_code = "image_upload_failed"


def _host_image(image_file, image_url: str) -> tuple[str, str | None]:
    """Return ``(hosted_url, garment_color)`` for an uploaded file or remote link.

    A failed file upload is an error: quietly saving a stock photo instead would
    leave the wrong garment in someone's wardrobe.
    """
    if image_file:
        try:
            result = upload_image_to_cloudinary(image_file)
        except Exception as exc:
            logger.warning("[wardrobe] image upload failed: %s", exc)
            raise ImageUploadFailed() from exc
        return result["secure_url"], result.get("primary_color")

    if image_url.startswith(("http://", "https://")) and not is_cloudinary_url(image_url):
        try:
            result = normalize_image_source_to_cloudinary(image_url)
            return result["secure_url"], result.get("primary_color")
        except Exception as exc:
            logger.warning("[wardrobe] could not re-host remote image: %s", exc)
    return image_url, None


class WardrobeItemViewSet(viewsets.ModelViewSet):
    serializer_class = WardrobeItemSerializer
    pagination_class = StandardResultsSetPagination
    authentication_classes = [InternalServiceAuthentication, JWTAuthentication]
    
    # Enable file upload parsing alongside standard JSON
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def _is_internal_request(self):
        return bool(getattr(self.request.user, "is_internal_service", False))

    def get_permissions(self):
        if self._is_internal_request():
            return [AllowAny()]
        return [IsAuthenticated(), IsOwner()]

    def get_queryset(self):
        if self._is_internal_request():
            return WardrobeItem.objects.prefetch_related("seasons")
        return WardrobeItem.objects.filter(user=self.request.user).prefetch_related("seasons")

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        data = request.data.copy()
        # Sent by the tagging worker as names, e.g. ["spring", "fall"].
        season_tags = data.pop("season_tags", None)

        image_file = request.FILES.get("image")
        requested_url = str(data.get("image_url") or "")
        save_kwargs = {}
        if image_file or (requested_url and requested_url != instance.image_url):
            save_kwargs["image_url"], extracted_color = _host_image(image_file, requested_url)
            if extracted_color:
                data["primary_color"] = extracted_color

        serializer = self.get_serializer(instance, data=data, partial=partial)
        serializer.is_valid(raise_exception=True)
        serializer.save(**save_kwargs)

        if isinstance(season_tags, list) and season_tags:
            names = {str(tag).lower() for tag in season_tags}
            instance.seasons.set(Season.objects.filter(name__in=names))

        # Drop the prefetched seasons so the response reflects what was just saved.
        instance = self.get_queryset().get(pk=instance.pk)
        return Response(self.get_serializer(instance).data)

    def create(self, request, *args, **kwargs):
        payload = request.data.copy()
        image_file = request.FILES.get("image")
        image_url, extracted_color = _host_image(image_file, str(payload.get("image_url") or ""))

        # The colour read from an uploaded photo beats the form's default value.
        color = (
            extracted_color
            if image_file and extracted_color
            else payload.get("primary_color") or extracted_color
        )
        if color:
            payload["primary_color"] = color

        serializer = self.get_serializer(data=payload)
        serializer.is_valid(raise_exception=True)
        item = serializer.save(user=request.user, image_url=image_url)

        if image_url:
            enqueue_tagging_job(
                str(item.id), image_url=image_url, name=item.name, category=item.category
            )

        headers = self.get_success_headers(serializer.data)
        return Response(serializer.data, status=status.HTTP_201_CREATED, headers=headers)

    @action(detail=True, methods=['post'], url_path='wear')
    def log_wear(self, request, pk=None):
        """
        POST /api/wardrobe/items/<id>/wear/
        Logs a wear entry for today. Optionally accepts {"outfit_id": "uuid"} in request body.
        """
        item = self.get_object()  # Enforces user ownership via get_queryset & IsOwner
        outfit_id = request.data.get("outfit_id")

        if outfit_id:
            try:
                uuid.UUID(str(outfit_id))
            except ValueError:
                return Response(
                    {"detail": "Invalid outfit_id format."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        # Checked before the transaction so a slow styling-service can't hold it open.
        if outfit_id:
            try:
                outfit = StylingServiceClient.get_outfit_by_id(str(outfit_id))
            except StylingServiceUnavailable as exc:
                return Response(
                    {"detail": str(exc)},
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                )
            if not outfit:
                return Response(
                    {"detail": "Outfit not found in styling service."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if outfit.get("userId") != str(request.user.id):
                return Response(
                    {"detail": "You do not own this outfit."},
                    status=status.HTTP_403_FORBIDDEN,
                )

        with transaction.atomic():
            wear_log = WearLog.objects.create(
                wardrobe_item=item,
                outfit_id=outfit_id,
                worn_date=timezone.now().date(),
            )
            WardrobeItem.objects.filter(pk=item.pk).update(times_worn=F("times_worn") + 1)

        return Response(
            {
                "message": f"Logged wear for '{item.name}'",
                "wear_log_id": str(wear_log.id),
                "outfit_id": str(wear_log.outfit_id) if wear_log.outfit_id else None,
                "worn_date": str(wear_log.worn_date)
            },
            status=status.HTTP_201_CREATED
        )


class WearLogViewSet(viewsets.ReadOnlyModelViewSet):
    """
    GET /api/wardrobe/wear-logs/
    GET /api/wardrobe/wear-logs/<id>/
    Fetches wear logs and enriches single detail queries with DolphJS outfit analytics.
    """
    serializer_class = WearLogSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = StandardResultsSetPagination

    def get_queryset(self):
        return WearLog.objects.filter(
            wardrobe_item__user=self.request.user
        ).select_related("wardrobe_item")

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        serializer = self.get_serializer(instance)
        data = serializer.data

        # Cross-service query to DolphJS styling-service
        if instance.outfit_id:
            try:
                data["outfit_analytics"] = StylingServiceClient.get_outfit_by_id(str(instance.outfit_id))
            except StylingServiceUnavailable as exc:
                return Response(
                    {"detail": str(exc)},
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                )
        else:
            data["outfit_analytics"] = None

        return Response(data)
