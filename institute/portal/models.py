import uuid
from django.db import models as m
from django.contrib.auth.models import User
from django.core.validators import MaxValueValidator, MinValueValidator, URLValidator
from django.core.exceptions import ValidationError
from django.utils import timezone


def choices(*names):
    return [(n, n) for n in names]


def text(n=180, **kw):
    return m.CharField(max_length=n, **kw)


def link(model, **kw):
    return m.ForeignKey(model, on_delete=m.PROTECT, **kw)


def private(instance, name):
    return f"{uuid.uuid4()}.pdf"


class Entry(m.Model):
    section = text(
        24,
        choices=choices(
            "Home",
            "About",
            "GIS Consultancy",
            "Services",
            "Notices",
            "Projects",
            "Careers",
            "Privacy",
        ),
    )
    title = text()
    body = m.TextField()
    longitude = m.DecimalField(
        max_digits=10,
        decimal_places=6,
        null=True,
        blank=True,
        validators=[MinValueValidator(-180), MaxValueValidator(180)],
        help_text="Optional public project location, WGS 84",
    )
    latitude = m.DecimalField(
        max_digits=10,
        decimal_places=6,
        null=True,
        blank=True,
        validators=[MinValueValidator(-90), MaxValueValidator(90)],
    )

    def clean(self):
        if (self.longitude is None) != (self.latitude is None) or (
            self.longitude is not None and self.section != "Projects"
        ):
            raise ValidationError("Provide both coordinates, for public projects only.")

    published = m.BooleanField(default=True)
    date = m.DateField(default=timezone.localdate)

    def __str__(self):
        return self.title

    class Meta:
        ordering = ["-date", "-id"]
        verbose_name_plural = "Website content and notices"


class Enquiry(m.Model):
    name = text(100)
    email = m.EmailField()
    topic = text(100)
    message = m.TextField(max_length=4000)
    resolved = m.BooleanField(default=False)
    created = m.DateTimeField(auto_now_add=True)


class Course(m.Model):
    title = text(unique=True)
    description = m.TextField()
    topics = m.TextField()
    level = text(60)
    duration = text(60)
    mode = text(80)
    fee = m.PositiveIntegerField(help_text="INR, whole rupees")
    teachers = m.ManyToManyField(
        User, blank=True, limit_choices_to={"groups__name": "Instructors"}
    )
    published = m.BooleanField(default=True)
    accepting = m.BooleanField(default=False)

    def __str__(self):
        return self.title


class Application(m.Model):
    student = link(User)
    course = link(Course)
    name = text(100)
    phone = text(22)
    city = text(100)
    qualification = text()
    preference = text(blank=True, help_text="Preferred dates or batch")
    document = m.FileField(upload_to=private, blank=True)
    status = text(
        20,
        choices=choices("Pending", "Approved", "Rejected", "Suspended"),
        default="Pending",
    )
    feedback = m.TextField(blank=True)
    fee = m.PositiveIntegerField()
    created = m.DateTimeField(auto_now_add=True)
    order = text(100, null=True, unique=True, editable=False)
    payment = text(100, null=True, unique=True, editable=False)
    paid = m.DateTimeField(null=True, editable=False)
    refunded = m.BooleanField(default=False, editable=False)

    class Meta:
        unique_together = ("student", "course")

    def __str__(self):
        return f"GN-{self.pk} · {self.name} · {self.course}"

    @property
    def enrolled(self):
        return (
            self.status == "Approved"
            and (not self.fee or self.paid is not None)
            and not self.refunded
        )

    @property
    def number(self):
        return f"GN-S{self.student_id:06d}"


class Unit(m.Model):
    course = link(Course)
    kind = text(20, choices=choices("Lesson", "Assignment", "Examination"))
    title = text()
    instruction = m.TextField()
    resource = m.URLField(blank=True, validators=[URLValidator(schemes=["https"])])
    video = m.URLField(
        blank=True,
        validators=[URLValidator(schemes=["https"])],
        help_text="HTTPS link to an MP4 lesson",
    )
    deadline = m.DateTimeField(blank=True, null=True)
    position = m.PositiveIntegerField(default=1)
    published = m.BooleanField(default=False)

    class Meta:
        ordering = ["position", "pk"]

    def __str__(self):
        return self.title


class Work(m.Model):
    application = link(Application)
    unit = link(Unit)
    answer = m.TextField(max_length=16000, blank=True)
    file = m.FileField(upload_to=private, blank=True)
    score = m.PositiveSmallIntegerField(
        null=True, blank=True, validators=[MaxValueValidator(100)]
    )
    feedback = m.TextField(blank=True)
    submitted = m.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("application", "unit")


class Attendance(m.Model):
    application = link(Application)
    date = m.DateField(default=timezone.localdate)
    present = m.BooleanField(default=True)

    class Meta:
        unique_together = ("application", "date")


class Certificate(m.Model):
    application = m.OneToOneField(Application, on_delete=m.PROTECT)
    code = m.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    issued = m.DateField(auto_now_add=True)
    revoked = m.BooleanField(default=False)

    def clean(self):
        if not self.revoked and (
            not self.application.enrolled or progress(self.application) != 100
        ):
            raise ValidationError("Requires enrolment and 100% progress.")


class Mail(m.Model):
    recipient = m.EmailField()
    subject = text(250)
    body = m.TextField()
    attempts = m.PositiveIntegerField(default=0)
    due = m.DateTimeField(default=timezone.now)


class PaymentEvent(m.Model):
    reference = text(unique=True)
    application = link(Application)
    kind = text()
    created = m.DateTimeField(auto_now_add=True)


class Limit(m.Model):
    key = text(unique=True)
    count = m.PositiveIntegerField(default=0)
    expires = m.DateTimeField()


def progress(app):
    total = app.course.unit_set.filter(published=True).count()
    done = app.work_set.filter(unit__published=True, score__gte=50).count()
    return done * 100 // total if total else 0


class PendingVerification(m.Model):
    user = m.OneToOneField(User, on_delete=m.CASCADE)


class PrivateDocument(m.Model):
    name = m.CharField(primary_key=True, max_length=150)
    payload = m.BinaryField()
    created = m.DateTimeField(auto_now_add=True)
