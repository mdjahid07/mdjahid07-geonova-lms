from portal import cloud
from portal.auth import SignIn
from django.contrib import admin
from django.contrib.auth import views as auth
from django.urls import path
from django.views.generic import TemplateView
from portal import views as v, payments as p
from portal.forms import Recovery

urlpatterns = [
    path("ready/", cloud.ready),
    path("student/", v.dashboard),
    path("instructor/", v.instructor),
    path("owner/setup/", cloud.setup),
    path("", v.home),
    path("admin/", admin.site.urls),
    path(
        "login/",
        auth.LoginView.as_view(authentication_form=SignIn, template_name="login.html"),
        name="login",
    ),
    path("logout/", auth.LogoutView.as_view()),
    path(
        "reset/",
        auth.PasswordResetView.as_view(
            form_class=Recovery,
            template_name="reset.html",
            email_template_name="email.txt",
            success_url="/reset/sent/",
        ),
        name="password_reset",
    ),
    path("reset/sent/", TemplateView.as_view(template_name="sent.html")),
    path(
        "reset/<uidb64>/<token>/",
        auth.PasswordResetConfirmView.as_view(
            template_name="reset.html", success_url="/login/"
        ),
        name="password_reset_confirm",
    ),
    path("activate/<int:pk>/<token>/", v.activate, name="activate"),
    path("courses/<int:pk>/", v.course),
    path("apply/<int:pk>/", v.apply),
    path("learn/<int:pk>/", v.learn, name="learn"),
    path("learn/<int:pk>/<int:uid>/", v.submit),
    path("teach/<int:pk>/", v.teach, name="teach"),
    path("teach/<int:pk>/new/", v.unit),
    path("teach/<int:pk>/<int:uid>/", v.unit),
    path("grade/<int:pk>/", v.grade),
    path("attendance/<int:pk>/", v.attendance),
    path("issue/<int:pk>/", v.issue),
    path("verify/<uuid:code>/", v.verify, name="verify"),
    path("download/<kind>/<int:pk>/", v.download),
    path("api/v1/projects.geojson", v.projects),
    path("api/v1/courses/", v.api),
    path("api/v1/me/", v.status),
    path("sitemap.xml", v.sitemap),
    path("invoice/<int:pk>/", p.invoice, name="invoice"),
    path("checkout/<int:pk>/", p.checkout),
    path("confirm/<int:pk>/", p.confirm),
    path("gateway/", p.webhook),
    *[
        path(n + "/", getattr(v, n))
        for n in ["contact", "courses", "register", "resend", "dashboard", "reports"]
    ],
    path("<slug:slug>/", v.public),
]
