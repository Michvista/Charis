from rest_framework import serializers

from apps.wardrobe.models import WardrobeItem

from .models import PersonPhoto, SkippedPurchase, TryOn, TryOnLayer
from .services import final_layer

AI_LABEL = "AI-generated try-on"


class PersonPhotoSerializer(serializers.ModelSerializer):
    class Meta:
        model = PersonPhoto
        fields = ["id", "expires_at"]


class ShopItemSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    category = serializers.ChoiceField(choices=WardrobeItem.CATEGORY_CHOICES)
    image_url = serializers.URLField(max_length=1000)


class TryOnCreateSerializer(serializers.Serializer):
    photo_id = serializers.UUIDField()
    item_ids = serializers.ListField(
        child=serializers.UUIDField(), max_length=10, required=False, default=list
    )
    shop_item = ShopItemSerializer(required=False, allow_null=True, default=None)


class PurchaseCheckSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    category = serializers.ChoiceField(choices=WardrobeItem.CATEGORY_CHOICES)
    color = serializers.CharField(max_length=50)
    formality_level = serializers.IntegerField(min_value=1, max_value=5)
    price = serializers.DecimalField(
        max_digits=10, decimal_places=2, min_value=0, required=False, allow_null=True, default=None
    )


class SkippedPurchaseSerializer(serializers.ModelSerializer):
    class Meta:
        model = SkippedPurchase
        fields = ["id", "name", "image_url", "price", "created_at"]
        read_only_fields = ["id", "created_at"]
        extra_kwargs = {"price": {"min_value": 0}}


class TryOnLayerSerializer(serializers.ModelSerializer):
    seconds = serializers.SerializerMethodField()

    class Meta:
        model = TryOnLayer
        fields = [
            "position", "wardrobe_item", "title", "category",
            "status", "note", "from_cache", "result_url", "seconds",
        ]

    def get_seconds(self, obj) -> float | None:
        if not obj.started_at or not obj.finished_at:
            return None
        return round((obj.finished_at - obj.started_at).total_seconds(), 1)


class TryOnSerializer(serializers.ModelSerializer):
    layers = TryOnLayerSerializer(many=True, read_only=True)
    image_url = serializers.SerializerMethodField()
    is_saved = serializers.SerializerMethodField()
    ai_label = serializers.ReadOnlyField(default=AI_LABEL)

    class Meta:
        model = TryOn
        fields = [
            "id", "status", "error_code", "error_message", "layers",
            "image_url", "is_saved", "ai_label", "created_at", "finished_at",
        ]

    def get_image_url(self, obj) -> str:
        if obj.saved_image_url:
            return obj.saved_image_url
        layer = final_layer(obj)
        return layer.result_url if layer else ""

    def get_is_saved(self, obj) -> bool:
        return bool(obj.saved_image_url)
