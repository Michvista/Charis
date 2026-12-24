import uuid
from django.core.cache import cache
from django.utils import timezone
from apps.accounts import demo
from apps.social.models import Friendship, OutfitShare
from apps.wardrobe.models import WardrobeItem
from typing import cast

from typing import Any, cast

from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase, APIClient
from rest_framework_simplejwt.tokens import RefreshToken
from apps.accounts.models import User


class JWTAuthTests(APITestCase):

    def setUp(self):
        self.register_url = reverse('register')
        self.login_url = reverse('login')
        self.refresh_url = reverse('token_refresh')
        self.logout_url = reverse('logout')
        self.profile_url = reverse('user_profile')

        self.user_data = {
            "username": "fashionista",
            "email": "style@charis.com",
            "password": "SecurePassword123!",
            "password_confirm": "SecurePassword123!",
            "bio": "Capsule wardrobe enthusiast."
        }
        self.client: APIClient = APIClient()

        self.user = User.objects.create_user(
            username="existinguser",
            email="existing@charis.com",
            password="Password123!"
        )

    def test_register_returns_jwt_tokens(self):
        response = cast(Any, self.client.post(self.register_url, self.user_data, format='json'))
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        response_data = response.json()
        self.assertIn('tokens', response_data)
        self.assertIn('access', response_data['tokens'])
        self.assertIn('refresh', response_data['tokens'])

    def test_login_returns_jwt_tokens_and_user(self):
        login_payload = {
            "email": "existing@charis.com",
            "password": "Password123!"
        }
        response = cast(Any, self.client.post(self.login_url, login_payload, format='json'))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        response_data = response.json()
        self.assertIn('access', response_data)
        self.assertIn('refresh', response_data)
        self.assertEqual(response_data['user']['email'], self.user.email)

    def test_token_refresh(self):
        refresh = cast(RefreshToken, RefreshToken.for_user(self.user))
        response = cast(Any, self.client.post(self.refresh_url, {"refresh": str(refresh)}, format='json'))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        response_data = response.json()
        self.assertIn('access', response_data)

    def test_logout_blacklists_refresh_token(self):
        refresh = cast(RefreshToken, RefreshToken.for_user(self.user))
        access = str(refresh.access_token)

        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {access}')
        
        # Logout call
        logout_response = cast(Any, self.client.post(self.logout_url, {"refresh": str(refresh)}, format='json'))
        self.assertEqual(logout_response.status_code, status.HTTP_200_OK)

        # Try to use the blacklisted refresh token again
        refresh_again_response = cast(Any, self.client.post(self.refresh_url, {"refresh": str(refresh)}, format='json'))
        self.assertEqual(refresh_again_response.status_code, status.HTTP_401_UNAUTHORIZED)

class DemoTests(APITestCase):
    def setUp(self):
        cache.clear()

    def open_demo(self):
        response = self.client.post("/api/auth/demo/")
        self.assertEqual(response.status_code, 201)
        return response.data

    def test_opens_a_filled_private_wardrobe(self):
        first, second = self.open_demo(), self.open_demo()
        self.assertNotEqual(first["user"]["id"], second["user"]["id"])
        self.assertTrue(first["user"]["is_demo"])

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {first['tokens']['access']}")
        items = self.client.get("/api/wardrobe/items/?page_size=50").data
        self.assertEqual(items["count"], len(demo.WARDROBE))
        for item in WardrobeItem.objects.filter(user_id=first["user"]["id"]):
            self.assertEqual(item.times_worn, item.wear_logs.count())

    def test_third_pair_of_dark_jeans_is_a_skip(self):
        tokens = self.open_demo()["tokens"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")
        check = self.client.post("/api/tryon/purchase-check/", {
            "name": "Dark wash jeans", "category": "bottom", "color": "#212a36",
            "formality_level": 2, "price": "89.00",
        }, format="json").data
        self.assertEqual(check["verdict"], "skip")
        self.assertEqual(len(check["similar_items"]), 2)

    def test_only_old_demo_accounts_are_wiped(self):
        old = demo.create_demo_user()
        fresh = demo.create_demo_user()
        member = User.objects.create_user(username="demo_real", email="real@example.com", password="pw")
        past = timezone.now() - demo.DEMO_LIFETIME * 2
        User.objects.filter(pk__in=[old.pk, member.pk]).update(created_at=past)
        demo.remove_expired_demos()
        left = set(User.objects.values_list("pk", flat=True))
        self.assertNotIn(old.pk, left)
        self.assertLessEqual({fresh.pk, member.pk}, left)

    def test_sample_people_are_wiped_too(self):
        demo.create_demo_user()
        User.objects.update(created_at=timezone.now() - demo.DEMO_LIFETIME * 2)
        demo.remove_expired_demos()
        self.assertFalse(User.objects.exists())

    def test_every_page_has_something_on_it(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.open_demo()['tokens']['access']}")

        def rows(path):
            data = self.client.get(path).data
            return data["results"] if isinstance(data, dict) and "results" in data else data

        self.assertEqual(len(rows("/api/outfits/")), 3)
        self.assertEqual(len(rows("/api/styleadvisor/suggestions/latest/")), 3)
        self.assertEqual(len(rows("/api/styleadvisor/wishlist/")), 1)
        self.assertEqual(self.client.get("/api/tryon/skipped/").data["count"], 1)

        trip = rows("/api/tripplanner/trips/")[0]
        packed = trip["packing_lists"][0]["items"]
        for event in trip["trip_events"]:
            covering = [item for item in packed if str(event["id"]) in item["covers_event_ids"]]
            self.assertGreaterEqual(len(covering), 2, event["name"])

    def test_demo_and_real_people_never_see_each_other(self):
        member = User.objects.create_user(username="real", email="real@example.com", password="pw")
        OutfitShare.objects.create(user=member, outfit_id=uuid.uuid4(), caption="A real post")
        visitor = demo.create_demo_user()
        OutfitShare.objects.create(user=visitor, outfit_id=uuid.uuid4(), caption="A public demo post")

        def feed(user):
            self.client.force_authenticate(user)
            return {post["caption"] for post in self.client.get("/api/social/feed/").data}

        self.assertEqual(feed(member), {"A real post"})
        self.assertNotIn("A real post", feed(visitor))

        # Accepting the open request brings in that person's post.
        self.assertEqual(len(feed(visitor)), 3)
        request = Friendship.objects.get(addressee=visitor)
        self.client.post(f"/api/social/friendships/{request.pk}/accept/")
        self.assertEqual(len(feed(visitor)), 4)

    def test_demo_flag_cannot_be_changed_by_the_user(self):
        user = demo.create_demo_user()
        self.client.force_authenticate(user)
        self.client.patch("/api/auth/profile/", {"is_demo": False}, format="json")
        user.refresh_from_db()
        self.assertTrue(user.is_demo)
