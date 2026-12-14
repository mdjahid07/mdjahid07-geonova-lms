from django.contrib import messages
from django.contrib.auth.decorators import login_required
from django.contrib.admin.views.decorators import staff_member_required
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import PermissionDenied
from django.db import IntegrityError, transaction
from django.db.models import Sum, Count, Q
from django.http import HttpResponse, JsonResponse, FileResponse, Http404
from django.shortcuts import get_object_or_404 as get, render, redirect
from django.urls import reverse
from django.views.decorators.http import require_POST
from django.utils import timezone
from django.conf import settings
from django import forms
from .models import (
    Application,
    Attendance,
    Certificate,
    Course,
    Entry,
    Mail,
    User,
    Unit,
    Work,
    progress,
    Enquiry,
    PendingVerification,
)
from .forms import Apply, Contact, Register, Submission

pages = {
    "about": "About",
    "consultancy": "GIS Consultancy",
    "services": "Services",
    "projects": "Projects",
    "careers": "Careers",
    "notices": "Notices",
    "privacy": "Privacy",
}


def page(r, title, template="page", **args):
    return render(r, template + ".html", dict(title=title, **args))


def formpage(r, title, form, button="Save", **kw):
    return page(r, title, "form", form=form, button=button, **kw)


def entries(name):
    return Entry.objects.filter(
        section=name, published=True, date__lte=timezone.localdate()
    )


def catalog():
    return Course.objects.filter(published=True).order_by("pk")


def home(r):
    return page(
        r,
        "Geospatial Institute & GIS Consultancy",
        "home",
        hero=entries("Home").first(),
        courses=catalog()[:3],
        services=entries("Services")[:3],
        news=entries("Notices")[:2],
    )


def public(r, slug):
    if slug not in pages:
        raise Http404
    return page(r, pages[slug], items=entries(pages[slug]))


def courses(r):
    q = r.GET.get("q", "").strip()[:100]
    return page(
        r, "Courses", "courses", courses=catalog().filter(title__icontains=q), q=q
    )


def course(r, pk):
    return page(r, "Course overview", "course", course=get(catalog(), pk=pk))


def api(r):
    return JsonResponse(
        {
            "courses": list(
                catalog().values(
                    "id",
                    "title",
                    "description",
                    "topics",
                    "duration",
                    "level",
                    "fee",
                    "mode",
                    "accepting",
                )
            )
        }
    )


def sitemap(r):
    paths = [
        "",
        "contact/",
        "courses/",
        *[s + "/" for s in pages],
        *[f"courses/{c.pk}/" for c in catalog()],
    ]
    return HttpResponse(
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        + "".join(f"<url><loc>{settings.ORIGIN}/{p}</loc></url>" for p in paths)
        + "</urlset>",
        content_type="application/xml",
    )


def notify(to, subject, body=""):
    Mail.objects.create(
        recipient=to,
        subject=subject,
        body=body + "\n\n" + settings.ORIGIN + "/dashboard/",
    )


@transaction.atomic
def contact(r):
    f = Contact(r.POST or None, initial={"topic": r.GET.get("topic", "")[:100]})
    if f.is_valid():
        obj = f.save()
        notify(
            settings.DEFAULT_FROM_EMAIL,
            f"New website enquiry #{obj.pk}",
            "Review this message in Administration.",
        )
        messages.success(r, f"Enquiry #{obj.pk} received.")
        return redirect("/contact/")
    return formpage(
        r, "Contact GeoNova", f, "Send enquiry", note=settings.DEFAULT_FROM_EMAIL
    )


def activation(u):
    url = reverse("activate", args=[u.pk, default_token_generator.make_token(u)])
    Mail.objects.create(
        recipient=u.email,
        subject="Verify your GeoNova email",
        body="Confirm your account within one hour.\n" + settings.ORIGIN + url,
    )


def register(r):
    f = Register(r.POST or None)
    if f.is_valid():
        try:
            with transaction.atomic():
                account = f.save()
                if settings.EMAIL_READY:
                    activation(account)
        except IntegrityError:
            pass
        if not settings.EMAIL_READY:
            return page(
                r,
                "Registration received",
                note="Account access requires an administrator to verify your details. Contact geonovaanalytics@gmail.com from the registered email address. No automatic email was sent.",
            )
        return page(
            r,
            "Check your email",
            note="Use your verification link within one hour to activate your account.",
        )
    if not settings.EMAIL_READY:
        return formpage(
            r,
            "Create your account",
            f,
            "Request access",
            note="An administrator will review your account before sign-in. Automated email is paused.",
        )
    return formpage(r, "Create your account", f, "Send verification link")


class Resend(forms.Form):
    email = forms.EmailField()


def resend(r):
    f = Resend(r.POST or None)
    if f.is_valid():
        u = User.objects.filter(
            username=f.cleaned_data["email"].lower(),
            is_active=False,
            pendingverification__isnull=False,
            last_login=None,
            is_staff=False,
        ).first()
        if u:
            activation(u)
        return page(
            r,
            "Check your email",
            note="If registration is pending, a fresh link has been requested.",
        )
    return formpage(r, "Resend verification", f, "Request link")


def activate(r, pk, token):
    u = get(
        User,
        pk=pk,
        is_active=False,
        pendingverification__isnull=False,
        is_staff=False,
        last_login=None,
    )
    if not default_token_generator.check_token(u, token):
        return redirect("/resend/")
    if r.method == "POST":
        u.is_active = True
        u.save(update_fields=["is_active"])
        PendingVerification.objects.filter(user=u).delete()
        messages.success(r, "Email verified. Sign in to choose a course.")
        return redirect("/login/")
    return formpage(r, "Verify email address", None, "Activate account")


def teaching(user):
    if user.is_superuser:
        return Course.objects.all()
    if user.groups.filter(name="Instructors").exists():
        return Course.objects.filter(teachers=user)
    return Course.objects.none()


@login_required
def dashboard(r):
    apps = list(
        Application.objects.filter(student=r.user).select_related(
            "course", "certificate"
        )
    )
    for a in apps:
        if a.enrolled:
            a.progress = progress(a)
    return page(
        r,
        "My dashboard",
        "dashboard",
        apps=apps,
        teaching=teaching(r.user),
        news=entries("Notices")[:3],
    )


@login_required
def status(r):
    return JsonResponse(
        {
            "applications": [
                dict(
                    reference=a.pk,
                    course=a.course.title,
                    status=a.status,
                    enrolled=a.enrolled,
                    progress=progress(a) if a.enrolled else None,
                )
                for a in Application.objects.filter(student=r.user).select_related(
                    "course"
                )
            ]
        }
    )


@login_required
def apply(r, pk):
    c = get(catalog(), pk=pk, accepting=True)
    if Application.objects.filter(student=r.user, course=c).exists():
        return redirect("/dashboard/")
    f = Apply(r.POST or None, r.FILES or None)
    if f.is_valid():
        a = f.save(commit=False)
        a.course = c
        a.fee = c.fee
        a.student = r.user
        try:
            with transaction.atomic():
                a.save()
                notify(r.user.email, f"Application GN-{a.pk} received", c.title)
                notify(
                    settings.DEFAULT_FROM_EMAIL, f"Admission GN-{a.pk} awaiting review"
                )
        except IntegrityError:
            if not Application.objects.filter(student=r.user, course=c).exists():
                raise
        return redirect("/dashboard/")
    return formpage(
        r,
        "Apply for admission",
        f,
        "Submit application",
        note=f"{c.title} · ₹{c.fee} · Payment follows approval",
    )


def own(r, pk):
    a = get(Application, pk=pk, student=r.user)
    if not a.enrolled:
        raise PermissionDenied
    return a


@login_required
def learn(r, pk):
    a = own(r, pk)
    units = list(a.course.unit_set.filter(published=True))
    work = {w.unit_id: w for w in a.work_set.all()}
    for u in units:
        u.work = work.get(u.pk)
    return page(
        r,
        a.course.title,
        "learn",
        app=a,
        units=units,
        attendance=a.attendance_set.order_by("-date"),
        progress=progress(a),
    )


@login_required
def submit(r, pk, uid):
    a = own(r, pk)
    u = get(Unit, pk=uid, course=a.course, published=True)
    if u.deadline and timezone.now() > u.deadline:
        return HttpResponse("Submission deadline passed.", status=409)
    lesson = u.kind == "Lesson"
    f = Submission(r.POST or None, r.FILES or None)
    if r.method == "POST" and (lesson or f.is_valid()):
        defaults = (
            {"score": 100}
            if lesson
            else {k: f.cleaned_data[k] for k in ["answer", "file"]}
        )
        Work.objects.get_or_create(application=a, unit=u, defaults=defaults)
        return redirect("learn", pk)
    return formpage(
        r,
        u.title,
        None if lesson else f,
        "Mark complete" if lesson else "Submit final answer",
        note=u.instruction,
    )


@login_required
def teach(r, pk):
    c = get(teaching(r.user), pk=pk)
    apps = [
        a
        for a in c.application_set.select_related("student", "certificate")
        if a.enrolled
    ]
    for a in apps:
        a.progress = progress(a)
    return page(
        r,
        c.title,
        "teach",
        course=c,
        apps=apps,
        units=c.unit_set.all(),
        works=Work.objects.filter(application__in=apps)
        .exclude(unit__kind="Lesson")
        .select_related("unit", "application")
        .order_by("-submitted"),
    )


@login_required
def unit(r, pk, uid=None):
    c = get(teaching(r.user), pk=pk)
    u = get(Unit, course=c, pk=uid) if uid else Unit(course=c)
    fields = [
        "title",
        "instruction",
        "resource",
        "video",
        "deadline",
        "position",
        "published",
    ]
    if not uid or not u.work_set.exists():
        fields.insert(0, "kind")
    f = forms.modelform_factory(
        Unit,
        fields=fields,
        widgets={
            "deadline": forms.DateTimeInput(
                format="%Y-%m-%dT%H:%M", attrs={"type": "datetime-local"}
            )
        },
    )(r.POST or None, instance=u)
    if f.is_valid():
        f.save()
        return redirect("teach", pk)
    return formpage(
        r,
        "Course activity",
        f,
        note="Times are in India Standard Time. Exams accept one submission and require instructor grading.",
    )


@login_required
def grade(r, pk):
    w = get(Work, pk=pk, unit__course__in=teaching(r.user))
    if w.unit.kind == "Lesson" or not w.application.enrolled:
        raise PermissionDenied
    f = forms.modelform_factory(Work, fields=["score", "feedback"])(
        r.POST or None, instance=w
    )
    f.fields["score"].required = True
    if f.is_valid():
        with transaction.atomic():
            f.save()
            notify(w.application.student.email, "Feedback available", w.unit.title)
        return redirect("teach", w.unit.course_id)
    return formpage(r, "Grade submission", f, note=w.answer, work=w)


@login_required
def attendance(r, pk):
    a = get(Application, pk=pk, course__in=teaching(r.user))
    if not a.enrolled:
        raise PermissionDenied
    f = forms.modelform_factory(
        Attendance,
        fields=["date", "present"],
        widgets={"date": forms.DateInput(attrs={"type": "date"})},
    )(r.POST or None)
    if f.is_valid():
        if f.cleaned_data["date"] > timezone.localdate():
            f.add_error("date", "Choose today or earlier.")
        else:
            Attendance.objects.update_or_create(
                application=a,
                date=f.cleaned_data["date"],
                defaults={"present": f.cleaned_data["present"]},
            )
            return redirect("teach", a.course_id)
    return formpage(
        r,
        "Record attendance",
        f,
        note=a.name,
        records=a.attendance_set.order_by("-date"),
    )


@login_required
@require_POST
@transaction.atomic
def issue(r, pk):
    a = get(Application.objects.select_for_update(), pk=pk, course__in=teaching(r.user))
    if not a.enrolled or progress(a) != 100:
        raise PermissionDenied
    cert, new = Certificate.objects.get_or_create(application=a)
    if new:
        notify(
            a.student.email,
            "Your certificate is ready",
            settings.ORIGIN + reverse("verify", args=[cert.code]),
        )
    return redirect("teach", a.course_id)


def verify(r, code):
    c = get(Certificate, code=code, revoked=False)
    if not c.application.enrolled:
        raise Http404
    return page(r, "Verified certificate", "certificate", cert=c)


@login_required
def download(r, kind, pk):
    if kind == "work":
        w = get(Work, pk=pk)
        if not (
            r.user == w.application.student
            or teaching(r.user).filter(pk=w.unit.course_id).exists()
        ):
            raise PermissionDenied
        file = w.file
    elif kind == "document":
        a = get(Application, pk=pk)
        if r.user != a.student and not r.user.has_perm("portal.view_application"):
            raise PermissionDenied
        file = a.document
    else:
        raise Http404
    if not file:
        raise Http404
    return FileResponse(file.open("rb"), as_attachment=True, filename=kind + ".pdf")


@staff_member_required
def reports(r):
    if not r.user.has_perms(["portal.view_application", "portal.view_enquiry"]):
        raise PermissionDenied
    rows = Application.objects.values("course__title", "status").annotate(
        total=Count("pk"),
        revenue=Sum("fee", filter=Q(paid__isnull=False, refunded=False)),
    )
    return page(
        r,
        "Admission & payment reports",
        "reports",
        rows=rows,
        enquiries=Enquiry.objects.filter(resolved=False).count(),
    )


def projects(r):
    features = [
        dict(
            type="Feature",
            id=e.pk,
            properties={"title": e.title},
            geometry={
                "type": "Point",
                "coordinates": [float(e.longitude), float(e.latitude)],
            },
        )
        for e in entries("Projects").exclude(longitude=None).exclude(latitude=None)
    ]
    return JsonResponse(
        dict(type="FeatureCollection", features=features),
        content_type="application/geo+json",
    )


@login_required
def instructor(r):
    if not (r.user.is_superuser or r.user.groups.filter(name="Instructors").exists()):
        raise PermissionDenied
    return page(r, "Instructor dashboard", "instructor", courses=teaching(r.user))
