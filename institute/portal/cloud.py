import secrets
from django.conf import settings
from django.contrib import messages
from django.contrib.auth.forms import UserCreationForm
from django.contrib.auth.models import User
from django import forms
from django.db import connection, transaction
from django.http import Http404, HttpResponse
from django.shortcuts import redirect
from django.views.decorators.cache import never_cache
from .models import Limit
from .views import formpage


@never_cache
def ready(request):
    with connection.cursor() as cur:
        cur.execute(
            "SELECT PostGIS_Version(), (SELECT count(*) FROM public_project_points)"
            if settings.CLOUD_RENDER
            else "SELECT 1"
        )
    return HttpResponse("ok", content_type="text/plain")


class OwnerSetup(UserCreationForm):
    token = forms.CharField(widget=forms.PasswordInput, label="Private setup token")
    field_order = ["token", "username", "password1", "password2"]

    def clean_token(self):
        if not secrets.compare_digest(
            self.cleaned_data["token"].encode(), settings.FIRST_ADMIN_TOKEN.encode()
        ):
            raise forms.ValidationError("Invalid token.")
        return None


@never_cache
@transaction.atomic
def setup(request):
    if (
        len(settings.FIRST_ADMIN_TOKEN) < 32
        or User.objects.filter(is_superuser=True).exists()
        or Limit.objects.filter(key="owner-created").exists()
    ):
        raise Http404
    form = OwnerSetup(request.POST or None)
    if form.is_valid():
        _, fresh = Limit.objects.get_or_create(
            key="owner-created", defaults={"expires": "9999-01-01T00:00:00Z"}
        )
        if not fresh:
            raise Http404
        user = form.save(commit=False)
        user.is_staff = user.is_superuser = True
        user.email = settings.DEFAULT_FROM_EMAIL
        user.save()
        messages.success(request, "Administrator created. Sign in to continue.")
        return redirect("/admin/")
    return formpage(
        request, "Create the first administrator", form, "Create administrator"
    )
