from pathlib import Path

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent


INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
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
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"


# Database
# https://docs.djangoproject.com/en/6.1/ref/settings/#databases

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "db.sqlite3",
    }
}


# Password validation
# https://docs.djangoproject.com/en/6.1/ref/settings/#auth-password-validators

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.CommonPasswordValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.NumericPasswordValidator",
    },
]


# Internationalization
# https://docs.djangoproject.com/en/6.1/topics/i18n/

LANGUAGE_CODE = "en-us"

TIME_ZONE = "UTC"

USE_I18N = True

USE_TZ = True


# Static files (CSS, JavaScript, Images)
# https://docs.djangoproject.com/en/6.1/howto/static-files/

STATIC_URL = "static/"


import os

env = os.environ.get
PROD = env("PRODUCTION") == "1"
DEBUG = not PROD
SECRET_KEY = (
    os.environ["SECRET_KEY"] if PROD else env("SECRET_KEY", "local-development-only")
)
DOMAIN = os.environ["DOMAIN"] if PROD else "localhost"
ORIGIN = "https://" + DOMAIN if PROD else env("ORIGIN", "http://localhost:8000")
ALLOWED_HOSTS = [DOMAIN] if PROD else ["localhost", "127.0.0.1", "testserver"]
INSTALLED_APPS += ["axes", "portal"]
MIDDLEWARE.insert(1, "whitenoise.middleware.WhiteNoiseMiddleware")
MIDDLEWARE += ["axes.middleware.AxesMiddleware", "portal.security.Headers"]
AUTHENTICATION_BACKENDS = [
    "axes.backends.AxesStandaloneBackend",
    "django.contrib.auth.backends.ModelBackend",
]
AXES_FAILURE_LIMIT = 6
AXES_COOLOFF_TIME = 1
AXES_LOCKOUT_PARAMETERS = [["username", "ip_address"]]
TEMPLATES[0]["DIRS"] = [BASE_DIR / "templates"]
STATICFILES_DIRS = [BASE_DIR / "assets"]
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_ROOT = BASE_DIR / "private"
TIME_ZONE = "Asia/Kolkata"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
LOGIN_URL = "/login/"
LOGIN_REDIRECT_URL = "/dashboard/"
LOGOUT_REDIRECT_URL = "/"
SESSION_COOKIE_AGE = 36000
PASSWORD_RESET_TIMEOUT = 3600
DEFAULT_FROM_EMAIL = "geonovaanalytics@gmail.com"
EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
if env("SMTP_PASSWORD") or PROD:
    EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
    EMAIL_HOST = "smtp.gmail.com"
    EMAIL_PORT = 587
    EMAIL_USE_TLS = True
    EMAIL_HOST_USER = DEFAULT_FROM_EMAIL
    EMAIL_HOST_PASSWORD = os.environ["SMTP_PASSWORD"]
    EMAIL_TIMEOUT = 12
if PROD or env("PGHOST"):
    DATABASES = {
        "default": dict(
            ENGINE="django.db.backends.postgresql",
            NAME=env("PGDATABASE", "geonova"),
            HOST=env("PGHOST", "db"),
            PORT=env("PGPORT", "5432"),
            USER=env("PGUSER", "geonova"),
            PASSWORD=os.environ["PGPASSWORD"],
            CONN_MAX_AGE=60,
            CONN_HEALTH_CHECKS=True,
        )
    }
if PROD:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_SSL_REDIRECT = True
    SECURE_HSTS_SECONDS = 31536000
    SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = True
    AXES_IPWARE_META_PRECEDENCE_ORDER = ("HTTP_X_REAL_IP",)
    if len(SECRET_KEY) < 50 or not EMAIL_HOST_PASSWORD or not env("PGPASSWORD"):
        raise ValueError("Missing production secrets")
RZ_KEY = env("RAZORPAY_KEY_ID", "")
RZ_SECRET = env("RAZORPAY_KEY_SECRET", "")
RZ_HOOK = env("RAZORPAY_WEBHOOK_SECRET", "")
SCAN_UPLOADS = env("SCAN_UPLOADS") == "1"
