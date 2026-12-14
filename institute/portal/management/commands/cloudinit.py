from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.db import transaction, connection
from portal.models import Limit
from django.utils import timezone


class Command(BaseCommand):
    @transaction.atomic
    def handle(self, **kwargs):
        with connection.cursor() as cur:
            cur.execute(
                "SELECT PostGIS_Version(), (SELECT count(*) FROM public_project_points)"
            )
        if Limit.objects.get_or_create(
            key="initial-content", defaults={"expires": "9999-01-01T00:00:00Z"}
        )[1]:
            call_command("seed")
        Limit.objects.filter(expires__lt=timezone.now()).delete()
        call_command("clearsessions")
        if Limit.objects.get_or_create(
            key="verified-cloud-release-1", defaults={"expires": "9999-01-01T00:00:00Z"}
        )[1]:
            call_command("verifycloud")
