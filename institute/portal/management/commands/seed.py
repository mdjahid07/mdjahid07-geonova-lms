from django.core.management.base import BaseCommand
from django.conf import settings
from django.contrib.auth.models import Group
from portal.models import Entry, Course
import json


class Command(BaseCommand):
    def handle(self, **kw):
        Group.objects.get_or_create(name="Instructors")
        data = json.loads((settings.BASE_DIR / "catalog.json").read_text())
        if not Entry.objects.exists():
            for title, body in reversed(data["services"]):
                Entry.objects.create(section="Services", title=title, body=body)
            for section, title, body in [
                (
                    "Home",
                    "Mapping the World with Precision & Data",
                    "GeoNova Analytics LLP offers professional training in GIS, remote sensing and Google Earth Engine, alongside geospatial research and consultancy.",
                ),
                (
                    "GIS Consultancy",
                    "From a project brief to a working map",
                    data["services"][1][1]
                    + " Share your area of interest, available datasets, timeline and required map or analysis format.",
                ),
                (
                    "About",
                    "Built for the future of spatial science",
                    "GeoNova Analytics LLP is a specialized geospatial consultancy and research firm dedicated to transforming raw Earth data into actionable intelligence. We bridge the gap between satellite technology and real-world decision making. Our work combines Sentinel, Landsat and MODIS data with cloud-based geospatial workflows.",
                ),
                (
                    "Privacy",
                    "Your data at GeoNova",
                    "We use contact information to answer enquiries and verify accounts, and educational records to review applications, deliver courses and verify completion. Assigned instructors see coursework. Administrative reviewers can access application documents. Certificate links disclose the recipient name, course and issue date to anyone with the link. Gmail handles email delivery and Razorpay processes checkout details. We use essential session and security cookies. Contact geonovaanalytics@gmail.com about access, correction, retention or deletion. Please do not submit card details or sensitive identity documents.",
                ),
            ]:
                Entry.objects.create(section=section, title=title, body=body)
        if not Course.objects.exists():
            for c in data["courses"]:
                Course.objects.create(
                    title=c["title"],
                    description=c["desc"],
                    topics=" · ".join(c["topics"]),
                    level=c["level"],
                    mode=c["mode"],
                    duration=c["duration"],
                    fee=c["fee"],
                )
