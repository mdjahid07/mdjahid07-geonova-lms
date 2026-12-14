"""Run with BROWSER_TESTS=1 and Playwright Chromium installed."""

import os, unittest
from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from django.core.management import call_command
from django.contrib.auth.models import Group
from django.test import override_settings
from .models import Application, User, Course, Mail, Certificate, Unit


@unittest.skipUnless(os.getenv("BROWSER_TESTS"), "Enable Playwright explicitly")
@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class Browser(StaticLiveServerTestCase):
    def test_browser(self):
        from playwright.sync_api import sync_playwright

        call_command("seed")
        c = Course.objects.first()
        c.accepting = True
        c.fee = 0
        c.save()
        pw = "Example-867%Test"
        User.objects.create_superuser("manager", "admin@example.org", pw)
        teacher = User.objects.create_user("instructor", password=pw)
        teacher.groups.add(Group.objects.get(name="Instructors"))
        c.teachers.add(teacher)
        from concurrent.futures import ThreadPoolExecutor
        from django.db import connections

        def query(fn):
            try:
                return fn()
            finally:
                connections.close_all()

        with ThreadPoolExecutor(1) as pool, sync_playwright() as p:
            b = p.chromium.launch(
                executable_path=os.getenv("CHROMIUM"),
                args=["--no-sandbox", "--no-zygote", "--single-process"],
            )
            t = b.new_page()
            t.set_default_timeout(4500)
            errors = []
            t.on("pageerror", lambda e: errors.append(str(e)))

            def go(path):
                t.goto(self.live_server_url + path)

            def fill(name, s):
                t.locator('[name="' + name + '"]').first.fill(s)

            def button(text):
                with t.expect_navigation():
                    t.get_by_role("button", name=text, exact=True).click()

            def login(name):
                t.context.clear_cookies()
                go("/login/")
                fill("username", name)
                fill("password", pw)
                button("Sign in")
                t.get_by_text("My dashboard", exact=True).wait_for()

            for width in [360, 768, 1366]:
                t.set_viewport_size({"width": width, "height": 900})
                for path in [
                    "/",
                    "/courses/",
                    "/services/",
                    "/contact/",
                    "/login/",
                    "/register/",
                ]:
                    go(path)
                    self.assertTrue(
                        t.evaluate("document.documentElement.scrollWidth<=innerWidth"),
                        (width, path),
                    )
                if width < 960:
                    t.locator("#menu").click()
                    t.locator("nav a").first.wait_for()
            email = "person@example.org"
            fill("username", email)
            fill("password1", pw)
            fill("password2", pw)
            t.check("#id_consent")
            button("Send verification link")
            self.assertIn("Check your email", t.locator("body").inner_text())
            go(
                "/activate/"
                + pool.submit(query, lambda: Mail.objects.get().body)
                .result()
                .split("/activate/")[1]
            )
            button("Activate account")
            login(email)
            go("/courses/" + str(c.pk) + "/")
            t.get_by_text("Apply for admission →").click()
            for k, v in dict(
                name="Example Learner",
                city="Kolkata",
                qualification="BSc",
                phone="919876543210",
            ).items():
                fill(k, v)
            t.check("#id_consent")
            button("Submit application")
            a = pool.submit(query, lambda: Application.objects.get()).result()
            login("manager")
            go(f"/admin/portal/application/{a.pk}/change/")
            t.select_option("#id_status", "Approved")
            with t.expect_navigation():
                t.locator('input[name="_save"]').click()
            login("instructor")
            go(f"/teach/{c.pk}/new/")
            t.select_option("#id_kind", "Examination")
            fill("title", "Projection exam")
            fill("instruction", "Explain UTM.")
            t.check("#id_published")
            button("Save")
            login(email)
            t.get_by_text("Open classroom →").click()
            t.get_by_text("Submit work").click()
            fill("answer", "Universal Transverse Mercator")
            button("Submit final answer")
            login("instructor")
            go(f"/teach/{c.pk}/")
            t.get_by_text("Grade now", exact=False).click()
            fill("score", "90")
            button("Save")
            button("Issue certificate")
            login(email)
            t.get_by_text("Certificate →").click()
            t.get_by_text("Example Learner", exact=True).wait_for()
            self.assertEqual(pool.submit(query, Certificate.objects.count).result(), 1)
            self.assertFalse(errors)
            b.close()
