from django.core.management.base import BaseCommand, CommandError
from portal.models import Application
from portal.payments import gateway, record, enabled


class Command(BaseCommand):
    help = "Check a stored Razorpay order and import a capture or full refund."

    def add_arguments(self, parser):
        parser.add_argument("application", type=int)

    def handle(self, application, **kw):
        a = Application.objects.get(pk=application)
        if not enabled() or not a.order:
            raise CommandError("No configured order")
        for payment in gateway("orders/" + a.order + "/payments")["items"]:
            if payment.get("order_id") == a.order and record(payment):
                self.stdout.write("Reconciled " + payment["id"])
                return
        raise CommandError("No matching captured or fully refunded payment")
