from django.db import transaction

from apps.wardrobe.models import WardrobeItem

from .algorithms import greedy_packing_list
from .models import PackingList, PackingListItem, Trip


@transaction.atomic
def create_packing_list(trip: Trip) -> PackingList:
    """Pick what to pack for a trip from its owner's wardrobe, and save the list."""
    selections = greedy_packing_list(
        list(WardrobeItem.objects.filter(user=trip.user_id).prefetch_related("seasons")),
        list(trip.trip_events.all()),
        trip=trip,
    )
    packing_list = PackingList.objects.create(trip=trip)
    PackingListItem.objects.bulk_create(
        PackingListItem(packing_list=packing_list, **selection) for selection in selections
    )
    return packing_list
