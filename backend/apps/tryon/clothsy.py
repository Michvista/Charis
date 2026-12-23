"""Small client for the Clothsy AI try-on API.

Docs: https://clothsyai.fabricvton.com/docs/api

One call places one garment on one person. Everything about dressing somebody in
a whole outfit lives in ``services.py``; this module only speaks HTTP.
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass

import requests
from django.conf import settings

logger = logging.getLogger("tryon")

# Retrying these is safe because every start carries an Idempotency-Key.
RETRYABLE_STATUSES = frozenset({429, 500, 502, 503})
MAX_ATTEMPTS = 3
# Waiting longer than this inside a web request would tie up a worker thread, so
# we hand the wait back to the caller, who simply polls again.
MAX_INLINE_WAIT_SECONDS = 4


class ClothsyError(Exception):
    def __init__(self, message: str, code: str = "UNAVAILABLE", retry_after: int | None = None):
        super().__init__(message)
        self.code = code
        self.retry_after = retry_after

    @property
    def is_transient(self) -> bool:
        return self.code in {"RATE_LIMITED", "INTERNAL_ERROR", "START_FAILED", "UNAVAILABLE"}

    @property
    def is_garment_problem(self) -> bool:
        """The rest of the outfit can still be rendered without this piece."""
        return self.code in {
            "GARMENT_REJECTED",
            "IMAGE_REJECTED",
            "IMAGE_DOWNLOAD_FAILED",
            "INVALID_IMAGE_URL",
            "UNSUPPORTED_IMAGE",
            "IMAGE_TOO_LARGE",
        }


@dataclass(frozen=True)
class TryOnStatus:
    id: str
    status: str  # pending | success | failed
    result_url: str = ""
    message: str = ""


class ClothsyClient:
    def __init__(self, api_key: str | None = None, base_url: str | None = None):
        self.api_key = settings.CLOTHSY_API_KEY if api_key is None else api_key
        self.base_url = (base_url or settings.CLOTHSY_API_URL).rstrip("/")

    def upload_image(self, content: bytes, filename: str = "photo.jpg") -> str:
        body = self._request(
            "POST", "/images", files={"file": (filename, content, "image/jpeg")}, timeout=30
        )
        return self._field(body, "id")

    def start_tryon(
        self,
        *,
        person_image_id: str,
        garment_image_url: str,
        title: str,
        idempotency_key: str,
        consent: bool,
    ) -> str:
        body = self._request(
            "POST",
            "/tryons",
            json={
                "personImageId": person_image_id,
                "garmentImageUrl": garment_image_url,
                "title": title[:120],
                "consent": consent,
            },
            headers={"Idempotency-Key": idempotency_key},
            timeout=30,
        )
        return self._field(body, "id")

    def get_tryon(self, tryon_id: str) -> TryOnStatus:
        body = self._request("GET", f"/tryons/{tryon_id}", timeout=15)
        return TryOnStatus(
            id=str(body.get("id") or tryon_id),
            status=self._field(body, "status"),
            result_url=body.get("resultUrl") or "",
            message=body.get("message") or "",
        )

    def credits(self) -> int:
        return int(self._request("GET", "/account", timeout=10).get("credits") or 0)

    @staticmethod
    def _field(body: dict, name: str) -> str:
        value = body.get(name)
        if not value:
            raise ClothsyError(f"Try-on service response had no '{name}'.")
        return str(value)

    def _request(self, method: str, path: str, *, headers=None, timeout: int = 20, **kwargs) -> dict:
        if not self.api_key:
            raise ClothsyError("Virtual try-on is not configured on this server.", "NOT_CONFIGURED")

        last_error: ClothsyError | None = None
        for attempt in range(MAX_ATTEMPTS):
            try:
                response = requests.request(
                    method,
                    f"{self.base_url}{path}",
                    headers={"Authorization": f"Bearer {self.api_key}", **(headers or {})},
                    timeout=timeout,
                    **kwargs,
                )
            except requests.RequestException as exc:
                logger.warning("[tryon] %s %s failed: %s", method, path, type(exc).__name__)
                last_error = ClothsyError("The try-on service could not be reached.")
                wait = 2**attempt
            else:
                body = self._json(response)
                if response.ok:
                    return body

                retry_after = self._retry_after(response)
                last_error = ClothsyError(
                    str(body.get("error") or "The try-on service returned an error."),
                    str(body.get("code") or "UNAVAILABLE"),
                    retry_after,
                )
                logger.warning(
                    "[tryon] %s %s -> %s %s", method, path, response.status_code, last_error.code
                )
                if response.status_code not in RETRYABLE_STATUSES:
                    raise last_error
                wait = retry_after or 2**attempt

            if attempt == MAX_ATTEMPTS - 1 or wait > MAX_INLINE_WAIT_SECONDS:
                break
            time.sleep(wait)

        raise last_error  # type: ignore[misc]

    @staticmethod
    def _json(response) -> dict:
        try:
            body = response.json()
        except ValueError:
            return {}
        return body if isinstance(body, dict) else {}

    @staticmethod
    def _retry_after(response) -> int | None:
        try:
            return max(1, int(response.headers.get("Retry-After", "")))
        except ValueError:
            return None
