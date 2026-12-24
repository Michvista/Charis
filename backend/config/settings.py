from datetime import timedelta
from pathlib import Path
from urllib.parse import urlparse
import os

import cloudinary
import dj_database_url
from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

# Whitenoise is a production-only static server. Guard the import so local dev
# keeps working even before the container is rebuilt with the new requirements.
try:
    import whitenoise  # noqa: F401
    WHITENOISE_AVAILABLE = True
except ImportError:
    WHITENOISE_AVAILABLE = False

load_dotenv()
cloudinary.config(
    cloud_name=os.getenv('CLOUDINARY_CLOUD_NAME'),
    api_key=os.getenv('CLOUDINARY_API_KEY'),
    api_secret=os.getenv('CLOUDINARY_API_SECRET'),
    secure=True
)

BASE_DIR = Path(__file__).resolve().parent.parent

DEBUG = os.getenv("DEBUG", "True").lower() == "true"

SECRET_KEY = os.getenv("SECRET_KEY", "")
if not SECRET_KEY:
    if not DEBUG:
        raise ImproperlyConfigured("SECRET_KEY must be set when DEBUG is off.")
    SECRET_KEY = "django-insecure-dev-key-change-in-production"
_raw_allowed_hosts = os.getenv("ALLOWED_HOSTS", "localhost,127.0.0.1")
ALLOWED_HOSTS = [host.strip() for host in _raw_allowed_hosts.split(",") if host.strip()]
for internal_host in ("backend", "charis_backend", "styling-service", "charis_styling", "job-worker", "charis_worker"):
    if internal_host not in ALLOWED_HOSTS:
        ALLOWED_HOSTS.append(internal_host)

#   Apps                               

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    
    # Third party
    "rest_framework",
    "rest_framework_simplejwt",
    'rest_framework_simplejwt.token_blacklist',
    "corsheaders",
    "cloudinary",
    
    # Local domain apps
    "common.apps.CommonConfig",
    "apps.accounts",
    "apps.wardrobe",
    "apps.tripplanner",
    "apps.social",
    "apps.analytics",
    "apps.styleadvisor",
    "apps.outfits",
    "apps.tryon",
]

# CRITICAL: Define Custom User Model BEFORE initial migrations
AUTH_USER_MODEL = "accounts.User"

#   Middleware                            ─

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",   # Must be first
    "django.middleware.security.SecurityMiddleware",
]

if WHITENOISE_AVAILABLE:
    MIDDLEWARE.append("whitenoise.middleware.WhiteNoiseMiddleware")

MIDDLEWARE += [
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

#   Database                             
raw_db_url = os.getenv("DATABASE_URL", f"sqlite:///{BASE_DIR / 'db.sqlite3'}")

# Strip 'uselibpqcompat' query parameter before dj_database_url parses it
if "uselibpqcompat" in raw_db_url:
    # Handle cases where it's the only parameter (?uselibpqcompat=true) or chained (&uselibpqcompat=true)
    import re
    raw_db_url = re.sub(r'[?&]uselibpqcompat=[^&]*', '', raw_db_url)
    # If stripping leaves a trailing '?', remove it
    if raw_db_url.endswith('?'):
        raw_db_url = raw_db_url[:-1]

# Hosted Postgres (Neon) needs TLS; the docker-compose Postgres doesn't offer it.
_db_host = urlparse(raw_db_url).hostname or ""
DB_SSL_REQUIRE = (
    not raw_db_url.startswith("sqlite")
    and _db_host not in {"localhost", "127.0.0.1", "postgres"}
)

DATABASES = {
    "default": dj_database_url.config(
        default=raw_db_url,
        conn_max_age=600,
        conn_health_checks=True,
        ssl_require=DB_SSL_REQUIRE,
    )
}

# Extra safeguard: remove it from OPTIONS if it survived parsing
if "OPTIONS" in DATABASES["default"]:
    DATABASES["default"]["OPTIONS"].pop("uselibpqcompat", None)

DJANGO_DB_SCHEMA = os.getenv("DJANGO_DB_SCHEMA", "django")


#   Authentication & DRF                       

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": (
        "rest_framework.permissions.IsAuthenticated",
    ),
    # Only views that set a throttle_scope are limited: the ones that cost money
    # per call, and sign-in.
    "DEFAULT_THROTTLE_CLASSES": ("rest_framework.throttling.ScopedRateThrottle",),
    "DEFAULT_THROTTLE_RATES": {
        "auth": "20/min",
        "demo": "60/hour",
        "advisor": "30/hour",
        "tryon": "30/hour",
        "tryon_upload": "40/hour",
    },
}

# Demo visitors share one small daily allowance of paid try-on renders.
DEMO_RENDERS_EACH = int(os.getenv("DEMO_RENDERS_EACH", "4"))
DEMO_RENDERS_PER_DAY = int(os.getenv("DEMO_RENDERS_PER_DAY", "8"))

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(hours=1),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=7),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "AUTH_HEADER_TYPES": ("Bearer",),
    "SIGNING_KEY": os.getenv("JWT_SECRET", SECRET_KEY),
}

#   CORS                               

# In development allow all origins so Next.js hot-reload ports (3000, 3001, 3002…) all work.
# In production, restrict to actual domain(s).
if DEBUG:
    CORS_ALLOW_ALL_ORIGINS = True
else:
    CORS_ALLOWED_ORIGINS = [
        origin.strip().rstrip("/")
        for origin in os.getenv("CORS_ALLOWED_ORIGINS", "http://localhost:3000").split(",")
        if origin.strip()
    ]

CORS_ALLOW_CREDENTIALS = True
CORS_ALLOW_HEADERS = [
    "accept",
    "accept-encoding",
    "authorization",
    "content-type",
    "dnt",
    "origin",
    "user-agent",
    "x-csrftoken",
    "x-requested-with",
]

#   Redis                              ─

REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379")
STYLING_SERVICE_URL = os.getenv("STYLING_SERVICE_URL", "http://localhost:3300")
STYLING_SERVICE_INTERNAL_TOKEN = os.getenv(
    "STYLING_SERVICE_INTERNAL_TOKEN",
    os.getenv("INTERNAL_API_KEY", ""),
)

#   Virtual try-on (Clothsy AI)

CLOTHSY_API_KEY = os.getenv("CLOTHSY_API_KEY", "")
CLOTHSY_API_URL = os.getenv(
    "CLOTHSY_API_URL", "https://api.clothsyai.fabricvton.com/api/v1"
)

#   Password Validation & Defaults                 ─

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"

# Serve compressed static files under gunicorn in production (Whitenoise).
# Local dev uses Django's built-in static serving regardless.
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {
        "BACKEND": (
            "whitenoise.storage.CompressedManifestStaticFilesStorage"
            if WHITENOISE_AVAILABLE
            else "django.contrib.staticfiles.storage.StaticFilesStorage"
        ),
    },
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
