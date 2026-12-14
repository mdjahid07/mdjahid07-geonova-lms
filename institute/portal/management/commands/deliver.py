from django.core.management.base import BaseCommand
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone
from datetime import timedelta
from portal.models import Mail, Limit


class Command(BaseCommand):
    def handle(self, **kw):
        from django.conf import settings

        if not settings.EMAIL_READY:
            return
        Limit.objects.filter(expires__lt=timezone.now()).delete()
        for _ in range(100):
            with transaction.atomic():
                m = (
                    Mail.objects.select_for_update(skip_locked=True)
                    .filter(due__lte=timezone.now(), attempts__lt=8)
                    .order_by("id")
                    .first()
                )
                if not m:
                    break
                try:
                    if not send_mail(m.subject, m.body, None, [m.recipient]):
                        raise RuntimeError()
                except Exception:
                    m.attempts += 1
                    m.due = timezone.now() + timedelta(minutes=2**m.attempts)
                    m.save()
                    self.stderr.write(f"Mail {m.pk} deferred")
                else:
                    m.delete()
