import uuid

from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from .models import Outfit


class LookbookLinkTests(APITestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            username="own", email="own@example.com", password="pw"
        )
        self.outfit = Outfit.objects.create(user=self.user, outfit_id=uuid.uuid4(), name="Gallery")
        self.url = f"/api/lookbook/{self.outfit.outfit_id}/"

    def test_link_only_works_after_the_owner_shares(self):
        self.assertEqual(self.client.get(self.url).status_code, 404)

        self.client.force_authenticate(self.user)
        self.client.post(f"/api/outfits/{self.outfit.id}/share/")
        self.client.force_authenticate(None)

        response = self.client.get(self.url)
        self.assertEqual((response.status_code, response.data["name"]), (200, "Gallery"))
        self.assertNotIn("own@example.com", response.content.decode())

    def test_only_the_owner_can_share(self):
        other = get_user_model().objects.create_user(username="x", email="x@example.com", password="pw")
        self.client.force_authenticate(other)
        self.assertEqual(self.client.post(f"/api/outfits/{self.outfit.id}/share/").status_code, 404)
