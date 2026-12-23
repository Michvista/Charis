from rest_framework import generics, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from .models import Outfit
from .serializers import OutfitSerializer, PublicOutfitSerializer


class OutfitViewSet(viewsets.ModelViewSet):
    """CRUD for saved outfit snapshots. Scoped to the authenticated user."""

    serializer_class = OutfitSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return Outfit.objects.filter(user=self.request.user).select_related("user")

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    @action(detail=True, methods=["post"])
    def share(self, request, pk=None):
        """Make the look readable by anyone who has its link."""
        outfit = self.get_object()
        outfit.is_public = True
        outfit.save(update_fields=["is_public", "updated_at"])
        return Response(self.get_serializer(outfit).data)


class PublicOutfitView(generics.RetrieveAPIView):
    """GET /api/lookbook/<outfit_id>/ for looks their owner has shared."""

    queryset = Outfit.objects.filter(is_public=True)
    serializer_class = PublicOutfitSerializer
    authentication_classes = []
    permission_classes = [AllowAny]
    lookup_field = "outfit_id"
