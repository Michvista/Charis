from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import PersonPhotoView, PurchaseCheckView, ShopImageView, TryOnViewSet

router = DefaultRouter()
router.register(r"looks", TryOnViewSet, basename="tryon-look")

urlpatterns = [
    path("photos/", PersonPhotoView.as_view(), name="tryon-photo"),
    path("shop-image/", ShopImageView.as_view(), name="tryon-shop-image"),
    path("purchase-check/", PurchaseCheckView.as_view(), name="tryon-purchase-check"),
    path("", include(router.urls)),
]
