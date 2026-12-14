import base64, hashlib, hmac, json, re
from urllib.request import Request, urlopen
from django.conf import settings as cfg
from django.contrib.auth.decorators import login_required
from django.db import transaction
from django.http import HttpResponse
from django.shortcuts import redirect
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST
from .models import Application, PaymentEvent, timezone
from .views import get, page, notify


def enabled():
    return bool(
        cfg.RZ_KEY
        and cfg.RZ_SECRET
        and cfg.RZ_HOOK
        and (
            not cfg.PROD
            or cfg.RZ_KEY.startswith("rzp_test_")
            or (cfg.LIVE_PAYMENTS and cfg.RZ_KEY.startswith("rzp_live_"))
        )
    )


def valid(secret, data, signature):
    return bool(secret) and hmac.compare_digest(
        hmac.new(secret.encode(), data, hashlib.sha256).hexdigest().encode(),
        signature.encode(),
    )


def gateway(path, payload=None):
    auth = base64.b64encode(f"{cfg.RZ_KEY}:{cfg.RZ_SECRET}".encode()).decode()
    req = Request(
        "https://api.razorpay.com/v1/" + path,
        data=json.dumps(payload).encode() if payload else None,
        headers={"Authorization": "Basic " + auth, "Content-Type": "application/json"},
    )
    with urlopen(req, timeout=10) as res:
        return json.load(res)


@login_required
def invoice(r, pk):
    a = get(Application, pk=pk, student=r.user)
    if not a.paid and a.status != "Approved":
        return HttpResponse(status=403)
    return page(
        r,
        "Payment receipt" if a.paid else "Fee invoice",
        "invoice",
        app=a,
        enabled=enabled(),
    )


@login_required
@require_POST
@transaction.atomic
def checkout(r, pk):
    a = get(
        Application.objects.select_for_update(),
        pk=pk,
        student=r.user,
        status="Approved",
    )
    if not enabled():
        return HttpResponse("Payments are unavailable.", status=503)
    if a.paid or not a.fee or a.refunded:
        return redirect("invoice", pk)
    if not a.order:
        try:
            data = gateway(
                "orders", dict(amount=a.fee * 100, currency="INR", receipt=f"GN-{pk}")
            )
            if (
                data["amount"] != a.fee * 100
                or data["currency"] != "INR"
                or not re.fullmatch("order_[A-Za-z0-9]+", data["id"])
            ):
                raise ValueError
        except (OSError, ValueError, KeyError, TypeError):
            return HttpResponse("Checkout unavailable. Please retry later.", status=502)
        a.order = data["id"]
        a.save(update_fields=["order"])
    return page(r, "Secure checkout", "checkout", key=cfg.RZ_KEY, app=a)


@transaction.atomic
def record(p):
    order = p.get("order_id")
    if not order or not p.get("id"):
        return False
    a = Application.objects.select_for_update().filter(order=order).first()
    if (
        not a
        or p.get("amount") != a.fee * 100
        or p.get("currency") != "INR"
        or (a.payment and a.payment != p["id"])
    ):
        return False
    refund = p.get("status") == "refunded" and p.get("amount_refunded") == a.fee * 100
    if not refund and (p.get("status") != "captured" or p.get("captured") != True):
        return False
    if a.refunded or (a.paid and not refund):
        return True
    a.payment = p["id"]
    a.paid = a.paid or timezone.now()
    a.refunded = refund
    a.save(update_fields=["payment", "paid", "refunded"])
    PaymentEvent.objects.create(
        application=a, reference=p["id"] + ":" + p["status"], kind=p["status"]
    )
    notify(
        a.student.email,
        "Fee refunded" if refund else "Payment confirmed",
        f"GN-{a.pk} · ₹{a.fee} · {a.payment}",
    )
    return True


@login_required
@require_POST
def confirm(r, pk):
    a = get(Application, pk=pk, student=r.user)
    pid = r.POST.get("razorpay_payment_id", "")
    if (
        not enabled()
        or not a.order
        or not re.fullmatch("pay_[A-Za-z0-9]+", pid)
        or not valid(
            cfg.RZ_SECRET,
            f"{a.order}|{pid}".encode(),
            r.POST.get("razorpay_signature", ""),
        )
    ):
        return HttpResponse(status=400)
    try:
        p = gateway("payments/" + pid)
    except (OSError, ValueError):
        p = {}
    if p.get("id") != pid or p.get("order_id") != a.order or not record(p):
        return page(
            r,
            "Awaiting confirmation",
            note="Check your dashboard for a verified receipt before attempting another payment.",
        )
    return redirect("invoice", pk)


@csrf_exempt
@require_POST
def webhook(r):
    if not enabled() or not valid(
        cfg.RZ_HOOK, r.body, r.headers.get("X-Razorpay-Signature", "")
    ):
        return HttpResponse(status=400)
    try:
        e = json.loads(r.body)
        if e["event"] not in ("payment.captured", "refund.processed"):
            return HttpResponse(status=204)
        if e["event"] == "refund.processed":
            pid = e["payload"]["refund"]["entity"]["payment_id"]
            if not re.fullmatch("pay_[A-Za-z0-9]+", pid):
                raise ValueError
            p = gateway("payments/" + pid)
            if p["status"] != "refunded":
                notify(cfg.DEFAULT_FROM_EMAIL, "Review partial refund", pid)
                return HttpResponse(status=202)
        else:
            p = e["payload"]["payment"]["entity"]
        if record(p):
            return HttpResponse(status=204)
    except (TypeError, KeyError, ValueError, AttributeError):
        return HttpResponse(status=400)
    except OSError:
        return HttpResponse(status=503)
    return HttpResponse(status=409)
