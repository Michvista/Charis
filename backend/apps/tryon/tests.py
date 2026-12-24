import io
from datetime import date, timedelta
from types import SimpleNamespace
from unittest.mock import Mock, patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APITestCase

from apps.wardrobe.models import WardrobeItem

from . import decision, services
from .clothsy import ClothsyClient, ClothsyError, TryOnStatus
from .images import InvalidImage, garment_image_url, normalize_photo
from .models import PersonPhoto, TryOn, TryOnLayer


def jpeg(size=(40, 60), exif=None) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, "red").save(buffer, "JPEG", **({"exif": exif} if exif else {}))
    return buffer.getvalue()


class FakeClothsy:
    """Finishes every try-on on the first poll unless told otherwise."""

    def __init__(self, reject=(), fail=(), error=None):
        self.reject, self.fail, self.error = set(reject), set(fail), error
        self.started, self.uploads = [], 0

    def upload_image(self, content, filename="photo.jpg"):
        self.uploads += 1
        return f"img_{self.uploads}"

    def start_tryon(self, **kwargs):
        if self.error:
            raise self.error
        if kwargs["title"] in self.reject:
            raise ClothsyError("no", "GARMENT_REJECTED")
        self.started.append(kwargs)
        return kwargs["title"]

    def get_tryon(self, tryon_id):
        if tryon_id in self.fail:
            return TryOnStatus(tryon_id, "failed", message="Could not render")
        return TryOnStatus(tryon_id, "success", f"https://results.example.com/{tryon_id}.jpg")


class TryOnTestCase(APITestCase):
    def setUp(self):
        cache.clear()
        User = get_user_model()
        self.user = User.objects.create_user(username="a", email="a@example.com", password="pw")
        self.other = User.objects.create_user(username="b", email="b@example.com", password="pw")
        self.client.force_authenticate(self.user)
        now = timezone.now()
        self.photo = PersonPhoto.objects.create(
            user=self.user, image_ref="img_person", digest="d" * 64,
            consented_at=now, expires_at=now + timedelta(hours=24),
        )
        download = patch.object(services, "_download", return_value=jpeg())
        download.start()
        self.addCleanup(download.stop)

    def item(self, name, category, user=None, color="#111111", **extra):
        return WardrobeItem.objects.create(
            user=user or self.user, name=name, category=category, primary_color=color,
            formality_level=3, image_url=f"https://res.cloudinary.com/x/image/upload/v1/{name}.webp",
            **extra,
        )

    def look(self, *items):
        return services.create_tryon(
            self.user, self.photo,
            [services.Garment(i.name, i.category, i.image_url, i) for i in items],
        )

    def run_to_end(self, tryon, client):
        for _ in range(12):
            tryon = services.advance(tryon, client)
            if tryon.status != TryOn.Status.RUNNING:
                return tryon
        self.fail("look never finished")


class LayeringTests(TryOnTestCase):
    def test_garments_are_layered_from_the_body_outwards(self):
        fake = FakeClothsy()
        look = self.look(
            self.item("coat", "outerwear"), self.item("shirt", "top"), self.item("jeans", "bottom")
        )
        look = self.run_to_end(look, fake)

        self.assertEqual(look.status, TryOn.Status.SUCCESS)
        self.assertEqual([s["title"] for s in fake.started], ["jeans", "shirt", "coat"])
        # The first layer uses the photo, later ones the previous result.
        self.assertEqual(
            [s["person_image_id"] for s in fake.started], ["img_person", "img_1", "img_2"]
        )
        self.assertEqual(services.final_layer(look).title, "coat")

    def test_swapping_the_outer_layer_reuses_finished_layers(self):
        jeans, shirt = self.item("jeans", "bottom"), self.item("shirt", "top")
        self.run_to_end(self.look(jeans, shirt, self.item("coat", "outerwear")), FakeClothsy())

        fake = FakeClothsy()
        look = self.run_to_end(self.look(jeans, shirt, self.item("blazer", "outerwear")), fake)

        self.assertEqual([s["title"] for s in fake.started], ["blazer"])
        self.assertEqual([layer.from_cache for layer in look.layers.all()], [True, True, False])

    def test_expired_results_are_rendered_again(self):
        jeans = self.item("jeans", "bottom")
        self.run_to_end(self.look(jeans), FakeClothsy())
        TryOnLayer.objects.update(result_expires_at=timezone.now())
        fake = FakeClothsy()
        self.run_to_end(self.look(jeans), fake)
        self.assertEqual(len(fake.started), 1)

    def test_a_rejected_or_failed_piece_does_not_lose_the_rest(self):
        items = [self.item("jeans", "bottom"), self.item("shirt", "top"), self.item("bag", "bag")]
        look = self.run_to_end(self.look(*items), FakeClothsy(reject={"bag"}, fail={"jeans"}))

        self.assertEqual(look.status, TryOn.Status.PARTIAL)
        self.assertEqual(
            [layer.status for layer in look.layers.all()], ["skipped", "success", "skipped"]
        )
        self.assertEqual(services.final_layer(look).title, "shirt")

    def test_look_fails_when_nothing_renders(self):
        look = self.run_to_end(self.look(self.item("bag", "bag")), FakeClothsy(reject={"bag"}))
        self.assertEqual((look.status, look.error_code), ("failed", "NOTHING_RENDERED"))
        self.assertTrue(look.error_message)

    def test_running_out_of_credits_stops_the_look(self):
        fake = FakeClothsy(error=ClothsyError("x", "INSUFFICIENT_CREDITS"))
        look = self.run_to_end(self.look(self.item("jeans", "bottom")), fake)
        self.assertEqual((look.status, look.error_code), ("failed", "INSUFFICIENT_CREDITS"))

    def test_a_transient_error_retries_with_the_same_idempotency_key(self):
        look = self.look(self.item("jeans", "bottom"))
        layer_key = str(look.layers.get().idempotency_key)
        look = services.advance(look, FakeClothsy(error=ClothsyError("x", "UNAVAILABLE")))
        self.assertEqual(look.status, TryOn.Status.RUNNING)
        self.assertIsNone(look.lease_until)

        fake = FakeClothsy()
        self.run_to_end(look, fake)
        self.assertEqual(fake.started[0]["idempotency_key"], layer_key)

    def test_overlapping_polls_do_not_start_a_layer_twice(self):
        look = self.look(self.item("jeans", "bottom"))
        TryOn.objects.filter(pk=look.pk).update(lease_until=timezone.now() + timedelta(seconds=60))
        fake = FakeClothsy()
        services.advance(look, fake)
        self.assertEqual(fake.started, [])

    def test_a_stuck_layer_times_out(self):
        fake = FakeClothsy()
        fake.get_tryon = lambda tryon_id: TryOnStatus(tryon_id, "pending")
        look = services.advance(self.look(self.item("jeans", "bottom")), fake)
        TryOnLayer.objects.update(started_at=timezone.now() - timedelta(minutes=6))
        self.assertEqual(services.advance(look, fake).status, TryOn.Status.FAILED)

    def test_impossible_outfits_are_refused(self):
        for categories in (["top", "top"], ["dress", "top"], []):
            items = [self.item(f"{c}{n}", c) for n, c in enumerate(categories)]
            with self.subTest(categories), self.assertRaises(services.TryOnRejected):
                self.look(*items)


@override_settings(CLOTHSY_API_KEY="clothsy_live_test")
class ApiTests(TryOnTestCase):
    def test_photo_needs_consent(self):
        with patch.object(ClothsyClient, "upload_image") as upload:
            response = self.client.post(
                "/api/tryon/photos/", {"image": SimpleUploadedFile("me.jpg", jpeg())}
            )
        self.assertEqual((response.status_code, response.data["code"]), (403, "CONSENT_REQUIRED"))
        upload.assert_not_called()

    def test_photo_upload_never_exposes_the_provider_reference(self):
        with patch.object(ClothsyClient, "upload_image", return_value="img_new"):
            response = self.client.post(
                "/api/tryon/photos/",
                {"image": SimpleUploadedFile("me.jpg", jpeg()), "consent": "true"},
            )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(set(response.data), {"id", "expires_at"})

    def test_non_image_upload_is_rejected(self):
        response = self.client.post(
            "/api/tryon/photos/",
            {"image": SimpleUploadedFile("me.jpg", b"not an image"), "consent": "true"},
        )
        self.assertEqual((response.status_code, response.data["code"]), (400, "INVALID_IMAGE"))

    def test_create_and_poll(self):
        jeans = self.item("jeans", "bottom")
        fake = FakeClothsy()
        with patch("apps.tryon.services.ClothsyClient", return_value=fake):
            created = self.client.post(
                "/api/tryon/looks/",
                {"photo_id": str(self.photo.id), "item_ids": [str(jeans.id)]}, format="json",
            )
            self.assertEqual((created.status_code, created.data["status"]), (201, "running"))
            polled = self.client.get(f"/api/tryon/looks/{created.data['id']}/")
        self.assertEqual(polled.data["status"], "success")
        self.assertTrue(polled.data["image_url"].endswith("jeans.jpg"))
        self.assertEqual(polled.data["ai_label"], "AI-generated try-on")

    def test_other_peoples_things_are_off_limits(self):
        theirs = self.item("theirs", "top", user=self.other)
        response = self.client.post(
            "/api/tryon/looks/",
            {"photo_id": str(self.photo.id), "item_ids": [str(theirs.id)]}, format="json",
        )
        self.assertEqual(response.data["code"], "ITEM_NOT_FOUND")

        look = self.look(self.item("jeans", "bottom"))
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(f"/api/tryon/looks/{look.id}/").status_code, 404)
        mine = self.item("mine", "top", user=self.other)
        response = self.client.post(
            "/api/tryon/looks/",
            {"photo_id": str(self.photo.id), "item_ids": [str(mine.id)]}, format="json",
        )
        self.assertEqual(response.status_code, 404)

    def test_save_then_delete_removes_the_stored_image(self):
        look = self.run_to_end(self.look(self.item("jeans", "bottom")), FakeClothsy())
        self.assertEqual(self.client.get("/api/tryon/looks/").data, [])
        with patch("apps.tryon.services.cloudinary.uploader") as uploader:
            uploader.upload.return_value = {
                "secure_url": "https://res.cloudinary.com/x/look.jpg", "public_id": "look",
            }
            saved = self.client.post(f"/api/tryon/looks/{look.id}/save/")
            self.assertTrue(saved.data["is_saved"])
            self.assertEqual(len(self.client.get("/api/tryon/looks/").data), 1)
            self.assertEqual(self.client.delete(f"/api/tryon/looks/{look.id}/").status_code, 204)
            uploader.destroy.assert_called_once_with("look", invalidate=True)

    def test_purchase_check(self):
        self.item("jeans", "bottom")
        self.item("sneakers", "shoes")
        response = self.client.post(
            "/api/tryon/purchase-check/",
            {"name": "Tee", "category": "top", "color": "#ffffff", "formality_level": 3, "price": "40"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual((response.data["outfits_unlocked"], response.data["wardrobe_size"]), (1, 2))
        self.assertIsNone(response.data["cost_per_wear"])


def reply(status, body, headers=None):
    return Mock(status_code=status, ok=status < 400, headers=headers or {}, json=lambda: body)


@patch("apps.tryon.clothsy.time.sleep")
@patch("apps.tryon.clothsy.requests.request")
class ClientTests(SimpleTestCase):
    def setUp(self):
        self.api = ClothsyClient("key", "https://api.example.com/v1")

    def start(self):
        return self.api.start_tryon(
            person_image_id="img_1", garment_image_url="https://x/y.jpg", title="Tee",
            idempotency_key="12345678", consent=True,
        )

    def test_request_matches_the_documented_contract(self, request, _sleep):
        request.return_value = reply(202, {"id": "t1", "status": "pending"})
        self.assertEqual(self.start(), "t1")
        args, kwargs = request.call_args
        self.assertEqual(args, ("POST", "https://api.example.com/v1/tryons"))
        self.assertEqual(
            kwargs["headers"], {"Authorization": "Bearer key", "Idempotency-Key": "12345678"}
        )
        self.assertEqual(
            kwargs["json"],
            {"personImageId": "img_1", "garmentImageUrl": "https://x/y.jpg", "title": "Tee", "consent": True},
        )

    def test_retries_server_errors_with_the_same_key(self, request, _sleep):
        request.side_effect = [
            reply(502, {"error": "x", "code": "START_FAILED"}), reply(202, {"id": "t1"}),
        ]
        self.assertEqual(self.start(), "t1")
        keys = {call.kwargs["headers"]["Idempotency-Key"] for call in request.call_args_list}
        self.assertEqual((request.call_count, keys), (2, {"12345678"}))

    def test_client_errors_are_not_retried(self, request, _sleep):
        request.return_value = reply(402, {"error": "x", "code": "INSUFFICIENT_CREDITS"})
        with self.assertRaises(ClothsyError) as caught:
            self.start()
        self.assertEqual((request.call_count, caught.exception.code), (1, "INSUFFICIENT_CREDITS"))

    def test_a_long_rate_limit_is_not_waited_out(self, request, sleep):
        request.return_value = reply(429, {"code": "RATE_LIMITED"}, {"Retry-After": "40"})
        with self.assertRaises(ClothsyError) as caught:
            self.start()
        self.assertTrue(caught.exception.is_transient)
        sleep.assert_not_called()


class ImageTests(SimpleTestCase):
    def test_photo_is_resized_rotated_and_stripped(self):
        exif = Image.Exif()
        exif[0x0112] = 6  # stored sideways
        exif[0x010F] = "PhoneMaker"
        with Image.open(io.BytesIO(normalize_photo(jpeg((3000, 1500), exif)))) as result:
            self.assertEqual(result.size, (800, 1600))
            self.assertFalse(result.getexif())

    def test_garment_urls(self):
        self.assertEqual(
            garment_image_url("https://res.cloudinary.com/x/image/upload/v1/a.webp"),
            "https://res.cloudinary.com/x/image/upload/c_limit,h_1600,w_1600,q_85,f_jpg/v1/a.webp",
        )
        with self.assertRaises(InvalidImage):
            garment_image_url("http://shop.example.com/a.jpg")


def piece(category, color="#111111", formality=3, name="x"):
    return decision.Piece(category, color, formality, name)


class DecisionTests(SimpleTestCase):
    closet = [
        piece("bottom", "#111111", name="black jeans"),
        piece("bottom", "#eeeeee", name="white jeans"),
        piece("shoes", "#ffffff", name="sneakers"),
        piece("shoes", "#111111", name="boots"),
    ]

    def test_new_useful_piece_is_a_buy(self):
        result = decision.decide(piece("top", "#c0282d"), self.closet, 60, 20)
        self.assertEqual((result["verdict"], result["outfits_unlocked"]), ("buy", 4))
        self.assertEqual(result["cost_per_wear"], 3.0)

    def test_near_duplicates_are_called_out(self):
        closet = self.closet + [piece("top", "#c22a2f", name="red tee")]
        result = decision.decide(piece("top", "#c0282d"), closet, 60, None)
        self.assertEqual(result["verdict"], "think")
        self.assertIn("red tee", result["reasons"][0]["text"])
        closet.append(piece("top", "#bf272c"))
        self.assertEqual(decision.decide(piece("top", "#c0282d"), closet, 60, None)["verdict"], "skip")

    def test_piece_that_goes_with_nothing_is_a_skip(self):
        result = decision.decide(piece("top", formality=5), self.closet, None, None)
        self.assertEqual((result["verdict"], result["outfits_unlocked"]), ("skip", 0))

    def test_no_history_means_no_invented_cost_per_wear(self):
        result = decision.decide(piece("top"), self.closet, 60, None)
        self.assertIsNone(result["cost_per_wear"])
        self.assertNotIn("per wear", " ".join(r["text"] for r in result["reasons"]))

    def test_unknown_colours_are_never_duplicates(self):
        self.assertEqual(decision.find_similar(piece("top", "TBD"), [piece("top", "TBD")]), [])

    def test_yearly_wears(self):
        made = SimpleNamespace(
            id=1, category="top", created_at=timezone.now() - timedelta(days=73)
        )
        self.assertEqual(
            decision.wears_per_year("top", [made], {1: 4}, timezone.now().date()), 20
        )
        made.created_at = timezone.now()
        self.assertIsNone(decision.wears_per_year("top", [made], {1: 4}, date.today()))


class DemoAllowanceTests(TryOnTestCase):
    def setUp(self):
        super().setUp()
        self.user.is_demo = True
        self.user.save()

    @override_settings(DEMO_RENDERS_EACH=1)
    def test_each_demo_account_has_a_limit(self):
        fake = FakeClothsy()
        jeans = self.item("jeans", "bottom")
        look = self.run_to_end(self.look(jeans, self.item("shirt", "top")), fake)
        self.assertEqual(len(fake.started), 1)
        self.assertEqual((look.status, look.error_code), (TryOn.Status.PARTIAL, "DEMO_LIMIT"))
        # Looks already rendered are free, so they still work.
        again = self.run_to_end(self.look(jeans), fake)
        self.assertEqual(again.status, TryOn.Status.SUCCESS)

    @override_settings(DEMO_RENDERS_PER_DAY=2)
    def test_all_demo_accounts_share_a_daily_limit(self):
        get_user_model().objects.filter(pk=self.other.pk).update(is_demo=True, tryon_renders=2)
        look = self.run_to_end(self.look(self.item("jeans", "bottom")), FakeClothsy())
        self.assertEqual(look.error_code, "DEMO_BUSY")

    @override_settings(DEMO_RENDERS_EACH=0, DEMO_RENDERS_PER_DAY=0)
    def test_members_are_not_limited(self):
        get_user_model().objects.filter(pk=self.user.pk).update(is_demo=False)
        self.user.refresh_from_db()
        look = self.run_to_end(self.look(self.item("jeans", "bottom")), FakeClothsy())
        self.assertEqual(look.status, TryOn.Status.SUCCESS)


class SkippedPurchaseTests(TryOnTestCase):
    def test_totals_only_what_this_user_skipped(self):
        for body in ({"name": "Jeans", "price": "89.50"}, {"name": "Hat"}):
            self.assertEqual(self.client.post("/api/tryon/skipped/", body, format="json").status_code, 201)
        summary = self.client.get("/api/tryon/skipped/").data
        self.assertEqual((summary["count"], summary["total"]), (2, "89.50"))

        jeans = next(i for i in summary["items"] if i["name"] == "Jeans")
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get("/api/tryon/skipped/").data["count"], 0)
        self.assertEqual(self.client.delete(f"/api/tryon/skipped/{jeans['id']}/").status_code, 404)

    def test_negative_prices_are_refused(self):
        body = {"name": "Jeans", "price": "-5"}
        self.assertEqual(self.client.post("/api/tryon/skipped/", body, format="json").status_code, 400)
