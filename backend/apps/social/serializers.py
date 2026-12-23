from django.db.models import Q
from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.outfits.models import Outfit
from apps.outfits.serializers import PublicOutfitSerializer

from .models import Comment, Friendship, OutfitShare, Vote

User = get_user_model()


class CommentSerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source="user.username", read_only=True)

    class Meta:
        model = Comment
        fields = ["id", "share", "user", "user_name", "text", "created_at", "updated_at"]
        read_only_fields = ["id", "share", "user", "user_name", "created_at", "updated_at"]


class VoteSerializer(serializers.ModelSerializer):
    class Meta:
        model = Vote
        fields = ["id", "share", "user", "value", "created_at", "updated_at"]
        read_only_fields = ["id", "share", "user", "created_at", "updated_at"]

    def validate_value(self, value):
        if value not in (1, -1):
            raise serializers.ValidationError("Vote value must be 1 or -1.")
        return value


class OutfitShareSerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source="user.username", read_only=True)
    vote_count = serializers.SerializerMethodField()
    comment_count = serializers.SerializerMethodField()
    vote_breakdown = serializers.SerializerMethodField()
    my_vote = serializers.SerializerMethodField()
    comments = CommentSerializer(many=True, read_only=True)
    outfit = serializers.SerializerMethodField()

    class Meta:
        model = OutfitShare
        fields = [
            "id",
            "user",
            "user_name",
            "outfit_id",
            "outfit",
            "caption",
            "visibility",
            "shared_at",
            "vote_count",
            "comment_count",
            "vote_breakdown",
            "my_vote",
            "comments",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "user",
            "user_name",
            "outfit",
            "shared_at",
            "vote_count",
            "comment_count",
            "vote_breakdown",
            "my_vote",
            "comments",
            "created_at",
            "updated_at",
        ]

    # Votes, comments and outfits are read from prefetched data so that a feed of
    # N posts costs a fixed number of queries.

    def get_outfit(self, obj):
        outfits = self.context.get("outfits_by_id")
        if outfits is None:
            outfit = Outfit.objects.filter(outfit_id=obj.outfit_id).first()
        else:
            outfit = outfits.get(obj.outfit_id)
        # Only the owner can attach their own outfit to a post.
        if outfit is None or outfit.user_id != obj.user_id:
            return None
        return PublicOutfitSerializer(outfit).data

    def _count(self, obj, value):
        return sum(vote.value == value for vote in obj.votes.all())

    def get_vote_count(self, obj):
        return self._count(obj, Vote.Value.UP) - self._count(obj, Vote.Value.DOWN)

    def get_comment_count(self, obj):
        return len(obj.comments.all())

    def get_vote_breakdown(self, obj):
        return {
            "upvotes": self._count(obj, Vote.Value.UP),
            "downvotes": self._count(obj, Vote.Value.DOWN),
        }

    def get_my_vote(self, obj):
        request = self.context.get("request")
        if request is None:
            return None
        return next(
            (vote.value for vote in obj.votes.all() if vote.user_id == request.user.id), None
        )


class FriendshipSerializer(serializers.ModelSerializer):
    requester_name = serializers.CharField(source="requester.username", read_only=True)
    addressee_name = serializers.CharField(source="addressee.username", read_only=True)
    friend_user_id = serializers.UUIDField(write_only=True, required=True)

    class Meta:
        model = Friendship
        fields = [
            "id",
            "requester",
            "requester_name",
            "addressee",
            "addressee_name",
            "friend_user_id",
            "status",
            "accepted_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "requester",
            "requester_name",
            "addressee",
            "addressee_name",
            "status",
            "accepted_at",
            "created_at",
            "updated_at",
        ]

    def validate_friend_user_id(self, value):
        if self.context.get("request") and str(self.context["request"].user.id) == str(value):
            raise serializers.ValidationError("You cannot friend yourself.")
        if not User.objects.filter(id=value).exists():
            raise serializers.ValidationError("User not found.")
        return value

    def create(self, validated_data):
        friend_user_id = validated_data.pop("friend_user_id")
        addressee = User.objects.get(id=friend_user_id)
        requester = self.context["request"].user
        existing = Friendship.objects.filter(
            (
                Q(requester=requester, addressee=addressee)
                | Q(requester=addressee, addressee=requester)
            )
        ).first()
        if existing:
            raise serializers.ValidationError(
                {"friend_user_id": "A friendship already exists between these users."}
            )
        return Friendship.objects.create(
            requester=requester,
            addressee=addressee,
            status=Friendship.Status.PENDING,
        )
