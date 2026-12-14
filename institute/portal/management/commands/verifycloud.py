"""Check a release against its configured database, without committing test records."""
import secrets
from io import BytesIO
from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.test import Client
from django.utils import timezone
from django.contrib.auth.models import Group
from portal.models import User, Course, Application, Certificate, Work, PendingVerification


class Command(BaseCommand):
    def handle(self, **kwargs):
        from PIL import Image

        nonce = secrets.token_hex(10)
        email = f"qa-{nonce}@example.invalid"
        password = secrets.token_urlsafe(36)
        host = settings.DOMAIN
        origin = "https://" + host

        def visit(client, path, data=None, status=200):
            options = dict(secure=True, HTTP_HOST=host, HTTP_ORIGIN=origin,
                           HTTP_REFERER=origin + path, HTTP_X_REAL_IP="192.0.2.55")
            if data is None:
                res = client.get(path, **options)
            else:
                token = client.cookies["csrftoken"].value
                res = client.post(path, data, HTTP_X_CSRFTOKEN=token, **options)
            if res.status_code != status:
                raise CommandError(f"{path} returned {res.status_code}, expected {status}")
            return res

        def login(username):
            client = Client(enforce_csrf_checks=True)
            visit(client, "/login/")
            visit(client, "/login/", dict(username=username, password=password), 302)
            visit(client, "/dashboard/")
            return client

        with transaction.atomic():
            admin = User.objects.create_superuser("review-" + nonce, password=password)
            teacher = User.objects.create_user("teacher-" + nonce, password=password)
            teacher.groups.add(Group.objects.get(name="Instructors"))
            c = Course.objects.create(title="QA " + nonce, accepting=True, fee=0)
            c.teachers.add(teacher)
            visitor = Client(enforce_csrf_checks=True)
            visit(visitor, "/register/")
            visit(visitor, "/register/", dict(username=email, password1=password,
                                             password2=password, consent="on"))
            pending = PendingVerification.objects.get(user__username=email)
            manager = login(admin.username)
            visit(manager, "/admin/portal/pendingverification/",
                  dict(action="confirm", _selected_action=str(pending.pk), index="0"), 302)
            student = login(email)
            visit(student, "/student/")
            data = BytesIO()
            Image.new("RGB", (100, 120), "white").save(data, format="PDF")
            doc = SimpleUploadedFile("sample.pdf", data.getvalue(), content_type="application/pdf")
            visit(student, f"/apply/{c.pk}/", dict(name="Test learner", phone="0000000000",
                  city="Test", qualification="Test", document=doc, consent="on"), 302)
            a = Application.objects.get(course=c)
            visit(manager, f"/admin/portal/application/{a.pk}/change/",
                  dict(status="Approved", feedback="Checked", _save="Save"), 302)
            file = visit(student, f"/download/document/{a.pk}/")
            if not b"".join(file.streaming_content).startswith(b"%PDF-"):
                raise CommandError("Private document failed")
            instructor = login(teacher.username)
            visit(instructor, "/instructor/")
            visit(instructor, f"/attendance/{a.pk}/",
                  dict(date=timezone.localdate(), present="on"), 302)
            for kind in ("Lesson", "Assignment", "Examination"):
                visit(instructor, f"/teach/{c.pk}/new/", dict(title=kind, kind=kind,
                      instruction="GIS", published="on", position=1), 302)
                unit = c.unit_set.get(kind=kind)
                visit(student, f"/learn/{a.pk}/{unit.pk}/", dict(answer="GIS"), 302)
                if kind != "Lesson":
                    work = Work.objects.get(unit=unit)
                    visit(instructor, f"/grade/{work.pk}/", dict(score=92, feedback="OK"), 302)
            visit(instructor, f"/issue/{a.pk}/", {}, 302)
            cert = Certificate.objects.get(application=a)
            visit(visitor, f"/verify/{cert.code}/")
            transaction.set_rollback(True)
        if User.objects.filter(username=email).exists():
            raise CommandError("Release check rollback failed")
        self.stdout.write("PASS cloud admissions, approval, private PDF, attendance, lessons, coursework, grading and certificate. Test writes rolled back.")
