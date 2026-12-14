from .models import Limit
from django.db import transaction
from django.http import HttpResponse
from django.conf import settings
from django.utils import timezone
from django.utils.crypto import salted_hmac
from datetime import timedelta


class Headers:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, r):
        if not settings.EMAIL_READY and r.path in ("/register/", "/reset/", "/resend/"):
            from .views import page

            return page(
                r,
                "Email service pending",
                note="Self-service registration and recovery are paused. Contact geonovaanalytics@gmail.com for assistance with access.",
            )
        if r.method == "POST" and r.path != "/gateway/":
            ip = (
                r.META.get("HTTP_X_REAL_IP")
                if settings.PROD
                else r.META.get("REMOTE_ADDR")
            )
            bucket = r.path.strip("/").split("/")[0]
            now = timezone.now()
            with transaction.atomic():
                obj, _ = Limit.objects.select_for_update().get_or_create(
                    key=salted_hmac("rate", str(ip) + ":" + bucket).hexdigest(),
                    defaults={"expires": now + timedelta(minutes=10)},
                )
                if obj.expires < now:
                    obj.count = 0
                    obj.expires = now + timedelta(minutes=10)
                obj.count += 1
                obj.save()
                if obj.count > (200 if r.user.is_authenticated else 12):
                    return HttpResponse(
                        "Too many requests. Try again later.", status=429
                    )
        out = self.get_response(r)
        if not r.path.startswith("/admin/"):
            out["Content-Security-Policy"] = (
                "default-src 'self'; script-src 'self' https://checkout.razorpay.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.razorpay.com; media-src https:; frame-src https://*.razorpay.com; connect-src 'self' https://*.razorpay.com; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'"
            )
        out["Referrer-Policy"] = "same-origin"
        if r.user.is_authenticated or r.path.startswith(
            ("/reset", "/verify", "/activate")
        ):
            out["Cache-Control"] = "private, no-store"
        return out
