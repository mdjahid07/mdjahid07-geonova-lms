import hashlib, hmac, json, tempfile
from unittest.mock import patch
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import TestCase, Client, override_settings
from django.contrib.auth.models import Group
from django.utils import timezone
from datetime import timedelta
from .models import (
    Application,
    Certificate,
    Course,
    Mail,
    PaymentEvent,
    Unit,
    Work,
    User,
    Attendance,
    Enquiry,
    progress,
)


@override_settings(
    PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"],
    RZ_KEY="key",
    RZ_SECRET="secret",
    RZ_HOOK="hook",
)
class Flow(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed")
        cls.c = Course.objects.first()
        cls.c.accepting = True
        cls.c.save()
        cls.s = User.objects.create_user("student", email="s@example.org")
        cls.t = User.objects.create_user("teacher")
        cls.t.groups.add(Group.objects.get(name="Instructors"))
        cls.c.teachers.add(cls.t)
        cls.admin = User.objects.create_superuser("admin", "admin@example.org", "test")
        cls.a = Application.objects.create(
            student=cls.s,
            course=cls.c,
            status="Approved",
            name="Student",
            fee=250,
            order="order_1",
        )

    def setUp(self):
        self.client.force_login(self.s)
        self.p = dict(
            order_id="order_1",
            id="pay_1",
            amount=25000,
            currency="INR",
            status="captured",
            captured=True,
        )

    def hook(self, secret=b"hook"):
        data = json.dumps(
            dict(event="payment.captured", payload=dict(payment=dict(entity=self.p)))
        ).encode()
        return self.client.post(
            "/gateway/",
            data,
            content_type="application/json",
            HTTP_X_RAZORPAY_SIGNATURE=hmac.new(
                secret, data, hashlib.sha256
            ).hexdigest(),
        )

    def test_public(self):
        self.client.logout()
        for path in [
            "",
            "about/",
            "services/",
            "courses/",
            "courses/1/",
            "contact/",
            "consultancy/",
            "careers/",
            "projects/",
            "notices/",
            "privacy/",
            "login/",
            "register/",
            "reset/",
            "sitemap.xml",
            "api/v1/courses/",
        ]:
            self.assertEqual(self.client.get("/" + path).status_code, 200, path)
        self.assertEqual(len(self.client.get("/api/v1/courses/").json()["courses"]), 8)
        self.client.post(
            "/contact/",
            dict(
                name="Test",
                email="t@example.org",
                message="Test",
                topic="GIS",
                consent="on",
            ),
        )
        self.assertEqual(Enquiry.objects.count(), 1)

    def test_accounts(self):
        self.client.logout()
        email = "new@example.org"
        pw = "X92aTbs7+qg123"
        self.client.post(
            "/register/", dict(username=email, password1=pw, password2=pw, consent="on")
        )
        u = User.objects.get(username=email)
        self.assertFalse(u.is_active)
        path = Mail.objects.get().body.split("8000")[-1]
        self.assertEqual(self.client.post(path).status_code, 302)
        self.assertEqual(self.client.post(path).status_code, 404)
        self.assertEqual(
            self.client.post(
                "/login/", dict(username=email.upper(), password=pw)
            ).status_code,
            302,
        )
        self.client.logout()
        self.client.post("/reset/", dict(email=email))
        url = (
            Mail.objects.get(subject__startswith="Reset")
            .body.strip()
            .split("testserver")[-1]
        )
        go = self.client.get(url)
        self.assertEqual(
            self.client.post(
                go.url, dict(new_password1=pw + "Z", new_password2=pw + "Z")
            ).status_code,
            302,
        )
        call_command("deliver")
        self.assertEqual(len(mail.outbox), 2)

    def test_admissions(self):
        with tempfile.TemporaryDirectory() as temp, self.settings(MEDIA_ROOT=temp):
            self.client.force_login(self.t)
            data = dict(
                name="Student",
                phone="1234567890",
                city="Pune",
                qualification="BSc",
                consent="on",
            )
            path = f"/apply/{self.c.pk}/"
            self.client.post(
                path, dict(data, document=SimpleUploadedFile("bad.pdf", b"bad"))
            )
            self.assertEqual(Application.objects.count(), 1)
            self.client.post(
                path,
                dict(data, document=SimpleUploadedFile("x.pdf", b"%PDF-1.7\n%%EOF")),
            )
            self.client.post(path, data)
            a = Application.objects.get(student=self.t)
            self.assertEqual(a.fee, self.c.fee)
            path = f"/download/document/{a.pk}/"
            self.assertEqual(self.client.get(path).status_code, 200)
            self.client.force_login(self.s)
            self.assertEqual(self.client.get(path).status_code, 403)
            self.client.force_login(self.admin)
            self.assertEqual(self.client.get(path).status_code, 200)
            admin = f"/admin/portal/application/{a.pk}/change/"
            self.assertEqual(self.client.get(admin).status_code, 200)
            self.assertEqual(
                self.client.post(
                    admin, dict(status="Approved", feedback="OK", _save="Save")
                ).status_code,
                302,
            )
            a.refresh_from_db()
            self.assertEqual(a.status, "Approved")
            self.assertEqual(self.client.get("/reports/").status_code, 200)

    def test_webhook(self):
        self.assertEqual(self.hook(b"bad").status_code, 400)
        for key, value in [
            ("amount", 50),
            ("currency", "USD"),
            ("order_id", "other"),
            ("captured", False),
        ]:
            with patch.dict(self.p, {key: value}):
                self.assertEqual(self.hook().status_code, 409)
        self.assertEqual(self.hook().status_code, 204)
        self.hook()
        self.assertEqual(PaymentEvent.objects.count(), 1)
        with patch.dict(self.p, status="refunded", amount_refunded=25000):
            self.hook()
        self.hook()
        self.a.refresh_from_db()
        self.assertFalse(self.a.enrolled)

    @patch("portal.payments.gateway")
    def test_order_callback(self, g):
        a = self.a
        a.order = None
        a.save()
        g.return_value = dict(id="order_1", amount=25000, currency="INR")
        for _ in range(2):
            self.assertEqual(self.client.post(f"/checkout/{a.pk}/").status_code, 200)
        self.assertEqual(g.call_count, 1)
        g.return_value = self.p
        path = f"/confirm/{a.pk}/"
        self.assertEqual(
            self.client.post(path, {"razorpay_payment_id": "pay_1"}).status_code, 400
        )
        sig = hmac.new(b"secret", b"order_1|pay_1", hashlib.sha256).hexdigest()
        self.assertEqual(
            self.client.post(
                path, dict(razorpay_payment_id="pay_1", razorpay_signature=sig)
            ).status_code,
            302,
        )
        self.assertContains(self.client.get(f"/invoice/{a.pk}/"), "pay_1")

    def test_learning(self):
        a = self.a
        url = f"/learn/{a.pk}/"
        teach = f"/teach/{self.c.pk}/"
        self.assertEqual(self.client.get(url).status_code, 403)
        self.assertEqual(self.client.get(teach).status_code, 404)
        self.hook()
        self.client.force_login(self.t)
        for kind in ("Lesson", "Assignment", "Examination"):
            self.assertEqual(
                self.client.post(
                    teach + "new/",
                    dict(
                        title=kind,
                        kind=kind,
                        instruction="Test",
                        published="on",
                        position=1,
                    ),
                ).status_code,
                302,
            )
        self.assertEqual(self.client.get(url).status_code, 404)
        self.client.post(
            f"/attendance/{a.pk}/", dict(date=timezone.localdate(), present="on")
        )
        self.assertEqual(Attendance.objects.count(), 1)
        self.assertEqual(self.client.post(f"/issue/{a.pk}/").status_code, 403)
        self.client.force_login(self.s)
        self.assertEqual(self.client.get(url).status_code, 200)
        for unit in Unit.objects.all():
            for _ in range(2):
                self.client.post(url + f"{unit.pk}/", dict(answer="my work"))
        self.assertEqual(Work.objects.count(), 3)
        self.client.force_login(self.t)
        self.assertEqual(self.client.get(teach).status_code, 200)
        for w in Work.objects.exclude(unit__kind="Lesson"):
            self.client.post(f"/grade/{w.pk}/", dict(score=88, feedback="Reviewed"))
        self.assertEqual(progress(a), 100)
        self.client.post(f"/issue/{a.pk}/")
        cert = Certificate.objects.get()
        self.client.logout()
        url = f"/verify/{cert.code}/"
        self.assertContains(self.client.get(url), "Student")
        cert.revoked = True
        cert.save()
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_controls(self):
        self.assertEqual(
            Client(enforce_csrf_checks=True).post("/register/", {}).status_code, 403
        )
        self.assertEqual(self.client.get("/reports/").status_code, 302)
        self.assertEqual(
            self.client.get("/api/v1/me/").json()["applications"][0]["enrolled"], False
        )
        self.hook()
        unit = Unit.objects.create(
            course=self.c,
            kind="Examination",
            published=True,
            deadline=timezone.now() - timedelta(days=1),
        )
        self.assertEqual(
            self.client.post(
                f"/learn/{self.a.pk}/{unit.pk}/", dict(answer="late")
            ).status_code,
            409,
        )
        self.client.force_login(self.t)
        self.assertFalse(self.client.get("/api/v1/me/").json()["applications"])

    def test_project_release(self):
        from .models import Entry

        item = Entry.objects.create(
            section="Projects",
            title="Example",
            body="Example",
            longitude=78,
            latitude=22,
            published=False,
        )

        def features():
            return json.loads(self.client.get("/api/v1/projects.geojson").content)[
                "features"
            ]

        self.assertEqual(features(), [])
        item.published = True
        item.save()
        self.assertEqual(features()[0]["geometry"]["coordinates"], [78, 22])


@override_settings(FIRST_ADMIN_TOKEN="A" * 55, EMAIL_READY=False)
class CloudTest(TestCase):
    def test_bootstrap(self):
        url = "/owner/setup/"
        data = dict(
            username="owner",
            password1="ZXc-Root123??!",
            password2="ZXc-Root123??!",
            token="bad",
        )
        self.client.post(url, data)
        self.assertFalse(User.objects.exists())
        data["token"] = "A" * 55
        self.assertEqual(self.client.post(url, data).status_code, 302)
        self.assertTrue(User.objects.get().is_superuser)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertContains(self.client.get("/register/"), "paused")
        self.assertEqual(self.client.get("/ready/").status_code, 200)

    def test_cloud_storage(self):
        from portal.storage import DatabaseStorage
        from django.core.files.base import ContentFile

        store = DatabaseStorage()
        key = store.save("test.pdf", ContentFile(b"hello"))
        self.assertEqual(store.open(key).read(), b"hello")
        self.assertRaises(ValueError, store.url, key)

    @override_settings(
        PROD=True,
        LIVE_PAYMENTS=False,
        RZ_KEY="rzp_live_example",
        RZ_SECRET="s",
        RZ_HOOK="h",
    )
    def test_checkout_locked(self):
        from portal.payments import enabled

        self.assertFalse(enabled())
