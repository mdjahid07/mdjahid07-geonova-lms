from django.contrib import admin
from django.utils.html import format_html
from .models import (
    Application,
    Entry,
    Enquiry,
    Course,
    Certificate,
    PaymentEvent,
    Unit,
    Work,
    Attendance,
)
from .views import notify

admin.site.site_header = "GeoNova Administration"


@admin.register(Entry)
class Content(admin.ModelAdmin):
    list_display = ["title", "section", "date", "published"]
    list_filter = ["section", "published"]
    search_fields = ["title", "body"]


@admin.register(Course)
class Courses(admin.ModelAdmin):
    list_display = ["title", "fee", "published", "accepting"]
    filter_horizontal = ["teachers"]


@admin.register(Application)
class Admissions(admin.ModelAdmin):
    list_display = ["id", "name", "course", "status", "fee", "paid", "refunded"]
    list_filter = ["status", "course", "refunded", "paid"]
    search_fields = ["name", "student__email", "payment", "order"]
    readonly_fields = [
        f.name
        for f in Application._meta.fields
        if f.name not in ("status", "feedback", "document")
    ] + ["attachment", "number"]
    exclude = ["document"]

    def attachment(self, a):
        if a.document:
            return format_html(
                '<a href="/download/document/{}/">Download PDF</a>', a.pk
            )

    def has_add_permission(self, r):
        return False

    def has_delete_permission(self, r, obj=None):
        return False

    def save_model(self, r, obj, form, change):
        obj.save(update_fields=["status", "feedback"])
        if form.changed_data:
            notify(
                obj.student.email,
                f"Application GN-{obj.pk} · {obj.status}",
                obj.feedback,
            )


@admin.register(Enquiry)
class Messages(admin.ModelAdmin):
    list_display = ["created", "name", "topic", "resolved"]
    list_filter = ["resolved"]
    readonly_fields = ["created", "name", "email", "topic", "message"]

    def has_add_permission(self, r):
        return False


@admin.register(Certificate)
class Credentials(admin.ModelAdmin):
    list_display = ["code", "application", "issued", "revoked"]
    readonly_fields = ["code", "application", "issued"]

    def has_add_permission(self, r):
        return False


@admin.register(PaymentEvent, Work, Attendance)
class Audit(admin.ModelAdmin):
    def get_list_display(self, r):
        return [
            f.name for f in self.model._meta.fields if f.name not in ("answer", "file")
        ]

    def has_add_permission(self, r):
        return False

    def has_change_permission(self, r, obj=None):
        return False

    def has_delete_permission(self, r, obj=None):
        return False


@admin.register(Unit)
class Activities(admin.ModelAdmin):
    list_display = ["title", "course", "kind", "published"]

    def get_readonly_fields(self, r, obj=None):
        return ["course", "kind"] if obj else []


from .models import PendingVerification
from django.db import transaction


@admin.register(PendingVerification)
class PendingAccounts(admin.ModelAdmin):
    list_display = ["user"]
    actions = ["confirm"]

    def has_add_permission(self, r):
        return False

    def has_delete_permission(self, r, obj=None):
        return False

    def has_change_permission(self, r, obj=None):
        return r.user.is_superuser

    def get_readonly_fields(self, r, obj=None):
        return ["user"]

    @admin.action(
        description="Activate after independently confirming email ownership",
        permissions=["change"],
    )
    @transaction.atomic
    def confirm(self, r, qs):
        for pending in qs.select_for_update().select_related("user"):
            u = pending.user
            if (
                not u.is_staff
                and not u.is_superuser
                and not u.last_login
                and not u.is_active
            ):
                u.is_active = True
                u.save(update_fields=["is_active"])
                self.log_change(r, u, "Email ownership manually confirmed")
                pending.delete()
