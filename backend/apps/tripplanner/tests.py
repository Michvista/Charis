from datetime import date

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.wardrobe.models import WardrobeItem

from .models import Trip, TripEvent
from .services import create_packing_list


class PackingListTests(TestCase):
    def test_a_dress_is_not_packed_with_a_top_and_bottom_for_the_same_event(self):
        user = get_user_model().objects.create_user(username="traveller", email="t@example.com", password="pw")
        for category in ("dress", "top", "bottom", "shoes"):
            WardrobeItem.objects.create(user=user, name=category, category=category, formality_level=4)
        day = date(2027, 6, 1)
        trip = Trip.objects.create(user=user, name="Trip", destination="Accra", start_date=day, end_date=day)
        TripEvent.objects.create(trip=trip, name="Dinner", date=day, formality_required=4)

        packed = create_packing_list(trip).items.values_list("wardrobe_item__category", flat=True)
        self.assertEqual(sorted(packed), ["dress", "shoes"])
