"""What fills the rest of a demo account: saved looks, a trip, posts and advice.

The scores, notes and advice are real answers Charis gave about these same sample
clothes, kept here so that opening a demo doesn't wait on, or pay for, the AI again.
"""

from __future__ import annotations

import uuid
from datetime import timedelta
from typing import NamedTuple

from django.utils import timezone

from apps.outfits.models import Outfit
from apps.social.models import Comment, Friendship, OutfitShare, Vote
from apps.styleadvisor.models import ShoppingSuggestion, WishlistItem
from apps.tripplanner.models import Trip, TripEvent
from apps.tripplanner.services import create_packing_list
from apps.tryon.models import SkippedPurchase
from apps.wardrobe.models import WardrobeItem

from .models import User


class Look(NamedTuple):
    name: str
    pieces: tuple[str, ...]
    score: int
    verdict: str
    notes: str


OFFICE = Look(
    "Office basics", ("White cotton shirt", "Black wide-leg trousers", "Black leather mules"), 95, "works",
    "The white button-down shirt paired with black wide-leg trousers and black mules creates a classic, "
    "clean, and balanced monochrome look. The pieces complement each other well for casual or smart-casual "
    "everyday wear, with no pattern or colour clashes.",
)
WEEKEND = Look(
    "Easy weekend", ("Grey T-shirt", "Dark straight jeans", "Blush trainers"), 90, "works",
    "The grey t-shirt and dark wash jeans form a neutral, casual base that pairs well together, while the "
    "pink and white sneakers add a soft pop of complementary color that ties the casual everyday outfit nicely.",
)
DRESS = Look(
    "Dress and trainers", ("Olive puff-sleeve dress", "Black biker jacket", "Blush trainers"), 45, "partially_works",
    "The olive green dress and black leather jacket create a nice edgy-feminine contrast, but the dusty pink "
    "sneakers clash slightly with the earthy olive green tone. Swapping the sneakers for black, white, or "
    "neutral shoes would improve the color balance.",
)
STRIPES = Look(
    "Stripes and leather", ("Striped T-shirt", "Navy slim jeans", "Black biker jacket", "Black lace-up shoes"), 90, "works",
    "The striped t-shirt and dark jeans create a classic, casual base, while the black leather jacket and "
    "black derby shoes add edge and a cohesive, polished touch. The colours are well-balanced and the "
    "textures complement each other nicely without any pattern clash.",
)
SKIRT = Look(
    "Jumper and skirt", ("Cream cable jumper", "Navy pleated skirt", "Black lace-up shoes"), 95, "works",
    "This is a classic, timeless combination. The neutral palette of the cream cable-knit sweater paired with "
    "the dark skirt and matching shoes creates a balanced, sophisticated look. The texture of the sweater "
    "provides a nice contrast to the structured, pleated skirt.",
)

ADVICE_OCCASION = "Birthday dinner with friends"
ADVICE = (
    ("Gold statement hoop earrings", "high",
     "They add a celebratory touch of warmth that elevates the olive puff-sleeve dress and frames your face "
     "nicely for a dinner setting."),
    ("Structured black leather shoulder bag", "medium",
     "This complements your black leather mules while offering a sleek, practical spot for your evening "
     "essentials without overpowering the dress."),
    ("Tailored camel trench coat", "low",
     "Draped over your shoulders, this adds a sophisticated outer layer that matches the 3/5 formality level "
     "of the dinner better than a casual jacket."),
)


def fill_story(user: User, items: list[WardrobeItem]) -> None:
    pieces = {item.name: item for item in items}
    _save_looks(user, pieces, DRESS, WEEKEND)
    office = _save_looks(user, pieces, OFFICE)[0]
    _plan_trip(user)
    _add_advice(user)
    _add_community(user, office, pieces)
    SkippedPurchase.objects.create(user=user, name="Another striped T-shirt", price=25)


def _save_looks(user: User, pieces: dict[str, WardrobeItem], *looks: Look) -> list[Outfit]:
    return Outfit.objects.bulk_create(
        Outfit(
            user=user, outfit_id=uuid.uuid4(), name=look.name, score=look.score, verdict=look.verdict,
            visual_notes=look.notes,
            items=[
                {
                    "wardrobe_item_id": str(piece.pk), "name": piece.name, "image_url": piece.image_url,
                    "category": piece.category, "color_hex": piece.primary_color,
                    "formality_level": piece.formality_level,
                }
                for piece in (pieces[name] for name in look.pieces)
            ],
        )
        for look in looks
    )


def _plan_trip(user: User) -> None:
    start = timezone.localdate() + timedelta(days=14)
    trip = Trip.objects.create(
        user=user, name="Long weekend in Lisbon", destination="Lisbon, Portugal",
        start_date=start, end_date=start + timedelta(days=3),
    )
    TripEvent.objects.bulk_create([
        TripEvent(trip=trip, name="Walk around Alfama", date=start, formality_required=1,
                  location="Alfama", notes="Lots of hills, so flat shoes."),
        TripEvent(trip=trip, name="Museum and lunch", date=start + timedelta(days=1), formality_required=2,
                  location="Belém"),
        TripEvent(trip=trip, name="Birthday dinner", date=start + timedelta(days=2), formality_required=4,
                  location="Chiado", notes="The one evening to dress up."),
    ])
    create_packing_list(trip)


def _add_advice(user: User) -> None:
    saved = ShoppingSuggestion.objects.bulk_create(
        ShoppingSuggestion(user=user, occasion_description=ADVICE_OCCASION, item_description=item,
                           priority=priority, reason=reason)
        for item, priority, reason in ADVICE
    )
    WishlistItem.objects.create(
        user=user, suggestion_id=saved[0].pk, occasion_description=ADVICE_OCCASION,
        item_description=saved[0].item_description, reason=saved[0].reason, priority=saved[0].priority,
    )


def _add_community(user: User, office: Outfit, pieces: dict[str, WardrobeItem]) -> None:
    """Two sample people. They are demo accounts too, so no real member ever sees them."""
    tag = uuid.uuid4().hex[:6]
    friend, stranger = User.objects.bulk_create(
        User(username=f"sample_{name}_{tag}", email=f"sample_{name}_{tag}@demo.invalid", is_demo=True, password="!")
        for name in ("amara", "lena")
    )
    Friendship.objects.bulk_create([
        Friendship(requester=user, addressee=friend, status=Friendship.Status.ACCEPTED, accepted_at=timezone.now()),
        # Left open, so there's a request to answer. Accepting it adds this person's post to the feed.
        Friendship(requester=stranger, addressee=user),
    ])

    def post(author: User, outfit: Outfit, caption: str) -> OutfitShare:
        return OutfitShare.objects.create(
            user=author, outfit_id=outfit.outfit_id, caption=caption, visibility=OutfitShare.Visibility.FRIENDS
        )

    stripes = _save_looks(friend, pieces, STRIPES)[0]
    skirt = _save_looks(stranger, pieces, SKIRT)[0]
    post(stranger, skirt, "First time wearing this skirt since I bought it. Charis kept nagging me.")
    mine = post(user, office, "Back to the office on Monday. Too plain?")
    theirs = post(friend, stripes, "Four things I already had. Nothing new this month.")
    Comment.objects.bulk_create([
        Comment(share=mine, user=friend, text="Not plain, clean. Roll the sleeves up."),
        Comment(share=theirs, user=user, text="The jacket makes it."),
    ])
    Vote.objects.create(share=mine, user=friend, value=Vote.Value.UP)
