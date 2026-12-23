from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import OutfitViewSet, PublicOutfitView

router = DefaultRouter()
router.register(r"outfits", OutfitViewSet, basename="outfit")

urlpatterns = [
    path("lookbook/<uuid:outfit_id>/", PublicOutfitView.as_view(), name="public-outfit"),
    path("", include(router.urls)),
]