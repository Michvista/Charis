from __future__ import annotations

import logging
from datetime import timedelta

from rest_framework import status
from rest_framework.permissions import IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import ShoppingSuggestion
from .retriever import upload_knowledge_chunk
from .services import StyleAdvisorInput, StyleAdvisorService
from .serializers import (
    KnowledgeUploadSerializer,
    ShoppingSuggestionSerializer,
    StyleCompleteSerializer,
    StyleKnowledgeChunkSerializer,
)


logger = logging.getLogger("styleadvisor")

style_advisor_service = StyleAdvisorService()


class StyleKnowledgeUploadView(APIView):
    permission_classes = [IsAdminUser]

    def post(self, request):
        serializer = KnowledgeUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        chunk = upload_knowledge_chunk(
            content=serializer.validated_data["content"],
            tags=serializer.validated_data.get("tags", []),
        )
        return Response(
            StyleKnowledgeChunkSerializer(chunk).data,
            status=status.HTTP_201_CREATED,
        )


class StyleCompleteView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "advisor"

    def post(self, request):
        serializer = StyleCompleteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            data = serializer.validated_data
            result = style_advisor_service.generate_shopping_suggestions(
                request.user,
                StyleAdvisorInput(
                    occasion_description=data["occasion_description"],
                    occasion_formality=data["occasion_formality"],
                    current_item_descriptions=data["current_item_descriptions"],
                    occasion_id=str(data["occasion_id"]) if data.get("occasion_id") else None,
                ),
            )
            return Response(
                {
                    "suggestions": ShoppingSuggestionSerializer(result.suggestions, many=True).data,
                    "summary": result.summary,
                    "source_files": result.source_files,
                    "retrieval": result.retrieval,
                },
                status=status.HTTP_201_CREATED,
            )
        except Exception:
            logger.exception("[styleadvisor] request failed")
            return Response(
                {"detail": "The style advisor is unavailable right now. Please try again."},
                status=status.HTTP_502_BAD_GATEWAY,
            )


class LatestSuggestionsView(APIView):
    """The last advice this person was given, so it's still there on another device."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        mine = ShoppingSuggestion.objects.filter(user=request.user)
        newest = mine.first()
        if newest is None:
            return Response([])
        # One answer is saved as several rows, moments apart.
        batch = mine.filter(
            occasion_description=newest.occasion_description,
            created_at__gte=newest.created_at - timedelta(minutes=1),
        ).order_by("created_at")
        return Response(ShoppingSuggestionSerializer(batch, many=True).data)
