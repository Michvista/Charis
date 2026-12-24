"""A ready-made wardrobe, so people can try Charis without signing up first.

Every visitor gets a private account of their own that is wiped a day later. The
garment photos come from the CC0 clothing dataset by Alexey Grigorev:
https://github.com/alexeygrigorev/clothing-dataset
"""

from __future__ import annotations

import logging
import uuid
from collections import Counter
from datetime import timedelta
from typing import NamedTuple

from django.db import transaction
from django.utils import timezone

from apps.tryon.models import TryOn
from apps.tryon.services import delete_look
from apps.wardrobe.models import Season, WardrobeItem, WearLog

from .demo_story import fill_story
from .models import User

logger = logging.getLogger("accounts")

DEMO_LIFETIME = timedelta(hours=24)
OWNED_FOR = timedelta(days=120)  # long enough for "how often do you wear these?"
CLEANUP_BATCH = 60  # each demo is three accounts: the visitor and two sample people


class Sample(NamedTuple):
    name: str
    category: str
    color: str
    fabric: str
    formality: int
    seasons: str
    price: int
    wears: int
    image_url: str


WARDROBE = (
    Sample("White cotton shirt", "top", "#e4e0e4", "Cotton", 3, "spring summer fall winter", 45, 14,
           "https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109667/charis/wardrobe/ju8fmbksll71jkdo2rjp.jpg"),
    Sample("Denim shirt", "top", "#4a70a0", "Denim", 2, "spring fall", 40, 9,
           "https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109664/charis/wardrobe/qr16pse1skmztifkd8bs.jpg"),
    Sample("Grey T-shirt", "top", "#77736c", "Cotton", 1, "spring summer", 15, 21,
           "https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109664/charis/wardrobe/mz66hvjsjgpe1v95kr59.jpg"),
    Sample("Striped T-shirt", "top", "#252a44", "Cotton", 2, "spring summer", 20, 12,
           "https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109667/charis/wardrobe/tk1lwk2x73glyzjrbvbi.jpg"),
    Sample("Cream cable jumper", "top", "#c9b8a8", "Wool blend", 3, "fall winter", 60, 8,
           "https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109663/charis/wardrobe/jzqmolg93xvfkazrq2qo.jpg"),
    Sample("Dark straight jeans", "bottom", "#1f2430", "Denim", 2, "spring fall winter", 70, 24,
           "https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109663/charis/wardrobe/ptvubrt7ovrcnejse0vq.jpg"),
    Sample("Navy slim jeans", "bottom", "#1a2236", "Denim", 2, "spring fall winter", 55, 11,
           "https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109666/charis/wardrobe/okb1ixig7ibunfq6e8wb.jpg"),
    Sample("Black wide-leg trousers", "bottom", "#17151a", "Jersey", 4, "spring summer fall winter", 50, 6,
           "https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109667/charis/wardrobe/qpcoovyd2wgy02nqxhgo.jpg"),
    Sample("Navy pleated skirt", "bottom", "#2b2d42", "Neoprene", 4, "spring summer fall", 48, 0,
           "https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109665/charis/wardrobe/jnawtrxzwgmpcty6lqaz.jpg"),
    Sample("Black sleeveless dress", "dress", "#16181a", "Crepe", 4, "spring summer fall winter", 85, 3,
           "https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109663/charis/wardrobe/hv5scptekpgr7qqrqy6k.jpg"),
    Sample("Olive puff-sleeve dress", "dress", "#4a5a25", "Linen blend", 3, "spring summer", 90, 0,
           "https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109665/charis/wardrobe/ucm2etmq16cccxo3okxo.jpg"),
    Sample("Black biker jacket", "outerwear", "#1c1d22", "Faux leather", 2, "spring fall", 110, 15,
           "https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109663/charis/wardrobe/mvysul4cbqfa6z4f3nif.jpg"),
    Sample("Cream collarless coat", "outerwear", "#e3dbd3", "Wool blend", 4, "fall winter", 160, 4,
           "https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109662/charis/wardrobe/hm2eep7joqu8j12yrz3m.jpg"),
    Sample("Black lace-up shoes", "shoes", "#221f1f", "Leather", 4, "spring fall winter", 95, 10,
           "https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109666/charis/wardrobe/f5jhpmutczdcap7jp28p.jpg"),
    Sample("Black leather mules", "shoes", "#17181c", "Leather", 3, "spring summer", 80, 7,
           "https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109665/charis/wardrobe/iiobhe9opdoqoit2vgkk.jpg"),
    Sample("Blush trainers", "shoes", "#a67c74", "Mesh", 1, "spring summer fall", 75, 19,
           "https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109667/charis/wardrobe/ggnyl8ejwtda9ymqgcht.jpg"),
)


def create_demo_user() -> User:
    remove_expired_demos()
    handle = f"demo_{uuid.uuid4().hex[:12]}"
    with transaction.atomic():
        user = User(
            username=handle, email=f"{handle}@demo.invalid", is_demo=True,
            bio="Trying to wear what I already own before buying anything new.",
        )
        user.set_unusable_password()
        user.save()
        fill_story(user, _fill_wardrobe(user))
    return user


def _fill_wardrobe(user: User) -> list[WardrobeItem]:
    now = timezone.now()
    seasons = {name: Season.objects.get_or_create(name=name)[0] for name, _ in Season.SEASON_CHOICES}
    items = WardrobeItem.objects.bulk_create(
        WardrobeItem(
            user=user, name=s.name, category=s.category, primary_color=s.color, fabric=s.fabric,
            formality_level=s.formality, purchase_price=s.price, times_worn=s.wears,
            image_url=s.image_url, tagging_status="done",
            purchase_date=(now - OWNED_FOR).date(),
        )
        for s in WARDROBE
    )
    WardrobeItem.objects.filter(user=user).update(created_at=now - OWNED_FOR)
    WardrobeItem.seasons.through.objects.bulk_create(
        WardrobeItem.seasons.through(wardrobeitem_id=item.pk, season_id=seasons[name].pk)
        for item, sample in zip(items, WARDROBE)
        for name in sample.seasons.split()
    )
    # Spread wears over the time owned, starting on a different day for each piece.
    days = OWNED_FOR.days
    WearLog.objects.bulk_create(
        WearLog(
            wardrobe_item=item,
            worn_date=(now - timedelta(days=1 + (position * 5 + n * days // item.times_worn) % (days - 1))).date(),
        )
        for position, item in enumerate(items)
        for n in range(item.times_worn)
    )
    return items


def remove_expired_demos() -> None:
    """Wipe old demo accounts, including any saved try-on pictures."""
    expired = User.objects.filter(is_demo=True, created_at__lt=timezone.now() - DEMO_LIFETIME)
    for user in expired.order_by("created_at")[:CLEANUP_BATCH]:
        try:
            for look in TryOn.objects.filter(user=user).exclude(saved_image_id=""):
                delete_look(look)
        except Exception as exc:  # the Cloudinary SDK raises many unrelated types
            # Keep the account, so the picture can still be found and deleted next time.
            logger.warning("[demo] could not delete saved looks: %s", exc)
            continue
        user.delete()
