import re
from django import forms
from django.contrib.auth.forms import UserCreationForm, PasswordResetForm
from django.conf import settings
from django.template.loader import render_to_string
from .models import Application, Work, Mail, Enquiry, PendingVerification


class Register(UserCreationForm):
    username = forms.EmailField(label="Email address", max_length=150)
    consent = forms.BooleanField(
        label="I agree to the processing described in the privacy notice."
    )

    def clean_username(self):
        return self.cleaned_data["username"].lower()

    def save(self):
        u = super().save(commit=False)
        u.email = u.username
        u.is_active = False
        u.save()
        PendingVerification.objects.create(user=u)
        return u


class Recovery(PasswordResetForm):
    def send_mail(
        self,
        subject_template_name,
        email_template_name,
        context,
        from_email,
        to_email,
        **kw
    ):
        Mail.objects.create(
            subject="Reset your GeoNova password",
            recipient=to_email,
            body=render_to_string(email_template_name, context),
        )


def pdf(f):
    if f:
        if (
            f.size > 5242880
            or not f.name.lower().endswith(".pdf")
            or f.read(5) != b"%PDF-"
        ):
            raise forms.ValidationError(
                "Upload a PDF up to 5 MB and 10 pages. Stored as an image-only copy."
            )
        f.seek(0)
        data = f.read()
        if b"%%EOF" not in data[-1024:] or re.search(
            rb"/(JS|JavaScript|Launch|EmbeddedFile|OpenAction)\b", data
        ):
            raise forms.ValidationError(
                "Upload a plain PDF without scripts or attachments."
            )
        f.seek(0)
        if settings.CLOUD_RENDER:
            import subprocess, sys, tempfile
            from django.core.files.base import ContentFile

            try:
                with tempfile.TemporaryDirectory() as tmp:
                    clean = subprocess.run(
                        [sys.executable, "-I", str(settings.BASE_DIR / "cloud/pdf.py")],
                        cwd=tmp,
                        env={"PATH": "/usr/bin:/bin", "HOME": tmp},
                        input=data,
                        stdout=subprocess.PIPE,
                        stderr=subprocess.DEVNULL,
                        check=True,
                        timeout=16,
                    ).stdout
                    if not clean.startswith(b"%PDF-") or len(clean) > 5242880:
                        raise ValueError
                    return ContentFile(clean, name="document.pdf")
            except (OSError, ValueError, subprocess.SubprocessError):
                raise forms.ValidationError(
                    "Use an unencrypted PDF with up to 10 pages and 5 MB."
                )
        if settings.PROD or settings.SCAN_UPLOADS:
            import socket, struct

            try:
                with socket.create_connection(("scanner", 3310), timeout=15) as s:
                    s.sendall(
                        b"zINSTREAM\0" + struct.pack("!I", len(data)) + data + bytes(4)
                    )
                    if not s.recv(256).startswith(b"stream: OK"):
                        raise forms.ValidationError(
                            "Document failed security screening."
                        )
            except OSError:
                raise forms.ValidationError(
                    "Document screening unavailable. Try again later."
                )
    return f


class Apply(forms.ModelForm):
    class Meta:
        model = Application
        fields = ["name", "phone", "city", "qualification", "preference", "document"]

    phone = forms.RegexField(
        r"^\+?[0-9]{8,15}$", help_text="8–15 digits with optional + prefix"
    )
    document = forms.FileField(
        required=False,
        help_text="Optional qualification record, PDF up to 5 MB and 10 pages. Stored as an image-only copy. Omit government ID and financial details.",
    )
    consent = forms.BooleanField(
        label="I confirm the application details and consent to review."
    )

    def clean_document(self):
        return pdf(self.cleaned_data["document"])


class Submission(forms.ModelForm):
    file = forms.FileField(
        required=False,
        help_text="PDF up to 5 MB and 10 pages. Stored as an image-only copy.",
    )

    class Meta:
        model = Work
        fields = ["answer", "file"]

    def clean_file(self):
        return pdf(self.cleaned_data["file"])

    def clean(self):
        d = super().clean()
        if not d.get("answer") and not d.get("file"):
            raise forms.ValidationError("Enter an answer or attach a PDF.")
        return d


class Contact(forms.ModelForm):
    class Meta:
        model = Enquiry
        fields = ["name", "email", "topic", "message"]

    consent = forms.BooleanField(
        label="GeoNova may use these details to respond to my enquiry."
    )
